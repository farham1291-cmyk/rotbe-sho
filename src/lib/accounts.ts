import argon2 from "argon2";
import { z } from "zod";
import { admin, audit, coach, demand, denied, missing, optional, password, phone, short, staff, username, uuid, type Actor, type DB } from "./core";
import { smsReady } from "./auth";

const profile=z.object({name:short,title:optional,bio:optional,experience:optional,contact:optional,hours:optional,
  timezone:z.string().refine(value=>{try { new Intl.DateTimeFormat("en",{timeZone:value}); return true; } catch { return false; }})});
const education=z.object({grade:optional,school:optional,track:optional,biography:optional,goals:optional,strengths:optional,weaknesses:optional,subjects:optional,resources:optional,follow_up:z.boolean().default(false)});
const account=education.extend({name:short,login:z.string(),password,consultant_id:uuid.optional(),role:z.enum(["student","consultant"])});

export async function roster(db:DB,a:Actor) {
  staff(a);
  return (await db.query(`SELECT s.id,p.name,u.login AS phone,u.active,u.phone_verified_at,u.created_at,u.last_login_at,
    s.grade,s.school,s.track,s.follow_up,c.consultant_id,cp.name AS consultant,
    stats.minutes,stats.last_report,progress.percentage
    FROM students s JOIN users u ON u.id=s.id JOIN profiles p ON p.id=s.id
    LEFT JOIN consultant_students c ON c.student_id=s.id AND c.ended_at IS NULL
    LEFT JOIN profiles cp ON cp.id=c.consultant_id
    LEFT JOIN LATERAL (
      SELECT coalesce(sum(extract(epoch FROM (i.ends_at-i.starts_at))/60) FILTER (WHERE i.starts_at>=now()-interval '7 days'),0)::int AS minutes,
      max(r.day)::text AS last_report
      FROM daily_reports r LEFT JOIN report_items i ON i.report_id=r.id WHERE r.student_id=s.id
    ) stats ON true
    LEFT JOIN LATERAL (
      SELECT round(100.0*count(*) FILTER(WHERE b.status='done')/nullif(count(*),0))::int AS percentage
      FROM study_blocks b JOIN study_plans pl ON pl.id=b.plan_id AND pl.published WHERE b.student_id=s.id AND b.ends_at<=now() AND b.starts_at>=now()-interval '7 days'
    ) progress ON true
    ORDER BY p.name,s.id LIMIT 1000`)).rows;
}
export async function consultantList(db:DB,a:Actor) {
  admin(a);
  return (await db.query(`SELECT c.id,p.name,u.login,u.active,u.last_login_at,u.created_at,
    (SELECT count(*)::int FROM consultant_students a WHERE a.consultant_id=c.id AND a.ended_at IS NULL) AS students
    FROM consultants c JOIN profiles p ON p.id=c.id JOIN users u ON u.id=c.id ORDER BY p.name LIMIT 1000`)).rows;
}

async function authorizedTarget(db:DB,a:Actor,id:string) {
  staff(a);
  const {rows}=await db.query(`SELECT u.* FROM users u WHERE u.id=$1 AND
    ((u.role='student' AND EXISTS (SELECT 1 FROM students s WHERE s.id=u.id)) OR
    (pendar.is_role('admin') AND u.role='consultant')) FOR UPDATE`,[id]);
  demand(rows[0],404,missing);
  return rows[0];
}
async function availableConsultant(db:DB,id:string) {
  const { rowCount }=await db.query("SELECT id FROM users WHERE id=$1 AND role='consultant' AND active FOR SHARE",[id]);
  demand(rowCount,400,"مشاور فعال را انتخاب کنید.");
}

export async function accountAction(db:DB,a:Actor,action:string,input:unknown) {
  switch(action) {
    case "account-create": {
      staff(a);
      const data=account.parse(input);
      if (data.role==="consultant") admin(a);
      const login=(data.role==="student" ? phone : username).parse(data.login);
      const consultant=a.role==="consultant" ? a.id : data.consultant_id;
      if (data.role==="student") {
        demand(consultant,400,"مشاور را انتخاب کنید.");
        await availableConsultant(db,consultant);
      }
      const {rows}=await db.query("INSERT INTO users(role,login,phone,password_hash,force_password) VALUES($1,$2,$3,$4,$5) RETURNING id",
        [data.role,login,data.role==="student"?login:null,await argon2.hash(data.password),data.role!=="student"]);
      const id=rows[0].id;
      await db.query("INSERT INTO profiles(id,name) VALUES($1,$2)",[id,data.name]);
      if (data.role==="student") {
        await db.query(`INSERT INTO students(id,grade,school,track,biography,goals,strengths,weaknesses,subjects,resources,follow_up)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [id,data.grade,data.school,data.track,data.biography,data.goals,data.strengths,data.weaknesses,data.subjects,data.resources,data.follow_up]);
        await db.query("INSERT INTO consultant_students(student_id,consultant_id) VALUES($1,$2)",[id,consultant]);
      } else {
        await db.query("INSERT INTO consultants(id) VALUES($1)",[id]);
      }
      await audit(db,a.id,"account_created",id);
      return {id,login,temporaryPassword:data.password};
    }
    case "account-state":
    case "account-reset": {
      const data=z.object({id:uuid,active:z.boolean().optional(),temporaryPassword:password.optional()}).parse(input);
      const target=await authorizedTarget(db,a,data.id);
      if (action==="account-state") {
        demand(data.active!==undefined,400,"وضعیت حساب را تعیین کنید.");
        await db.query("UPDATE users SET active=$2 WHERE id=$1",[target.id,data.active]);
      } else {
        demand(data.temporaryPassword,400,"رمز موقت را وارد کنید.");
        await db.query("UPDATE users SET password_hash=$2,credential_version=gen_random_uuid(),force_password=$3 WHERE id=$1",[target.id,await argon2.hash(data.temporaryPassword),target.role!=="student"]);
      }
      await db.query("DELETE FROM sessions WHERE user_id=$1",[target.id]);
      await db.query("DELETE FROM otp_challenges WHERE user_id=$1",[target.id]);
      await audit(db,a.id,action,target.id);
      return {...(action==="account-reset" ? {login:target.login,temporaryPassword:data.temporaryPassword} : {}),ok:true};
    }
    case "account-assign": {
      admin(a);
      const {id,consultant_id}=z.object({id:uuid,consultant_id:uuid}).parse(input);
      const target=await authorizedTarget(db,a,id);
      demand(target.role==="student",400,"دانش‌آموز را انتخاب کنید.");
      await availableConsultant(db,consultant_id);
      const previous=await db.query("SELECT consultant_id FROM consultant_students WHERE student_id=$1 AND ended_at IS NULL",[id]);
      if (previous.rows[0]?.consultant_id!==consultant_id) {
        await db.query("UPDATE consultant_students SET ended_at=now() WHERE student_id=$1 AND ended_at IS NULL",[id]);
        await db.query("INSERT INTO consultant_students(student_id,consultant_id) VALUES($1,$2)",[id,consultant_id]);
        await audit(db,a.id,action,id);
      }
      return {ok:true};
    }
    case "account-name": {
      const {id,name}=z.object({id:uuid,name:short}).parse(input);
      await authorizedTarget(db,a,id);
      await db.query("UPDATE profiles SET name=$2 WHERE id=$1",[id,name]);
      await audit(db,a.id,action,id);
      return {ok:true};
    }
    case "profile": {
      const {name,title,bio,experience,contact,hours,timezone}=profile.parse(input);
      await db.query(`UPDATE profiles SET name=$2,title=$3,bio=$4,experience=$5,contact=$6,hours=$7,timezone=$8 WHERE id=$1`,
        [a.id,name,a.role==="consultant"?title:"",a.role==="consultant"?bio:"",a.role==="consultant"?experience:"",
          a.role==="consultant"?contact:"",a.role==="consultant"?hours:"",timezone]);
      return {ok:true};
    }
    case "file-edit": {
      coach(a);
      const {id,name,...data}=education.extend({id:uuid,name:short}).parse(input);
      const r=await db.query(`UPDATE students SET grade=$2,school=$3,track=$4,biography=$5,goals=$6,strengths=$7,weaknesses=$8,
        subjects=$9,resources=$10,follow_up=$11 WHERE id=$1 RETURNING id`,
        [id,data.grade,data.school,data.track,data.biography,data.goals,data.strengths,data.weaknesses,data.subjects,data.resources,data.follow_up]);
      demand(r.rowCount,404,missing);
      await db.query("UPDATE profiles SET name=$2 WHERE id=$1",[id,name]);
      await audit(db,a.id,action,id);
      return {ok:true};
    }
    case "privacy-request": {
      const data=z.object({kind:z.enum(["export","correction","deletion"]),detail:optional}).parse(input);
      await db.query("INSERT INTO privacy_requests(user_id,kind,detail) VALUES($1,$2,$3)",[a.id,data.kind,data.detail]);
      return {ok:true};
    }
    case "privacy-done": {
      admin(a);
      const {id}=z.object({id:uuid}).parse(input);
      const r=await db.query("UPDATE privacy_requests SET done=true WHERE id=$1 RETURNING user_id",[id]);
      demand(r.rowCount,404,missing);
      await audit(db,a.id,action,r.rows[0].user_id);
      return {ok:true};
    }
    case "settings-save": {
      admin(a);
      const data=z.object({support_email:z.email().or(z.literal("")),retention_days:z.number().int().min(1).max(36500).nullable()}).parse(input);
      await db.query("UPDATE settings SET support_email=$1,retention_days=$2 WHERE id",[data.support_email,data.retention_days]);
      await audit(db,a.id,action);
      return {ok:true};
    }
    default: demand(false,404,denied);
  }
}

export async function adminSettings(db:DB,a:Actor) {
  admin(a);
  return {settings:(await db.query("SELECT * FROM settings WHERE id")).rows[0], sms:smsReady(),
    storage:process.env.S3_BUCKET?"S3":"PostgreSQL", health:"ok",
    files:(await db.query("SELECT * FROM storage_totals()")).rows[0],
    requests:(await db.query(`SELECT r.*,p.name FROM privacy_requests r JOIN profiles p ON p.id=r.user_id ORDER BY created_at DESC LIMIT 200`)).rows,
    audit:(await db.query(`SELECT l.operation,l.created_at,p.name,s.name AS subject FROM audit_logs l LEFT JOIN profiles p ON p.id=l.actor_id
      LEFT JOIN profiles s ON s.id=l.subject_id ORDER BY l.id DESC LIMIT 150`)).rows};
}
