import { z } from "zod";
import { audit, coach, consultantFor, demand, denied, instant, missing, notification, optional, reminder, short, student, studentScope, uuid, type Actor, type DB } from "./core";
const eventInput=z.object({id:uuid.optional(),student_id:uuid,title:short,starts_at:instant,ends_at:instant,description:optional});
const examInput=z.object({student_id:uuid,title:short,subject:short,topic:optional,description:optional,published_at:instant,due_at:instant,accepts_answer:z.boolean()});

export async function communicationAction(db:DB,a:Actor,action:string,input:unknown) {
  switch(action) {
    case "event-save": {
      const v=eventInput.extend({kind:z.enum(["class","deadline","reminder","personal"]),repeats:z.number().int().min(0).max(24)}).parse(input);
      await studentScope(db,a,v.student_id);
      const values=[v.student_id,v.title,v.kind,v.starts_at,v.ends_at,v.description,v.repeats,a.timezone,a.id];
      const result=v.id ? await db.query(`UPDATE calendar_events SET title=$2,kind=$3,starts_at=$4,ends_at=$5,
        description=$6,repeats=$7,timezone=$8 WHERE id=$10 AND student_id=$1 AND created_by=$9 RETURNING id`,[...values,v.id])
        : await db.query(`INSERT INTO calendar_events(student_id,title,kind,starts_at,ends_at,description,repeats,timezone,created_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,values);
      demand(result.rowCount,404,missing);
      if (v.kind==="reminder") await reminder(db,a,v.student_id,"calendar",v.title,v.starts_at,"event:"+result.rows[0].id);
      return result.rows[0];
    }
    case "event-delete": {
      const {id}=z.object({id:uuid}).parse(input);
      const r=await db.query("DELETE FROM calendar_events WHERE id=$1 AND created_by=$2 RETURNING student_id",[id,a.id]);
      demand(r.rowCount,404,missing);
      await db.query("DELETE FROM notifications WHERE sender_id=$1 AND recipient_id=$2 AND dedupe=$3 AND visible_at>now()",
        [a.id,r.rows[0].student_id,"event:"+id]);
      return {ok:true};
    }
    case "appointment-save": {
      coach(a);
      const v=eventInput.extend({status:z.enum(["scheduled","completed","cancelled"]),
        private_note:z.string().trim().max(6000).optional()}).parse(input);
      await studentScope(db,a,v.student_id);
      const values=[v.student_id,v.title,v.starts_at,v.ends_at,v.description,v.status];
      const r=v.id ? await db.query(`UPDATE appointments SET title=$2,starts_at=$3,ends_at=$4,description=$5,status=$6
        WHERE id=$7 AND student_id=$1 RETURNING id`,[...values,v.id])
        : await db.query(`INSERT INTO appointments(student_id,title,starts_at,ends_at,description,status) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,values);
      demand(r.rowCount,404,missing);
      if(v.private_note!==undefined) {
        await db.query("DELETE FROM private_notes WHERE appointment_id=$1 AND author_id=$2",[r.rows[0].id,a.id]);
        if(v.private_note) await db.query("INSERT INTO private_notes(student_id,author_id,text,appointment_id) VALUES($1,$2,$3,$4)",
          [v.student_id,a.id,v.private_note,r.rows[0].id]);
      }
      await notification(db,a,v.student_id,"appointments",(v.id?"تغییر جلسه | ":"جلسهٔ مشاوره | ")+v.title);
      const key="appointment:"+r.rows[0].id;
      if (v.status==="scheduled") await reminder(db,a,v.student_id,"appointments","یادآوری جلسه | "+v.title,v.starts_at,key);
      else await db.query("DELETE FROM notifications WHERE sender_id=$1 AND recipient_id=$2 AND dedupe=$3 AND visible_at>now()",[a.id,v.student_id,key]);
      return r.rows[0];
    }
    case "exam-save": {
      coach(a);
      const v=examInput.extend({id:uuid.optional()}).parse(input);
      await studentScope(db,a,v.student_id);
      const values=[v.student_id,v.title,v.subject,v.topic,v.description,v.published_at,v.due_at,v.accepts_answer];
      const r=v.id ? await db.query(`UPDATE exams SET title=$2,subject=$3,topic=$4,description=$5,published_at=$6,due_at=$7,
        accepts_answer=$8 WHERE id=$9 AND student_id=$1 RETURNING id`,[...values,v.id])
        : await db.query(`INSERT INTO exams(student_id,title,subject,topic,description,published_at,due_at,accepts_answer) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,values);
      demand(r.rowCount,404,missing);
      await notification(db,a,v.student_id,"exams",(v.id?"تغییر آزمون | ":"آزمون جدید | ")+v.title,v.published_at);
      const remindAt=new Date(Math.max(Date.parse(v.published_at),Date.parse(v.due_at)-86400000)).toISOString();
      await db.query("DELETE FROM notifications WHERE sender_id=$1 AND recipient_id=$2 AND dedupe=$3 AND visible_at>now()",
        [a.id,v.student_id,"exam:"+r.rows[0].id]);
      await notification(db,a,v.student_id,"exams","مهلت آزمون | "+v.title,remindAt,"exam:"+r.rows[0].id);
      return r.rows[0];
    }
    case "exam-grade": {
      coach(a);
      const v=z.object({id:uuid,score:z.number().min(0).max(100),feedback:optional}).parse(input);
      const { rows }=await db.query("SELECT student_id FROM exams WHERE id=$1",[v.id]);
      demand(rows[0],404,missing);
      await db.query(`INSERT INTO exam_results(exam_id,student_id,score,feedback) VALUES($1,$2,$3,$4)
        ON CONFLICT(exam_id) DO UPDATE SET score=excluded.score,feedback=excluded.feedback`,[v.id,rows[0].student_id,v.score,v.feedback]);
      await notification(db,a,rows[0].student_id,"exams","نتیجهٔ آزمون ثبت شد");
      return {ok:true};
    }
    case "message-send": {
      const {students,text}=z.object({students:z.array(uuid).min(1).max(50),text:z.string().trim().min(1).max(5000)}).parse(input);
      demand(a.role!=="admin",403,denied);
      if (a.role==="student") demand(students.length===1 && students[0]===a.id,403,denied);
      const ids=[];
      for(const sid of [...new Set(students)].sort()) {
        await studentScope(db,a,sid);
        const consultant=await consultantFor(db,sid);
        demand(consultant?.active && (a.role==="student" || consultant.id===a.id),403,"مشاور فعالی برای گفتگو وجود ندارد.");
        await db.query("INSERT INTO conversations(student_id,consultant_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[sid,consultant.id]);
        const conv=(await db.query("SELECT id FROM conversations WHERE student_id=$1 AND consultant_id=$2 AND pendar.conversation_open(id)",[sid,consultant.id])).rows[0];
        demand(conv,403,"این گفتگو در حال حاضر امکان ارسال پیام ندارد.");
        const {rows}=await db.query("INSERT INTO messages(conversation_id,sender_id,text) VALUES($1,$2,$3) RETURNING id",[conv.id,a.id,text]);
        ids.push(rows[0].id);
        await notification(db,a,a.role==="student"?consultant.id:sid,"messages","پیام جدید | "+a.name);
      }
      return {id:ids[0],ids};
    }
    case "message-read": {
      const {id,through}=z.object({id:uuid,through:uuid}).parse(input);
      await db.query(`UPDATE messages AS m SET read_at=now() FROM messages AS last_seen
        WHERE m.conversation_id=$1 AND m.sender_id<>$2 AND m.read_at IS NULL
          AND last_seen.id=$3 AND last_seen.conversation_id=m.conversation_id
          AND (m.created_at,m.id)<=(last_seen.created_at,last_seen.id)`,[id,a.id,through]);
      return {ok:true};
    }
    case "notifications-read": {
      const v=z.object({id:uuid.optional()}).parse(input);
      await db.query("UPDATE notifications SET read_at=now() WHERE recipient_id=$1 AND visible_at<=now() AND read_at IS NULL AND ($2::uuid IS NULL OR id=$2)",[a.id,v.id??null]);
      return {ok:true};
    }
    case "note-add": {
      coach(a);
      const v=z.object({student_id:uuid,text:z.string().trim().min(1).max(6000)}).parse(input);
      await studentScope(db,a,v.student_id);
      await db.query("INSERT INTO private_notes(student_id,author_id,text) VALUES($1,$2,$3)",[v.student_id,a.id,v.text]);
      await audit(db,a.id,"private_note_created",v.student_id);
      return {ok:true};
    }
    default: demand(false,404,denied);
  }
}

export async function notifications(db:DB,a:Actor) {
  return (await db.query("SELECT id,kind,title,visible_at,read_at FROM notifications WHERE recipient_id=$1 AND visible_at<=now() ORDER BY visible_at DESC LIMIT 100",[a.id])).rows;
}

const messagePageSize=50;
const messageFiles=`coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name) ORDER BY f.created_at)
  FROM files f WHERE f.kind='message' AND f.target_id=m.id),'[]') AS files`;

export async function messages(db:DB,a:Actor,sid?:string) {
  const {rows}=await db.query(`SELECT c.id,c.student_id,c.consultant_id,p.name,pendar.conversation_open(c.id) AS active,
    (SELECT count(*)::int FROM messages m WHERE m.conversation_id=c.id AND m.sender_id<>$1 AND m.read_at IS NULL) AS unread,
    coalesce((SELECT jsonb_agg(t ORDER BY t.created_at,t.id) FROM (
      SELECT m.id,m.sender_id,m.text,m.created_at,m.read_at,${messageFiles}
      FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC,m.id DESC LIMIT $3
    ) t),'[]') AS items
    FROM conversations c JOIN profiles p ON p.id=CASE WHEN $1=c.student_id THEN c.consultant_id ELSE c.student_id END
    WHERE ($2::uuid IS NULL OR c.student_id=$2) ORDER BY active DESC,p.name LIMIT 100`,[a.id,sid??null,messagePageSize+1]);
  return rows.map(({items,...row})=>({...row,items:items.slice(-messagePageSize),more:items.length>messagePageSize}));
}

export async function messageHistory(db:DB,id:string,before:string) {
  const {rows}=await db.query(`SELECT m.id,m.sender_id,m.text,m.created_at,m.read_at,${messageFiles}
    FROM messages m JOIN messages anchor ON anchor.id=$2 AND anchor.conversation_id=m.conversation_id
    WHERE m.conversation_id=$1 AND (m.created_at,m.id)<(anchor.created_at,anchor.id)
    ORDER BY m.created_at DESC,m.id DESC LIMIT $3`,[id,before,messagePageSize+1]);
  return {items:rows.slice(0,messagePageSize).reverse(),more:rows.length>messagePageSize};
}
export async function exams(db:DB,sid?:string) {
  return (await db.query(`SELECT e.*,p.name,r.score,r.feedback,r.submitted_at,
    coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'kind',f.kind)) FROM files f
      WHERE f.target_id=e.id AND f.kind IN ('exam','answer')),'[]') AS files
    FROM exams e JOIN profiles p ON p.id=e.student_id LEFT JOIN exam_results r ON r.exam_id=e.id
    WHERE ($1::uuid IS NULL OR e.student_id=$1) ORDER BY e.due_at DESC LIMIT 180`,[sid??null])).rows;
}
export async function calendar(db:DB,start:string,end:string,sid?:string) {
  const values=[start,end,sid??null];
  return (await db.query(`WITH all_events AS (
    SELECT e.id,e.student_id,e.title,e.kind,
      ((e.starts_at AT TIME ZONE e.timezone)+g.i*interval '7 days') AT TIME ZONE e.timezone AS starts_at,
      ((e.ends_at AT TIME ZONE e.timezone)+g.i*interval '7 days') AT TIME ZONE e.timezone AS ends_at,
      e.description,e.repeats,e.created_by,e.starts_at AS original_start,e.ends_at AS original_end
      FROM calendar_events e CROSS JOIN LATERAL generate_series(0,e.repeats) g(i)
    UNION ALL SELECT b.id,b.student_id,b.subject,'study',b.starts_at,b.ends_at,b.topic,0,NULL,b.starts_at,b.ends_at
      FROM study_blocks b JOIN study_plans pl ON pl.id=b.plan_id AND pl.published
    UNION ALL SELECT a.id,a.student_id,a.title,'appointment',a.starts_at,a.ends_at,a.description,0,NULL,a.starts_at,a.ends_at
      FROM appointments a WHERE a.status<>'cancelled'
    UNION ALL SELECT e.id,e.student_id,e.title,'exam',e.due_at,e.due_at,e.subject,0,NULL,e.due_at,e.due_at FROM exams e
    UNION ALL SELECT f.id,f.student_id,f.title,'deadline',f.due_at,f.due_at,f.subject,0,NULL,f.due_at,f.due_at
      FROM files f WHERE f.kind='resource' AND f.due_at IS NOT NULL
  )
  SELECT e.*,p.name FROM all_events e JOIN profiles p ON p.id=e.student_id WHERE e.starts_at<$2 AND e.ends_at>=$1
  AND ($3::uuid IS NULL OR e.student_id=$3) ORDER BY e.starts_at LIMIT 1000`,values)).rows;
}
