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
// Existing morning/live manifest is a candidate list, not official evidence.
export function manifestSchedule(manifest,date,now){
 const v=manifest?.venues?.find(x=>x.venue==="omura"&&x.date===date&&x.open===true);
 const timestamp=Date.parse(manifest?.updatedAt),age=now.getTime()-timestamp;
 if(manifest?.date!==date||!v||!Number.isFinite(age)||age<0||age>10*60000)throw Error("stale or invalid manifest");
 const candidate={venue:"omura",date,verified:true,deadlines:v.deadlines,source:"manifest_candidate"};
 eligible(candidate,now); // validate all 12 ordered identities and times
 if(candidate.deadlines.some(r=>r.status&&!["pending","closed","finished","cancelled","postponed"].includes(r.status)))throw Error("invalid status");
 return candidate;
}
export async function collectManifest(date,now,{fetcher=fetch}={}){
 const r=await fetcher("https://raw.githubusercontent.com/sinz-collab/kyotei-ai-data/main/data/manifest.json",{cache:"no-store",signal:AbortSignal.timeout(3500)});
 if(!r.ok)throw Error("manifest HTTP "+r.status);
 const body=await r.text();if(body.length>300000)throw Error("manifest size");
 return manifestSchedule(JSON.parse(body),date,now);
}
export async function runScheduled(env,{clock=()=>new Date(),schedule=collectNationalDeadlines,baseline=collectManifest,capture=(request)=>env.COLLECTOR.fetch(request),forceOfficial=false}={}){
 const now=clock(),date=jstDate(now);
 if(!env.PILOT_DATE||date!==env.PILOT_DATE||!Number.isFinite(Number(env.PILOT_EXPIRES))||now.getTime()>=Number(env.PILOT_EXPIRES))return {state:"expired",date};
 if(!env.PROBE_KEY||!env.COLLECTOR)throw Error("missing isolated bindings");
 const scheduleStarted=clock().getTime();
 let verified,manifest_ms=null,national_ms=null,source="national";
 if(!forceOfficial){
   const began=clock().getTime();
   try{const candidate=await baseline(date,clock());if(eligible(candidate,clock()).length){verified=candidate;source="manifest_candidate";}}catch{}
   manifest_ms=clock().getTime()-began;
 }
 const official=async()=>{const began=clock().getTime();const v=await schedule("omura",date);national_ms=(national_ms??0)+clock().getTime()-began;return v;};
 if(!verified)verified=await official();
 const schedule_ms=clock().getTime()-scheduleStarted;
 const runs=[];
 const runJobs=async jobs=>{for(const r of jobs){
   const current=clock();
   if(jstDate(current)!==date||current.getTime()>=Number(env.PILOT_EXPIRES)||Date.parse(date+"T"+r.deadline+":00+09:00")<=current.getTime())continue;
   try{
     const run_id=date+"/"+r.race+"/"+current.getTime();
     const request=new Request("https://internal.invalid/capture?date="+date.replace(/-/g,"")+"&race="+r.race+"&summary=1&deadline="+encodeURIComponent(r.deadline)+"&strict_deadline=1&run_id="+encodeURIComponent(run_id),{method:"POST",headers:{"x-phase3-key":env.PROBE_KEY}});
     const response=await capture(request),body=await response.json();
     runs.push({run_id,race:r.race,deadline:r.deadline,http:response.status,state:body.capture?.state??"fetch_failed",readback:body.capture?.readback_verified===true,conditions:body.race_conditions??null,timing:body.timing??null});
   }catch(e){runs.push({race:r.race,deadline:r.deadline,state:"fetch_failed",error:String(e).slice(0,160)});}
 }
 };
 await runJobs(eligible(verified,clock()));
 // A current official race page must confirm the candidate deadline before
 // evidence is saved. On disagreement, refresh official national deadlines.
 if(source==="manifest_candidate"&&runs.some(r=>["schedule_changed","outside_capture_window","cutoff_passed","pending_time_labels","outside_window"].includes(r.state))){
   const fresh=await official();
   source="manifest_then_national";
   await runJobs(eligible(fresh,clock()).filter(r=>!runs.some(old=>old.race===r.race&&old.deadline===r.deadline&&old.readback)));
 }
 return {state:"checked",date,source,schedule_ms,manifest_ms,national_ms,runs};
}
export async function runPilotHttp(request,env){
 if(env.PILOT_HTTP!=="1"||request.method!=="POST"||new URL(request.url).pathname!=="/pilot"||!env.PROBE_KEY||request.headers.get("x-phase3-key")!==env.PROBE_KEY)return new Response("Not found",{status:404});
 try{const baseline=env.PILOT_MORNING_SCHEDULE?async()=>JSON.parse(env.PILOT_MORNING_SCHEDULE):collectManifest;const result=await runScheduled(env,{baseline});console.log("omura-phase3-scheduled",JSON.stringify(result));return Response.json(result);}
 catch(e){const result={state:"schedule_failed",error:String(e).slice(0,180)};console.log("omura-phase3-scheduled",JSON.stringify(result));return Response.json(result,{status:502});}
}
export default {fetch:runPilotHttp,async scheduled(event,env){
 if(event.cron!=="*/3 * * * *")throw Error("unexpected cron");
 try{console.log("omura-phase3-scheduled",JSON.stringify(await runScheduled(env,{forceOfficial:new Date(event.scheduledTime).getUTCMinutes()%9===0})));}catch(e){console.log("omura-phase3-scheduled",JSON.stringify({state:"schedule_failed",error:String(e).slice(0,180)}));}
}};
