import { smsReady } from "@/lib/auth";
import { database, json, localAuth, validOrigin } from "@/lib/core";

export async function GET() {
  try {
    const {rows}=await database().query(`SELECT row_security_active('pendar.students') AS protected
      FROM settings WHERE id`);
    if (!rows[0]?.protected || !validOrigin() ||
      (!localAuth() && (!smsReady() || !process.env.S3_BUCKET || !process.env.AWS_REGION))) {
      return json({status:"unavailable"},503);
    }
    return json({status:"ok"});
  } catch { return json({status:"unavailable"},503); }
}
