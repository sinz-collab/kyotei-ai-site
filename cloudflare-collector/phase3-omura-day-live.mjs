// Day-bound independent LIVE collector. First verified evidence only; prediction remains isolated.
import {runScheduled,eligible} from "./phase3-omura-scheduled.mjs";
export async function dayTick(env,now=new Date(),deps={}){
 const date=new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
 if(date!==env.PILOT_DATE||now.getTime()>=Number(env.PILOT_EXPIRES))return {state:"inactive"};
 const candidate=JSON.parse(env.DAY_SCHEDULE);
 const forceOfficial=now.getUTCMinutes()%9===0;
 if(!forceOfficial&&!eligible(candidate,now).length)return {state:"not_due"};
 const capture=async request=>{
  const u=new URL(request.url),race=Number(u.searchParams.get("race"));
  const prefix="phase3/source-captures/"+date+"/omura/"+String(race).padStart(2,"0")+"/";
  const page=await env.SHADOW.list({prefix,limit:100});
  if(page.truncated)throw Error("capture_limit");
  if(page.objects.some(o=>/^[a-f0-9]{64}\.json$/.test(o.key.slice(prefix.length))))return Response.json({capture:{state:"already_captured",readback_verified:true}});
  return env.COLLECTOR.fetch(request);
 };
 return runScheduled(env,{...deps,clock:deps.clock??(()=>new Date()),baseline:async()=>candidate,capture,forceOfficial});
}
export default {fetch(){return new Response("Not found",{status:404});},async scheduled(event,env){try{console.log("omura-day-live",JSON.stringify(await dayTick(env)));}catch(e){console.log("omura-day-live",JSON.stringify({state:"failed",reason:String(e).slice(0,160)}));throw e;}}};
