import type { NextRequest } from "next/server";
import writeXlsxFile from "write-excel-file/node";
import { asActor, demand, denied, fail, studentScope, uuid } from "@/lib/core";
import { statistics } from "@/lib/workspace";

export async function GET(request:NextRequest) {
  try {
    const sid=request.nextUrl.searchParams.get("student");
    const data=await asActor(request.cookies.get("pendar_session")?.value,async(db,a)=>{
      demand(a.role!=="admin",403,denied);
      if(sid) await studentScope(db,a,uuid.parse(sid));
      return statistics(db,a,sid??undefined);
    });
    const output=await writeXlsxFile([
      {sheet:"فعالیت روزانه",data:[
        ["تاریخ میلادی","مطالعهٔ گزارش‌شده (دقیقه)","تایمر (دقیقه)","تست","صحیح","بازه‌های برنامه","بازه‌های تکمیل‌شده"],
        ...data.days.map(d=>[d.day,d.minutes,d.timer_minutes,d.tests,d.correct,d.total,d.done])]},
      {sheet:"تفکیک درس",data:[["درس","مطالعه (دقیقه)","تست","صحیح"],...data.subjects.map(d=>[d.subject,d.minutes,d.tests,d.correct])]},
      {sheet:"آزمون‌ها",data:[["آزمون","نمره"],...data.results.map(r=>[r.title,Number(r.score)])]}
    ]).toBuffer();
    return new Response(new Uint8Array(output),{headers:{
      "Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition":'attachment; filename="pendar-progress.xlsx"',"Cache-Control":"private, no-store"
    }});
  }catch(error){return fail(error);}
}
