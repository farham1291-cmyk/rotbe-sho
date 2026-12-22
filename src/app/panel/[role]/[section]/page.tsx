import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { actorFor, tx } from "@/lib/core";
import { Brand } from "@/components/brand";
import { LoginForm } from "@/components/login-form";
import { Workspace } from "@/components/workspace";

export default async function PanelSection({params,searchParams}:{params:Promise<{role:string;section:string}>;searchParams:Promise<{student?:string}>}) {
  const {role,section}=await params;
  const raw=(await cookies()).get("pendar_session")?.value;
  if (!raw) redirect("/login");
  const actor=await tx(db=>actorFor(db,raw));
  if (!actor) redirect("/login");
  if (role!==actor.role) redirect("/panel/"+actor.role+"/home");
  if (actor.force_password) return <main className="entry"><Brand/><LoginForm role={role} initial/></main>;
  const {student}=await searchParams;
  return <Workspace key={section+student} actor={actor} section={section} initialStudent={student}/>;
}
