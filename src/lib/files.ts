import { randomUUID } from "node:crypto";
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import { asActor, audit, coach, demand, denied, localAuth, missing, short, student, studentScope, uuid, type Actor, type DB } from "./core";

const maximum=8*1024*1024;
const fileMeta=z.object({student_id:uuid,title:short,kind:z.enum(["resource","exam","answer","message","report","avatar","consultant-avatar"]),target_id:uuid.optional()});
const mimes:Record<string,string>={pdf:"application/pdf",jpg:"image/jpeg",png:"image/png",
  docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"};
let s3:S3Client|undefined;
function storage() {
  const bucket=process.env.S3_BUCKET;
  if (!bucket) return null;
  s3 ??=new S3Client({region:process.env.AWS_REGION || "us-east-1",endpoint:process.env.S3_ENDPOINT || undefined,
    forcePathStyle:process.env.S3_FORCE_PATH_STYLE==="true"});
  return {client:s3,bucket};
}
function disposition(name:string) { return "attachment; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16)); }
export async function saveFile(request:Request,raw:string|undefined) {
  const v=fileMeta.parse({
    student_id:request.headers.get("x-student"),
    title:decodeURIComponent(request.headers.get("x-title") ?? ""),
    kind:request.headers.get("x-kind"),
    target_id:request.headers.get("x-target") || undefined
  });
  const reader=request.body?.getReader();
  demand(reader,400,"فایل را انتخاب کنید.");
  const cloud=storage();
  demand(cloud || localAuth(),503,"فضای ذخیره‌سازی خصوصی تنظیم نشده است.");
  const authorized=await asActor(raw,async(db,a)=>{await checkFileTarget(db,a,v);return a.id;});
  const chunks:Uint8Array[]=[];
  let size=0;
  for(;;) {
    const part=await reader.read();
    if(part.done) break;
    size+=part.value.byteLength;
    if(size>maximum) { await reader.cancel(); demand(false,413,"حداکثر حجم فایل ۸ مگابایت است."); }
    chunks.push(part.value);
  }
  demand(size>0,400,"فایل خالی است.");
  const body=Buffer.concat(chunks,size);
  const detected=await fileTypeFromBuffer(body).catch(()=>undefined);
  demand(detected && Object.hasOwn(mimes,detected.ext),415,"فایل PDF، JPG، PNG، DOCX یا XLSX انتخاب کنید.");
  demand(!v.kind.endsWith("avatar") || detected.ext==="jpg" || detected.ext==="png",415,"تصویر PNG یا JPG انتخاب کنید.");
  const id=randomUUID();
  const name=v.title.replace(/[\/\\\x00-\x1f]/g,"-")+"."+detected.ext;
  const mime=mimes[detected.ext];
  const key=cloud?"uploads/"+id:null;
  if (cloud && key) await cloud.client.send(new PutObjectCommand({Bucket:cloud.bucket,Key:key,Body:body,ContentType:mime, ContentDisposition:disposition(name)}));
  try {
    return await asActor(raw,async(db,a)=>{
      demand(a.id===authorized,403,denied);
      await checkFileTarget(db,a,v);
      await db.query(`INSERT INTO files(id,student_id,owner_id,kind,target_id,name,title,mime,bytes,body,object_key)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[id,v.kind==="consultant-avatar"?null:v.student_id,a.id,v.kind,v.target_id??null,name,v.title,mime,size,key?null:body,key]);
      if (v.kind==="answer") await db.query(`INSERT INTO exam_results(exam_id,student_id,submitted_at) VALUES($1,$2,now())
        ON CONFLICT(exam_id) DO UPDATE SET submitted_at=now()`,[v.target_id,v.student_id]);
      await audit(db,a.id,"file_uploaded",v.student_id);
      return {id,name};
    });
  } catch (error) {
    if (cloud && key) await cloud.client.send(new DeleteObjectCommand({Bucket:cloud.bucket,Key:key})).catch(()=>console.error("PENDAR storage cleanup failed"));
    throw error;
  }
}
async function checkFileTarget(db:DB,a:Actor,v:z.infer<typeof fileMeta>) {
  if(v.kind==="consultant-avatar") {
    coach(a);
    demand(v.student_id===a.id && v.target_id===a.id,403,denied);
    return;
  }
  await studentScope(db,a,v.student_id);
  if (["resource","exam"].includes(v.kind)) coach(a);
  if (["answer","report"].includes(v.kind)) student(a);
  if (v.kind==="resource") return;
  if (v.kind==="avatar") {
    demand(v.student_id===v.target_id,400,"شناسهٔ تصویر نامعتبر است.");
    return;
  }
  demand(v.target_id,400,"ابتدا رکورد مربوط را ذخیره کنید.");
  const values=[v.target_id,v.student_id];
  let result;
  if (v.kind==="exam" || v.kind==="answer") {
    result=await db.query(`SELECT id FROM exams WHERE id=$1 AND student_id=$2 AND
      ($3::boolean=false OR (accepts_answer AND published_at<=now() AND due_at>=now()))`,[...values,v.kind==="answer"]);
  } else if (v.kind==="report") {
    result=await db.query("SELECT id FROM daily_reports WHERE id=$1 AND student_id=$2 AND status IN ('draft','returned')",values);
  } else {
    result=await db.query(`SELECT m.id FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.id=$1 AND c.student_id=$2
      AND m.sender_id=$3 AND pendar.conversation_open(c.id)`,[...values,a.id]);
  }
  demand(result.rowCount,404,missing);
}
export async function downloadFile(db:DB,a:Actor,id:string,inline:boolean) {
  const {rows}=await db.query("SELECT * FROM files WHERE id=$1",[id]);
  const file=rows[0];
  demand(file,404,missing);
  await audit(db,a.id,"file_downloaded",file.student_id??file.owner_id);
  const canInline=inline && file.kind.endsWith("avatar");
  if(file.object_key) {
    const cloud=storage();
    demand(cloud,503,"فضای ذخیره‌سازی در دسترس نیست.");
    if (!canInline) return Response.redirect(await getSignedUrl(cloud.client,new GetObjectCommand({
      Bucket:cloud.bucket,Key:file.object_key,ResponseContentDisposition:disposition(file.name),ResponseCacheControl:"private, no-store"
    }),{expiresIn:60}),302);
    const object=await cloud.client.send(new GetObjectCommand({Bucket:cloud.bucket,Key:file.object_key}));
    file.body=await object.Body?.transformToByteArray();
  }
  return new Response(new Uint8Array(file.body),{headers:{
    "Content-Type":file.mime,"Content-Disposition":canInline?"inline":disposition(file.name),
    "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
  }});
}
