import { z } from "zod";
import { adminSettings, consultantList, roster } from "./accounts";
import { calendar, exams, messageHistory, messages, notifications } from "./communication";
import { coach, consultantFor, demand, denied, grantScope, instant, missing, studentScope, uuid, type Actor, type DB } from "./core";
import { plans, reports } from "./study";

export async function statistics(db:DB,a:Actor,sid?:string) {
  const values=[sid??null,a.timezone];
  const {rows}=await db.query(`WITH days AS (
    SELECT ((now() AT TIME ZONE $2)::date-g.i)::text AS day FROM generate_series(0,29) g(i)
  ), actual AS (
    SELECT r.day::text,round(sum(extract(epoch FROM (i.ends_at-i.starts_at))/60))::int AS minutes,
      sum(i.correct+i.incorrect+i.skipped)::int AS tests,sum(i.correct)::int AS correct,
      count(DISTINCT r.id)::int AS reports
    FROM daily_reports r JOIN report_items i ON i.report_id=r.id
    WHERE r.status<>'draft' AND r.day>=(now() AT TIME ZONE $2)::date-29
      AND ($1::uuid IS NULL OR r.student_id=$1) GROUP BY r.day
  ), planned AS (
    SELECT (b.starts_at AT TIME ZONE $2)::date::text AS day,count(*)::int AS total,
      (count(*) FILTER(WHERE b.status='done'))::int AS done
    FROM study_blocks b JOIN study_plans pl ON pl.id=b.plan_id AND pl.published
    WHERE b.starts_at>=(((now() AT TIME ZONE $2)::date-29)::timestamp AT TIME ZONE $2)
      AND b.ends_at<=now() AND ($1::uuid IS NULL OR b.student_id=$1) GROUP BY 1
  ), timed AS (
    SELECT (started_at AT TIME ZONE $2)::date::text AS day,round(sum(elapsed_seconds)/60.0)::int AS minutes
    FROM pomodoro_sessions WHERE kind='study' AND ended_at IS NOT NULL AND ($1::uuid IS NULL OR student_id=$1)
    AND started_at>=(((now() AT TIME ZONE $2)::date-29)::timestamp AT TIME ZONE $2) GROUP BY 1
  ) SELECT d.day,coalesce(a.minutes,0) AS minutes,coalesce(a.tests,0) AS tests,coalesce(a.correct,0) AS correct,
    coalesce(p.total,0) AS total,coalesce(p.done,0) AS done,coalesce(t.minutes,0) AS timer_minutes,coalesce(a.reports,0) AS reports
    FROM days d LEFT JOIN actual a USING(day) LEFT JOIN planned p USING(day) LEFT JOIN timed t USING(day) ORDER BY d.day`,values);
  const subjects=(await db.query(`SELECT i.subject,round(sum(extract(epoch FROM i.ends_at-i.starts_at)/60))::int AS minutes,
    sum(i.correct+i.incorrect+i.skipped)::int AS tests,sum(i.correct)::int AS correct FROM report_items i JOIN daily_reports r ON r.id=i.report_id
    WHERE r.status<>'draft' AND r.day>=(now() AT TIME ZONE $2)::date-29 AND ($1::uuid IS NULL OR r.student_id=$1)
    GROUP BY i.subject ORDER BY minutes DESC LIMIT 100`,values)).rows;
  const report_count=(await db.query(`SELECT count(*)::int AS total FROM daily_reports WHERE status<>'draft'
    AND day>=(now() AT TIME ZONE $2)::date-29 AND ($1::uuid IS NULL OR student_id=$1)`,values)).rows[0].total;
  const results=(await db.query(`SELECT e.title,r.score,e.due_at FROM exam_results r JOIN exams e ON e.id=r.exam_id
    WHERE r.score IS NOT NULL AND ($1::uuid IS NULL OR r.student_id=$1) ORDER BY e.due_at DESC LIMIT 100`,[sid??null])).rows;
  return {days:rows,subjects,report_count,results};
}
async function home(db:DB,a:Actor) {
  if(a.role==="admin") {
    const {rows}=await db.query(`SELECT count(*)::int AS users,count(*) FILTER(WHERE role='student')::int AS students,
      count(*) FILTER(WHERE role='consultant')::int AS consultants,count(*) FILTER(WHERE active)::int AS active FROM users`);
    return {metrics:rows[0]};
  }
  const metrics=(await db.query(`SELECT
    (SELECT count(*)::int FROM students) AS students,
    (SELECT count(*)::int FROM students s JOIN users u ON u.id=s.id WHERE u.active) AS active,
    (SELECT count(*)::int FROM students s JOIN users u ON u.id=s.id WHERE u.created_at>=now()-interval '7 days') AS new_students,
    (SELECT count(*)::int FROM daily_reports WHERE status='submitted') AS reports,
    (SELECT count(*)::int FROM messages WHERE sender_id<>$1 AND read_at IS NULL) AS unread,
    (SELECT count(*)::int FROM students WHERE follow_up) AS follow_up,
    (SELECT count(*)::int FROM appointments WHERE starts_at>=now() AND status='scheduled') AS appointments,
    (SELECT count(*)::int FROM exams WHERE due_at>=now()) AS exams,
    (SELECT count(*)::int FROM study_blocks b JOIN study_plans p ON p.id=b.plan_id AND p.published
      WHERE (b.starts_at AT TIME ZONE $2)::date=(now() AT TIME ZONE $2)::date) AS today
    `,[a.id,a.timezone])).rows[0];
  const today=(await db.query(`SELECT b.*,p.name FROM study_blocks b JOIN study_plans pl ON pl.id=b.plan_id AND pl.published
    JOIN profiles p ON p.id=b.student_id WHERE (b.starts_at AT TIME ZONE $1)::date=(now() AT TIME ZONE $1)::date ORDER BY b.starts_at LIMIT 100`,[a.timezone])).rows;
  const upcoming=(await db.query(`SELECT * FROM (
    SELECT id,title,starts_at,'appointment' AS kind FROM appointments WHERE status='scheduled' AND starts_at>=now()
    UNION ALL SELECT id,title,due_at,'exam' FROM exams WHERE due_at>=now()
    UNION ALL SELECT id,title,starts_at,kind FROM calendar_events WHERE starts_at>=now()
    ) t ORDER BY starts_at LIMIT 8`)).rows;
  const next=(await db.query(`SELECT b.subject,b.starts_at FROM study_blocks b JOIN study_plans p ON p.id=b.plan_id AND p.published
    WHERE b.starts_at>=now() ORDER BY b.starts_at LIMIT 1`)).rows[0];
  const last_message=(await db.query(`SELECT m.text,m.created_at,p.name FROM messages m JOIN profiles p ON p.id=m.sender_id
    WHERE m.sender_id<>$1 ORDER BY m.created_at DESC LIMIT 1`,[a.id])).rows[0];
  const avatar=a.role==="student"?(await db.query(`SELECT id FROM files WHERE student_id=$1
    AND kind='avatar' ORDER BY created_at DESC LIMIT 1`,[a.id])).rows[0]?.id:null;
  return {metrics,today,upcoming,next,last_message,avatar,consultant:a.role==="student"?await consultantFor(db,a.id):null,statistics:await statistics(db,a),notices:await notifications(db,a)};
}
export async function privateRecords(db:DB,a:Actor,input:unknown) {
  const {student_id,scope}=z.object({student_id:uuid,scope:z.enum(["record","messages"])}).parse(input);
  await grantScope(db,a,student_id,scope,scope);
  if(scope==="messages") return {threads:await messages(db,a,student_id)};
  return {
    education:(await db.query("SELECT biography,goals,strengths,weaknesses,subjects,resources FROM students WHERE id=$1",[student_id])).rows[0],
    plans:await plans(db,student_id),
    reports:await reports(db,student_id),
    exams:await exams(db,student_id)
  };
}

export async function workspace(db:DB,a:Actor,module:string,params:URLSearchParams) {
  const sid=params.get("student");
  if (sid) {
    uuid.parse(sid);
    if (a.role!=="admin") await studentScope(db,a,sid);
  }
  if(a.role==="admin") demand(["home","students","consultants","settings","profile","notifications"].includes(module),403,denied);
  switch(module) {
    case "home": return home(db,a);
    case "students": return {items:await roster(db,a),consultants:a.role==="admin"?await consultantList(db,a):[],
      grants:a.role==="admin"?(await db.query(`SELECT id,student_id,scope,reason,expires_at FROM access_grants
        WHERE admin_id=$1 AND revoked_at IS NULL AND expires_at>now() ORDER BY expires_at`,[a.id])).rows:[]};
    case "consultants": return {items:await consultantList(db,a)};
    case "settings": return adminSettings(db,a);
    case "profile": return {profile:(await db.query(`SELECT p.*,u.login,u.phone_verified_at,
      (SELECT f.id FROM files f WHERE ((f.student_id=p.id AND f.kind='avatar') OR (f.owner_id=p.id AND f.kind='consultant-avatar')) ORDER BY f.created_at DESC LIMIT 1) AS avatar
      FROM profiles p JOIN users u ON u.id=p.id WHERE p.id=$1`,[a.id])).rows[0],
      sessions:(await db.query(`SELECT id,user_agent,last_seen_at,expires_at,id=$2 AS current FROM sessions
        WHERE user_id=$1 AND expires_at>now() ORDER BY last_seen_at DESC`,[a.id,a.session_id])).rows,
      requests:(await db.query("SELECT id,kind,detail,done,created_at FROM privacy_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",[a.id])).rows};
    case "consultant": {
      demand(a.role==="student",403,denied);
      return {profile:await consultantFor(db,a.id),appointments:(await db.query("SELECT * FROM appointments WHERE status='scheduled' AND starts_at>=now() ORDER BY starts_at LIMIT 20")).rows};
    }
    case "file": {
      coach(a);
      demand(sid,400,"دانش‌آموز را انتخاب کنید.");
      const {rows}=await db.query(`SELECT s.*,p.name,u.login,u.active,u.phone_verified_at,u.created_at,
        (SELECT id FROM files WHERE student_id=s.id AND kind='avatar' ORDER BY created_at DESC LIMIT 1) AS avatar
        FROM students s JOIN profiles p ON p.id=s.id JOIN users u ON u.id=s.id WHERE s.id=$1`,[sid]);
      demand(rows[0],404,missing);
      return {profile:rows[0],
        notes:(await db.query("SELECT * FROM private_notes WHERE student_id=$1 ORDER BY created_at DESC LIMIT 100",[sid])).rows,
        history:(await db.query("SELECT operation,created_at FROM audit_logs WHERE subject_id=$1 AND actor_id=$2 ORDER BY id DESC LIMIT 100",[sid,a.id])).rows,
        statistics:await statistics(db,a,sid)};
    }
    case "plans": return {items:await plans(db,sid??undefined)};
    case "reports": return {items:await reports(db,sid??undefined),
      summary:a.role==="consultant"?(await statistics(db,a,sid??undefined)).days:[]};
    case "calendar": {
      const v=z.object({start:instant,end:instant}).parse({start:params.get("start"),end:params.get("end")});
      demand(Date.parse(v.end)>Date.parse(v.start) && Date.parse(v.end)-Date.parse(v.start)<=45*86400000,400,"محدودهٔ تقویم نامعتبر است.");
      return {items:await calendar(db,v.start,v.end,sid??undefined)};
    }
    case "timer": return {items:(await db.query(`SELECT t.*,p.name FROM pomodoro_sessions t JOIN profiles p ON p.id=t.student_id
      WHERE ($1::uuid IS NULL OR t.student_id=$1) ORDER BY ended_at IS NULL DESC,started_at DESC LIMIT 200`,[sid])).rows,
      totals:(await db.query(`SELECT
        coalesce(sum(elapsed_seconds) FILTER (WHERE started_at>=((now() AT TIME ZONE $2)::date::timestamp AT TIME ZONE $2)),0)::float8 AS today,
        coalesce(sum(elapsed_seconds) FILTER (WHERE started_at>=(((now() AT TIME ZONE $2)::date-6)::timestamp AT TIME ZONE $2)),0)::float8 AS week,
        coalesce(sum(elapsed_seconds),0)::float8 AS month
        FROM pomodoro_sessions WHERE kind='study' AND ended_at IS NOT NULL AND ($1::uuid IS NULL OR student_id=$1)
          AND started_at>=(((now() AT TIME ZONE $2)::date-29)::timestamp AT TIME ZONE $2)`,[sid,a.timezone])).rows[0],
      preferences:a.role==="student"?(await db.query(`SELECT pomodoro_study,pomodoro_short,pomodoro_long,pomodoro_cycles
        FROM profiles WHERE id=$1`,[a.id])).rows[0]:null};
    case "messages": {
      if (params.has("before")) {
        const {id,before}=z.object({id:uuid,before:uuid}).parse({id:params.get("thread"),before:params.get("before")});
        return messageHistory(db,id,before);
      }
      return {items:await messages(db,a,sid??undefined),consultant:a.role==="student"?await consultantFor(db,a.id):null};
    }
    case "exams": return {items:await exams(db,sid??undefined)};
    case "files": return {items:(await db.query(`SELECT f.id,f.name,f.title,f.bytes,f.created_at,f.student_id,p.name AS student_name,
      f.subject,f.topic,f.description,f.published_at,f.due_at
      FROM files f JOIN profiles p ON p.id=f.student_id WHERE f.kind='resource' AND ($1::uuid IS NULL OR f.student_id=$1)
      ORDER BY f.published_at DESC LIMIT 200`,[sid])).rows};
    case "appointments": return {items:(await db.query(`SELECT a.*,p.name,
      (SELECT n.text FROM private_notes n WHERE n.appointment_id=a.id AND n.author_id=pendar.actor()) AS private_note
      FROM appointments a JOIN profiles p ON p.id=a.student_id
      WHERE ($1::uuid IS NULL OR a.student_id=$1) ORDER BY a.starts_at DESC LIMIT 200`,[sid])).rows};
    case "notifications": return {items:await notifications(db,a)};
    case "progress": return statistics(db,a,sid??undefined);
    default: demand(false,404,"این بخش یافت نشد.");
  }
}
