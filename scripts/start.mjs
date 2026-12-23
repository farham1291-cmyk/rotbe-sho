// Hosted start: prepare the database, then start the Next.js server.
// The owner connection (OWNER_DATABASE_URL, or DATABASE_URL on first boot) applies
// migrations and maintains the restricted pendar_app role that the app itself uses.
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
import argon2 from "argon2";

const env = process.env;
if (!env.APP_ORIGIN && env.RENDER_EXTERNAL_URL) env.APP_ORIGIN = new URL(env.RENDER_EXTERNAL_URL).origin;
const owner = env.OWNER_DATABASE_URL || env.DATABASE_URL;
if (!owner) throw new Error("Set OWNER_DATABASE_URL (database owner connection string).");
if (!env.APP_DB_PASSWORD || env.APP_DB_PASSWORD.length < 24) throw new Error("Set APP_DB_PASSWORD (at least 24 characters).");

const db = new pg.Client({ connectionString: owner });
await db.connect();
try {
  await db.query("SELECT pg_advisory_lock(1487039422)");
  const exists = await db.query("SELECT 1 FROM pg_roles WHERE rolname='pendar_app'");
  const secret = env.APP_DB_PASSWORD.replace(/'/g, "''");
  // A non-superuser owner may only change the password of an existing role.
  await db.query(exists.rowCount ? `ALTER ROLE pendar_app LOGIN PASSWORD '${secret}'`
    : `CREATE ROLE pendar_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${secret}'`);
  const name = (await db.query("SELECT current_database() AS name")).rows[0].name;
  await db.query(`GRANT CONNECT ON DATABASE "${name.replace(/"/g, '""')}" TO pendar_app`);

  await db.query("CREATE TABLE IF NOT EXISTS public.pendar_migrations (file text PRIMARY KEY, applied_at timestamptz DEFAULT now())");
  for (const file of (await readdir(new URL("../db/", import.meta.url))).sort()) {
    if (!file.endsWith(".sql")) continue;
    if ((await db.query("SELECT 1 FROM public.pendar_migrations WHERE file=$1", [file])).rowCount) continue;
    await db.query("BEGIN");
    try {
      await db.query(await readFile(new URL("../db/" + file, import.meta.url), "utf8"));
      await db.query("INSERT INTO public.pendar_migrations(file) VALUES($1)", [file]);
      await db.query("COMMIT");
      console.log("Applied", file);
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
  }
  await db.query(`GRANT USAGE ON SCHEMA pendar TO pendar_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pendar TO pendar_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pendar TO pendar_app`);

  const { ADMIN_LOGIN, ADMIN_PASSWORD, ADMIN_NAME } = env;
  const admins = await db.query("SELECT 1 FROM pendar.users WHERE role='admin'");
  if (!admins.rowCount && ADMIN_LOGIN && ADMIN_PASSWORD) {
    if (!/^[a-zA-Z0-9._@+-]{3,100}$/.test(ADMIN_LOGIN) || ADMIN_PASSWORD.length < 14) throw new Error("ADMIN_LOGIN or ADMIN_PASSWORD is invalid.");
    await db.query("BEGIN");
    const { rows } = await db.query("INSERT INTO pendar.users(role,login,password_hash) VALUES('admin',$1,$2) RETURNING id",
      [ADMIN_LOGIN.toLowerCase(), await argon2.hash(ADMIN_PASSWORD)]);
    await db.query("INSERT INTO pendar.profiles(id,name) VALUES($1,$2)", [rows[0].id, ADMIN_NAME?.trim() || "مدیر رتبه شو"]);
    await db.query("COMMIT");
    console.log("Admin account created; change its password after the first login.");
  }
} finally {
  await db.end();
}

const app = new URL(owner);
app.username = "pendar_app";
app.password = env.APP_DB_PASSWORD;
env.DATABASE_URL = app.toString();
delete env.OWNER_DATABASE_URL;
delete env.ADMIN_PASSWORD;
await import(new URL("../server.js", import.meta.url).href);
