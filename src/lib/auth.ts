import argon2 from "argon2";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { type DB, actorFor, asActor, database, demand, digest, digits, limited, localAuth, notification, password, phone, short, token, tx, username, audit, Fault } from "./core";

const dummyHash = argon2.hash("unused-value-for-invalid-credentials");
const invalid = "اطلاعات ورود صحیح نیست.";
type LoginRow = { id:string; role:string; login:string; phone:string; password_hash:string; credential_version:string; active:boolean };

async function newSession(db: DB, id: string, agent: string) {
  const raw = token();
  await db.query("INSERT INTO sessions(token,user_id,expires_at,user_agent) VALUES($1,$2,now()+interval '12 hours',$3)",[digest(raw),id,agent]);
  return raw;
}
function otpHash(raw: string, value: string) {
  const key = process.env.OTP_SECRET;
  demand(key && key.length >= 32,503,"سرویس تأیید شماره تنظیم نشده است.");
  return createHmac("sha256",key).update(raw).update(value).digest("hex");
}
export function smsReady() {
  return Boolean(process.env.KAVENEGAR_API_KEY && process.env.KAVENEGAR_TEMPLATE && (process.env.OTP_SECRET?.length ?? 0)>=32);
}
async function sendChallenge(id:string, destination:string, purpose:"login"|"change",credential:string) {
  demand(smsReady(),503,"سرویس پیامک تنظیم نشده است. با مدیر سامانه تماس بگیرید.");
  await limited("sms:"+destination,3,900);
  await limited("sms-user:"+id,5,3600);
  const raw=token();
  const code=String(randomInt(100000,1000000));
  const signature=otpHash(raw,code);
  const inserted=await database().query(`INSERT INTO otp_challenges(token,user_id,phone,purpose,code_hash,expires_at,credential_version)
    SELECT $1,id,$3,$4,$5,now()+interval '5 minutes',credential_version FROM users WHERE id=$2 AND active AND credential_version=$6`,[digest(raw),id,destination,purpose,signature,credential]);
  demand(inserted.rowCount,401,invalid);
  const receptor=destination.startsWith("+98") ? "0"+destination.slice(3) : destination.replace(/^\+/,"00");
  const params=new URLSearchParams({receptor,token:code,template:process.env.KAVENEGAR_TEMPLATE!});
  const endpoint="https://api.kavenegar.com/v1/"+encodeURIComponent(process.env.KAVENEGAR_API_KEY!)+"/verify/lookup.json?"+params;
  try {
    const reply=await fetch(endpoint,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
    const result=await reply.json();
    if (!reply.ok || result.return?.status!==200 || !result.entries?.[0]?.messageid) throw new Error("SMS rejected");
  } catch {
    await database().query("DELETE FROM otp_challenges WHERE token=$1",[digest(raw)]);
    throw new Fault(503,"ارسال کد تأیید انجام نشد. کمی بعد دوباره تلاش کنید.");
  }
  return raw;
}
async function useOtp(raw:string, value:string, purpose:string, user?:string) {
  await limited("otp:"+raw,5,600);
  const expected=otpHash(raw,value);
  return tx(async db=>{
    const { rows }=await db.query(`UPDATE otp_challenges SET attempts=attempts+1
      WHERE token=$1 AND purpose=$2 AND ($3::uuid IS NULL OR user_id=$3) AND expires_at>now() AND attempts<5
      RETURNING user_id,phone,code_hash,credential_version`,[digest(raw),purpose,user ?? null]);
    const entry=rows[0];
    if (!entry || !timingSafeEqual(Buffer.from(entry.code_hash,"hex"),Buffer.from(expected,"hex"))) return null;
    await db.query("DELETE FROM otp_challenges WHERE token=$1",[digest(raw)]);
    return entry as {user_id:string;phone:string;credential_version:string};
  });
}
const otpInput=z.object({challenge:z.string().regex(/^[\w-]{43}$/),code:z.string().transform(digits).pipe(z.string().regex(/^\d{6}$/))});
const loginInput=z.object({login:z.string().min(1).max(120),password:z.string().min(1).refine(x=>Buffer.byteLength(x)<=160),role:z.enum(["student","consultant"])});
export async function auth(action:string, input:unknown, raw?:string, trustedClient?:string, agent="") {
  switch(action) {
    case "login": {
      const data=loginInput.parse(input);
      const login=(data.role==="student" ? phone : username).parse(data.login);
      if (trustedClient) await limited("login-client:"+trustedClient,55,600);
      await limited("login:"+login,8,900);
      const {rows}=await database().query<LoginRow>(`SELECT id,login,role,phone,active,password_hash,credential_version FROM users WHERE login=$1`,[login]);
      const row=rows[0];
      const verified=await argon2.verify(row?.password_hash ?? await dummyHash,data.password);
      demand(row?.active && verified && (data.role==="student") === (row.role==="student"),401,invalid);
      if (row.role==="student" && !localAuth() && smsReady()) return { challenge:await sendChallenge(row.id,row.phone,"login",row.credential_version) };
      return { session:await tx(async db=>{
        const current=await db.query("SELECT id FROM users WHERE id=$1 AND credential_version=$2 AND active FOR UPDATE",[row.id,row.credential_version]);
        demand(current.rowCount,401,invalid);
        await db.query("UPDATE users SET last_login_at=now() WHERE id=$1",[row.id]);
        await audit(db,row.id,"login");
        return newSession(db,row.id,agent);
      }) };
    }
    case "register": {
      demand(process.env.CONSULTANT_SIGNUP!=="false",403,"ثبت‌نام مشاور فعلاً بسته است.");
      const data=z.object({name:short,login:username,password}).parse(input);
      if (trustedClient) await limited("register-client:"+trustedClient,10,3600);
      await limited("register:all",60,3600);
      await limited("register:"+data.login,5,3600);
      const hash=await argon2.hash(data.password);
      return { session:await tx(async db=>{
        const taken=await db.query("SELECT 1 FROM users WHERE login=$1",[data.login]);
        demand(!taken.rowCount,409,"این نام کاربری قبلاً ثبت شده است.");
        const {rows}=await db.query("INSERT INTO users(role,login,password_hash,force_password) VALUES('consultant',$1,$2,false) RETURNING id",[data.login,hash]);
        const id=rows[0].id;
        await db.query("INSERT INTO profiles(id,name) VALUES($1,$2)",[id,data.name]);
        await db.query("INSERT INTO consultants(id) VALUES($1)",[id]);
        await audit(db,id,"consultant_registered",id);
        return newSession(db,id,agent);
      }) };
    }
    case "verify": {
      const data=otpInput.parse(input);
      const result=await useOtp(data.challenge,data.code,"login");
      demand(result,401,"کد تأیید صحیح نیست یا منقضی شده است.");
      return { session:await tx(async db=>{
        const current=await db.query("UPDATE users SET phone_verified_at=now(),last_login_at=now() WHERE id=$1 AND phone=$2 AND active AND credential_version=$3 RETURNING id",[result.user_id,result.phone,result.credential_version]);
        demand(current.rowCount,401,invalid);
        await audit(db,result.user_id,"login_sms");
        return newSession(db,result.user_id,agent);
      }) };
    }
    case "logout":
      if (raw) await database().query("DELETE FROM sessions WHERE token=$1",[digest(raw)]);
      return { clear:true };
    case "password": {
      const data=z.object({current:z.string().max(160),next:password}).parse(input);
      if (raw) await limited("password:"+raw,8,900);
      return asActor(raw,async(db,a)=>{
        const {rows}=await db.query("SELECT password_hash FROM users WHERE id=$1 FOR UPDATE",[a.id]);
        demand(await actorFor(db,raw),401,invalid);
        demand(await argon2.verify(rows[0].password_hash,data.current),400,"رمز فعلی صحیح نیست.");
        demand(data.current!==data.next,400,"رمز تازه باید با رمز فعلی متفاوت باشد.");
        await db.query("UPDATE users SET password_hash=$2,credential_version=gen_random_uuid(),force_password=false WHERE id=$1",[a.id,await argon2.hash(data.next)]);
        await db.query("DELETE FROM sessions WHERE user_id=$1",[a.id]);
        await db.query("DELETE FROM otp_challenges WHERE user_id=$1",[a.id]);
        await audit(db,a.id,"password_changed",a.id);
        return { session:await newSession(db,a.id,agent) };
      },true);
    }
    case "revoke":
      return asActor(raw,async(db,a)=>{
        await db.query("DELETE FROM sessions WHERE user_id=$1",[a.id]);
        await audit(db,a.id,"sessions_revoked",a.id);
        return { clear:true };
      },true);
    case "revoke-session": {
      const {id}=z.object({id:z.uuid()}).parse(input);
      return asActor(raw,async(db,a)=>{
        const deleted=await db.query("DELETE FROM sessions WHERE id=$1 AND user_id=$2",[id,a.id]);
        demand(deleted.rowCount,404,"نشست مورد نظر پیدا نشد.");
        await audit(db,a.id,"session_revoked",a.id);
        return {clear:id===a.session_id};
      });
    }
    case "phone-start": {
      const {next,current}=z.object({next:phone,current:z.string().max(160)}).parse(input);
      if (raw) await limited("phone-change:"+raw,8,900);
      const a=await asActor(raw,async(db,actor)=>{
        demand(actor.role==="student" && actor.phone!==next,400,"شماره جدید را وارد کنید.");
        const {rows}=await db.query("SELECT password_hash,credential_version FROM users WHERE id=$1",[actor.id]);
        demand(await argon2.verify(rows[0].password_hash,current),400,"رمز فعلی صحیح نیست.");
        return {id:actor.id,version:rows[0].credential_version};
      });
      return { challenge:await sendChallenge(a.id,next,"change",a.version) };
    }
    case "phone-verify": {
      const data=otpInput.parse(input);
      const a=await asActor(raw,async(_db,actor)=>actor);
      const result=await useOtp(data.challenge,data.code,"change",a.id);
      demand(result,401,"کد تأیید صحیح نیست یا منقضی شده است.");
      return asActor(raw,async(db,actor)=>{
        demand(actor.role==="student",403,invalid);
        const updated=await db.query("UPDATE users SET phone=$2,login=$2,phone_verified_at=now(),credential_version=gen_random_uuid() WHERE id=$1 AND credential_version=$3 AND active RETURNING id",[a.id,result.phone,result.credential_version]);
        demand(updated.rowCount,401,invalid);
        await db.query("DELETE FROM sessions WHERE user_id=$1",[a.id]);
        await db.query("DELETE FROM otp_challenges WHERE user_id=$1",[a.id]);
        await audit(db,a.id,"phone_changed",a.id);
        await notification(db,a,a.id,"account","شماره ورود حساب تغییر کرد");
        return { session:await newSession(db,a.id,agent) };
      });
    }
    default: throw new Fault(404,"مسیر یافت نشد.");
  }
}
