import Link from "next/link";
import { notFound } from "next/navigation";
import { Brand } from "@/components/brand";
import { database } from "@/lib/core";

export const dynamic="force-dynamic";
export default async function Legal({params}:{params:Promise<{page:string}>}) {
  const {page}=await params;
  if (!["privacy","terms","support"].includes(page)) notFound();
  const settings=await Promise.resolve().then(()=>database().query("SELECT support_email,support_phone,retention_days FROM settings WHERE id"))
    .then(r=>r.rows[0]).catch(()=>null);
  const title=page==="privacy"?"حریم خصوصی":page==="terms"?"شرایط استفاده":"راهنما و پشتیبانی";
  return <main className="legal frame"><Brand/><article className="panel"><h1>{title}</h1>
    {page==="support"?<>
      <p>برای دریافت حساب یا بازیابی دسترسی، با مشاور اختصاصی یا مدیر مؤسسه ارتباط بگیرید.</p>
      {settings?.support_email&&<p><a href={"mailto:"+settings.support_email} dir="ltr">{settings.support_email}</a></p>}
      {settings?.support_phone&&<p><a href={"tel:"+settings.support_phone} dir="ltr">{settings.support_phone}</a></p>}
    </>:page==="privacy"?<>
      <p>رتبه شو مشخصات ضروری حساب، برنامه‌ها، گزارش‌ها، پیام‌ها، فایل‌ها و رویدادهای تحصیلی را برای ارائهٔ خدمات مشاوره نگهداری می‌کند. دانش‌آموز و مشاور اختصاصی به اطلاعات مربوط به نقش خود دسترسی دارند. دسترسی مدیر به سوابق درسی یا پیام‌ها محدود، زمان‌دار و ثبت‌شده است. یادداشت خصوصی در پنل مشاور نویسنده نمایش داده می‌شود.</p>
      <p>برای درخواست دریافت، اصلاح یا حذف اطلاعات، فرم درخواست حریم خصوصی در بخش تنظیمات حساب را تکمیل کنید.</p>
      {settings?.retention_days&&<p>دورهٔ نگهداری اعلام‌شده توسط مؤسسه {settings.retention_days} روز است. درخواست‌های حذف با توجه به تعهدات مؤسسه بررسی می‌شوند.</p>}
      <p>مؤسسهٔ ارائه‌کنندهٔ خدمات مسئول اطلاع‌رسانی دربارهٔ ضوابط نگهداری و اخذ رضایت ولی یا سرپرست در موارد لازم است.</p>
    </>:<>
      <p>حساب مشاور را مدیر مؤسسه ایجاد می‌کند. حساب دانش‌آموز را مشاور اختصاصی یا مدیر مؤسسه ایجاد می‌کند. اطلاعات ورود شخصی است و باید محرمانه بماند. فایل‌های بارگذاری‌شده باید مربوط به خدمات مشاوره باشند و کاربر مجوز ذخیره و اشتراک آن‌ها را داشته باشد.</p>
      <p>مدت ثبت‌شده توسط تایمر از گزارش خوداظهاری جداست. برای اصلاح اطلاعات یا مدیریت حساب از بخش تنظیمات استفاده کنید.</p>
    </>}
    <Link href="/">بازگشت به صفحهٔ اصلی</Link>
  </article></main>;
}
