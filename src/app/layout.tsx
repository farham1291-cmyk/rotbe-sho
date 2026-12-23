import type { Metadata } from "next";
import "@fontsource-variable/vazirmatn";
import "./style.css";

export const metadata:Metadata={title:{default:"پندار | PENDAR",template:"%s | PENDAR"},description:"پندار، سامانهٔ مشاوره، برنامه‌ریزی و پیگیری پیشرفت تحصیلی"};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}
