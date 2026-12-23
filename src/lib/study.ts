import { z } from "zod";
import { audit, coach, consultantFor, day, demand, denied, instant, missing, notification, number, optional, short, student, studentScope, uuid, type Actor, type DB } from "./core";

const idOnly=z.object({id:uuid});
const planInput=z.object({student_id:uuid,title:short,start_day:day,end_day:day});
const blockInput=z.object({id:uuid.optional(),plan_id:uuid,starts_at:instant,ends_at:instant,subject:short,topic:optional,mode:optional,resource:optional,quantity:number.default(0),goal:optional,notes:optional});
const itemInput=z.object({starts_at:instant,ends_at:instant,subject:short,topic:optional,correct:number,incorrect:number,skipped:number,pages:number,focus:z.number().int().min(1).max(5),status:z.enum(["progress","partial","done","missed"]),reason:optional});

async function ownedPlan(db:DB,id:string) {
  const {rows}=await db.query("SELECT * FROM study_plans WHERE id=$1 FOR UPDATE",[id]);
  demand(rows[0],404,missing);
  return rows[0];
}
async function lockStudent(db:DB,sid:string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,7823))",[sid]);
}
async function checkPublishing(db:DB,id:string,sid:string) {
  const {rowCount}=await db.query(`SELECT 1 FROM study_blocks own JOIN study_blocks b ON own.id<>b.id AND own.student_id=b.student_id
    JOIN study_plans p ON p.id=b.plan_id WHERE own.plan_id=$1 AND own.student_id=$2 AND (p.published OR b.plan_id=$1)
    AND tstzrange(own.starts_at,own.ends_at,'[)') && tstzrange(b.starts_at,b.ends_at,'[)') LIMIT 1`,[id,sid]);
  demand(!rowCount,409,"بازه‌ای با برنامهٔ منتشرشده تداخل دارد.");
}
async function planVersion(db:DB,a:Actor,id:string,studentId:string,first:boolean) {
  const r=await db.query("UPDATE study_plans SET revision=revision+1 WHERE id=$1 RETURNING revision,title",[id]);
  await db.query(`INSERT INTO plan_versions(plan_id,student_id,revision,snapshot)
    SELECT p.id,p.student_id,p.revision,jsonb_build_object('plan',to_jsonb(p),'blocks',coalesce(
      (SELECT jsonb_agg(to_jsonb(b) ORDER BY starts_at) FROM study_blocks b WHERE b.plan_id=p.id),'[]'::jsonb))
    FROM study_plans p WHERE p.id=$1`,[id]);
  await notification(db,a,studentId,"plan",(first?"انتشار برنامهٔ جدید | ":"ویرایش برنامه | ")+r.rows[0].title);
  await audit(db,a.id,first?"plan_published":"plan_revised",studentId);
}
async function reportVersion(db:DB,a:Actor,id:string) {
  await db.query(`INSERT INTO report_versions(report_id,student_id,actor_id,snapshot)
    SELECT r.id,r.student_id,$2,jsonb_build_object('report',to_jsonb(r),'items',coalesce(
      (SELECT jsonb_agg(to_jsonb(i)) FROM report_items i WHERE i.report_id=r.id),'[]'::jsonb))
    FROM daily_reports r WHERE r.id=$1`,[id,a.id]);
}

export async function studyAction(db:DB,a:Actor,action:string,input:unknown) {
  switch(action) {
    case "plan-create": {
      coach(a);
      const v=planInput.parse(input);
      await studentScope(db,a,v.student_id);
      const {rows}=await db.query(`INSERT INTO study_plans(student_id,author_id,title,start_day,end_day) VALUES($1,$2,$3,$4,$5) RETURNING id`,
        [v.student_id,a.id,v.title,v.start_day,v.end_day]);
      return rows[0];
    }
    case "plan-copy": {
      coach(a);
      const v=planInput.extend({id:uuid}).parse(input);
      await studentScope(db,a,v.student_id);
      const source=await ownedPlan(db,v.id);
      const {rows}=await db.query(`INSERT INTO study_plans(student_id,author_id,title,start_day,end_day)
        VALUES($1,$2,$3,$4,$5) RETURNING id`,[v.student_id,a.id,v.title,v.start_day,v.end_day]);
      await db.query(`INSERT INTO study_blocks(student_id,plan_id,starts_at,ends_at,subject,topic,mode,resource,quantity,goal,notes)
        SELECT $1,$2,((b.starts_at AT TIME ZONE p.timezone)+($3::date-pl.start_day)*interval '1 day') AT TIME ZONE n.timezone,
        ((b.ends_at AT TIME ZONE p.timezone)+($3::date-pl.start_day)*interval '1 day') AT TIME ZONE n.timezone,
        b.subject,b.topic,b.mode,b.resource,b.quantity,b.goal,b.notes FROM study_blocks b JOIN study_plans pl ON pl.id=b.plan_id
        JOIN profiles p ON p.id=b.student_id JOIN profiles n ON n.id=$1 WHERE b.plan_id=$4
        AND ((b.starts_at AT TIME ZONE p.timezone)::date+($3::date-pl.start_day)) <= $5::date`,[v.student_id,rows[0].id,v.start_day,source.id,v.end_day]);
      return rows[0];
    }
    case "block-save":
    case "block-copy": {
      coach(a);
      const v=blockInput.parse(input);
      demand(Date.parse(v.ends_at)>Date.parse(v.starts_at),400,"زمان پایان باید بعد از شروع باشد.");
      const plan=await ownedPlan(db,v.plan_id);
      await lockStudent(db,plan.student_id);
      const bounded=await db.query(`SELECT 1 FROM study_plans pl JOIN profiles p ON p.id=pl.student_id WHERE pl.id=$1 AND
        ($2::timestamptz AT TIME ZONE p.timezone)::date >= pl.start_day AND
        (($3::timestamptz-interval '1 microsecond') AT TIME ZONE p.timezone)::date <= pl.end_day`,[v.plan_id,v.starts_at,v.ends_at]);
      demand(bounded.rowCount,400,"بازه را در محدودهٔ تاریخ‌های برنامه قرار دهید.");
      const id=action==="block-copy"?null:v.id ?? null;
      const overlap=await db.query(`SELECT 1 FROM study_blocks b JOIN study_plans pl ON pl.id=b.plan_id
        WHERE b.student_id=$1 AND (b.plan_id=$2 OR ($3::boolean AND pl.published))
          AND ($4::uuid IS NULL OR b.id<>$4) AND tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange($5,$6,'[)') LIMIT 1`,
        [plan.student_id,v.plan_id,plan.published,id,v.starts_at,v.ends_at]);
      demand(!overlap.rowCount,409,"این بازه با بازهٔ دیگری تداخل دارد.");
      const values=[v.plan_id,v.starts_at,v.ends_at,v.subject,v.topic,v.mode,v.resource,v.quantity,v.goal,v.notes];
      const result=id ? await db.query(`UPDATE study_blocks SET starts_at=$2,ends_at=$3,subject=$4,topic=$5,mode=$6,
        resource=$7,quantity=$8,goal=$9,notes=$10 WHERE plan_id=$1 AND id=$11 RETURNING id`,[...values,id])
        : await db.query(`INSERT INTO study_blocks(plan_id,starts_at,ends_at,subject,topic,mode,resource,quantity,goal,notes,student_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,[...values,plan.student_id]);
      demand(result.rowCount,404,missing);
      if (plan.published) await planVersion(db,a,plan.id,plan.student_id,false);
      return result.rows[0];
    }
    case "block-delete": {
      coach(a);
      const v=z.object({id:uuid,plan_id:uuid}).parse(input);
      const plan=await ownedPlan(db,v.plan_id);
      await lockStudent(db,plan.student_id);
      const result=await db.query("DELETE FROM study_blocks WHERE id=$1 AND plan_id=$2",[v.id,v.plan_id]);
      demand(result.rowCount,404,missing);
      if (plan.published) await planVersion(db,a,plan.id,plan.student_id,false);
      return {ok:true};
    }
    case "plan-publish": {
      coach(a);
      const {id}=idOnly.parse(input);
      const plan=await ownedPlan(db,id);
      await lockStudent(db,plan.student_id);
      demand((await db.query("SELECT 1 FROM study_blocks WHERE plan_id=$1 LIMIT 1",[id])).rowCount,400,"ابتدا یک بازه به برنامه اضافه کنید.");
      if (!plan.published) {
        await checkPublishing(db,id,plan.student_id);
        await db.query("UPDATE study_plans SET published=true WHERE id=$1",[id]);
        await planVersion(db,a,id,plan.student_id,true);
      }
      return {ok:true};
    }
    case "block-status": {
      student(a);
      const v=z.object({id:uuid,status:z.enum(["pending","progress","partial","done","missed"]),reason:optional}).parse(input);
      demand(v.status!=="missed" || v.reason,400,"دلیل انجام‌نشدن بازه را وارد کنید.");
      const result=await db.query("UPDATE study_blocks SET status=$2,reason=$3 WHERE id=$1 AND student_id=$4 RETURNING id",[v.id,v.status,v.reason,a.id]);
      demand(result.rowCount,404,missing);
      return {ok:true};
    }
    case "report-save": {
      student(a);
      const v=z.object({day,notes:optional,submit:z.boolean(),items:z.array(itemInput).max(30)}).parse(input);
      demand(!v.submit || v.items.length,400,"برای ارسال گزارش دست‌کم یک درس وارد کنید.");
      demand(v.items.every(item=>Date.parse(item.ends_at)>Date.parse(item.starts_at)
        && (item.status!=="missed" || item.reason)),400,"زمان مطالعه و دلیل بازه‌های انجام‌نشده را بررسی کنید.");
      await lockStudent(db,a.id);
      const previous=await db.query("SELECT id,status FROM daily_reports WHERE day=$1 AND student_id=$2 FOR UPDATE",[v.day,a.id]);
      demand(!previous.rowCount || ["draft","returned"].includes(previous.rows[0].status),409,"پس از ارسال، ویرایش فقط با بازگرداندن گزارش توسط مشاور ممکن است.");
      const {rows}=await db.query(`INSERT INTO daily_reports(day,student_id,notes,status) VALUES($1,$2,$3,'draft')
        ON CONFLICT(student_id,day) DO UPDATE SET notes=excluded.notes,updated_at=now() RETURNING id`,[v.day,a.id,v.notes]);
      const id=rows[0].id;
      await db.query("DELETE FROM report_items WHERE report_id=$1",[id]);
      for (const i of v.items) {
        await db.query(`INSERT INTO report_items(report_id,student_id,subject,topic,starts_at,ends_at,correct,incorrect,skipped,pages,focus,status,reason)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [id,a.id,i.subject,i.topic,i.starts_at,i.ends_at,i.correct,i.incorrect,i.skipped,i.pages,i.focus,i.status,i.reason]);
      }
      if (v.submit) {
        await db.query("UPDATE daily_reports SET status='submitted' WHERE id=$1",[id]);
        await reportVersion(db,a,id);
        await notification(db,a,(await consultantFor(db,a.id))?.id,"report","گزارش جدید | "+a.name);
      }
      return {id};
    }
    case "report-review": {
      coach(a);
      const v=z.object({id:uuid,status:z.enum(["approved","returned"]),feedback:short.max(1500)}).parse(input);
      const {rows}=await db.query(`UPDATE daily_reports SET status=$2,feedback=$3,updated_at=now()
        WHERE id=$1 AND status='submitted' RETURNING student_id`,[v.id,v.status,v.feedback]);
      demand(rows[0],404,missing);
      await reportVersion(db,a,v.id);
      await notification(db,a,rows[0].student_id,"report","بازخورد تازه برای گزارش مطالعه");
      return {ok:true};
    }
    case "timer-preferences": {
      student(a);
      const v=z.object({pomodoro_study:z.number().int().min(5).max(180),pomodoro_short:z.number().int().min(1).max(60),
        pomodoro_long:z.number().int().min(1).max(90),pomodoro_cycles:z.number().int().min(1).max(12)}).parse(input);
      await db.query("UPDATE profiles SET pomodoro_study=$2,pomodoro_short=$3,pomodoro_long=$4,pomodoro_cycles=$5 WHERE id=$1",
        [a.id,v.pomodoro_study,v.pomodoro_short,v.pomodoro_long,v.pomodoro_cycles]);
      return {ok:true};
    }
    case "timer-start": {
      student(a);
      const v=z.object({subject:short,topic:optional,kind:z.enum(["study","short","long"]),minutes:z.number().int().min(1).max(180)}).parse(input);
      const {rows}=await db.query(`INSERT INTO pomodoro_sessions(student_id,subject,topic,kind,duration_seconds)
        VALUES($1,$2,$3,$4,$5) RETURNING *`,[a.id,v.subject,v.topic,v.kind,v.minutes*60]);
      return rows[0];
    }
    case "timer-change": {
      student(a);
      const v=z.object({id:uuid,command:z.enum(["pause","resume","finish"])}).parse(input);
      const elapsed="least(duration_seconds,elapsed_seconds+coalesce(floor(extract(epoch FROM (now()-running_since)))::int,0))";
      const r=await db.query(`UPDATE pomodoro_sessions SET elapsed_seconds=${elapsed},
        running_since=CASE WHEN $3='resume' AND ${elapsed}<duration_seconds THEN now() END,
        ended_at=CASE WHEN $3='finish' OR ${elapsed}>=duration_seconds THEN now() END
        WHERE id=$1 AND student_id=$2 AND ended_at IS NULL RETURNING *`,[v.id,a.id,v.command]);
      demand(r.rowCount,404,missing);
      return r.rows[0];
    }
    default: demand(false,404,denied);
  }
}

export async function plans(db:DB,sid?:string) {
  return (await db.query(`SELECT p.*,p.start_day::text,p.end_day::text,u.name,
    coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.starts_at) FROM study_blocks b WHERE b.plan_id=p.id),'[]') AS blocks,
    coalesce((SELECT jsonb_agg(v ORDER BY v.revision DESC) FROM plan_versions v WHERE v.plan_id=p.id),'[]') AS versions
    FROM study_plans p JOIN profiles u ON u.id=p.student_id WHERE ($1::uuid IS NULL OR p.student_id=$1)
    ORDER BY p.start_day DESC LIMIT 150`,[sid ?? null])).rows;
}
export async function reports(db:DB,sid?:string) {
  return (await db.query(`SELECT r.*,r.day::text,p.name,
    coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.starts_at) FROM report_items i WHERE i.report_id=r.id),'[]') AS items,
    coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name) ORDER BY f.created_at) FROM files f WHERE f.kind='report' AND f.target_id=r.id),'[]') AS files,
    coalesce((SELECT jsonb_agg(v ORDER BY created_at DESC) FROM report_versions v WHERE v.report_id=r.id),'[]') AS versions,
    coalesce((SELECT round(sum(extract(epoch FROM b.ends_at-b.starts_at)/60))::int
      FROM study_blocks b JOIN study_plans pl ON pl.id=b.plan_id AND pl.published
      WHERE b.student_id=r.student_id AND (b.starts_at AT TIME ZONE p.timezone)::date=r.day),0) AS planned_minutes
    FROM daily_reports r JOIN profiles p ON p.id=r.student_id WHERE ($1::uuid IS NULL OR r.student_id=$1) ORDER BY r.day DESC LIMIT 200`,[sid ?? null])).rows;
}
