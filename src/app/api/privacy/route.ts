import type { NextRequest } from "next/server";
import { asActor, audit, fail, json } from "@/lib/core";

export async function GET(request:NextRequest) {
  try {
    const data=await asActor(request.cookies.get("pendar_session")?.value,async(db,a)=>{
      const account=(await db.query(`SELECT u.role,u.login,u.phone_verified_at,u.created_at,p.*
        FROM users u JOIN profiles p ON p.id=u.id WHERE u.id=$1`,[a.id])).rows[0];
      const requests=(await db.query("SELECT kind,detail,done,created_at FROM privacy_requests WHERE user_id=$1 ORDER BY created_at",[a.id])).rows;
      await audit(db,a.id,"personal_export",a.id);
      if(a.role!=="student")return {account,requests};
      const {rows}=await db.query(`SELECT
        (SELECT to_jsonb(s) FROM students s WHERE s.id=$1) AS education,
        (SELECT jsonb_agg(p ORDER BY start_day) FROM study_plans p WHERE p.student_id=$1) AS plans,
        (SELECT jsonb_agg(b ORDER BY starts_at) FROM study_blocks b WHERE b.student_id=$1) AS blocks,
        (SELECT jsonb_agg(r ORDER BY day) FROM daily_reports r WHERE r.student_id=$1) AS reports,
        (SELECT jsonb_agg(i ORDER BY starts_at) FROM report_items i WHERE i.student_id=$1) AS report_items,
        (SELECT jsonb_agg(t ORDER BY started_at) FROM pomodoro_sessions t WHERE t.student_id=$1) AS timers,
        (SELECT jsonb_agg(e ORDER BY starts_at) FROM calendar_events e WHERE e.student_id=$1) AS events,
        (SELECT jsonb_agg(a ORDER BY starts_at) FROM appointments a WHERE a.student_id=$1) AS appointments,
        (SELECT jsonb_agg(m ORDER BY m.created_at) FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.student_id=$1) AS messages,
        (SELECT jsonb_agg(e ORDER BY e.due_at) FROM exams e WHERE e.student_id=$1) AS exams,
        (SELECT jsonb_agg(r) FROM exam_results r WHERE r.student_id=$1) AS results,
        (SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'kind',f.kind,'created_at',f.created_at))
          FROM files f WHERE f.student_id=$1) AS files`,[a.id]);
      return {account,requests,...rows[0]};
    });
    const response=json(data);
    response.headers.set("Content-Disposition",'attachment; filename="pendar-my-data.json"');
    return response;
  }catch(error){return fail(error);}
}
