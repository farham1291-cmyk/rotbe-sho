"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDownToLine, Inbox, X } from "lucide-react";
import { formatDate, fa, gregorian, jalali, localStamp, todayIn, utcStamp } from "@/lib/format";
import { call } from "./login-form";

export type Row=Record<string,any>;
export type Field={name:string;label:string;kind?:"text"|"password"|"number"|"checkbox"|"textarea"|"select"|"date"|"datetime"|"email";options?:[string,string][];required?:boolean; min?:number;max?:number};
export type Submit=(action:string,data:Row)=>Promise<Row>;
export const statusLabels:Record<string,string>={pending:"در انتظار",progress:"در حال انجام",partial:"نیمه‌تمام",done:"انجام شد",missed:"انجام نشد",draft:"پیش‌نویس",submitted:"در انتظار بررسی",approved:"تأیید شد",returned:"نیاز به اصلاح",scheduled:"برنامه‌ریزی شده",completed:"انجام شد",cancelled:"لغو شد",study:"مطالعه",short:"استراحت کوتاه",long:"استراحت بلند",exam:"آزمون",appointment:"جلسه",class:"کلاس",deadline:"مهلت تحویل",reminder:"یادآوری",personal:"رویداد شخصی",export:"دریافت اطلاعات",correction:"اصلاح اطلاعات",deletion:"حذف حساب"};
export const options=(...keys:string[]):[string,string][]=>keys.map(key=>[key,statusLabels[key]??key]);
export function FieldInput({field,value,tz}:{field:Field;value?:unknown;tz:string}) {
  const {name,label,kind="text",required=false,options,min,max}=field;
  const initial=value==null?"":String(value);
  let display=initial;
  if (kind==="date" && initial) display=jalali(initial);
  if (kind==="datetime" && initial) display=localStamp(initial,tz);
  if (kind==="checkbox") return <label className="check"><input name={name} type="checkbox" defaultChecked={Boolean(value)}/>{label}</label>;
  return <label>{label}{kind==="select"?<select name={name} defaultValue={initial} required={required}>
    <option value="" disabled={required}>انتخاب کنید</option>{options?.map(([key,title])=><option key={key} value={key}>{title}</option>)}</select>
    :kind==="textarea"?<textarea name={name} defaultValue={display} required={required} rows={3} maxLength={6000}/>
    :<input name={name} type={kind==="date"||kind==="datetime"?"text":kind} defaultValue={display}
      dir={["date","datetime","password","email","number"].includes(kind)?"ltr":undefined}
      placeholder={kind==="date"?"۱۴۰۵/۱۰/۰۱":kind==="datetime"?"۱۴۰۵/۱۰/۰۱ ۱۶:۳۰":undefined}
      min={min} max={max} minLength={kind==="password"?12:undefined} maxLength={kind==="password"?160:undefined}
      autoComplete={kind==="password"?"new-password":undefined} required={required}/>}</label>;
}
export function readFields(form:FormData,fields:Field[],tz:string,prefix="") {
  return Object.fromEntries(fields.map(field=>{
    const value=String(form.get(prefix+field.name)??"");
    const type=field.kind;
    return [field.name,type==="checkbox"?form.has(prefix+field.name):type==="number"?(value===""?null:Number(value)):
      type==="date"&&value?gregorian(value):type==="datetime"&&value?utcStamp(value,tz):type==="select"&&!value?undefined:value];
  }));
}
export function FieldsForm({fields,initial={},tz,save,label="ذخیره",children}:{fields:Field[];initial?:Row;tz:string;save:(data:Row,form:FormData)=>Promise<unknown>;label?:string;children?:ReactNode}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    setBusy(true);setError("");
    try { await save(readFields(form,fields,tz),form); }
    catch (error) { setError((error as Error).message); }
    finally {setBusy(false);}
  }
  return <form method="post" className="stack" onSubmit={submit}><div className="fields">{fields.map(field=>
    <FieldInput key={field.name} field={field} value={initial[field.name]} tz={tz}/>)}</div>
    {children}{error&&<p className="error" role="alert">{error}</p>}
    <div><button className="button button-primary" disabled={busy}>{busy?"در حال ذخیره…":label}</button></div>
  </form>;
}
export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return ()=>dialog?.close();},[]);
  return <dialog ref={ref} className="dialog" aria-label={title} onCancel={e=>{e.preventDefault();close();}}><header><h2>{title}</h2><button className="icon-btn" onClick={close} aria-label="بستن"><X size={20}/></button></header>{children}</dialog>;
}
export function Empty({children="هنوز موردی ثبت نشده است."}:{children?:ReactNode}) {
  return <div className="empty"><Inbox size={24}/><p>{children}</p></div>;
}
export function Badge({value}:{value:string}) {return <span className={"badge badge-"+value}>{statusLabels[value]??value}</span>;}
export function Panel({title,actions,children}:{title:string;actions?:ReactNode;children:ReactNode}) {
  return <section className="panel"><div className="panel-head"><h2>{title}</h2>{actions}</div>{children}</section>;
}
export function FileLinks({files=[]}:{files?:Row[]}) {
  return <div className="file-links">{files.map(f=><a key={f.id} href={"/api/files/"+f.id}><ArrowDownToLine size={15}/>{f.name}</a>)}</div>;
}
export async function upload(file:File,student:string,kind:string,target?:string,title?:string,metadata?:Row) {
  const headers:Record<string,string>={"X-Student":student,"X-Kind":kind,"X-Title":encodeURIComponent(title||file.name.replace(/\.[^.]+$/,""))};
  if (target) headers["X-Target"]=target;
  if (metadata) headers["X-Resource"]=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(metadata))));
  const r=await fetch("/api/files",{method:"POST",headers,body:file});
  const data=await r.json();
  if(!r.ok) throw new Error(data.error);
  return data;
}
export function UploadForm({student,kind,target,done,image=false}:{student:string;kind:string;target?:string;done:()=>void;image?:boolean}) {
  return <FieldsForm fields={[]} tz="UTC" label="بارگذاری فایل" save={async(_v,form)=>{
    const file=form.get("file");
    if(!(file instanceof File)||!file.size) throw new Error("فایل را انتخاب کنید.");
    await upload(file,student,kind,target,String(form.get("title")||""));done();
  }}><label>انتخاب فایل<input name="file" type="file" accept={image?".jpg,.jpeg,.png":".pdf,.jpg,.jpeg,.png,.docx,.xlsx"} required/></label>
  {!image&&<label>عنوان فایل<input name="title" maxLength={150}/></label>}</FieldsForm>;
}
export function range(tz:string,day?:string) {
  const date=day||todayIn(tz);
  return {starts_at:utcStamp(jalali(date)+" 16:00",tz),ends_at:utcStamp(jalali(date)+" 17:00",tz)};
}
export function metrics(values:[string,number|string,ReactNode?][]) {
  return <div className="metric-grid">{values.map(([label,value,icon])=><article className="metric" key={label}>
    {icon&&<span className="metric-icon">{icon}</span>}<p>{label}</p><strong>{typeof value==="number"?fa(value):value}</strong></article>)}</div>;
}
export function DataTable({headers,rows,empty}:{headers:string[];rows:ReactNode[][];empty?:string}) {
  if(!rows.length) return <Empty>{empty}</Empty>;
  return <div className="table-scroll"><table><thead><tr>{headers.map(head=><th key={head}>{head}</th>)}</tr></thead>
    <tbody>{rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>;
}
export function dateCell(v:string,tz:string){return formatDate(v,tz,true);}
export const mutate:Submit=(action,data)=>call("/api/work/"+action,data);
