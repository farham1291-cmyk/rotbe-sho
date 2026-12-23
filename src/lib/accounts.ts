import argon2 from "argon2";
import { z } from "zod";
import { admin, audit, demand, denied, missing, optional, password, phone, short, staff, username, uuid, type Actor, type DB } from "./core";
import { smsReady } from "./auth";

const profile=z.object({name:short,title:optional,bio:optional,experience:optional,contact:optional,hours:optional,
  session_hours:optional,availability:z.enum(["available","busy","away"]).default("available"),
  notify_sms:z.boolean().optional(),
  timezone:z.string().refine(value=>{try { new Intl.DateTimeFormat("en",{timeZone:value}); return true; } catch { return false; }})});
const education=z.object({grade:optional,school:optional,track:optional,biography:optional,goals:optional,strengths:optional,weaknesses:optional,
  subjects:optional,resources:optional,follow_up:z.boolean().default(false),category:z.string().trim().max(100).default(""),
  minor:z.boolean().default(true),guardian_name:z.string().trim().max(150).default(""),
  guardian_phone:phone.or(z.literal("")).default(""),guardian_consent:z.boolean().default(false)});
const account=education.extend({name:short,login:z.string(),password,consultant_id:uuid.optional(),role:z.enum(["student","consultant"])});

async function guardianFields(db:DB,data:z.infer<typeof education>) {
  const {rows}=await db.query("SELECT require_guardian_consent FROM settings WHERE id");
  if(data.minor && rows[0].require_guardian_consent) {
    demand(data.guardian_name && data.guardian_consent,400,"نام ولی یا سرپرست و ثبت رضایت او لازم است.");
  }
  return [data.category,data.minor,data.minor?data.guardian_name:"",data.minor?data.guardian_phone:"",
    data.minor && Boolean(data.guardian_name) && data.guardian_consent] as const;
}

export async function roster(db:DB,a:Actor) {
  staff(a);
  return (await db.query(`SELECT s.id,p.name,u.login AS phone,u.active,u.phone_verified_at,u.created_at,u.last_login_at,
    s.grade,s.school,s.track,s.category,s.follow_up,c.consultant_id,cp.name AS consultant,
    stats.minutes,stats.last_report,progress.percentage,
    (SELECT f.id FROM files f WHERE f.student_id=s.id AND f.kind='avatar' ORDER BY f.created_at DESC LIMIT 1) AS avatar,
    (SELECT max(m.created_at) FROM conversations c JOIN messages m ON m.conversation_id=c.id
      WHERE c.student_id=s.id AND c.consultant_id=pendar.actor()) AS last_contact
    FROM students s JOIN users u ON u.id=s.id JOIN profiles p ON p.id=s.id
    LEFT JOIN consultant_students c ON c.student_id=s.id AND c.ended_at IS NULL
    LEFT JOIN profiles cp ON cp.id=c.consultant_id
    LEFT JOIN LATERAL (
      SELECT coalesce(sum(extract(epoch FROM (i.ends_at-i.starts_at))/60) FILTER (WHERE i.starts_at>=now()-interval '7 days'),0)::int AS minutes,
      max(r.day)::text AS last_report
      FROM daily_reports r LEFT JOIN report_items i ON i.report_id=r.id WHERE r.student_id=s.id AND r.status<>'draft'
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
      const {rows}=await db.query("INSERT INTO users(role,login,phone,password_hash) VALUES($1,$2,$3,$4) RETURNING id",
        [data.role,login,data.role==="student"?login:null,await argon2.hash(data.password)]);
      const id=rows[0].id;
      await db.query("INSERT INTO profiles(id,name) VALUES($1,$2)",[id,data.name]);
      if (data.role==="student") {
        await db.query(`INSERT INTO students(id,grade,school,track,biography,goals,strengths,weaknesses,subjects,resources,follow_up,
          category,minor,guardian_name,guardian_phone,guardian_consent_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,CASE WHEN $16 THEN now() END)`,
          [id,data.grade,data.school,data.track,data.biography,data.goals,data.strengths,data.weaknesses,
            data.subjects,data.resources,data.follow_up,...await guardianFields(db,data)]);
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
        await db.query("UPDATE users SET active=$2,credential_version=gen_random_uuid() WHERE id=$1",[target.id,data.active]);
      } else {
        demand(data.temporaryPassword,400,"رمز موقت را وارد کنید.");
        await db.query("UPDATE users SET password_hash=$2,credential_version=gen_random_uuid(),force_password=true WHERE id=$1",[target.id,await argon2.hash(data.temporaryPassword)]);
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
      const {name,title,bio,experience,contact,hours,timezone,session_hours,availability,notify_sms}=profile.parse(input);
      await db.query(`UPDATE profiles SET name=$2,title=$3,bio=$4,experience=$5,contact=$6,hours=$7,timezone=$8,
        session_hours=$9,availability=$10,notify_sms=coalesce($11,notify_sms) WHERE id=$1`,
        [a.id,name,a.role==="consultant"?title:"",a.role==="consultant"?bio:"",a.role==="consultant"?experience:"",
          a.role==="consultant"?contact:"",a.role==="consultant"?hours:"",timezone,
          a.role==="consultant"?session_hours:"",a.role==="consultant"?availability:"available",notify_sms??null]);
      return {ok:true};
    }
    case "file-edit": {
      staff(a);
      const {id,name,...data}=education.extend({id:uuid,name:short}).parse(input);
      await authorizedTarget(db,a,id);
      const r=await db.query(`UPDATE students SET grade=$2,school=$3,track=$4,biography=$5,goals=$6,strengths=$7,weaknesses=$8,
        subjects=$9,resources=$10,follow_up=$11,category=$12,minor=$13,guardian_name=$14,guardian_phone=$15,
        guardian_consent_at=CASE WHEN NOT $16 THEN NULL
          WHEN guardian_name=$14 AND guardian_phone=$15 THEN coalesce(guardian_consent_at,now()) ELSE now() END
        WHERE id=$1 RETURNING id`,
        [id,data.grade,data.school,data.track,data.biography,data.goals,data.strengths,data.weaknesses,
          data.subjects,data.resources,data.follow_up,...await guardianFields(db,data)]);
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
    case "privacy-delete": {
      admin(a);
      const {id,confirm}=z.object({id:uuid,confirm:z.literal(true)}).parse(input);
      const {rows}=await db.query("SELECT pendar.delete_requested_student($1) AS deleted",[id]);
      demand(confirm && rows[0]?.deleted,404,"درخواست باز برای حذف حساب دانش‌آموز پیدا نشد.");
      return {ok:true};
    }
    case "settings-save": {
      admin(a);
      const quota=z.number().int().min(1).max(10000000).nullable();
      const data=z.object({support_email:z.email().or(z.literal("")),support_phone:phone.or(z.literal("")).default(""),
        retention_days:z.number().int().min(1).max(36500).nullable(),storage_quota_mb:quota.default(null),user_quota_mb:quota.default(null),
        require_guardian_consent:z.boolean().default(true),sms_enabled:z.boolean().default(false),
        sms_plans:z.boolean().default(false),sms_appointments:z.boolean().default(false),sms_exams:z.boolean().default(false)}).parse(input);
      const kinds=[...(data.sms_plans?["plan"]:[]),...(data.sms_appointments?["appointments"]:[]),...(data.sms_exams?["exams"]:[])];
      demand(!data.sms_enabled || (smsReady() && process.env.KAVENEGAR_SENDER && kinds.length),400,"برای اعلان پیامکی، فرستنده و نوع اعلان را تنظیم کنید.");
      await db.query(`UPDATE settings SET support_email=$1,support_phone=$2,retention_days=$3,storage_quota_mb=$4,user_quota_mb=$5,
        require_guardian_consent=$6,sms_enabled=$7,sms_kinds=$8 WHERE id`,
        [data.support_email,data.support_phone,data.retention_days,data.storage_quota_mb,data.user_quota_mb,data.require_guardian_consent,data.sms_enabled,kinds]);
      await audit(db,a.id,action);
      return {ok:true};
    }
    case "access-grant": {
      admin(a);
      const v=z.object({student_id:uuid,scope:z.enum(["record","messages"]),reason:z.string().trim().min(5).max(500),
        hours:z.number().int().min(1).max(168)}).parse(input);
      const target=await authorizedTarget(db,a,v.student_id);
      demand(target.role==="student",400,"دانش‌آموز را انتخاب کنید.");
      await db.query("UPDATE access_grants SET revoked_at=now() WHERE admin_id=$1 AND student_id=$2 AND scope=$3 AND revoked_at IS NULL",
        [a.id,v.student_id,v.scope]);
      await db.query(`INSERT INTO access_grants(admin_id,student_id,scope,reason,expires_at)
        VALUES($1,$2,$3,$4,now()+make_interval(hours=>$5))`,[a.id,v.student_id,v.scope,v.reason,v.hours]);
      await audit(db,a.id,"access_granted",v.student_id);
      return {ok:true};
    }
    case "access-revoke": {
      admin(a);
      const {id}=z.object({id:uuid}).parse(input);
      const {rows}=await db.query("UPDATE access_grants SET revoked_at=now() WHERE id=$1 AND admin_id=$2 AND revoked_at IS NULL RETURNING student_id",[id,a.id]);
      demand(rows[0],404,missing);
      await audit(db,a.id,"access_revoked",rows[0].student_id);
      return {ok:true};
    }
    default: demand(false,404,denied);
  }
}

export async function adminSettings(db:DB,a:Actor) {
  admin(a);
  return {settings:(await db.query("SELECT * FROM settings WHERE id")).rows[0], sms:smsReady(), smsSender:Boolean(process.env.KAVENEGAR_SENDER),
    storage:process.env.S3_BUCKET?"S3":"PostgreSQL", health:"ok",
    files:(await db.query("SELECT * FROM storage_totals()")).rows[0],
    fileKinds:(await db.query("SELECT * FROM storage_kinds()")).rows,
    fileOwners:(await db.query("SELECT * FROM storage_owners()")).rows,
    errors:(await db.query("SELECT source,route,code,kind,created_at FROM error_logs ORDER BY id DESC LIMIT 100")).rows,
    smsStatus:(await db.query("SELECT status,count(*)::int AS count FROM sms_outbox GROUP BY status ORDER BY status")).rows,
    deletionsPending:(await db.query("SELECT count(*)::int AS count FROM file_deletions")).rows[0].count,
    requests:(await db.query(`SELECT r.*,p.name,u.role FROM privacy_requests r JOIN profiles p ON p.id=r.user_id
      JOIN users u ON u.id=r.user_id ORDER BY created_at DESC LIMIT 200`)).rows,
    audit:(await db.query(`SELECT l.operation,l.created_at,p.name,s.name AS subject FROM audit_logs l LEFT JOIN profiles p ON p.id=l.actor_id
      LEFT JOIN profiles s ON s.id=l.subject_id ORDER BY l.id DESC LIMIT 150`)).rows};
}
