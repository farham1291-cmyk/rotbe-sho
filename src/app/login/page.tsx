import Link from "next/link";
import { ArrowLeft, GraduationCap, UsersRound } from "lucide-react";
import { Brand } from "@/components/brand";

export default function Login() {
  return <main className="entry"><Brand/><section className="entry-card"><h1>ورود به رتبه شو</h1><p>مسیر ورود به حساب خود را انتخاب کنید.</p>
    <Link href="/login/student" className="entry-choice"><GraduationCap size={24}/><span><strong>ورود دانش‌آموز</strong><small>شماره همراه و رمز اختصاصی</small></span><ArrowLeft size={17}/></Link>
    <Link href="/login/consultant" className="entry-choice"><UsersRound size={23}/><span><strong>ورود مشاور و مدیر</strong><small>نام کاربری و رمز عبور</small></span><ArrowLeft size={17}/></Link>
    <Link className="small-link" href="/register">مشاور هستید و حساب ندارید؟ ثبت‌نام کنید</Link>
    <Link className="small-link" href="/legal/support">راهنمای ورود و بازیابی حساب</Link>
  </section></main>;
}
