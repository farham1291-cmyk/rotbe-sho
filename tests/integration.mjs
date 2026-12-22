import { test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";

const origin=process.env.PENDAR_TEST_ORIGIN;
const adminLogin=process.env.PENDAR_TEST_ADMIN;
const adminPassword=process.env.PENDAR_TEST_PASSWORD;
const temporary="Initial-"+randomUUID();
const privatePassword="Permanent-"+randomUUID();
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR90AAAAASUVORK5CYII=","base64");
function client() {
  let cookie="";
  return async(path,{body,headers={},method=body===undefined?"GET":"POST",expected=200}={})=>{
    const value=await fetch(origin+path,{
      method,headers:{...(method==="POST"?{Origin:origin}:{}),...(cookie?{Cookie:cookie}:{}),
        ...(body!==undefined&&!Buffer.isBuffer(body)?{"Content-Type":"application/json"}:{}),...headers},
      body:body===undefined||Buffer.isBuffer(body)?body:JSON.stringify(body),redirect:"manual"
    });
    const set=value.headers.get("set-cookie");
    if(set)cookie=set.split(";")[0];
    const payload=value.headers.get("content-type")?.includes("application/json")?await value.json():Buffer.from(await value.arrayBuffer());
    assert.equal(value.status,expected,`${path} ${JSON.stringify(Buffer.isBuffer(payload)?String(payload).slice(0,200):payload)}`);
    return payload;
  };
}
const post=(client,path,body={},expected=200)=>client(path,{body,expected});
const work=(client,action,body,expected=200)=>post(client,"/api/work/"+action,body,expected);
async function password(client,current,next) {
  await post(client,"/api/auth/password",{current,next});
}
async function login(client,role,login,password) {return post(client,"/api/auth/login",{role,login,password});}

test("online workflows against PostgreSQL using separate sessions",async()=>{
  assert(origin&&adminLogin&&adminPassword,"Set PENDAR_TEST_ORIGIN, PENDAR_TEST_ADMIN and PENDAR_TEST_PASSWORD for a disposable database");
  const manager=client(),coach=client(),otherCoach=client(),student=client(),secondDevice=client(),otherStudent=client();
  await manager("/api/health");
  await manager("/api/work/students",{expected:401});
  await login(manager,"consultant",adminLogin,adminPassword);
  const adminPanel=await manager("/panel/admin/home");
  assert.ok(String(adminPanel).includes("پنل")||String(adminPanel).includes("مدیر"),"manager reaches role route");
  if (process.env.PENDAR_TEST_ADMIN_INITIAL==="true") {
    await password(manager,adminPassword,privatePassword);
    await login(manager,"consultant",adminLogin,privatePassword);
  }
  const suffix=randomUUID().slice(0,8);
  const coachLogin="coach-"+suffix;
  const registration={name:"مشاور اصلی",login:coachLogin,password:privatePassword};
  await post(coach,"/api/auth/register",registration);
  await post(client(),"/api/auth/register",registration,409);
  const c1=(await manager("/api/work/consultants")).items.find(account=>account.login===coachLogin);
  assert.ok(c1);
  const c2=await work(manager,"account-create",{name:"مشاور دوم",role:"consultant",login:"coach2-"+suffix,password:temporary});
  await login(otherCoach,"consultant",c2.login,temporary);
  await otherCoach("/api/work/students",{expected:403});
  await password(otherCoach,temporary,privatePassword);
  await work(coach,"profile",{name:"مشاور اصلی",title:"مشاور تحصیلی",timezone:"Asia/Tehran"});

  const mobile=()=>"+989"+String(randomInt(100000000,1000000000));
  const s1=await work(coach,"account-create",{name:"دانش‌آموز اول",role:"student",login:mobile(),password:temporary,grade:"یازدهم"});
  const s2=await work(otherCoach,"account-create",{name:"دانش‌آموز دوم",role:"student",login:mobile(),password:temporary});
  await work(coach,"account-create",{name:"تکراری",role:"student",login:s1.login,password:temporary},409);
  await post(student,"/api/auth/login",{role:"student",login:s1.login,password:privatePassword},401);
  assert.deepEqual(await login(student,"student",s1.login,temporary),{ok:true});
  await student("/api/work/home");
  await login(secondDevice,"student",s1.login,temporary);
  await login(otherStudent,"student",s2.login,temporary);
  assert.equal((await student("/api/work/consultant")).profile.id,c1.id);
  const avatar=await coach("/api/files",{body:png,expected:201,headers:{"X-Student":c1.id,"X-Kind":"consultant-avatar","X-Target":c1.id,"X-Title":"Avatar"}});
  assert.equal((await student("/api/work/consultant")).profile.avatar,avatar.id);
  assert.ok((await student("/api/files/"+avatar.id+"?inline")).equals(png));
  await otherStudent("/api/files/"+avatar.id+"?inline",{expected:404});
  await work(student,"account-create",{name:"غیرمجاز",role:"student",login:mobile(),password:temporary},403);
  await student("/api/work/home?student="+s2.id,{expected:404});
  await coach("/api/work/file?student="+s2.id,{expected:404});
  await otherCoach("/api/work/file?student="+s1.id,{expected:404});
  await manager("/api/work/file?student="+s1.id,{expected:403});
  await work(coach,"note-add",{student_id:s1.id,text:"یادداشت خصوصی"});
  assert.equal((await coach("/api/work/file?student="+s1.id)).notes.length,1);
  await student("/api/work/file?student="+s1.id,{expected:403});

  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const starts_at=day+"T09:00:00+03:30";
  const ends_at=day+"T10:00:00+03:30";
  const plan=await work(coach,"plan-create",{student_id:s1.id,title:"برنامهٔ واقعی",start_day:day,end_day:day});
  const block=await work(coach,"block-save",{plan_id:plan.id,subject:"ریاضی",topic:"تابع",starts_at,ends_at});
  await work(coach,"block-save",{plan_id:plan.id,subject:"ریاضی",starts_at,ends_at},409);
  assert.deepEqual((await student("/api/work/plans")).items,[]);
  await work(coach,"plan-publish",{id:plan.id});
  assert.equal((await secondDevice("/api/work/plans")).items[0].blocks[0].id,block.id);
  await work(otherStudent,"block-status",{id:block.id,status:"done"},404);
  await work(student,"block-status",{id:block.id,status:"done"});
  const calendarQuery="?start="+encodeURIComponent(day+"T00:00:00+03:30")+"&end="+encodeURIComponent(day+"T23:59:59+03:30");
  const timeline=await secondDevice("/api/work/calendar"+calendarQuery);
  assert.ok(timeline.items.some(e=>e.id===block.id));
  await work(coach,"block-save",{id:block.id,plan_id:plan.id,subject:"ریاضی",topic:"تابع و دامنه",starts_at,ends_at});
  assert.ok((await student("/api/work/calendar"+calendarQuery)).items.some(e=>e.description==="تابع و دامنه"));
  assert.equal((await coach("/api/work/plans")).items[0].versions.length,2);

  const items=[{subject:"ریاضی",topic:"تابع",starts_at,ends_at,correct:8,incorrect:1,skipped:1,pages:3,focus:4,status:"done"}];
  const report=await work(student,"report-save",{day,items,submit:false});
  assert.deepEqual((await coach("/api/work/reports")).items,[]);
  const upload=(c,kind,target,title)=>c("/api/files",{body:png,expected:201,headers:{"X-Student":s1.id,"X-Kind":kind,"X-Target":target,"X-Title":encodeURIComponent(title)}});
  const receipt=await upload(student,"report",report.id,"پیوست گزارش");
  await coach("/api/files/"+receipt.id,{expected:404});
  await work(student,"report-save",{day,items,submit:true});
  assert.equal((await coach("/api/work/reports")).items[0].items[0].correct,8);
  assert.ok((await coach("/api/files/"+receipt.id)).equals(png));
  await work(coach,"report-review",{id:report.id,status:"returned",feedback:"اصلاح مورد نیاز"});
  assert.equal((await secondDevice("/api/work/reports")).items[0].feedback,"اصلاح مورد نیاز");
  await work(student,"report-save",{day,items,submit:true});
  await work(coach,"report-review",{id:report.id,status:"approved",feedback:"تأیید نهایی"});
  await work(student,"report-save",{day,items,submit:true},409);
  const progress=await secondDevice("/api/work/progress");
  assert.equal(progress.days.at(-1).minutes,60);
  assert.equal(progress.days.at(-1).tests,10);
  assert.equal((await student("/api/export")).subarray(0,2).toString(),"PK");
  const personal=await student("/api/privacy");
  assert.equal(personal.account.id,s1.id);
  assert.equal(personal.account.password_hash,undefined);
  assert.equal(personal.private_notes,undefined);
  assert.equal(personal.reports[0].id,report.id);

  const timer=await work(student,"timer-start",{kind:"study",subject:"ریاضی",minutes:5});
  await work(student,"timer-change",{id:timer.id,command:"pause"});
  await work(student,"timer-change",{id:timer.id,command:"resume"});
  await work(student,"timer-change",{id:timer.id,command:"finish"});
  assert.ok((await coach("/api/work/timer")).items[0].ended_at);

  const chat=await work(coach,"message-send",{students:[s1.id],text:"سلام دانش‌آموز"});
  const messageFile=await upload(coach,"message",chat.id,"ضمیمه");
  const threads=await secondDevice("/api/work/messages");
  await work(student,"message-read",{id:threads.items[0].id});
  await work(student,"message-send",{students:[s1.id],text:"سلام مشاور"});
  assert.equal((await coach("/api/work/messages")).items[0].items.length,2);
  assert.ok((await student("/api/files/"+messageFile.id)).equals(png));
  await otherStudent("/api/files/"+messageFile.id,{expected:404});

  const exam=await work(coach,"exam-save",{student_id:s1.id,title:"آزمون هفتگی",subject:"ریاضی",
    published_at:new Date(Date.now()-60000).toISOString(),due_at:new Date(Date.now()+3600000).toISOString(),accepts_answer:true});
  const examFile=await upload(coach,"exam",exam.id,"سؤال آزمون");
  await upload(student,"answer",exam.id,"پاسخ‌برگ");
  await work(coach,"exam-grade",{id:exam.id,score:87,feedback:"آفرین"});
  assert.equal(Number((await secondDevice("/api/work/exams")).items[0].score),87);
  assert.ok((await secondDevice("/api/files/"+examFile.id)).equals(png));
  await otherCoach("/api/files/"+examFile.id,{expected:404});
  const event=await work(coach,"event-save",{student_id:s1.id,title:"کلاس هفتگی",kind:"class",starts_at,ends_at,repeats:2});
  assert.ok((await student("/api/work/calendar"+calendarQuery)).items.some(e=>e.id===event.id));
  await work(coach,"appointment-save",{student_id:s1.id,title:"جلسهٔ مشاوره",status:"scheduled",starts_at,ends_at});
  assert.ok((await student("/api/work/notifications")).items.length>0);
  await work(student,"notifications-read");
  assert.ok((await student("/api/work/notifications")).items.every(n=>n.read_at));

  await work(manager,"account-assign",{id:s1.id,consultant_id:c2.id});
  assert.equal((await secondDevice("/api/work/consultant")).profile.id,c2.id);
  await coach("/api/work/file?student="+s1.id,{expected:404});
  await coach("/api/files/"+examFile.id,{expected:404});
  assert.equal((await secondDevice("/api/work/messages")).items[0].active,false);
  await work(manager,"account-state",{id:s1.id,active:false});
  await secondDevice("/api/work/home",{expected:401});
  await work(manager,"account-state",{id:s1.id,active:true});
  await login(secondDevice,"student",s1.login,temporary);
  assert.equal((await secondDevice("/api/work/progress")).days.at(-1).minutes,60);
  await secondDevice("/api/work/notifications-read",{body:{},headers:{Origin:"https://other.invalid"},expected:403});
});
