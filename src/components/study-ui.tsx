"use client";
import { useEffect, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Clock3, Copy, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { clockTime, fa, formatDate, jalali, monthGrid, pad, shiftDay, shiftMonth, todayIn, utcStamp } from "@/lib/format";
import { Badge, DataTable, Empty, FieldInput, FieldsForm, FileLinks, Modal, Panel, UploadForm, dateCell, metrics, options, range, readFields, type Field, type Row, type Submit } from "./ui";

type Props={items:Row[];students:Row[];sid:string;actor:Row;submit:Submit;refresh:()=>void};
const who=(students:Row[]):Field=>({name:"student_id",label:"دانش‌آموز",kind:"select",options:students.map(s=>[s.id,s.name]),required:true});
const title:Field={name:"title",label:"عنوان",required:true};
const start:Field={name:"starts_at",label:"تاریخ و ساعت شروع",kind:"datetime",required:true};
const end:Field={name:"ends_at",label:"تاریخ و ساعت پایان",kind:"datetime",required:true};
const subject:Field={name:"subject",label:"درس",required:true};
const topic:Field={name:"topic",label:"مبحث"};
const notes:Field={name:"notes",label:"توضیحات",kind:"textarea"};
const blockFields:Field[]=[subject,topic,start,end,{name:"mode",label:"نوع مطالعه"},{name:"resource",label:"منبع"},
  {name:"quantity",label:"تعداد صفحات یا تست",kind:"number",min:0,max:100000,required:true},{name:"goal",label:"هدف"},notes];
const planFields=(students:Row[]):Field[]=>[who(students),title,{name:"start_day",label:"شروع برنامه",kind:"date",required:true},{name:"end_day",label:"پایان برنامه",kind:"date",required:true}];
const states=options("pending","progress","partial","done","missed");
const duration=(startTime:string,endTime:string)=>Math.round((Date.parse(endTime)-Date.parse(startTime))/60000);

export function Plans({items,students,sid,actor,submit}:Props) {
  const [editor,setEditor]=useState<{title:string;action:string;fields:Field[];initial:Row;extra?:Row}|null>(null);
  const [view,setView]=useState<Row|null>(null);
  const tz=actor.timezone;
  const guide=actor.role==="consultant";
  const date=todayIn(tz);
  function openPlan(source?:Row) {
    setEditor({title:source?"کپی برنامه":"برنامهٔ تازه",action:source?"plan-copy":"plan-create",fields:planFields(students),
      initial:source?{...source,title:source.title+" (کپی)",start_day:shiftDay(source.start_day,7),end_day:shiftDay(source.end_day,7)}:{student_id:sid,start_day:date,end_day:shiftDay(date,6)},
      extra:source?{id:source.id}:undefined});
  }
  function block(plan:Row,source?:Row,copy=false) {
    setEditor({title:copy?"کپی بازه":source?"ویرایش بازه":"افزودن بازه",action:copy?"block-copy":"block-save",
      fields:blockFields,initial:source??{...range(tz,plan.start_day),quantity:0},extra:{plan_id:plan.id,id:source?.id}});
  }
  return <>
    <Panel title={guide?"برنامه‌های مطالعاتی":"برنامهٔ درسی من"} actions={guide&&<button className="button button-primary" onClick={()=>openPlan()}><Plus size={17}/> برنامهٔ تازه</button>}>
      {!items.length&&<Empty/>}
      <div className="stack">{items.map(plan=><details className="detail" key={plan.id} open>
        <summary><strong>{plan.title}</strong><span>{formatDate(plan.start_day,tz)} تا {formatDate(plan.end_day,tz)}</span>
          {guide&&<span className="badge">{plan.published?"منتشر شده":"پیش‌نویس"}</span>}</summary>
        <div className="detail-body">
          {guide&&<div className="toolbar"><button className="button button-secondary" onClick={()=>block(plan)}><Plus size={16}/> بازه</button>
            <button className="button button-secondary" onClick={()=>openPlan(plan)}><Copy size={15}/> کپی برنامه</button>
            {!plan.published&&<button className="button button-primary" onClick={()=>void submit("plan-publish",{id:plan.id}).catch(()=>{})}>انتشار برنامه</button>}
            {!!plan.versions.length&&<button className="button button-secondary" onClick={()=>setView(plan)}>تاریخچهٔ نسخه‌ها</button>}</div>}
          <DataTable headers={["درس و مبحث","زمان","مدت","وضعیت","عملیات"]} rows={plan.blocks.map((b:Row)=>[
            <div key="subject"><strong>{b.subject}</strong><div className="muted">{[b.topic,b.resource,b.mode,b.goal,b.notes,b.quantity?fa(b.quantity)+" صفحه یا تست":""].filter(Boolean).join(" | ")}</div></div>,
            dateCell(b.starts_at,tz)+" – "+clockTime(b.ends_at,tz),fa(duration(b.starts_at,b.ends_at))+" دقیقه",<Badge key="status" value={b.status}/>,
            guide?<div key="actions" className="toolbar">
              <button className="icon-btn" aria-label="ویرایش بازه" onClick={()=>block(plan,b)}><Pencil size={16}/></button>
              <button className="icon-btn" aria-label="کپی بازه" onClick={()=>block(plan,b,true)}><Copy size={16}/></button>
              <button className="icon-btn danger" aria-label="حذف بازه" onClick={()=>setEditor({title:"حذف بازهٔ "+b.subject,action:"block-delete",fields:[],initial:{},extra:{id:b.id,plan_id:plan.id}})}><Trash2 size={16}/></button>
            </div>:<button key="update" className="button button-secondary" onClick={()=>setEditor({title:"وضعیت بازه",action:"block-status",fields:[
              {name:"status",label:"وضعیت",kind:"select",options:states,required:true},{name:"reason",label:"دلیل انجام‌نشدن",kind:"textarea"}],initial:b,extra:{id:b.id}})}>ثبت وضعیت</button>
          ])}/>
        </div>
      </details>)}</div>
    </Panel>
    {editor&&<Modal title={editor.title} close={()=>setEditor(null)}><FieldsForm fields={editor.fields} initial={editor.initial} tz={tz} label={editor.action.endsWith("delete")?"تأیید حذف":"ذخیره"}
      save={async values=>{await submit(editor.action,{...values,...editor.extra});setEditor(null);}}/></Modal>}
    {view&&<Modal title="تاریخچهٔ نسخه‌های برنامه" close={()=>setView(null)}><div className="stack">{view.versions.map((v:Row)=>
      <details className="detail" key={v.revision}><summary>نسخهٔ {fa(v.revision)} | {dateCell(v.created_at,tz)}</summary><div className="detail-body">
        {v.snapshot.blocks.map((b:Row)=><p key={b.id}>{b.subject} | {dateCell(b.starts_at,tz)} | {b.topic}</p>)}</div></details>)}</div></Modal>}
  </>;
}

const reportFields:Field[]=[subject,topic,start,end,{name:"correct",label:"صحیح",kind:"number",min:0,required:true},{name:"incorrect",label:"غلط",kind:"number",min:0,required:true},
  {name:"skipped",label:"نزده",kind:"number",min:0,required:true},{name:"pages",label:"صفحات",kind:"number",min:0,required:true},
  {name:"focus",label:"تمرکز از ۱ تا ۵",kind:"number",min:1,max:5,required:true},
  {name:"status",label:"اجرای برنامه",kind:"select",options:options("progress","partial","done","missed"),required:true},{name:"reason",label:"دلیل انجام‌نشدن"}];
function ReportEditor({row,tz,submit,done}:{row:Row;tz:string;submit:Submit;done:()=>void}) {
  const [items,setItems]=useState<Row[]>(row.items?.length?row.items.map((item:Row,i:number)=>({...item,key:i})):[]);
  const [nextKey,setNextKey]=useState(items.length);
  const base:Field[]=[{name:"day",label:"تاریخ گزارش",kind:"date",required:true},notes];
  return <FieldsForm fields={base} initial={row} tz={tz} label="ذخیرهٔ گزارش" save={async(v,form)=>{
    const data=items.map((item)=>readFields(form,reportFields,tz,"i"+item.key+"-"));
    await submit("report-save",{...v,items:data,submit:form.has("submit")});done();
  }}>
    {items.map(item=><fieldset key={item.key}><legend>بازهٔ مطالعه</legend>
      <div className="fields">{reportFields.map(f=><FieldInput key={f.name} field={{...f,name:"i"+item.key+"-"+f.name}} value={item[f.name]} tz={tz}/>)}</div>
      <button type="button" className="link-button danger" onClick={()=>setItems(items.filter(i=>i.key!==item.key))}>حذف این بازه</button>
    </fieldset>)}
    <button type="button" className="button button-secondary" onClick={()=>{setItems([...items,{...range(tz,row.day),key:nextKey,correct:0,incorrect:0,skipped:0,pages:0,focus:3,status:"done"}]);setNextKey(nextKey+1);}} disabled={items.length>=30}><Plus size={16}/> افزودن درس</button>
    <label className="check"><input name="submit" type="checkbox"/>ارسال نهایی به مشاور</label>
    <small>برای افزودن فایل، ابتدا گزارش را به صورت پیش‌نویس ذخیره کنید.</small>
  </FieldsForm>;
}
export function Reports({items,actor,submit,refresh,summary}:Props&{summary:Row[]}) {
  const [draft,setDraft]=useState<Row|null>(null);
  const [review,setReview]=useState<Row|null>(null);
  const [attachment,setAttachment]=useState<Row|null>(null);
  const [filter,setFilter]=useState("");
  const [reportDay,setReportDay]=useState("");
  const [sort,setSort]=useState("latest");
  const [period,setPeriod]=useState(7);
  const tz=actor.timezone;
  const own=actor.role==="student";
  const visible=items.filter(r=>(!filter||r.status===filter)&&(!reportDay||jalali(r.day).includes(reportDay.trim())))
    .sort((a,b)=>sort==="name"?a.name.localeCompare(b.name,"fa"):sort==="old"?a.day.localeCompare(b.day):b.day.localeCompare(a.day));
  return <Panel title="گزارش کار روزانه" actions={own&&<button className="button button-primary" onClick={()=>{const day=todayIn(tz);setDraft(items.find(r=>r.day===day&&["draft","returned"].includes(r.status))??{day,items:[]});}}><Plus size={17}/> گزارش تازه</button>}>
    {!own&&<details className="detail"><summary>خلاصهٔ گزارش‌های ثبت‌شده</summary><div className="detail-body stack">
      <label>بازهٔ گزارش<select value={period} onChange={event=>setPeriod(Number(event.target.value))}>
        <option value={1}>امروز</option><option value={7}>هفت روز گذشته</option><option value={30}>سی روز گذشته</option>
      </select></label>
      <DataTable headers={["تاریخ","گزارش‌های ثبت‌شده","دقیقهٔ مطالعه","تست","پاسخ صحیح"]}
        rows={summary.slice(-period).reverse().map(r=>[formatDate(r.day,tz),fa(r.reports),fa(r.minutes),fa(r.tests),r.tests?fa(100*r.correct/r.tests)+"٪":"—"])}/>
    </div></details>}
    <div className="toolbar filters"><label>وضعیت<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">همه</option>
      {options("draft","submitted","approved","returned").map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>تاریخ شمسی<input dir="ltr" value={reportDay} onChange={e=>setReportDay(e.target.value.replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)%16)))} placeholder="۱۴۰۵/۱۰"/></label>
      <label>مرتب‌سازی<select value={sort} onChange={e=>setSort(e.target.value)}><option value="latest">تازه‌ترین</option><option value="old">قدیمی‌ترین</option>{!own&&<option value="name">نام دانش‌آموز</option>}</select></label>
    </div>
    {!visible.length&&<Empty/>}
    <div className="stack">{visible.map(r=><details className="detail" key={r.id}>
      <summary><strong>{formatDate(r.day,tz)}</strong>{!own&&<span>{r.name}</span>}<Badge value={r.status}/></summary>
      <div className="detail-body stack">
        <p>زمان گزارش‌شده {fa(r.items.reduce((sum:number,i:Row)=>sum+duration(i.starts_at,i.ends_at),0))} دقیقه | زمان برنامه {fa(r.planned_minutes)} دقیقه</p>
        <DataTable headers={["درس","زمان","تست","نتیجه","صفحه","تمرکز","اجرا"]} rows={r.items.map((i:Row)=>[
          i.subject+" | "+i.topic,clockTime(i.starts_at,tz)+"–"+clockTime(i.ends_at,tz),fa(i.correct+i.incorrect+i.skipped),
          fa(i.correct)+" صحیح | "+fa(i.incorrect)+" غلط | "+fa(i.skipped)+" نزده",fa(i.pages),fa(i.focus),<span key="status"><Badge value={i.status}/> {i.reason}</span>
        ])}/>
        {r.notes&&<p>{r.notes}</p>}{r.feedback&&<p className="feedback"><strong>بازخورد مشاور</strong><br/>{r.feedback}</p>}
        <FileLinks files={r.files}/>
        <div className="toolbar">{own&&["draft","returned"].includes(r.status)&&<>
          <button className="button button-secondary" onClick={()=>setDraft(r)}>ویرایش گزارش</button>
          <button className="button button-secondary" onClick={()=>setAttachment(r)}>افزودن فایل</button>
        </>}{!own&&r.status==="submitted"&&<button className="button button-primary" onClick={()=>setReview(r)}>بررسی و بازخورد</button>}</div>
        {!!r.versions.length&&<details><summary>سابقهٔ گزارش</summary>{r.versions.map((v:Row)=><p key={v.id}>{dateCell(v.created_at,tz)} | {v.snapshot.report.status in {submitted:1,approved:1,returned:1}?<Badge value={v.snapshot.report.status}/>:v.snapshot.report.status} | {v.snapshot.report.feedback}</p>)}</details>}
      </div>
    </details>)}</div>
    {draft&&<Modal title="ثبت گزارش روزانه" close={()=>setDraft(null)}><ReportEditor row={draft} tz={tz} submit={submit} done={()=>setDraft(null)}/></Modal>}
    {review&&<Modal title="بررسی گزارش" close={()=>setReview(null)}><FieldsForm tz={tz} fields={[
      {name:"status",label:"نتیجهٔ بررسی",kind:"select",required:true,options:options("approved","returned")},
      {name:"feedback",label:"بازخورد",kind:"textarea",required:true}]} save={async data=>{await submit("report-review",{...data,id:review.id});setReview(null);}}/></Modal>}
    {attachment&&<Modal title="ضمیمهٔ گزارش" close={()=>setAttachment(null)}><UploadForm student={actor.id} kind="report" target={attachment.id} done={()=>{setAttachment(null);refresh();}}/></Modal>}
  </Panel>;
}

export function Timers({items,actor,submit,preferences,totals}:Props&{preferences?:Row;totals:Row}) {
  const [now,setNow]=useState(Date.now);
  const [config,setConfig]=useState(false);
  const [kind,setKind]=useState("");
  const tz=actor.timezone;
  const active=items.find(r=>!r.ended_at&&r.student_id===actor.id);
  const remaining=active?Math.max(0,active.duration_seconds-active.elapsed_seconds-(active.running_since?Math.max(0,Math.floor((now-Date.parse(active.running_since))/1000)):0)):0;
  useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),500);return ()=>clearInterval(id);},[]);
  useEffect(()=>{if(active&&active.running_since&&remaining===0) void submit("timer-change",{id:active.id,command:"finish"}).catch(()=>{});},[active?.id,active?.running_since,remaining,submit]);
  const ended=items.filter(r=>r.ended_at);
  const existingBreak=ended.findIndex(r=>r.kind==="long"&&r.elapsed_seconds>=r.duration_seconds);
  const studyCount=(existingBreak<0?ended:ended.slice(0,existingBreak))
    .filter(r=>r.kind==="study"&&r.elapsed_seconds>=r.duration_seconds).length;
  const recent=ended[0];
  const proposed=recent?.kind==="study"&&recent.elapsed_seconds>=recent.duration_seconds
    ?studyCount>=(preferences?.pomodoro_cycles??4)?"long":"short":"study";
  const selectedKind=kind||proposed;
  const durations:Record<string,number>={study:preferences?.pomodoro_study??25,short:preferences?.pomodoro_short??5,long:preferences?.pomodoro_long??15};
  return <>
    {actor.role==="student"&&<Panel title="تایمر پومودورو" actions={<button className="button button-secondary" onClick={()=>setConfig(true)}>تنظیم زمان‌ها</button>}>
      {active?<div className="timer"><p>{active.subject} | <Badge value={active.kind}/></p><strong dir="ltr">{pad(Math.floor(remaining/60))}:{pad(remaining%60)}</strong>
        <div className="toolbar"><button className="button button-primary" onClick={()=>void submit("timer-change",{id:active.id,command:active.running_since?"pause":"resume"}).catch(()=>{})}>{active.running_since?"توقف":"ادامه"}</button>
          <button className="button button-secondary" onClick={()=>void submit("timer-change",{id:active.id,command:"finish"}).catch(()=>{})}>پایان جلسه</button></div></div>
        :<><label>نوع جلسه<select value={selectedKind} onChange={event=>setKind(event.target.value)}>{options("study","short","long").map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
          <FieldsForm fields={[subject,topic,{name:"minutes",label:"زمان (دقیقه)",kind:"number",min:1,max:180,required:true}]}
            key={selectedKind+durations[selectedKind]} initial={{minutes:durations[selectedKind],subject:recent?.subject,topic:recent?.topic}} tz={tz} label="شروع تایمر"
            save={async v=>{await submit("timer-start",{...v,kind:selectedKind});setKind("");}}/></>}
      {config&&<Modal title="زمان‌های پومودورو" close={()=>setConfig(false)}><FieldsForm fields={[
        {name:"pomodoro_study",label:"مطالعه (دقیقه)",kind:"number",min:5,max:180,required:true},
        {name:"pomodoro_short",label:"استراحت کوتاه (دقیقه)",kind:"number",min:1,max:60,required:true},
        {name:"pomodoro_long",label:"استراحت بلند (دقیقه)",kind:"number",min:1,max:90,required:true},
        {name:"pomodoro_cycles",label:"تعداد مطالعه پیش از استراحت بلند",kind:"number",min:1,max:12,required:true}
      ]} initial={preferences} tz={tz} save={async v=>{await submit("timer-preferences",v);setConfig(false);}}/></Modal>}
    </Panel>}
    {metrics([["تایمر مطالعهٔ امروز",fa(totals.today/60)+" دقیقه",<Clock3 key="day" size={18}/>],["هفت روز گذشته",fa(totals.week/60)+" دقیقه"],["سی روز گذشته",fa(totals.month/60)+" دقیقه"]])}
    <Panel title="تاریخچهٔ تایمر"><DataTable headers={["درس","نوع","شروع","پایان","مدت ثبت‌شده"]} rows={ended.map(r=>[
      r.subject+" | "+r.topic,<Badge key="kind" value={r.kind}/>,dateCell(r.started_at,tz),dateCell(r.ended_at,tz),fa(r.elapsed_seconds/60)+" دقیقه"
    ])}/></Panel>
  </>;
}

const weekdays=["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"];
const months=["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"];
export function calendarRange(date:string,mode:string,tz:string) {
  const month=monthGrid(date);
  const startDay=mode==="month"?month.start:mode==="week"?shiftDay(date,-((new Date(date+"T12:00Z").getUTCDay()+1)%7)):date;
  const count=mode==="month"?month.count:mode==="week"?7:1;
  return {start:utcStamp(jalali(startDay)+" 00:00",tz),end:utcStamp(jalali(shiftDay(startDay,count))+" 00:00",tz),startDay,count,month};
}
export function Calendar({items,actor,students,sid,submit,date,mode,onDate,onMode}:Props&{date:string;mode:string;onDate:(v:string)=>void;onMode:(v:string)=>void}) {
  const [editor,setEditor]=useState<Row|null>(null);
  const [detail,setDetail]=useState<Row|null>(null);
  const tz=actor.timezone;
  const {startDay,count,month}=calendarRange(date,mode,tz);
  const own=actor.role==="student";
  const fields:Field[]=[...(!own?[who(students)]:[]),title,{name:"kind",label:"نوع رویداد",kind:"select",options:options("class","deadline","reminder","personal"),required:true},
    start,end,{name:"description",label:"توضیحات",kind:"textarea"},{name:"repeats",label:"تکرار هفتگی اضافه",kind:"number",min:0,max:24,required:true}];
  const move=(step:number)=>onDate(mode==="month"?shiftMonth(date,step):shiftDay(date,(mode==="week"?7:1)*step));
  return <Panel title="تقویم شمسی" actions={<button className="button button-primary" onClick={()=>setEditor({student_id:sid,kind:"personal",repeats:0,...range(tz,date)})}><Plus size={17}/> رویداد تازه</button>}>
    <div className="toolbar calendar-tools"><div className="segmented">{[["day","روز"],["week","هفته"],["month","ماه"]].map(([key,label])=><button key={key} aria-pressed={mode===key} onClick={()=>onMode(key)}>{label}</button>)}</div>
      <div className="toolbar"><button className="icon-btn" aria-label="بازهٔ قبل" onClick={()=>move(-1)}><ChevronRight size={18}/></button>
        <strong>{mode==="month"?months[month.month-1]+" "+fa(month.year):formatDate(date,tz)}</strong>
        <button className="icon-btn" aria-label="بازهٔ بعد" onClick={()=>move(1)}><ChevronLeft size={18}/></button></div>
      <button className="button button-secondary" onClick={()=>onDate(todayIn(tz))}>امروز</button>
    </div>
    <div className={"calendar-grid "+(mode==="day"?"calendar-day":"")}>
      {mode!=="day"&&weekdays.map(d=><div key={d} className="weekday">{d}</div>)}
      {Array.from({length:count},(_,i)=>{
        const d=shiftDay(startDay,i);
        const entries=items.filter(item=>todayIn(tz,new Date(item.starts_at))<=d&&todayIn(tz,new Date(item.ends_at))>=d);
        return <div className={"calendar-cell"+(d===todayIn(tz)?" today":"")} key={d}><button className="calendar-number" onClick={()=>{onDate(d);onMode("day");}}>{fa(Number(jalali(d).split("/")[2]))}</button>
          {entries.map(item=><button className={"calendar-event event-"+item.kind} key={item.id+item.starts_at} onClick={()=>setDetail(item)}><span>{clockTime(item.starts_at,tz)}</span> {item.title}</button>)}</div>;
      })}
    </div>
    {detail&&<Modal title={detail.title} close={()=>setDetail(null)}><div className="stack"><Badge value={detail.kind}/><p>{dateCell(detail.starts_at,tz)} تا {clockTime(detail.ends_at,tz)}</p><p>{detail.description}</p>
      {detail.created_by===actor.id&&<div className="toolbar"><button className="button button-secondary" onClick={()=>{setEditor({...detail,starts_at:detail.original_start,ends_at:detail.original_end});setDetail(null);}}>ویرایش رویداد</button>
        <button className="button button-secondary danger" onClick={()=>void submit("event-delete",{id:detail.id}).then(()=>setDetail(null)).catch(()=>{})}>حذف رویداد</button></div>}</div></Modal>}
    {editor&&<Modal title={editor.id?"ویرایش رویداد":"ثبت رویداد"} close={()=>setEditor(null)}><FieldsForm fields={fields} tz={tz} initial={editor}
      save={async v=>{await submit("event-save",{...v,id:editor.id,student_id:own?actor.id:v.student_id});setEditor(null);}}/></Modal>}
  </Panel>;
}

export function Progress({data,tz,sid}:{data:Row;tz:string;sid:string}) {
  const days:Row[]=data.days??[];
  const sum=(rows:Row[],key:string)=>rows.reduce((n,r)=>n+Number(r[key]||0),0);
  const total=sum(days,"total"), tests=sum(days,"tests");
  const last=days.slice(-7),prev=days.slice(-14,-7);
  const max=Math.max(1,...days.map(r=>r.minutes));
  return <>
    {metrics([["مطالعهٔ گزارش‌شده (۳۰ روز)",fa(sum(days,"minutes")/60)+" ساعت"],["زمان تایمر (۳۰ روز)",fa(sum(days,"timer_minutes")/60)+" ساعت"],
      ["تعداد تست",tests],["پاسخ صحیح",tests?fa(100*sum(days,"correct")/tests)+"٪":"—"],["اجرای برنامه",total?fa(100*sum(days,"done")/total)+"٪":"—"],["گزارش‌های ثبت‌شده",data.report_count??0]])}
    <Panel title="روند مطالعه در ۳۰ روز گذشته" actions={<div className="toolbar no-print"><a href={"/api/export"+(sid?"?student="+sid:"")} className="button button-secondary">Excel</a>
      <button className="button button-secondary" onClick={()=>window.print()}>چاپ / PDF</button></div>}>
      <div className="chart" role="img" aria-label="نمودار مدت مطالعهٔ ثبت‌شده در ۳۰ روز">{days.map(r=><div key={r.day} title={formatDate(r.day,tz)+" | "+fa(r.minutes)+" دقیقه"}><span style={{height:(r.minutes*100/max)+"%"}}/></div>)}</div>
      <div className="chart-caption"><span>{formatDate(days[0]?.day,tz)}</span><span>{formatDate(days.at(-1)?.day,tz)}</span></div>
      <p className="muted">هفتهٔ اخیر {fa(sum(last,"minutes")/60)} ساعت | هفتهٔ قبل {fa(sum(prev,"minutes")/60)} ساعت</p>
    </Panel>
    <Panel title="مطالعه به تفکیک درس"><DataTable headers={["درس","دقیقه","تست","پاسخ صحیح"]} rows={(data.subjects??[]).map((r:Row)=>[r.subject,fa(r.minutes),fa(r.tests),r.tests?fa(100*r.correct/r.tests)+"٪":"—"])}/></Panel>
    <Panel title="نتایج آزمون"><DataTable headers={["آزمون","نمره","مهلت"]} rows={(data.results??[]).map((r:Row)=>[r.title,fa(Number(r.score)),dateCell(r.due_at,tz)])}/></Panel>
  </>;
}
