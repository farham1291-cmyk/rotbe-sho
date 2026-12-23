import Link from "next/link";
import { BookOpen } from "lucide-react";

export function Brand({href="/"}:{href?:string}) {
  return <Link href={href} className="brand" aria-label="رتبه شو">
    <span className="brand-mark"><BookOpen size={23} strokeWidth={2}/></span>
    <span className="brand-word"><bdi>رتبه شو</bdi><small>مشاورهٔ تحصیلی</small></span>
  </Link>;
}
