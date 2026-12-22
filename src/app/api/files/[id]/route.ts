import type { NextRequest } from "next/server";
import { asActor, fail, uuid } from "@/lib/core";
import { downloadFile } from "@/lib/files";

export async function GET(request:NextRequest,context:{params:Promise<{id:string}>}) {
  try {
    const id=uuid.parse((await context.params).id);
    const response=await asActor(request.cookies.get("pendar_session")?.value,(db,a)=>downloadFile(db,a,id,request.nextUrl.searchParams.has("inline")));
    const out=new Response(response.body,response);
    out.headers.set("Cache-Control","private, no-store");
    return out;
  } catch (error) { return fail(error); }
}
