import { type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { assertOrigin, fail, json, readJson, sessionCookie } from "@/lib/core";

export async function POST(request:NextRequest, context:{params:Promise<{action:string}>}) {
  try {
    assertOrigin(request);
    const {action}=await context.params;
    const result=await auth(action,await readJson(request),request.cookies.get("pendar_session")?.value,
      process.env.TRUST_EDGE_IP==="true" ? request.headers.get("x-pendar-client-ip")?.slice(0,100) : undefined,
      (request.headers.get("user-agent")??"").slice(0,300));
    const response=json(result.challenge ? {challenge:result.challenge} : {ok:true});
    return result.session || result.clear ? sessionCookie(response,result.session ?? null) : response;
  } catch(error) { return fail(error,"/api/auth"); }
}
