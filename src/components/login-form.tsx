"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export async function call(path:string,body:unknown) {
  const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await r.json();
  if (!r.ok) throw new Error(data.error??"درخواست انجام نشد.");
  return data;
}
export function LoginForm({role,initial=false}:{role:string;initial?:boolean}) {
  const [challenge,setChallenge]=useState("");
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setError("");
    try {
      const result=await call("/api/auth/"+(initial?"password":challenge?"verify":"login"),{...data,role,challenge});
      if(result.challenge) setChallenge(result.challenge);
      else window.location.assign("/panel");
    } catch (error) { setError((error as Error).message); }
    finally { setPending(false); }
  }
  return <section className="entry-card"><h1>{initial?"تغییر رمز اولیه":role==="student"?"ورود دانش‌آموز":"ورود مشاور و مدیر"}</h1>
    <p>{initial?"برای ورود به پنل، رمز اختصاصی تازه تعیین کنید.":challenge?"کد شش‌رقمی فرستاده‌شده به شماره همراه را وارد کنید.":role==="student"?"شماره همراه و رمزی را که مشاورتان برای شما ثبت کرده وارد کنید.":"اطلاعات حساب خود را وارد کنید."}</p>
    <form method="post" onSubmit={submit} className="stack" key={challenge}>
      {initial?<><label>رمز اولیه<input name="current" type="password" dir="ltr" autoComplete="current-password" required/></label>
        <label>رمز جدید <small>حداقل ۱۲ کاراکتر</small><input name="next" type="password" dir="ltr" autoComplete="new-password" minLength={12} required/></label></>
        :challenge?<label>کد تأیید<input name="code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus/></label>
        :<><label>{role==="student"?"شماره همراه":"نام کاربری"}<input name="login" autoComplete="username" inputMode={role==="student"?"tel":"text"} dir="ltr" required/></label>
        <label>رمز عبور<input name="password" type="password" dir="ltr" autoComplete="current-password" required/></label></>}
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="button button-primary" disabled={pending}>{pending?"در حال بررسی…":initial?"ذخیرهٔ رمز":challenge?"تأیید کد":"ورود به پنل"}<ArrowLeft size={17}/></button>
    </form>
    {role==="consultant"&&!initial&&!challenge&&<Link className="small-link" href="/register">حساب ندارید؟ ثبت‌نام مشاور</Link>}
    {challenge?<button className="link-button" onClick={()=>{setChallenge("");setError("");}}>بازگشت به فرم ورود</button>:!initial&&<Link className="small-link" href="/login">تغییر مسیر ورود</Link>}
  </section>;
}

export function RegisterForm() {
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=Object.fromEntries(new FormData(event.currentTarget)) as Record<string,string>;
    setError("");
    if (data.password!==data.repeat) { setError("رمز و تکرار آن یکسان نیستند."); return; }
    setPending(true);
    try { await call("/api/auth/register",{name:data.name,login:data.login,password:data.password}); window.location.assign("/panel"); }
    catch (error) { setError((error as Error).message); }
    finally { setPending(false); }
  }
  return <section className="entry-card"><h1>ثبت‌نام مشاور</h1>
    <p>حساب مشاور بسازید. بعد از ورود، از بخش «افزودن دانش‌آموز» برای هر دانش‌آموز شماره همراه و رمز ثبت کنید تا با همان وارد پنل خود شود.</p>
    <form method="post" onSubmit={submit} className="stack">
      <label>نام و نام خانوادگی<input name="name" autoComplete="name" maxLength={150} required/></label>
      <label>نام کاربری <small>حروف انگلیسی و عدد، حداقل ۳ کاراکتر</small><input name="login" dir="ltr" autoComplete="username" pattern="[A-Za-z0-9._@+\-]{3,100}" required/></label>
      <label>رمز عبور <small>حداقل ۱۲ کاراکتر</small><input name="password" type="password" dir="ltr" autoComplete="new-password" minLength={12} required/></label>
      <label>تکرار رمز عبور<input name="repeat" type="password" dir="ltr" autoComplete="new-password" minLength={12} required/></label>
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="button button-primary" disabled={pending}>{pending?"در حال ثبت…":"ثبت‌نام و ورود به پنل"}<ArrowLeft size={17}/></button>
    </form>
    <Link className="small-link" href="/login/consultant">حساب دارید؟ ورود مشاور</Link>
  </section>;
}
