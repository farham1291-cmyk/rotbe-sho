import type { Metadata } from "next";
import "@fontsource-variable/vazirmatn";
import "./style.css";

export const metadata:Metadata={title:{default:"رتبه شو",template:"%s | رتبه شو"},description:"رتبه شو، سامانهٔ مشاوره، برنامه‌ریزی و پیگیری پیشرفت تحصیلی"};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}
