import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

const {DATABASE_URL,KAVENEGAR_API_KEY,KAVENEGAR_SENDER,APP_ORIGIN}=process.env;
if (!DATABASE_URL || !KAVENEGAR_API_KEY || !KAVENEGAR_SENDER || !APP_ORIGIN) {
  throw new Error("SMS dispatcher requires DATABASE_URL, APP_ORIGIN, KAVENEGAR_API_KEY and KAVENEGAR_SENDER");
}
const endpoint="https://api.kavenegar.com/v1/"+encodeURIComponent(KAVENEGAR_API_KEY)+"/sms/send.json";
const message="پندار | اعلان تازه‌ای دارید. برای مشاهده وارد پنل شوید. "+new URL(APP_ORIGIN).origin;
const db=new pg.Pool({connectionString:DATABASE_URL,max:1,connectionTimeoutMillis:5000,
  options:"-c search_path=pendar,public -c statement_timeout=10000"});
const shutdown=new AbortController();
process.once("SIGTERM",()=>shutdown.abort());
process.once("SIGINT",()=>shutdown.abort());

async function deliver(phone) {
  const receptor=phone.startsWith("+98")?"0"+phone.slice(3):phone.replace(/^\+/,"00");
  const body=new URLSearchParams({receptor,sender:KAVENEGAR_SENDER,message});
  try {
    const reply=await fetch(endpoint,{method:"POST",body,redirect:"error",signal:AbortSignal.timeout(8000)});
    const data=await reply.json();
    if(reply.ok && data.return?.status===200 && data.entries?.[0]?.messageid) return ["sent",""];
    return ["failed","provider_rejected"];
  } catch {
    return ["failed","delivery_unknown"];
  }
}

async function dispatch() {
  // Abandoned or ambiguous sends are never retried automatically.
  await db.query(`UPDATE sms_outbox SET status='failed',error='delivery_unknown'
    WHERE status='sending' AND claimed_at<now()-interval '10 minutes'`);
  const {rows}=await db.query(`WITH next AS (
    SELECT id FROM sms_outbox WHERE status='pending' AND send_after<=now()
    ORDER BY send_after,id LIMIT 1 FOR UPDATE SKIP LOCKED
  ) UPDATE sms_outbox o SET status='sending',claimed_at=now(),attempts=attempts+1
    FROM next WHERE o.id=next.id RETURNING o.id,o.kind,o.user_id,o.send_after`);
  const job=rows[0];
  if(!job) return false;
  const {rows:recipients}=await db.query(`SELECT u.phone FROM users u JOIN profiles p ON p.id=u.id
    JOIN sms_outbox o ON o.id=$3 AND o.user_id=u.id CROSS JOIN settings s
    WHERE u.id=$1 AND u.active AND u.role='student' AND u.phone IS NOT NULL
      AND u.phone_verified_at IS NOT NULL AND p.notify_sms AND s.id AND s.sms_enabled
      AND $2=ANY(s.sms_kinds) AND o.send_after>now()-interval '24 hours'`,[job.user_id,job.kind,job.id]);
  const [status,error]=recipients[0]?await deliver(recipients[0].phone):["skipped","recipient_or_setting_inactive"];
  await db.query(`UPDATE sms_outbox SET status=$2,error=$3,sent_at=CASE WHEN $2='sent' THEN now() END
    WHERE id=$1 AND status='sending'`,[job.id,status,error]);
  return true;
}

try {
  while(!shutdown.signal.aborted) {
    let active=false;
    try { active=await dispatch(); }
    catch(error) { console.error("PENDAR SMS dispatcher error",{code:error.code??"unknown"}); }
    await delay(active?500:10000,undefined,{signal:shutdown.signal}).catch(error=>{
      if(error.name!=="AbortError") throw error;
    });
  }
} finally {
  await db.end();
}
