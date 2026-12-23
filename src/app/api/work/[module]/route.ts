import type { NextRequest } from "next/server";
import { accountAction } from "@/lib/accounts";
import { communicationAction } from "@/lib/communication";
import { asActor, assertOrigin, fail, json, readJson } from "@/lib/core";
import { studyAction } from "@/lib/study";
import { privateRecords, workspace } from "@/lib/workspace";

type Context={params:Promise<{module:string}>};
export async function GET(request:NextRequest,context:Context) {
  try {
    const {module}=await context.params;
    return json(await asActor(request.cookies.get("pendar_session")?.value,(db,a)=>workspace(db,a,module,request.nextUrl.searchParams)));
  } catch(error) { return fail(error,"/api/work GET"); }
}
export async function POST(request:NextRequest,context:Context) {
  try {
    assertOrigin(request);
    const {module:action}=await context.params;
    const value=await readJson(request);
    const handler=/^(plan|block|report|timer)-/.test(action)?studyAction
      : /^(event|appointment|exam|message|notifications|note)-/.test(action)?communicationAction:accountAction;
    return json(await asActor(request.cookies.get("pendar_session")?.value,(db,a)=>
      action==="private-view"?privateRecords(db,a,value):handler(db,a,action,value)));
  } catch(error) { return fail(error,"/api/work POST"); }
}
