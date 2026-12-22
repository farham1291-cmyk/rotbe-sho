import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { actorFor, tx } from "@/lib/core";

export default async function Panel() {
  const raw=(await cookies()).get("pendar_session")?.value;
  if (!raw) redirect("/login");
  const actor=await tx(db=>actorFor(db,raw));
  redirect(actor?"/panel/"+actor.role+"/home":"/login");
}
