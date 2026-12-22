import pg from 'pg';
import argon2 from 'argon2';

const { ADMIN_LOGIN, ADMIN_PASSWORD, ADMIN_NAME, MIGRATION_DATABASE_URL } = process.env;
if (!MIGRATION_DATABASE_URL || !ADMIN_NAME?.trim() || !/^[a-zA-Z0-9._@+-]{3,100}$/.test(ADMIN_LOGIN ?? '') || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 14 || Buffer.byteLength(ADMIN_PASSWORD) > 160) {
  throw new Error('Set MIGRATION_DATABASE_URL, ADMIN_NAME, ADMIN_LOGIN and a temporary ADMIN_PASSWORD of at least 14 characters');
}
const hash = await argon2.hash(ADMIN_PASSWORD);
const db = new pg.Client({ connectionString: MIGRATION_DATABASE_URL });
await db.connect();
try {
  await db.query('BEGIN');
  const { rows } = await db.query("INSERT INTO pendar.users(role,login,password_hash) VALUES('admin',$1,$2) RETURNING id",[ADMIN_LOGIN.toLowerCase(),hash]);
  await db.query('INSERT INTO pendar.profiles(id,name) VALUES($1,$2)',[rows[0].id,ADMIN_NAME.trim()]);
  await db.query('COMMIT');
  console.log('Admin account created. Change the initial password on first login.');
} finally {
  await db.end();
}
