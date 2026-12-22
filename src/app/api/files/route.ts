import type { NextRequest } from "next/server";
import { assertOrigin, fail, json } from "@/lib/core";
import { saveFile } from "@/lib/files";

export async function POST(request:NextRequest) {
  try {
    assertOrigin(request);
    return json(await saveFile(request,request.cookies.get("pendar_session")?.value),201);
  } catch (error) { return fail(error); }
}
