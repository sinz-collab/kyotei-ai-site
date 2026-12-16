// Bounded shadow collector. Only source evidence; never publishes predictions.
import {collectNationalDeadlines} from "./national-deadlines.mjs";
// Japan has no daylight saving time; avoid Intl allocation on each scheduled check.
const jstDate=now=>new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
export function eligible(schedule,now){
 const date=jstDate(now);
 if(schedule?.venue!=="omura"||schedule.date!==date||schedule.verified!==true||!Array.isArray(schedule.deadlines)||schedule.deadlines.length!==12)throw Error("unverified schedule");
 if(!schedule.deadlines.every((r,i)=>r.race===i+1&&/^([01]\d|2[0-3]):[0-5]\d$/.test(r.deadline)&&(!i||r.deadline>schedule.deadlines[i-1].deadline)))throw Error("invalid schedule");
 return schedule.deadlines.filter(r=>{
   const cutoff=Date.parse(date+"T"+r.deadline+":00+09:00"),left=cutoff-now.getTime();
   return left>0&&left<=25*60000&&!["closed","finished","cancelled","postponed"].includes(r.status);
 });
}
export async function runScheduled(env,{clock=()=>new Date(),schedule=collectNationalDeadlines,capture=(request)=>env.COLLECTOR.fetch(request)}={}){
 const now=clock(),date=jstDate(now);
 if(!env.PILOT_DATE||date!==env.PILOT_DATE||!Number.isFinite(Number(env.PILOT_EXPIRES))||now.getTime()>=Number(env.PILOT_EXPIRES))return {state:"expired",date};
 if(!env.PROBE_KEY||!env.COLLECTOR)throw Error("missing isolated bindings");
 const scheduleStarted=clock().getTime();
 const verified=await schedule("omura",date);
 const schedule_ms=clock().getTime()-scheduleStarted;
 const jobs=eligible(verified,clock()),runs=[];
 for(const r of jobs){
   const current=clock();
   if(jstDate(current)!==date||current.getTime()>=Number(env.PILOT_EXPIRES)||Date.parse(date+"T"+r.deadline+":00+09:00")<=current.getTime())continue;
   try{
     const run_id=date+"/"+r.race+"/"+current.getTime();
     const request=new Request("https://internal.invalid/capture?date="+date.replace(/-/g,"")+"&race="+r.race+"&summary=1&deadline="+encodeURIComponent(r.deadline)+"&run_id="+encodeURIComponent(run_id),{method:"POST",headers:{"x-phase3-key":env.PROBE_KEY}});
     const response=await capture(request),body=await response.json();
     runs.push({run_id,race:r.race,deadline:r.deadline,http:response.status,state:body.capture?.state??"fetch_failed",readback:body.capture?.readback_verified===true,conditions:body.race_conditions??null,timing:body.timing??null});
   }catch(e){runs.push({race:r.race,deadline:r.deadline,state:"fetch_failed",error:String(e).slice(0,160)});}
 }
 return {state:"checked",date,schedule_ms,runs};
}
export default {async fetch(){return new Response("Not found",{status:404});},async scheduled(event,env){
 if(event.cron!=="*/3 * * * *")throw Error("unexpected cron");
 try{console.log("omura-phase3-scheduled",JSON.stringify(await runScheduled(env)));}catch(e){console.log("omura-phase3-scheduled",JSON.stringify({state:"schedule_failed",error:String(e).slice(0,180)}));}
}};
