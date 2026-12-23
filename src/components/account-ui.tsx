"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, Search, ShieldCheck, UserRound } from "lucide-react";
import { fa, formatDate } from "@/lib/format";
import { call } from "./login-form";
import { DataTable, Empty, FieldsForm, FileLinks, Modal, Panel, UploadForm, dateCell, options, upload, type Field, type Row, type Submit } from "./ui";

const nameField:Field={name:"name",label:"نام و نام خانوادگی",required:true};
const guardian:Field[]=[
  {name:"minor",label:"دانش‌آموز زیر سن قانونی است",kind:"checkbox"},
  {name:"guardian_name",label:"نام ولی یا سرپرست"},
  {name:"guardian_phone",label:"شمارهٔ تماس سرپرست (اختیاری)"},
  {name:"guardian_consent",label:"رضایت ولی یا سرپرست دریافت شد",kind:"checkbox"}
];
const education:Field[]=[
  {name:"grade",label:"پایهٔ تحصیلی"},{name:"school",label:"مدرسه"},{name:"track",label:"رشته"},{name:"biography",label:"توضیحات و بیوگرافی تحصیلی",kind:"textarea"},
  {name:"goals",label:"اهداف کوتاه‌مدت و بلندمدت",kind:"textarea"},{name:"strengths",label:"نقاط قوت",kind:"textarea"},
  {name:"weaknesses",label:"نقاط ضعف",kind:"textarea"},{name:"subjects",label:"وضعیت درسی",kind:"textarea"},
  {name:"resources",label:"منابع مورد استفاده",kind:"textarea"},{name:"follow_up",label:"نیازمند پیگیری",kind:"checkbox"},
  {name:"category",label:"گروه"}
];
const grantLabel=(scope:string)=>scope==="messages"?"پیام‌ها":"سوابق درسی";
export function Roster({actor,data,submit,consultants=false,create=false}:{actor:Row;data:Row;submit:Submit;consultants?:boolean;create?:boolean}) {
  const [dialog,setDialog]=useState<Row|null>(create?{type:"add"}:null);
  const [credentials,setCredentials]=useState<Row|null>(null);
  const [query,setQuery]=useState("");
  const [state,setState]=useState("");
  const [sort,setSort]=useState("name");
  const [category,setCategory]=useState("");
  const [uploadError,setUploadError]=useState("");
  const [privateData,setPrivateData]=useState<Row|null>(null);
  const admin=actor.role==="admin";
  const tz=actor.timezone;
  const search=query.trim().toLowerCase().replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)%16));
  const groups=[...new Set<string>((data.items??[]).flatMap((r:Row)=>r.category?[r.category]:[]))].sort((a,b)=>a.localeCompare(b,"fa"));
  const people=(data.items??[]).filter((r:Row)=>(!category||r.category===category)&&(!state||(state==="follow"?r.follow_up:state==="active"?r.active:!r.active))&&
    [r.name,r.phone,r.phone?.replace(/^\+98/,"0"),r.login,r.grade,r.school,r.track].some(s=>s&&String(s).toLowerCase().includes(search)))
    .sort((a:Row,b:Row)=>sort==="study"?(b.minutes??0)-(a.minutes??0):sort==="recent"?Date.parse(b.created_at)-Date.parse(a.created_at):a.name.localeCompare(b.name,"fa"));
  const assign:Field={name:"consultant_id",label:"مشاور اختصاصی",kind:"select",options:(data.consultants??[]).filter((r:Row)=>r.active).map((r:Row)=>[r.id,r.name]),required:true};
  const addFields:Field[]=[nameField,{name:"login",label:consultants?"نام کاربری":"شماره همراه",required:true},
    {name:"password",label:"رمز اولیه (حداقل ۱۲ کاراکتر)",kind:"password",required:true},
    ...(!consultants ? [...(admin?[assign]:[]),...education.slice(0,4),education[education.length-1],...guardian] : [])];
  return <Panel title={consultants?"مشاوران":"دانش‌آموزان"} actions={<button className="button button-primary" onClick={()=>setDialog({type:"add"})}><Plus size={17}/>{consultants?"افزودن مشاور":"افزودن دانش‌آموز"}</button>}>
    <div className="toolbar filters"><label>جست‌وجو<div className="search-field"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="نام یا شماره همراه"/></div></label>
      <label>وضعیت<select value={state} onChange={e=>setState(e.target.value)}><option value="">همه</option><option value="active">فعال</option><option value="off">غیرفعال</option>{!consultants&&<option value="follow">نیازمند پیگیری</option>}</select></label>
      <label>مرتب‌سازی<select value={sort} onChange={e=>setSort(e.target.value)}><option value="name">نام</option><option value="recent">تاریخ ساخت</option>{!consultants&&<option value="study">ساعت مطالعه</option>}</select></label>
      {groups.length>0&&<label>گروه<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">همه</option>{groups.map(group=><option key={group}>{group}</option>)}</select></label>}
    </div>
    <DataTable headers={consultants?["نام","نام کاربری","وضعیت","دانش‌آموز","مدیریت"]:["نام","پایه","شماره همراه","وضعیت",...(admin?["مشاور"]:["مطالعهٔ هفته","اجرای برنامه","آخرین گزارش","آخرین پیام","پیگیری"]),"مدیریت"]}
      rows={people.map((r:Row)=>{
        const title=consultants||admin?r.name:<Link className="roster-person" href={"/panel/consultant/file?student="+r.id}>
          {r.avatar?<img className="avatar" alt="" src={"/api/files/"+r.avatar+"?inline"}/>:<span className="avatar" aria-hidden="true">{r.name.slice(0,1)}</span>}
          <strong>{r.name}{r.category&&<small> | {r.category}</small>}</strong>
        </Link>;
        const active=<span key="status" className={"badge "+(r.active?"badge-done":"badge-missed")}>{r.active?"فعال":"غیرفعال"}</span>;
        const edit=<button key="edit" className="button button-secondary" onClick={()=>setDialog({type:"manage",row:r})}>مدیریت</button>;
        return consultants?[title,r.login,active,fa(r.students),edit]:[title,r.grade||"—",<span key="phone" dir="ltr">{r.phone}</span>,active,
          ...(admin?[r.consultant??"—"]:[fa(r.minutes/60)+" ساعت",r.percentage===null?"—":fa(r.percentage)+"٪",formatDate(r.last_report,tz),dateCell(r.last_contact,tz),r.follow_up?"نیازمند پیگیری":"—"]),edit];
      })}/>
    {dialog&&<Modal title={dialog.type==="add"?(consultants?"ساخت حساب مشاور":"ساخت حساب دانش‌آموز"):dialog.row?.name??"مدیریت حساب"} close={()=>{setPrivateData(null);setDialog(null);}}>
      {dialog.type==="add"?<FieldsForm fields={addFields} initial={{minor:true}} tz={tz} label="ایجاد حساب" save={async(v,form)=>{
        const result=await submit("account-create",{...v,role:consultants?"consultant":"student"});
        const file=form.get("image");
        setUploadError("");
        if(file instanceof File&&file.size) {
          try { await upload(file,result.id,"avatar",result.id); }
          catch {setUploadError("حساب ساخته شد. بارگذاری تصویر انجام نشد.");}
        }
        setDialog(null);setCredentials(result);
      }}>{!consultants&&!admin&&<label>تصویر پروفایل (اختیاری)<input type="file" name="image" accept=".jpg,.jpeg,.png"/></label>}</FieldsForm>
      :dialog.type==="manage"?<div className="stack">
        <p>تاریخ ایجاد {dateCell(dialog.row.created_at,tz)} | آخرین ورود {dateCell(dialog.row.last_login_at,tz)}</p>
        {!consultants&&<p>شماره همراه {dialog.row.phone_verified_at?"تأیید شده":"در انتظار تأیید"}</p>}
        <FieldsForm fields={[nameField]} initial={dialog.row} tz={tz} save={async v=>{await submit("account-name",{...v,id:dialog.row.id});setDialog(null);}} label="ذخیرهٔ نام"/>
        <div className="toolbar">
          <button className="button button-secondary" onClick={()=>setDialog({...dialog,type:"state"})}>{dialog.row.active?"غیرفعال‌سازی":"فعال‌سازی"}</button>
          <button className="button button-secondary" onClick={()=>setDialog({...dialog,type:"reset"})}>تعیین رمز موقت تازه</button>
          {admin&&!consultants&&<button className="button button-secondary" onClick={()=>setDialog({...dialog,type:"assign"})}>تغییر مشاور</button>}
          {admin&&!consultants&&<button className="button button-secondary" onClick={()=>setDialog({...dialog,type:"access"})}>دسترسی موقت</button>}
        </div></div>
        :dialog.type==="access"?<div className="stack">
          <FieldsForm fields={[{name:"scope",label:"محدوده",kind:"select",options:[["record","سوابق درسی"],["messages","پیام‌ها"]],required:true},
            {name:"reason",label:"دلیل دسترسی",kind:"textarea",required:true},
            {name:"hours",label:"مدت اعتبار (ساعت)",kind:"number",min:1,max:168,required:true}]} initial={{hours:1}} tz={tz}
            label="ثبت دسترسی" save={v=>submit("access-grant",{...v,student_id:dialog.row.id})}/>
          {(data.grants??[]).filter((r:Row)=>r.student_id===dialog.row.id).map((r:Row)=><div className="stack note" key={r.id}>
            <p>{grantLabel(r.scope)} | {dateCell(r.expires_at,tz)} | {r.reason}</p>
            <div className="toolbar"><button className="button button-secondary" onClick={()=>void submit("private-view",{student_id:r.student_id,scope:r.scope})
              .then(value=>setPrivateData({...value,expiresAt:r.expires_at})).catch(()=>setPrivateData(null))}>مشاهدهٔ {grantLabel(r.scope)}</button>
              <button className="button button-secondary" onClick={()=>{setPrivateData(null);void submit("access-revoke",{id:r.id}).catch(()=>{});}}>لغو دسترسی</button></div>
          </div>)}
          {privateData&&<PrivateRecords data={privateData} tz={tz}/>}
        </div>
        :<FieldsForm fields={dialog.type==="assign"?[assign]:dialog.type==="reset"?[{name:"temporaryPassword",label:"رمز موقت تازه",kind:"password",required:true}]:[]}
        initial={dialog.row} tz={tz} label={dialog.type==="state"?(dialog.row.active?"تأیید غیرفعال‌سازی":"تأیید فعال‌سازی"):"ذخیره"} save={async v=>{
          const result=await submit("account-"+dialog.type,{...v,id:dialog.row.id,active:!dialog.row.active});
          if(result.temporaryPassword){setUploadError("");setCredentials(result);}setDialog(null);
        }}/>}
    </Modal>}
    {credentials&&<Modal title="اطلاعات تحویل حساب" close={()=>setCredentials(null)}><div className="stack"><p>اطلاعات ورود را از راه امن به صاحب حساب تحویل دهید.</p>
      <dl className="credentials"><dt>نام کاربری</dt><dd dir="ltr">{credentials.login}</dd><dt>رمز اولیه</dt><dd dir="ltr">{credentials.temporaryPassword}</dd></dl>
      {uploadError&&<p className="error">{uploadError}</p>}<button className="button button-primary" onClick={()=>setCredentials(null)}>بستن اطلاعات ورود</button></div></Modal>}
  </Panel>;
}

function PrivateRecords({data,tz}:{data:Row;tz:string}) {
  const [expired,setExpired]=useState(()=>Date.parse(data.expiresAt)<=Date.now());
  useEffect(()=>{
    setExpired(false);
    const timer=setTimeout(()=>setExpired(true),Math.max(0,Date.parse(data.expiresAt)-Date.now()));
    return ()=>clearTimeout(timer);
  },[data.expiresAt]);
  if(expired) return <p>مدت اعتبار دسترسی پایان یافت.</p>;
  if(data.threads) return <div className="stack">{data.threads.length?data.threads.map((r:Row)=><details className="detail" key={r.id}>
    <summary>{r.name}</summary><div className="detail-body">{r.items.map((m:Row)=><article className="note" key={m.id}>
      <small>{m.sender_id===r.student_id?"دانش‌آموز":"مشاور"} | {dateCell(m.created_at,tz)}</small><p>{m.text}</p><FileLinks files={m.files}/>
    </article>)}</div>
  </details>):<Empty/>}</div>;
  return <div className="stack">
    <dl className="record">{education.filter(f=>data.education?.[f.name]).map(f=><div key={f.name}><dt>{f.label}</dt><dd>{data.education[f.name]}</dd></div>)}</dl>
    <DataTable headers={["برنامه","آغاز","بازه‌ها"]} rows={(data.plans??[]).map((r:Row)=>[r.title,formatDate(r.start_day,tz),fa(r.blocks.length)])}/>
    <DataTable headers={["گزارش","توضیحات","بازخورد","فایل"]} rows={(data.reports??[]).map((r:Row)=>[formatDate(r.day,tz),r.notes,r.feedback,<FileLinks key="file" files={r.files}/>])}/>
    <DataTable headers={["آزمون","مهلت","نمره","فایل"]} rows={(data.exams??[]).map((r:Row)=>[r.title,dateCell(r.due_at,tz),r.score??"—",<FileLinks key="file" files={r.files}/>])}/>
  </div>;
}

export function Dossier({data,actor,submit,refresh}:{data:Row;actor:Row;submit:Submit;refresh:()=>void}) {
  const [dialog,setDialog]=useState("");
  const p=data.profile;
  const tz=actor.timezone;
  if(!p) return <Empty/>;
  return <>
    <Panel title={p.name} actions={<button className="button button-primary" onClick={()=>setDialog("edit")}>ویرایش پرونده</button>}>
      <div className="identity">{p.avatar?<img alt="تصویر دانش‌آموز" src={"/api/files/"+p.avatar+"?inline"}/>:<span className="avatar"><UserRound size={22}/></span>}
        <div><p>{[p.grade,p.track,p.school].filter(Boolean).join(" | ")}</p><p dir="ltr">{p.login}</p>
          {p.minor&&<p>رضایت سرپرست {p.guardian_consent_at?dateCell(p.guardian_consent_at,tz):"ثبت نشده"}</p>}</div>
        <button className="button button-secondary" onClick={()=>setDialog("avatar")}>تصویر پروفایل</button>
      </div>
      <dl className="record">{education.filter(f=>f.kind!=="checkbox").map(f=><div key={f.name}><dt>{f.label}</dt><dd>{p[f.name]||"—"}</dd></div>)}</dl>
      <div className="toolbar">{[["plans","برنامه‌ها"],["reports","گزارش‌ها"],["progress","پیشرفت"],["timer","تایمر"],["messages","پیام‌ها"],["exams","آزمون‌ها"],["files","فایل‌ها"],["appointments","جلسات"],["calendar","تقویم"]].map(([key,title])=><Link className="button button-secondary" key={key} href={"/panel/consultant/"+key+"?student="+p.id}>{title}</Link>)}</div>
    </Panel>
    <Panel title="یادداشت‌های خصوصی" actions={<button className="button button-secondary" onClick={()=>setDialog("note")}><Plus size={16}/> یادداشت</button>}>
      {data.notes?.length?data.notes.map((r:Row)=><article className="note" key={r.id}><small>{dateCell(r.created_at,tz)}</small><p>{r.text}</p></article>):<Empty/>}
    </Panel>
    <Panel title="سابقهٔ تغییرات"><DataTable headers={["فعالیت","زمان"]} rows={(data.history??[]).map((r:Row)=>[auditTitle(r.operation),dateCell(r.created_at,tz)])}/></Panel>
    {dialog&&<Modal title={dialog==="edit"?"ویرایش پرونده":dialog==="note"?"یادداشت خصوصی":"بارگذاری تصویر"} close={()=>setDialog("")}>
      {dialog==="avatar"?<UploadForm student={p.id} target={p.id} kind="avatar" image done={()=>{setDialog("");refresh();}}/>
      :<FieldsForm fields={dialog==="edit"?[nameField,...education,...guardian]:[{name:"text",label:"متن یادداشت",kind:"textarea",required:true}]}
        initial={dialog==="edit"?{...p,guardian_consent:Boolean(p.guardian_consent_at)}:{}} tz={tz} save={async v=>{await submit(dialog==="edit"?"file-edit":"note-add",{...v,id:p.id,student_id:p.id});setDialog("");}}/>}
    </Modal>}
  </>;
}

export function Profile({data,actor,submit,refresh}:{data:Row;actor:Row;submit:Submit;refresh:()=>void}) {
  const p=data.profile??{};
  const tz=actor.timezone;
  const [challenge,setChallenge]=useState("");
  const [modal,setModal]=useState("");
  const [sessionError,setSessionError]=useState("");
  const consultantFields:Field[]=[
    {name:"title",label:"عنوان و تخصص"},{name:"bio",label:"معرفی",kind:"textarea"},{name:"experience",label:"سابقهٔ حرفه‌ای",kind:"textarea"},
    {name:"contact",label:"راه ارتباطی مجاز"},{name:"hours",label:"ساعات پاسخ‌گویی"},{name:"session_hours",label:"زمان برگزاری جلسات"},
    {name:"availability",label:"وضعیت پاسخ‌گویی",kind:"select",options:[["available","آمادهٔ پاسخ"],["busy","مشغول"],["away","دور از دسترس"]],required:true}
  ];
  return <>
    <Panel title="مشخصات پروفایل">
      <div className="identity">{p.avatar?<img alt="تصویر پروفایل" src={"/api/files/"+p.avatar+"?inline"}/>:<span className="avatar"><UserRound size={22}/></span>}
        <div><strong>{p.name}</strong><p dir="ltr">{p.login}</p></div>{actor.role!=="admin"&&<button className="button button-secondary" onClick={()=>setModal("avatar")}>تغییر تصویر</button>}</div>
      {p.name&&<FieldsForm key={p.name+p.timezone} fields={[nameField,...(actor.role==="consultant"?consultantFields:[]),
        ...(actor.role==="student"?[{name:"notify_sms",label:"دریافت اعلان‌های تحصیلی با پیامک",kind:"checkbox"} as Field]:[]),
        {name:"timezone",label:"منطقهٔ زمانی (IANA)",required:true}]} initial={p} tz={tz} save={async v=>{await submit("profile",v);window.location.reload();}}/>}
    </Panel>
    <Panel title="امنیت حساب" actions={<ShieldCheck size={20}/>}>
      <div className="toolbar"><button className="button button-secondary" onClick={()=>setModal("password")}>تغییر رمز</button>
        <button className="button button-secondary" onClick={()=>setModal("revoke")}>خروج از همهٔ دستگاه‌ها</button>
        {actor.role==="student"&&<button className="button button-secondary" onClick={()=>{setChallenge("");setModal("phone");}}>تغییر شماره همراه</button>}</div>
      <DataTable headers={["مرورگر یا دستگاه","آخرین فعالیت","پایان اعتبار","نشست"]} rows={(data.sessions??[]).map((s:Row)=>[
        <small key="agent" dir="ltr">{s.user_agent||"نام دستگاه در دسترس نیست"}</small>,dateCell(s.last_seen_at,tz),dateCell(s.expires_at,tz),
        s.current?"نشست فعلی":<button key="revoke" className="button button-secondary" onClick={async()=>{
          try{await call("/api/auth/revoke-session",{id:s.id});setSessionError("");refresh();}
          catch(error){setSessionError((error as Error).message);}
        }}>خروج دستگاه</button>
      ])}/>
      {sessionError&&<p className="error" role="alert">{sessionError}</p>}
    </Panel>
    <Panel title="درخواست‌های حریم خصوصی" actions={<a className="button button-secondary" href="/api/privacy">خروجی اطلاعات حساب</a>}><FieldsForm fields={[
      {name:"kind",label:"نوع درخواست",kind:"select",options:options("export","correction","deletion"),required:true},
      {name:"detail",label:"جزئیات",kind:"textarea"}]} tz={tz} label="ثبت درخواست" save={v=>submit("privacy-request",v)}/>
      <DataTable headers={["درخواست","تاریخ ثبت","وضعیت"]} rows={(data.requests??[]).map((r:Row)=>[
        options(r.kind)[0][1],dateCell(r.created_at,tz),r.done?"رسیدگی شد":"در انتظار رسیدگی"])}/></Panel>
    {modal&&<Modal title={modal==="password"?"تغییر رمز":modal==="revoke"?"خروج از همهٔ دستگاه‌ها":modal==="avatar"?"تصویر پروفایل":"تأیید شمارهٔ جدید"} close={()=>setModal("")}>
      {modal==="avatar"?<UploadForm student={actor.id} target={actor.id} kind={actor.role==="consultant"?"consultant-avatar":"avatar"} image done={()=>{setModal("");refresh();}}/>
      :<FieldsForm fields={modal==="revoke"?[]:modal==="password"?[{name:"current",label:"رمز فعلی",kind:"password",required:true},{name:"next",label:"رمز جدید",kind:"password",required:true}]
        :challenge?[{name:"code",label:"کد تأیید",required:true}]:[{name:"next",label:"شمارهٔ جدید",required:true},{name:"current",label:"رمز فعلی",kind:"password",required:true}]} tz={tz}
        label={modal==="revoke"?"تأیید خروج":modal==="phone"&&!challenge?"ارسال کد تأیید":"ذخیره"}
        save={async v=>{
          const action=modal==="phone"?(challenge?"phone-verify":"phone-start"):modal;
          const result=await call("/api/auth/"+action,{...v,challenge});
          if(result.challenge)setChallenge(result.challenge);
          else if(modal==="revoke")window.location.assign("/login");
          else {setModal("");refresh();}
        }}/>}
    </Modal>}
  </>;
}
export function AssignedConsultant({data,actor}:{data:Row;actor:Row}) {
  const p=data.profile;
  if(!p) return <Panel title="مشاور اختصاصی"><Empty>هنوز مشاور اختصاصی تعیین نشده است.</Empty></Panel>;
  return <><Panel title="مشاور اختصاصی" actions={<Link className="button button-primary" href="/panel/student/messages">ارسال پیام <ArrowLeft size={16}/></Link>}>
    <div className="identity">{p.avatar?<img alt="تصویر مشاور" src={"/api/files/"+p.avatar+"?inline"}/>:<span className="avatar"><UserRound size={22}/></span>}<div><h3>{p.name}</h3><p>{p.title}</p></div><span className="badge">{p.active?"فعال":"غیرفعال"}</span></div>
    <dl className="record">{[["bio","معرفی"],["experience","سابقه"],["contact","راه ارتباطی"],["hours","ساعات پاسخ‌گویی"],["session_hours","زمان جلسات"]].map(([key,title])=><div key={key}><dt>{title}</dt><dd>{p[key]||"—"}</dd></div>)}
      <div><dt>وضعیت پاسخ‌گویی</dt><dd>{p.active?({available:"آمادهٔ پاسخ",busy:"مشغول",away:"دور از دسترس"}[p.availability as string]??"—"):"غیرفعال"}</dd></div></dl>
  </Panel><Panel title="جلسات پیش رو"><DataTable headers={["عنوان","زمان","توضیحات"]} rows={(data.appointments??[]).map((r:Row)=>[r.title,dateCell(r.starts_at,actor.timezone),r.description])}/></Panel></>;
}
const auditNames:Record<string,string>={login:"ورود",login_sms:"ورود با تأیید شماره",password_changed:"تغییر رمز",phone_changed:"تغییر شماره",sessions_revoked:"لغو نشست‌ها",
  session_revoked:"لغو نشست یک دستگاه",access_granted:"ثبت دسترسی موقت",access_revoked:"لغو دسترسی موقت",
  student_account_deleted:"حذف حساب دانش‌آموز به درخواست صاحب حساب",
  "private_access:record":"مشاهدهٔ سوابق با دسترسی موقت","private_access:messages":"مشاهدهٔ گفتگو با دسترسی موقت","private_access:download":"دریافت فایل با دسترسی موقت",
  account_created:"ایجاد حساب","account-state":"تغییر وضعیت حساب","account-reset":"تعیین رمز موقت","account-assign":"تغییر مشاور","account-name":"ویرایش نام","file-edit":"ویرایش پرونده",
  personal_export:"دریافت خروجی اطلاعات حساب",private_note_created:"ثبت یادداشت خصوصی",plan_published:"انتشار برنامه",plan_revised:"اصلاح برنامه",file_uploaded:"بارگذاری فایل",file_downloaded:"دریافت فایل","privacy-done":"رسیدگی به درخواست","settings-save":"ویرایش تنظیمات"};
function auditTitle(action:string){return auditNames[action]??action;}
export function AdminSettings({data,actor,submit}:{data:Row;actor:Row;submit:Submit}) {
  const tz=actor.timezone;
  const [deletion,setDeletion]=useState<Row|null>(null);
  const settings=data.settings??{};
  const initial={...settings,sms_plans:settings.sms_kinds?.includes("plan"),
    sms_appointments:settings.sms_kinds?.includes("appointments"),sms_exams:settings.sms_kinds?.includes("exams")};
  return <>
    <Panel title="تنظیمات عمومی"><FieldsForm fields={[{name:"support_email",label:"ایمیل پشتیبانی",kind:"email"},
      {name:"support_phone",label:"شمارهٔ پشتیبانی"},
      {name:"retention_days",label:"دورهٔ نگهداری (روز)",kind:"number",min:1,max:36500},
      {name:"storage_quota_mb",label:"سقف کل فضای فایل (مگابایت)",kind:"number",min:1,max:10000000},
      {name:"user_quota_mb",label:"سقف فضای فایل برای هر بارگذار (مگابایت)",kind:"number",min:1,max:10000000},
      {name:"require_guardian_consent",label:"الزام ثبت رضایت سرپرست برای افراد زیر سن قانونی",kind:"checkbox"},
      {name:"sms_enabled",label:"ارسال اعلان تحصیلی با پیامک",kind:"checkbox"},
      {name:"sms_plans",label:"اعلان برنامه‌ها",kind:"checkbox"},
      {name:"sms_appointments",label:"اعلان جلسات",kind:"checkbox"},
      {name:"sms_exams",label:"اعلان آزمون‌ها",kind:"checkbox"}]} initial={initial} tz={tz} save={v=>submit("settings-save",v)}/></Panel>
    <Panel title="سلامت و ذخیره‌سازی"><dl className="record">
      <div><dt>پایگاه داده</dt><dd>{data.health==="ok"?"در دسترس":"—"}</dd></div>
      <div><dt>تنظیمات اتصال پیامک</dt><dd>{data.sms?"کلید و الگو وارد شده‌اند":"در انتظار تنظیم"}</dd></div>
      <div><dt>خط ارسال اعلان پیامکی</dt><dd>{data.smsSender?"تنظیم شده":"در انتظار تنظیم"}</dd></div>
      <div><dt>ذخیره‌سازی فایل</dt><dd>{data.storage} | {fa(Number(data.files?.count??0))} فایل | {fa(Number(data.files?.bytes??0)/1048576)} مگابایت</dd></div>
      <div><dt>فایل‌های در انتظار پاک‌سازی ابری</dt><dd>{fa(data.deletionsPending??0)}</dd></div>
      <div><dt>آخرین پشتیبان‌گیری</dt><dd>{data.settings?.backup_status??"ثبت نشده"} | {dateCell(data.settings?.backup_at,tz)}</dd></div></dl></Panel>
    <Panel title="مصرف فضای فایل"><DataTable headers={["کاربر","تعداد فایل","مگابایت"]} rows={(data.fileOwners??[]).map((r:Row)=>[
      r.name,fa(Number(r.count)),fa(Number(r.bytes)/1048576)])}/></Panel>
    <Panel title="وضعیت ارسال پیامک"><DataTable headers={["وضعیت","تعداد"]} rows={(data.smsStatus??[]).map((r:Row)=>[
      ({pending:"در صف",sent:"پذیرفته‌شده توسط سرویس",failed:"ناموفق",skipped:"رد شده"}[r.status as string]??r.status),fa(r.count)])}/></Panel>
    <Panel title="خطاهای ثبت‌شده"><DataTable headers={["مسیر","کد","نوع","زمان"]} rows={(data.errors??[]).map((r:Row)=>[
      r.route||"—",r.code,r.kind,dateCell(r.created_at,tz)])}/></Panel>
    <Panel title="درخواست‌های حریم خصوصی"><DataTable headers={["کاربر","نوع","شرح","تاریخ","وضعیت"]} rows={(data.requests??[]).map((r:Row)=>[
      r.name,options(r.kind)[0][1],r.detail,dateCell(r.created_at,tz),r.done?"رسیدگی شد":<div key="actions" className="toolbar">
        {r.kind==="deletion"&&r.role==="student"&&<button className="button button-secondary" onClick={()=>setDeletion(r)}>حذف حساب</button>}
        <button className="button button-secondary" onClick={()=>void submit("privacy-done",{id:r.id}).catch(()=>{})}>بستن درخواست</button>
      </div>
    ])}/></Panel>
    {deletion&&<Modal title="حذف حساب دانش‌آموز" close={()=>setDeletion(null)}>
      <p>با تأیید، حساب {deletion.name} و پروندهٔ مرتبط از سامانهٔ فعال حذف می‌شوند. فایل‌های ابری برای پاک‌سازی در صف قرار می‌گیرند.</p>
      <FieldsForm fields={[{name:"confirm",label:"حذف حساب طبق درخواست صاحب حساب را تأیید می‌کنم",kind:"checkbox"}]}
        tz={tz} label="حذف حساب" save={async v=>{if(!v.confirm)throw new Error("تأیید حذف را انتخاب کنید.");await submit("privacy-delete",{id:deletion.id,confirm:true});setDeletion(null);}}/>
    </Modal>}
    <Panel title="گزارش فعالیت"><DataTable headers={["فعالیت","کاربر","حساب مرتبط","زمان"]} rows={(data.audit??[]).map((r:Row)=>[auditTitle(r.operation),r.name??"—",r.subject??"—",dateCell(r.created_at,tz)])}/></Panel>
  </>;
}
