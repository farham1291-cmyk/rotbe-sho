import { database, json, validOrigin } from "@/lib/core";

export async function GET() {
  try {
    const {rows}=await database().query(`SELECT row_security_active('pendar.students') AS protected
      FROM settings WHERE id`);
    if (!rows[0]?.protected || !validOrigin()) {
      return json({status:"unavailable"},503);
    }
    return json({status:"ok"});
  } catch { return json({status:"unavailable"},503); }
}
