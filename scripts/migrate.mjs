import { readFile, readdir } from 'node:fs/promises';
import pg from 'pg';

if (!process.env.MIGRATION_DATABASE_URL) throw new Error('MIGRATION_DATABASE_URL is required');
const db = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await db.connect();
try {
  await db.query("SELECT pg_advisory_lock(1487039422)");
  await db.query("CREATE TABLE IF NOT EXISTS public.pendar_migrations (file text PRIMARY KEY, applied_at timestamptz DEFAULT now())");
  for (const file of (await readdir(new URL('../db/', import.meta.url))).sort()) {
    if (!file.endsWith('.sql')) continue;
    if ((await db.query('SELECT 1 FROM public.pendar_migrations WHERE file=$1',[file])).rowCount) continue;
    await db.query('BEGIN');
    try {
      await db.query(await readFile(new URL('../db/'+file,import.meta.url), 'utf8'));
      await db.query('INSERT INTO public.pendar_migrations(file) VALUES($1)',[file]);
      await db.query('COMMIT');
      console.log('Applied', file);
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  }
  await db.query(`GRANT USAGE ON SCHEMA pendar TO pendar_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pendar TO pendar_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pendar TO pendar_app`);
} finally {
  await db.end();
}
