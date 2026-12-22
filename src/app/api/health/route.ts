import { database, json } from "@/lib/core";

export async function GET() {
  try {
    await database().query("SELECT id FROM settings WHERE id");
    return json({status:"ok"});
  } catch { return json({status:"unavailable"},503); }
}
