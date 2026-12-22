import { notFound } from "next/navigation";
import { Brand } from "@/components/brand";
import { LoginForm } from "@/components/login-form";

export default async function LoginRole({params}:{params:Promise<{role:string}>}) {
  const {role}=await params;
  if (role!=="student" && role!=="consultant") notFound();
  return <main className="entry"><Brand/><LoginForm role={role}/></main>;
}
