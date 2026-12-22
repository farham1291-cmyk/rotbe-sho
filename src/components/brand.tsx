import Link from "next/link";
import { BookOpen } from "lucide-react";

export function Brand({href="/"}:{href?:string}) {
  return <Link href={href} className="brand" aria-label="مشاوره رتبه شو">
    <span className="brand-mark"><BookOpen size={23} strokeWidth={2}/></span>
    <span className="brand-word">مشاوره رتبه شو<small>پنل مشاورهٔ تحصیلی</small></span>
  </Link>;
}
