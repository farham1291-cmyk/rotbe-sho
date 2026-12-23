import { Brand } from "@/components/brand";
import { RegisterForm } from "@/components/login-form";

export const metadata={title:"ثبت‌نام مشاور"};
export default function Register() {
  return <main className="entry"><Brand/><RegisterForm/></main>;
}
