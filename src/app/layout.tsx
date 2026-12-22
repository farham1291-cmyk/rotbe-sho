import type { Metadata } from "next";
import "@fontsource-variable/vazirmatn";
import "./style.css";

export const metadata:Metadata={title:{default:"مشاوره رتبه شو",template:"%s | مشاوره رتبه شو"},description:"سامانهٔ برنامه‌ریزی و مشاورهٔ تحصیلی مشاوره رتبه شو"};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}
