"use client";
import { useEffect, useRef, useState } from "react";
import { Plus, Send } from "lucide-react";
import { fa, formatDate } from "@/lib/format";
import { Badge, DataTable, Empty, FieldsForm, FileLinks, Modal, Panel, UploadForm, dateCell, options, range, upload, type Field, type Row, type Submit } from "./ui";

type Props={items:Row[];actor:Row;students:Row[];sid:string;submit:Submit;refresh:()=>void};
const who=(students:Row[]):Field=>({name:"student_id",label:"دانش‌آموز",kind:"select",options:students.map(s=>[s.id,s.name]),required:true});
const title:Field={name:"title",label:"عنوان",required:true};
const description:Field={name:"description",label:"توضیحات",kind:"textarea"};
export function Appointments({items,actor,students,sid,submit}:Props) {
  const tz=actor.timezone;
  const [editor,setEditor]=useState<Row|null>(null);
  const coach=actor.role==="consultant";
  return <Panel title="جلسات مشاوره" actions={coach&&<button className="button button-primary" onClick={()=>setEditor({student_id:sid,...range(tz),status:"scheduled"})}><Plus size={17}/> جلسهٔ تازه</button>}>
    <DataTable headers={["عنوان","دانش‌آموز","زمان","وضعیت","توضیحات",...(coach?["یادداشت خصوصی","عملیات"]:[])]} rows={items.map(r=>[
      r.title,r.name,dateCell(r.starts_at,tz),<Badge key="state" value={r.status}/>,r.description,...(coach?[r.private_note||"—",<button key="edit" className="button button-secondary" onClick={()=>setEditor(r)}>ویرایش</button>]:[])
    ])}/>
    {editor&&<Modal title="جلسهٔ مشاوره" close={()=>setEditor(null)}><FieldsForm fields={[who(students),title,{name:"starts_at",label:"شروع جلسه",kind:"datetime",required:true},
      {name:"ends_at",label:"پایان جلسه",kind:"datetime",required:true},description,
      {name:"status",label:"وضعیت",kind:"select",options:options("scheduled","completed","cancelled"),required:true},
      {name:"private_note",label:"یادداشت خصوصی مشاور",kind:"textarea"}]}
      tz={tz} initial={editor} save={async v=>{await submit("appointment-save",{...v,id:editor.id});setEditor(null);}}/></Modal>}
  </Panel>;
}
export function ExamsFiles({items,actor,students,sid,submit,refresh,resources=false}:Props&{resources?:boolean}) {
  const [dialog,setDialog]=useState<Row|null>(null);
  const tz=actor.timezone;
  const coach=actor.role==="consultant";
  function openExam(row?:Row){setDialog({type:"exam",row:row??{student_id:sid,published_at:range(tz).starts_at,due_at:range(tz).ends_at}});}
  return <Panel title={resources?"کتابخانهٔ فایل":"آزمون‌ها"} actions={coach&&<button className="button button-primary" onClick={()=>resources?setDialog({type:"resource"}):openExam()}><Plus size={17}/>{resources?"بارگذاری منبع":"آزمون تازه"}</button>}>
    {resources?<DataTable headers={["عنوان","درس و مبحث","دانش‌آموز","انتشار","مهلت","دریافت"]} rows={items.map(r=>[
      <div key="title"><strong>{r.title}</strong>{r.description&&<p>{r.description}</p>}</div>,[r.subject,r.topic].filter(Boolean).join(" | ")||"—",
      r.student_name,dateCell(r.published_at,tz),dateCell(r.due_at,tz),<FileLinks key="file" files={[r]}/>])}/>
    :items.length?<div className="stack">{items.map(r=><details key={r.id} className="detail" open><summary><strong>{r.title}</strong><span>{r.name} | {r.subject}</span><span>{formatDate(r.due_at,tz)}</span></summary>
      <div className="detail-body stack"><p>{r.topic} {r.description}</p><p>مهلت {dateCell(r.due_at,tz)} | {r.submitted_at?"پاسخ‌برگ دریافت شده":"پاسخ‌برگ ثبت نشده"}</p>
      {r.score!==null&&<p className="feedback">نمره {fa(Number(r.score))} از ۱۰۰ | {r.feedback}</p>}
      <FileLinks files={r.files}/>
      <div className="toolbar">{coach?<><button className="button button-secondary" onClick={()=>openExam(r)}>ویرایش</button>
        <button className="button button-secondary" onClick={()=>setDialog({type:"exam-file",row:r})}>فایل آزمون</button>
        <button className="button button-secondary" onClick={()=>setDialog({type:"grade",row:r})}>ثبت نتیجه</button></>
        :r.accepts_answer&&Date.parse(r.due_at)>=Date.now()&&<button className="button button-secondary" onClick={()=>setDialog({type:"answer",row:r})}>بارگذاری پاسخ‌برگ</button>}</div>
      </div></details>)}</div>:<Empty/>}
    {dialog&&<Modal title={{resource:"بارگذاری منبع","exam-file":"بارگذاری فایل آزمون",answer:"بارگذاری پاسخ‌برگ",grade:"نتیجهٔ آزمون",exam:"مشخصات آزمون"}[String(dialog.type)]??"آزمون"} close={()=>setDialog(null)}>
      {dialog.type==="resource"?<FieldsForm fields={[who(students),title,{name:"subject",label:"درس"},
        {name:"topic",label:"مبحث"},description,{name:"published_at",label:"زمان انتشار",kind:"datetime",required:true},
        {name:"due_at",label:"مهلت انجام (اختیاری)",kind:"datetime"}]} initial={{student_id:sid,published_at:new Date().toISOString()}} tz={tz} label="بارگذاری" save={async(v,form)=>{
        const file=form.get("file");
        if(!(file instanceof File)||!file.size) throw new Error("فایل را انتخاب کنید.");
        const {student_id,title,...meta}=v;
        await upload(file,student_id,"resource",undefined,title,{...meta,due_at:meta.due_at||undefined});setDialog(null);refresh();
      }}><label>فایل<input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" required/></label></FieldsForm>
      :dialog.type==="exam-file"||dialog.type==="answer"?<UploadForm student={dialog.row.student_id} kind={dialog.type==="answer"?"answer":"exam"} target={dialog.row.id} done={()=>{setDialog(null);refresh();}}/>
      :<FieldsForm fields={dialog.type==="grade"?[{name:"score",label:"نمره از ۱۰۰",kind:"number",min:0,max:100,required:true},{name:"feedback",label:"بازخورد",kind:"textarea"}]:[
        who(students),title,{name:"subject",label:"درس",required:true},{name:"topic",label:"مبحث"},description,
        {name:"published_at",label:"زمان انتشار",kind:"datetime",required:true},{name:"due_at",label:"مهلت انجام",kind:"datetime",required:true},
        {name:"accepts_answer",label:"امکان بارگذاری پاسخ‌برگ",kind:"checkbox"}]} initial={dialog.row} tz={tz}
        save={async v=>{await submit(dialog.type==="grade"?"exam-grade":"exam-save",{...v,id:dialog.row.id});setDialog(null);}}/>}
    </Modal>}
  </Panel>;
}
export function Messages({items,actor,students,sid,submit,refresh,consultant}:Props&{consultant?:Row}) {
  const [thread,setThread]=useState("");
  const [query,setQuery]=useState("");
  const [announce,setAnnounce]=useState(false);
  const [recipient,setRecipient]=useState<string|null>(null);
  const [warning,setWarning]=useState("");
  const [history,setHistory]=useState<{id:string;items:Row[];more:boolean}|null>(null);
  const [loadingHistory,setLoadingHistory]=useState(false);
  const list=useRef<HTMLDivElement>(null);
  const own=actor.role==="student";
  const activeThread=items.find(r=>r.active);
  const current=recipient===null?(items.find(r=>r.id===thread)??activeThread):items.find(r=>r.active&&r.student_id===recipient);
  const currentId=current?.id;
  const recent:Row[]=current?.items??[];
  const older=history?.id===currentId?history:null;
  const recentIds=new Set(recent.map(m=>m.id));
  const visible=[...(older?.items.filter(m=>!recentIds.has(m.id))??[]),...recent];
  const lastMessageId=recent.at(-1)?.id;
  const unread=current?.unread??0;

  useEffect(()=>{
    if(!currentId||!lastMessageId||!unread) return;
    const markRead=()=>{
      if(!document.hidden) void submit("message-read",{id:currentId,through:lastMessageId}).catch(()=>{});
    };
    markRead();
    document.addEventListener("visibilitychange",markRead);
    return ()=>document.removeEventListener("visibilitychange",markRead);
  },[currentId,lastMessageId,unread,submit]);
  useEffect(()=>{
    if(list.current) list.current.scrollTop=list.current.scrollHeight;
  },[currentId,lastMessageId]);

  function selectThread(id:string) {
    setThread(id);
    setRecipient(null);
    setHistory(null);
    setWarning("");
  }
  async function loadHistory() {
    const before=visible[0]?.id;
    if(!currentId||!before) return;
    setLoadingHistory(true);
    setWarning("");
    try {
      const params=new URLSearchParams({thread:currentId,before});
      const response=await fetch("/api/work/messages?"+params,{cache:"no-store"});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error);
      setHistory({id:currentId,items:[...data.items,...visible],more:data.more});
    } catch (error) {
      setWarning((error as Error).message||"دریافت پیام‌های قدیمی انجام نشد.");
    } finally {
      setLoadingHistory(false);
    }
  }
  async function send(v:Row,form:FormData,isAnnouncement=false) {
    const ids=isAnnouncement?form.getAll("selected").map(String):
      own?[actor.id]:[recipient||current?.student_id||sid].filter(Boolean);
    if(!ids.length) throw new Error("دانش‌آموز را انتخاب کنید.");
    const result=await submit("message-send",{students:ids,text:v.text});
    const file=form.get("file");
    setWarning("");
    if (file instanceof File&&file.size&&!isAnnouncement) {
      try { await upload(file,ids[0],"message",result.id); }
      catch { setWarning("پیام ارسال شد. بارگذاری پیوست انجام نشد."); }
    }
    setAnnounce(false);
    refresh();
  }

  const name=own?(current?.name??consultant?.name):current?.name??students.find(s=>s.id===(recipient||sid))?.name;
  const canSend=current?current.active:own?consultant?.active:Boolean(recipient||sid);
  return <Panel title="پیام‌رسان خصوصی" actions={!own&&<button className="button button-primary" onClick={()=>setAnnounce(true)}><Send size={16}/> اطلاعیه</button>}>
    <div className="messenger">
      <aside className="threads">
        <label>جست‌وجوی گفتگو<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="نام مخاطب"/></label>
        {items.filter(r=>r.name.includes(query.trim())).map(r=><button key={r.id} className={r.id===currentId?"thread active":"thread"}
          aria-pressed={r.id===currentId} onClick={()=>selectThread(r.id)}>
          <span><strong>{r.name}</strong>{!r.active&&<small>بایگانی</small>}</span>
          {r.unread>0&&<span className="badge badge-progress" aria-label={fa(r.unread)+" پیام خوانده‌نشده"}>{fa(r.unread)}</span>}
        </button>)}
        {!own&&<label className="new-thread">گفتگو با دانش‌آموز<select value={recipient??""} onChange={e=>{selectThread("");setRecipient(e.target.value||null);}}>
          <option value="">انتخاب دانش‌آموز</option>
          {students.filter(s=>s.active&&(!sid||s.id===sid)).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>}
        {own&&current&&!current.active&&consultant?.active&&<button className="button button-secondary new-thread" onClick={()=>selectThread("")}>گفتگو با مشاور فعلی</button>}
      </aside>
      <div className="stack">
        {name&&<div className="chat-heading"><h3>{name}</h3>{current&&!current.active&&<span className="badge">گفتگوی بایگانی‌شده</span>}</div>}
        {visible.length?<div className="message-list" tabIndex={0} role="log" aria-label="پیام‌های گفتگو" ref={list}>
          {(older?.more??current?.more)&&<button className="button button-secondary" disabled={loadingHistory} onClick={()=>void loadHistory()}>پیام‌های قدیمی‌تر</button>}
          {visible.map((m:Row)=><article className={"message "+(m.sender_id===actor.id?"mine":"")} key={m.id}>
            <div dir="auto">{m.text}</div><FileLinks files={m.files}/><small>{dateCell(m.created_at,actor.timezone)}{m.sender_id===actor.id?(m.read_at?" | خوانده شد":" | ارسال شد"):""}</small>
          </article>)}
        </div>:<Empty>{canSend?"اولین پیام را بفرستید.":own?"گفتگوی فعالی در دسترس نیست.":"برای مشاهده یا شروع گفتگو، دانش‌آموز را انتخاب کنید."}</Empty>}
        {warning&&<p className="error" role="status">{warning}</p>}
        {canSend&&<MessageForm key={currentId??recipient??sid} send={send}/>}
      </div>
    </div>
    {announce&&<Modal title="ارسال اطلاعیه" close={()=>setAnnounce(false)}>
      <MessageForm send={(v,form)=>send(v,form,true)} extra={<div className="check-list">{students.filter(s=>s.active).map(s=>
        <label className="check" key={s.id}><input type="checkbox" name="selected" value={s.id}/>{s.name}</label>)}</div>}/>
    </Modal>}
  </Panel>;
}
function MessageForm({send,extra}:{send:(data:Row,form:FormData)=>Promise<void>;extra?:React.ReactNode}) {
  const [key,setKey]=useState(0);
  return <FieldsForm key={key} fields={[{name:"text",label:extra?"متن اطلاعیه":"پیام",kind:"textarea",required:true}]}
    tz="UTC" label="ارسال" save={async(v,f)=>{await send(v,f);setKey(key+1);}}>
      {extra??<label>پیوست اختیاری<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx"/></label>}
    </FieldsForm>;
}
export function Notices({items,actor,submit}:Props) {
  return <Panel title="اعلان‌ها" actions={items.some(n=>!n.read_at)&&<button className="button button-secondary" onClick={()=>void submit("notifications-read",{}).catch(()=>{})}>خواندن همه</button>}>
    {items.length?<div className="stack">{items.map(n=><article className="notice" key={n.id}><div><strong>{n.title}</strong><small>{dateCell(n.visible_at,actor.timezone)}</small></div>
      {n.read_at?<span className="muted">خوانده شد</span>:<button className="button button-secondary" onClick={()=>void submit("notifications-read",{id:n.id}).catch(()=>{})}>علامت خوانده‌شده</button>}</article>)}</div>:<Empty/>}
  </Panel>;
}
