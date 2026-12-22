import pg, { type PoolClient } from "pg";
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

export type DB = PoolClient;
export type Role = "admin" | "consultant" | "student";
export type Actor = { id: string; role: Role; login: string; name: string; phone: string | null; phone_verified_at: Date | null; force_password: boolean; timezone: string };

let pool: pg.Pool | undefined;
export function database() {
  if (!process.env.DATABASE_URL) throw new Fault(503, "اتصال به پایگاه داده تنظیم نشده است.");
  if (!pool) {
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10, idleTimeoutMillis: 10000, connectionTimeoutMillis: 5000,
      options: "-c search_path=pendar,public -c statement_timeout=10000" });
    pool.on("error", (error: Error & { code?: string }) => {
      console.error("PENDAR idle database connection closed", { code:error.code ?? "unknown" });
    });
  }
  return pool;
}

export class Fault extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function demand(condition: unknown, status: number, message: string): asserts condition {
  if (!condition) throw new Fault(status, message);
}
export const missing = "این مورد در دسترس نیست.";
export const denied = "دسترسی به این بخش مجاز نیست.";
export const uuid = z.uuid();
export const short = z.string().trim().min(1).max(150);
export const optional = z.string().trim().max(2500).default("");
export const username = z.string().trim().toLowerCase().regex(/^[a-z0-9._@+-]{3,100}$/);
export const password = z.string().min(12).refine(value => Buffer.byteLength(value) <= 160);
export const digits = (value: string) => value.replace(/[۰-۹٠-٩]/g, c => String(c.charCodeAt(0) % 16));
export const phone = z.string().transform(value => digits(value).replace(/[\s()-]/g,"").replace(/^00/,"+").replace(/^09/,"+989"))
  .pipe(z.string().regex(/^\+[1-9]\d{8,14}$/));
export const day = z.iso.date();
export const instant = z.iso.datetime({offset:true});
export const number = z.number().int().min(0).max(100000);
export const token = () => randomBytes(32).toString("base64url");
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control":"no-store" } });

export function fail(error: unknown) {
  if (error instanceof Fault) return json({error:error.message},error.status);
  if (error instanceof z.ZodError) return json({error:"مقادیر فرم را بررسی کنید.",fields:error.issues.map(i=>i.path.join("."))},400);
  const code = (error as {code?:string})?.code;
  if (code === "23505") return json({error:"این مقدار یا رکورد قبلاً ثبت شده است."},409);
  if (code === "23503" || code === "23514" || code === "22007") return json({error:"مقادیر فرم با اطلاعات ثبت‌شده سازگار نیست."},400);
  console.error("PENDAR request failed", { code:code ?? "unknown", kind:(error as Error)?.name ?? "unknown" });
  return json({error:"در انجام درخواست خطایی رخ داد."},500);
}

export async function tx<T>(fn: (db: DB)=>Promise<T>) {
  const db = await database().connect();
  try {
    await db.query("BEGIN");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
}

function site() {
  return new URL(process.env.APP_ORIGIN || "http://localhost:3000");
}

// A temporary demo tunnel may rotate its hostname. Only then, with an explicit suffix,
// accept an HTTPS origin that names the same host the request was sent to.
function demoOrigin(request: Request, origin: string | null) {
  const suffix = process.env.DEMO_HOST_SUFFIX;
  if (process.env.DEMO_PASSWORD_LOGIN !== "true" || !suffix?.startsWith(".") || !origin) return false;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0].trim().toLowerCase();
  return host.endsWith(suffix) && /^[a-z0-9.-]+$/.test(host) && origin === "https://" + host;
}
export function assertOrigin(request: Request) {
  const origin = request.headers.get("origin");
  demand(origin === site().origin || demoOrigin(request, origin),403,denied);
}
export function localAuth() {
  const url = site();
  if (process.env.DEMO_PASSWORD_LOGIN === "true") return true;
  return process.env.LOCAL_PASSWORD_ONLY === "true" && url.protocol === "http:" &&
    ["localhost","127.0.0.1","[::1]"].includes(url.hostname);
}
export function sessionCookie(response: NextResponse, raw: string | null) {
  response.cookies.set("pendar_session",raw ?? "",{
    httpOnly:true, sameSite:"lax", secure:site().protocol === "https:" || (process.env.DEMO_PASSWORD_LOGIN === "true" && !!process.env.DEMO_HOST_SUFFIX), path:"/", maxAge:raw ? 43200 : 0
  });
  return response;
}
export async function actorFor(db: DB, raw?: string): Promise<Actor | null> {
  if (!raw || !/^[\w-]{43}$/.test(raw)) return null;
  const { rows } = await db.query<Actor>(`SELECT u.id,u.role,u.login,p.name,u.phone,u.phone_verified_at,u.force_password,p.timezone
    FROM sessions s JOIN users u ON u.id=s.user_id JOIN profiles p ON p.id=u.id
    WHERE token=$1 AND s.expires_at>now() AND u.active`,[digest(raw)]);
  return rows[0] ?? null;
}
export async function asActor<T>(raw: string | undefined, fn: (db: DB, a: Actor)=>Promise<T>, allowInitial = false) {
  return tx(async db => {
    const actor = await actorFor(db,raw);
    demand(actor,401,"ابتدا وارد حساب شوید.");
    demand(allowInitial || !actor.force_password,403,"ابتدا رمز اولیه را تغییر دهید.");
    await db.query("SELECT set_config('pendar.uid',$1,true),set_config('pendar.role',$2,true)",[actor.id,actor.role]);
    return fn(db,actor);
  });
}
export async function limited(key: string, count: number, seconds: number) {
  const { rows } = await database().query<{ attempts: number }>(`INSERT INTO rate_limits(key,valid_until,attempts) VALUES($1,now()+make_interval(secs=>$2),1)
    ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN rate_limits.valid_until <= now() THEN 1 ELSE least(rate_limits.attempts+1,$3+1) END,
    valid_until=CASE WHEN rate_limits.valid_until <= now() THEN excluded.valid_until ELSE rate_limits.valid_until END RETURNING attempts`,[digest(key),seconds,count]);
  demand(rows[0].attempts<=count,429,"درخواست‌های زیادی ثبت شده است. کمی بعد دوباره تلاش کنید.");
}
export async function audit(db: DB, actor: string | null, operation: string, subject?: string) {
  await db.query("INSERT INTO audit_logs(actor_id,operation,subject_id) VALUES($1,$2,$3)",[actor,operation,subject ?? null]);
}
export async function studentScope(db: DB, a: Actor, id: string) {
  demand(a.role !== "admin",403,denied);
  const r = await db.query("SELECT id FROM students WHERE id=$1",[id]);
  demand(r.rowCount,404,missing);
}
export async function consultantFor(db: DB, sid: string) {
  const { rows } = await db.query(`SELECT a.consultant_id AS id,p.name,p.title,p.bio,p.experience,p.contact,p.hours,u.active,
    (SELECT f.id FROM files f WHERE f.owner_id=p.id AND f.kind='consultant-avatar' ORDER BY f.created_at DESC LIMIT 1) AS avatar
    FROM consultant_students a JOIN profiles p ON p.id=a.consultant_id JOIN users u ON u.id=p.id WHERE a.student_id=$1 AND a.ended_at IS NULL`,[sid]);
  return rows[0] ?? null;
}
export async function notification(db: DB, a: Actor, recipient: string | undefined, kind: string, title: string, at?: string, key?: string) {
  if (!recipient) return;
  const conflict = key ? "ON CONFLICT (recipient_id,dedupe) DO NOTHING" : "";
  await db.query(`INSERT INTO notifications(recipient_id,sender_id,kind,title,visible_at,dedupe)
    VALUES($1,$2,$3,$4,coalesce($5::timestamptz,now()),$6) ${conflict}`,[recipient,a.id,kind,title,at ?? null,key ?? null]);
}
export async function reminder(db: DB, a: Actor, studentId: string, kind: string, title: string, when: string, id: string) {
  await db.query("DELETE FROM notifications WHERE sender_id=$1 AND recipient_id=$2 AND dedupe=$3 AND visible_at>now()",[a.id,studentId,id]);
  await notification(db,a,studentId,kind,title,new Date(Date.parse(when)-86400000).toISOString(),id);
}
export function staff(a: Actor) { demand(a.role !== "student",403,denied); }
export function coach(a: Actor) { demand(a.role === "consultant",403,denied); }
export function admin(a: Actor) { demand(a.role === "admin",403,denied); }
export function student(a: Actor) { demand(a.role === "student",403,denied); }
export async function readJson(request: Request) {
  demand(request.headers.get("content-type")?.startsWith("application/json"),415,"قالب درخواست نامعتبر است.");
  try {
    const reader = request.body?.getReader();
    demand(reader,400,"درخواست خالی است.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 128000) {
        await reader.cancel();
        throw new Fault(413,"حجم درخواست بیش از حد مجاز است.");
      }
      chunks.push(part.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof Fault) throw error;
    throw new Fault(400,"درخواست نامعتبر است.");
  }
}
