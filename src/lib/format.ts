import { isValidJalaaliDate, jalaaliMonthLength, toGregorian, toJalaali } from "jalaali-js";

export const fa=(value:number)=>new Intl.NumberFormat("fa-IR",{maximumFractionDigits:1}).format(value);
export const pad=(v:number)=>String(v).padStart(2,"0");
export const todayIn=(tz:string,date:Date|number=new Date())=>new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"}).format(date);
export function formatDate(value:string|Date|undefined,tz:string,withTime=false) {
  if(!value) return "—";
  const plain=typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:plain?"UTC":tz,dateStyle:"medium",...(withTime?{timeStyle:"short"}:{})})
    .format(new Date(plain?value+"T12:00:00Z":value));
}
export function clockTime(value:string,tz:string) {
  return new Intl.DateTimeFormat("fa-IR",{timeZone:tz,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value));
}
function j(day:string) { const [y,m,d]=day.split("-").map(Number); return toJalaali(y,m,d); }
export function jalali(day:string) { const {jy,jm,jd}=j(day);return jy+"/"+pad(jm)+"/"+pad(jd); }
export function gregorian(value:string) {
  const normalized=value.trim().replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)%16));
  const parts=normalized.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/);
  if(!parts || !isValidJalaaliDate(+parts[1],+parts[2],+parts[3])) throw new Error("تاریخ شمسی را به صورت سال/ماه/روز وارد کنید.");
  const {gy,gm,gd}=toGregorian(+parts[1],+parts[2],+parts[3]);
  return gy+"-"+pad(gm)+"-"+pad(gd);
}
export function localStamp(instant:string,tz:string) {
  return jalali(todayIn(tz,new Date(instant)))+" "+new Intl.DateTimeFormat("en-GB",{timeZone:tz,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(instant));
}
export function utcStamp(value:string,tz:string) {
  const parts=value.trim().replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)%16)).match(/^(\S+)\s+(\d{1,2}):(\d{2})$/);
  if(!parts||+parts[2]>23||+parts[3]>59) throw new Error("تاریخ شمسی و زمان را به‌صورت سال/ماه/روز ساعت:دقیقه وارد کنید.");
  const date=gregorian(parts[1]);
  const time=pad(+parts[2])+":"+parts[3];
  const base=Date.parse(date+"T"+time+":00Z");
  const fmt=new Intl.DateTimeFormat("en-GB",{timeZone:tz,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  let current=base;
  for(let tries=0;tries<3;tries++) {
    const dateTime=todayIn(tz,current)+"T"+fmt.format(current)+":00Z";
    const delta=base-Date.parse(dateTime);
    if(!delta) return new Date(current).toISOString();
    current+=delta;
  }
  throw new Error("این ساعت در منطقهٔ زمانی انتخابی معتبر نیست.");
}
export function shiftDay(day:string,steps:number) {
  return new Date(Date.parse(day)+steps*86400000).toISOString().slice(0,10);
}
export function monthGrid(day:string) {
  const {jy,jm}=j(day);
  const first=gregorian(jy+"/"+jm+"/1");
  const offset=(new Date(first+"T12:00Z").getUTCDay()+1)%7;
  const start=shiftDay(first,-offset);
  const count=Math.ceil((offset+jalaaliMonthLength(jy,jm))/7)*7;
  return {start,count,first,month:jm,year:jy};
}
export function shiftMonth(day:string,steps:number) {
  const {jy,jm}=j(day);
  const index=jy*12+jm-1+steps;
  return gregorian(Math.floor(index/12)+"/"+(index%12+1)+"/1");
}
