import Image from "next/image";
import Link from "next/link";
import { ArrowDownLeft, ArrowLeft, BarChart3, CalendarDays, GraduationCap, Headphones, LogIn, MessageCircle, NotebookPen } from "lucide-react";
import { Brand } from "@/components/brand";

const features=[
  {icon:CalendarDays,title:"برنامه‌ریزی درسی",description:"برنامهٔ اختصاصی هر دانش‌آموز و تقویم مطالعه، آزمون و جلسه در یک جا."},
  {icon:NotebookPen,title:"گزارش کار روزانه",description:"ثبت زمان مطالعه و نتیجهٔ تست‌ها، همراه با بازخورد مستقیم مشاور."},
  {icon:BarChart3,title:"تحلیل پیشرفت",description:"پیگیری اجرای برنامه و مقایسهٔ عملکرد بر پایهٔ گزارش‌های ثبت‌شده."},
  {icon:MessageCircle,title:"ارتباط با مشاور",description:"گفتگوی خصوصی با مشاور، تعیین جلسه و دریافت فایل‌ها و منابع درسی."},
];
export default function Home() {
  return <div className="landing">
    <header className="site-header frame"><Brand/><nav aria-label="منوی سایت"><a href="#features">امکانات</a><a href="#support">پشتیبانی</a></nav>
      <Link href="/login" className="button header-button"><LogIn size={17}/>ورود به پنل</Link>
    </header>
    <main>
      <section className="hero frame">
        <div className="hero-copy">
          <div className="hero-kicker"><GraduationCap size={19}/> سامانهٔ مشاوره و برنامه‌ریزی تحصیلی</div>
          <h1>برای مسیر مطالعه<br/><em>برنامه داشته باش.</em></h1>
          <p>با مشاور اختصاصی‌ات برنامه‌ریزی کن، گزارش روزانه‌ات را ثبت کن و پیشرفتت را دنبال کن.</p>
          <div className="hero-actions"><Link href="/login" className="button button-primary">ورود به پنل <ArrowLeft size={17}/></Link>
            <Link href="/register" className="button button-secondary">ثبت‌نام مشاور</Link>
            <a href="#features" className="button button-quiet">امکانات رتبه شو <ArrowDownLeft size={16}/></a></div>
        </div>
        <div className="hero-picture">
          <Image src="/study.webp" alt="دفتر مطالعهٔ باز روی میز در نور چراغ" fill sizes="(max-width: 760px) 94vw, 50vw" preload />
        </div>
      </section>
      <section className="feature-section" id="features"><div className="frame">
        <div className="section-lead"><h2>از برنامه‌ریزی تا پیگیری پیشرفت</h2><p>ابزارهای روزانهٔ دانش‌آموز و مشاور در پنل‌های اختصاصی</p></div>
        <div className="feature-grid">{features.map(({icon:Icon,title,description})=><article key={title}>
          <div className="feature-icon"><Icon size={22}/></div><h3>{title}</h3><p>{description}</p>
        </article>)}</div>
      </div></section>
      <section className="support frame" id="support"><div><Headphones size={24}/><div><h2>راهنما و پشتیبانی</h2><p>مشاوران از صفحهٔ ثبت‌نام حساب می‌سازند. دانش‌آموزان حساب خود را از مشاورشان می‌گیرند. برای بازیابی رمز با مشاور اختصاصی تماس بگیرید.</p></div></div><Link href="/legal/support" className="button button-secondary">راه‌های ارتباطی <ArrowLeft size={16}/></Link></section>
    </main>
    <footer className="frame site-footer"><Brand/><div><Link href="/legal/terms">شرایط استفاده</Link><Link href="/legal/privacy">حریم خصوصی</Link></div></footer>
  </div>;
}
