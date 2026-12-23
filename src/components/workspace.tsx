"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, BarChart3, Bell, BookOpen, CalendarDays, ClipboardCheck, Clock3, Files, GraduationCap, LayoutDashboard, LogOut, Menu, MessageCircle, NotebookPen, Settings, Shield, UserPlus, UserRound, UsersRound, X } from "lucide-react";
import { Brand } from "./brand";
import { call } from "./login-form";
import { AdminSettings, AssignedConsultant, Dossier, Profile, Roster } from "./account-ui";
import { Appointments, ExamsFiles, Messages, Notices } from "./communication-ui";
import { Calendar, Plans, Progress, Reports, Timers, calendarRange } from "./study-ui";
import { Badge, DataTable, Empty, Panel, dateCell, metrics, mutate, type Row } from "./ui";
import { fa, formatDate, todayIn } from "@/lib/format";

const links={
  home:[LayoutDashboard,"داشبورد"],students:[UsersRound,"دانش‌آموزان"],add:[UserPlus,"افزودن دانش‌آموز"],
  consultants:[UsersRound,"مشاوران"],file:[GraduationCap,"پروندهٔ تحصیلی"],plans:[BookOpen,"برنامه‌ریز درسی"],
  reports:[NotebookPen,"گزارش کار روزانه"],calendar:[CalendarDays,"تقویم"],timer:[Clock3,"تایمر مطالعه"],
  messages:[MessageCircle,"پیام‌رسان"],exams:[ClipboardCheck,"آزمون‌ها"],files:[Files,"کتابخانهٔ فایل"],
  progress:[BarChart3,"تحلیل پیشرفت"],appointments:[CalendarDays,"جلسات مشاوره"],consultant:[UserRound,"مشاور من"],
  profile:[UserRound,"پروفایل و امنیت"],settings:[Settings,"مدیریت سامانه"],notifications:[Bell,"اعلان‌ها"]
} as const;
type Section=keyof typeof links;
const menus:Record<string,Section[]>={
  admin:["home","consultants","students","settings","profile"],
  consultant:["home","students","add","file","plans","reports","calendar","messages","exams","files","progress","timer","appointments","profile"],
  student:["home","plans","reports","calendar","timer","exams","files","messages","progress","consultant","profile"]
};
const scoped=["file","plans","reports","calendar","timer","messages","exams","files","progress","appointments"];
const roleTitle:Record<string,string>={admin:"مدیر سامانه",consultant:"مشاور تحصیلی",student:"دانش‌آموز"};
const descriptions:Partial<Record<Section,string>>={
  home:"نمای کلی فعالیت‌ها و برنامه‌های پیش رو",students:"مدیریت حساب‌ها و پیگیری دانش‌آموزان",plans:"بازه‌های مطالعه و وضعیت اجرای برنامه",
  reports:"ثبت مطالعه و بازخورد مشاور",calendar:"برنامه‌های مطالعه، جلسات و موعدهای تحصیلی",progress:"آمار گزارش‌ها، تایمر و نتیجهٔ آزمون"
};
export function Workspace({actor,section,initialStudent}:{actor:Row;section:string;initialStudent?:string}) {
  const role=actor.role;
  const root="/panel/"+role+"/";
  const page=(menus[role].includes(section as Section)||section==="notifications"?section:"home") as Section;
  const title=page==="plans"&&role==="student"?"برنامهٔ درسی من":links[page][1];
  const [sidebar,setSidebar]=useState(false);
  const [sid,setSid]=useState(initialStudent??"");
  const [day,setDay]=useState(()=>todayIn(actor.timezone));
  const [mode,setMode]=useState("month");
  const [data,setData]=useState<Row|null>(null);
  const [students,setStudents]=useState<Row[]>([]);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [unread,setUnread]=useState(0);
  const [changing,setChanging]=useState(false);
  const pathname=usePathname();
  const loadVersion=useRef(0);
  const params=useMemo(()=>{
    const p=new URLSearchParams();
    if(sid&&scoped.includes(page))p.set("student",sid);
    if(page==="calendar"){const {start,end}=calendarRange(day,mode,actor.timezone);p.set("start",start);p.set("end",end);}
    return p.toString();
  },[page,sid,day,mode,actor.timezone]);
  const load=useCallback(async(signal?:AbortSignal)=>{
    const version=++loadVersion.current;
    if(page==="file"&&!sid){setData({});return;}
    try {
      const r=await fetch("/api/work/"+(page==="add"?"students":page)+"?"+params,{signal,cache:"no-store"});
      if(signal?.aborted || version!==loadVersion.current) return;
      if(r.status===401){window.location.assign("/login");return;}
      const value=await r.json();
      if(!r.ok)throw new Error(value.error);
      if(!signal?.aborted && version===loadVersion.current) {setData(value);setError("");}
    } catch (reason) {if(!signal?.aborted && version===loadVersion.current)setError((reason as Error).message);}
  },[page,params,sid]);
  const loadRoster=useCallback(async()=>{
    if(role!=="consultant"||!scoped.includes(page))return;
    const r=await fetch("/api/work/students",{cache:"no-store"});
    if(r.ok)setStudents((await r.json()).items);
  },[role,page]);
  const loadNotices=useCallback(async()=>{
    const r=await fetch("/api/work/notifications",{cache:"no-store"});
    if(r.ok)setUnread((await r.json()).items.filter((n:Row)=>!n.read_at).length);
  },[]);
  useEffect(()=>{
    const c=new AbortController();
    setData(null);
    void load(c.signal);
    const refreshVisible=()=>{if(!document.hidden)void load(c.signal);};
    const interval=setInterval(refreshVisible,page==="messages"?4000:10000);
    document.addEventListener("visibilitychange",refreshVisible);
    return ()=>{c.abort();clearInterval(interval);document.removeEventListener("visibilitychange",refreshVisible);};
  },[load,page]);
  useEffect(()=>{void loadRoster().catch(()=>{});},[loadRoster]);
  useEffect(()=>{void loadNotices().catch(()=>{});const id=setInterval(()=>void loadNotices().catch(()=>{}),15000);return ()=>clearInterval(id);},[loadNotices]);
  useEffect(()=>{if(!notice)return;const id=setTimeout(()=>setNotice(""),4500);return ()=>clearTimeout(id);},[notice]);
  const refresh=useCallback(()=>{void load();void loadNotices().catch(()=>{});},[load,loadNotices]);
  const submit=useCallback(async(action:string,values:Row)=>{
    try{
      const result=await mutate(action,values);
      await load();
      if(!["message-read","timer-change"].includes(action))setNotice("تغییرات ثبت شد.");
      void loadNotices().catch(()=>{});
      return result;
    } catch (reason) {setNotice((reason as Error).message);throw reason;}
  },[load,loadNotices]);
  const props={items:data?.items??[],actor,students,sid,submit,refresh};
  function render() {
    if(!data)return error?<Empty>{error}</Empty>:<p className="loading" role="status">در حال دریافت اطلاعات…</p>;
    switch(page){
      case "home":return <Dashboard data={data} actor={actor} root={root}/>;
      case "students":case "add":case "consultants":return <Roster actor={actor} data={data} submit={submit} create={page==="add"} consultants={page==="consultants"}/>;
      case "file":return sid?<Dossier data={data} actor={actor} submit={submit} refresh={refresh}/>:<Empty>برای مشاهدهٔ پرونده، دانش‌آموز را انتخاب کنید.</Empty>;
      case "plans":return <Plans {...props}/>;
      case "reports":return <Reports {...props} summary={data.summary}/>;
      case "calendar":return <Calendar {...props} date={day} mode={mode} onDate={setDay} onMode={setMode}/>;
      case "timer":return <Timers {...props} preferences={data.preferences} totals={data.totals}/>;
      case "messages":return <Messages {...props} consultant={data.consultant}/>;
      case "exams":case "files":return <ExamsFiles {...props} resources={page==="files"}/>;
      case "appointments":return <Appointments {...props}/>;
      case "progress":return <Progress data={data} tz={actor.timezone} sid={sid}/>;
      case "consultant":return <AssignedConsultant data={data} actor={actor}/>;
      case "profile":return <Profile data={data} actor={actor} submit={submit} refresh={refresh}/>;
      case "settings":return <AdminSettings data={data} actor={actor} submit={submit}/>;
      case "notifications":return <Notices {...props}/>;
    }
  }
  return <div className="workspace">
    {sidebar&&<button className="sidebar-backdrop" onClick={()=>setSidebar(false)} aria-label="بستن منو"/>}
    <aside className={"sidebar "+(sidebar?"open":"")}>
      <div className="sidebar-brand"><Brand href={root+"home"}/><button className="icon-btn mobile-close" onClick={()=>setSidebar(false)} aria-label="بستن منو"><X size={19}/></button></div>
      <div className="sidebar-role">{roleTitle[role]}</div>
      <nav aria-label="منوی پنل">{menus[role].map(key=>{const [Icon,label]=links[key];
        return <Link key={key} href={root+key} aria-current={pathname===root+key?"page":undefined} onClick={()=>setSidebar(false)}><Icon size={18}/>{key==="plans"&&role==="student"?"برنامهٔ درسی من":label}</Link>;
      })}</nav>
      <button className="sidebar-logout" disabled={changing} onClick={async()=>{setChanging(true);try{await call("/api/auth/logout",{});window.location.assign("/login");}catch{setChanging(false);setNotice("خروج انجام نشد.");}}}><LogOut size={18}/> خروج از حساب</button>
    </aside>
    <div className="workspace-body"><header className="topbar">
      <div className="toolbar"><button className="icon-btn menu-toggle" onClick={()=>setSidebar(true)} aria-label="باز کردن منو"><Menu size={23}/></button>
        <span className="breadcrumb">{roleTitle[role]} <span>/</span> {title}</span></div>
      <div className="toolbar"><Link href={root+"notifications"} className="icon-btn bell" aria-label="اعلان‌ها"><Bell size={20}/>{unread>0&&<b>{fa(unread)}</b>}</Link>
        <Link href={root+"profile"} className="account-link"><span className="avatar">{actor.name.slice(0,1)}</span><strong>{actor.name}</strong></Link></div>
    </header>
    <main className="workspace-main stack">
      <div className="workspace-heading"><div className="workspace-title">
        {page==="home"&&data?.avatar&&<img className="avatar" alt="" src={"/api/files/"+data.avatar+"?inline"}/>}
        <div><h1>{page==="home"?"سلام، "+actor.name:title}</h1>{descriptions[page]&&<p>{descriptions[page]}</p>}</div>
      </div>
        {role==="consultant"&&scoped.includes(page)
          ?<label className="scope-select">دانش‌آموز<select value={sid} onChange={e=>setSid(e.target.value)}><option value="">{page==="file"?"انتخاب کنید":"همهٔ دانش‌آموزان"}</option>
            {students.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          :<span className="date-pill"><CalendarDays size={16}/>{formatDate(todayIn(actor.timezone),actor.timezone)}</span>}
      </div>
      {error&&data&&<p className="error" role="alert">{error}</p>}
      {render()}
    </main></div>
    {notice&&<div className="toast" role="status"><span>{notice}</span><button className="icon-btn" onClick={()=>setNotice("")} aria-label="بستن پیام"><X size={17}/></button></div>}
  </div>;
}

function Dashboard({data,actor,root}:{data:Row;actor:Row;root:string}) {
  const m=data.metrics??{};
  const tz=actor.timezone;
  if(actor.role==="admin")return <>{metrics([["کل کاربران",m.users??0,<UsersRound key="users" size={19}/>],["مشاوران",m.consultants??0,<Shield key="staff" size={19}/>],
    ["دانش‌آموزان",m.students??0,<GraduationCap key="students" size={19}/>],["حساب‌های فعال",m.active??0]])}
    <Panel title="مدیریت حساب‌ها"><div className="toolbar"><Link className="button button-primary" href={root+"consultants"}>مدیریت مشاوران <ArrowLeft size={17}/></Link>
      <Link className="button button-secondary" href={root+"students"}>مدیریت دانش‌آموزان</Link><Link className="button button-secondary" href={root+"settings"}>سلامت سامانه</Link></div></Panel></>;
  const own=actor.role==="student";
  const today=data.today??[];
  const p=data.consultant;
  const done=today.filter((b:Row)=>b.status==="done").length;
  return <>
    {own&&<section className="student-banner"><div><p>مشاور اختصاصی شما</p><h2>{p?.name??"هنوز تعیین نشده است"}</h2><p>{p?.title??""}</p></div>
      <div className="toolbar"><Link href={root+"reports"} className="button button-primary"><NotebookPen size={17}/> ثبت گزارش کار</Link><Link href={root+"timer"} className="button button-quiet"><Clock3 size={17}/> شروع تایمر</Link></div>
    </section>}
    {own?metrics([["مطالعهٔ گزارش‌شدهٔ امروز",fa((data.statistics?.days?.at(-1)?.minutes??0)/60)+" ساعت",<Clock3 key="hours" size={19}/>],
      ["اجرای برنامهٔ امروز",today.length?fa(done*100/today.length)+"٪":"—"],["بازهٔ باقی‌مانده",today.length-done],["پیام خوانده‌نشده",m.unread??0]])
      :metrics([["دانش‌آموزان",m.students??0,<UsersRound key="users" size={19}/>],["دانش‌آموزان فعال",m.active??0],["حساب‌های جدید",m.new_students??0],
        ["گزارش‌های بررسی‌نشده",m.reports??0,<NotebookPen key="reports" size={19}/>],["پیام‌های خوانده‌نشده",m.unread??0],["بازه‌های امروز",m.today??0],
        ["آزمون‌های پیش رو",m.exams??0],["جلسات پیش رو",m.appointments??0],["نیازمند پیگیری",m.follow_up??0]])}
    <div className="dashboard-grid"><Panel title="برنامهٔ امروز" actions={<Link href={root+"calendar"} className="link-button">تقویم <ArrowLeft size={15}/></Link>}>
      {data.next&&<p className="muted">بازهٔ بعدی {data.next.subject} | {dateCell(data.next.starts_at,tz)}</p>}
      <DataTable headers={[own?"درس":"دانش‌آموز","زمان","وضعیت"]} rows={today.map((b:Row)=>[own?b.subject:b.name,dateCell(b.starts_at,tz),<Badge key="state" value={b.status}/>])}/>
    </Panel><Panel title="رویدادهای پیش رو">
      {data.upcoming?.length?data.upcoming.map((e:Row)=><div className="notice" key={e.id}><div><strong>{e.title}</strong><small>{dateCell(e.starts_at,tz)}</small></div><Badge value={e.kind}/></div>):<Empty/>}
    </Panel></div>
    <div className="dashboard-grid"><Panel title="آخرین پیام" actions={<Link className="link-button" href={root+"messages"}>پیام‌رسان <ArrowLeft size={15}/></Link>}>
      {data.last_message?<p><strong>{data.last_message.name}</strong><br/>{data.last_message.text}</p>:<Empty/>}
    </Panel><Panel title="اعلان‌های اخیر">
      {data.notices?.length?data.notices.slice(0,5).map((n:Row)=><div className="notice" key={n.id}><div><strong>{n.title}</strong><small>{dateCell(n.visible_at,tz)}</small></div></div>):<Empty/>}
    </Panel></div>
  </>;
}
