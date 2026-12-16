// Private service-bound capture Worker. Never schedules or publishes predictions.
import {captureSplit} from "./phase3-omura-split-pipeline.mjs";
import {captureOfficial} from "./omura-official-live-probe.mjs";
const jstDate=now=>new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
export async function runCapture(request,env,{clock=()=>new Date(),capture=env.SPLIT_PARSER==="1"?captureSplit:captureOfficial,log=console.log}={}){
 const u=new URL(request.url),now=clock(),date=jstDate(now),deadline=u.searchParams.get("deadline"),run_id=u.searchParams.get("run_id"),race=Number(u.searchParams.get("race"));
 if(!env.PROBE_KEY||request.headers.get("x-phase3-key")!==env.PROBE_KEY)return Response.json({error:"unauthorized"},{status:401});
 if(request.method!=="POST"||u.pathname!=="/capture"||u.searchParams.get("date")!==date.replace(/-/g,"")||!Number.isInteger(race)||race<1||race>12||!/^([01]\d|2[0-3]):[0-5]\d$/.test(deadline??"")||!run_id?.startsWith(date+"/"+race+"/")||run_id.length>80)return Response.json({error:"invalid_request"},{status:400});
 const cutoff=Date.parse(date+"T"+deadline+":00+09:00"),left=cutoff-now.getTime();
 if(env.PILOT_DATE!==date||!Number.isFinite(Number(env.PILOT_EXPIRES))||now.getTime()>=Number(env.PILOT_EXPIRES)||left<=0||left>25*60000)return Response.json({capture:{state:"outside_window"}});
 let body;
 const response=await capture(request,env,{clock,onSummary:value=>{body=value;},enableCache:false});
 // The normal capture path reports the existing object: no response clone or parse.
 if(!body){try{body=await response.clone().json();}catch{body={};}}
 log("omura-phase3-collector",JSON.stringify({run_id,race,state:body.capture?.state??"fetch_failed",readback:body.capture?.readback_verified===true,key:body.capture?.key??null,timing:body.timing??null}));
 return response;
}
export default {fetch:runCapture};
