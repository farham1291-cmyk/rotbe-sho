import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import pg from "pg";

const {DATABASE_URL,AWS_REGION,S3_BUCKET,S3_ENDPOINT,S3_FORCE_PATH_STYLE}=process.env;
if (!DATABASE_URL || !AWS_REGION || !S3_BUCKET) throw new Error("DATABASE_URL, AWS_REGION and S3_BUCKET are required");
const db=new pg.Client({connectionString:DATABASE_URL,connectionTimeoutMillis:5000,
  options:"-c search_path=pendar,public -c statement_timeout=10000"});
const storage=new S3Client({region:AWS_REGION,endpoint:S3_ENDPOINT,forcePathStyle:S3_FORCE_PATH_STYLE==="true"});
await db.connect();
try {
  const {rows:[lock]}=await db.query("SELECT pg_try_advisory_lock(1487039424) AS acquired");
  if (lock.acquired) {
    const {rows}=await db.query("SELECT object_key FROM file_deletions ORDER BY requested_at LIMIT 100");
    let failed=0;
    for (const {object_key} of rows) {
      try {
        await storage.send(new DeleteObjectCommand({Bucket:S3_BUCKET,Key:object_key}),{
          abortSignal:AbortSignal.timeout(8000)
        });
        await db.query("DELETE FROM file_deletions WHERE object_key=$1",[object_key]);
      } catch {
        failed++;
      }
    }
    if (failed) throw new Error(`${failed} private object deletions will be retried on the next run`);
  }
} finally {
  storage.destroy();
  await db.end();
}
