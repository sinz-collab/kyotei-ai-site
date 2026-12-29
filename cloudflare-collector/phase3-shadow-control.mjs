// Shadow control v1: observe immutable plans and R2 artifacts. Never fetch upstream or publish predictions.
export const VENUES=["ashiya","omura","wakamatsu"];
export function jstDay(ms){return new Date(ms+9*3600000).toISOString().slice(0,10);}
export function validatePlan(p,day){
 if(!p||p.schema!==1||p.scope!=="shadow_control_observe_only"||p.date!==day||! /^[a-f0-9]{40}$/.test(p.morning_commit||""))throw Error("unverified plan");
 for(const v of VENUES){const x=p.venues?.[v];if(!x||typeof x.held!=="boolean"||!Array.isArray(x.races)||x.races.length!==(x.held?12:0))throw Error("invalid venue "+v);
  if(x.races.some((r,i)=>r.race!==i+1||! /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(r.candidate_deadline)))throw Error("invalid race "+v);
 }
 return p;
}
export function prefixes(v,d){
 if(v==="wakamatsu")return ["phase3/wakamatsu/live/"+d+"/"];
 if(v==="ashiya")return ["phase3/ashiya/display-only/"+d+"/","phase3/ashiya/engine-diagnostic/"+d+"/","phase3/ashiya/odds-result/"+d+"/"];
 if(v==="omura")return ["phase3/source-captures/"+d+"/omura/","phase3/preview-diagnostics/"+d+"/omura/","phase3/odds/"+d+"/omura/","phase3/results/"+d+"/omura/"];
 throw Error("venue");
}
export function evidence(v,d,r,keys){
 const n=String(r).padStart(2,"0"),p=prefixes(v,d),has=k=>keys.has(k),hashed=prefix=>[...keys].some(k=>k.startsWith(prefix)&&/^[a-f0-9]{64}\.json$/.test(k.slice(prefix.length)));
 if(v==="wakamatsu"){const b=p[0]+n+"/";return Object.fromEntries(["direct","exhibition","original_exhibition","prediction","odds","result"].map(k=>[k,has(b+k+".json")]));}
 if(v==="ashiya")return {live_evidence:has(p[0]+n+".json"),prediction_evidence:has(p[1]+n+".json"),odds:has(p[2]+n+"/latest.json"),result:has(p[2]+n+"/result.json")};
 return {live_evidence:hashed(p[0]+n+"/"),prediction_evidence:hashed(p[1]+n+"/"),odds:has(p[2]+n+"/latest.json"),result:hashed(p[3]+n+"/")};
}
export function observe(plan,v,keys,ms){
 const x=plan.venues[v],base={day:plan.date,venue:v,morning_commit:plan.morning_commit};
 if(!x.held)return [{...base,race:0,candidate_deadline:null,state:x.morning_status==="not_ready"?"morning_not_ready":"not_held",artifacts:{},missing:[],source_blocked:false}];
 const blocked=v==="wakamatsu"&&keys.has(prefixes(v,plan.date)[0]+"market-source-blocked.json");
 const resultBlocked=v==="wakamatsu"&&keys.has(prefixes(v,plan.date)[0]+"result-source-blocked.json");
 return x.races.map(({race,candidate_deadline,prediction_admitted})=>{
  const cut=Date.parse(plan.date+"T"+candidate_deadline+":00+09:00"),artifacts=evidence(v,plan.date,race,keys),missing=Object.keys(artifacts).filter(k=>!artifacts[k]);
  if(prediction_admitted===false){
   return {...base,race,candidate_deadline,state:artifacts.result?"result_only_complete":"result_only_pending",artifacts,missing:artifacts.result?[]:["result"],source_blocked:false};
  }
  const preMissing=missing.filter(k=>k!=="result");
  let state=missing.length===0?"artifacts_present":ms<cut-25*60000?"waiting_candidate_window":ms<cut?"candidate_live_window":ms<cut+80*60000?"after_candidate_cutoff":"needs_review";
  // No deadline authority here; missing evidence is a review signal, never permission to predict late.
  if(blocked&&preMissing.includes("odds")&&ms>=cut-25*60000)state="market_blocked";
  if(resultBlocked&&missing.includes("result")&&ms>=cut)state="result_blocked";
  return {...base,race,candidate_deadline,state,artifacts,missing,source_blocked:blocked||resultBlocked};
 });
}
const UPSERT=`INSERT INTO race_progress(day,venue,race,morning_commit,candidate_deadline,state,artifacts,missing,source_blocked,observed_at)
 SELECT json_extract(value,'$.day'),json_extract(value,'$.venue'),json_extract(value,'$.race'),json_extract(value,'$.morning_commit'),json_extract(value,'$.candidate_deadline'),json_extract(value,'$.state'),json_extract(value,'$.artifacts'),json_extract(value,'$.missing'),json_extract(value,'$.source_blocked'),?2 FROM json_each(?1) WHERE 1
 ON CONFLICT(day,venue,race) DO UPDATE SET morning_commit=excluded.morning_commit,candidate_deadline=excluded.candidate_deadline,state=excluded.state,artifacts=excluded.artifacts,missing=excluded.missing,source_blocked=excluded.source_blocked,observed_at=excluded.observed_at
 WHERE race_progress.morning_commit<>excluded.morning_commit OR race_progress.candidate_deadline IS NOT excluded.candidate_deadline OR race_progress.state<>excluded.state OR race_progress.artifacts<>excluded.artifacts OR race_progress.missing<>excluded.missing OR race_progress.source_blocked<>excluded.source_blocked`;
export async function tick(env,ms,venue){
 const day=jstDay(ms),v=venue??VENUES[Math.floor(ms/60000)%VENUES.length];
 if(!VENUES.includes(v))throw Error("invalid control venue");
 const raw=await env.SHADOW.get("phase3/control/v1/plans/"+day+".json");
 if(!raw)return {state:"waiting_morning",day,venue:v};
 const plan=validatePlan(await raw.json(),day),keys=new Set();
 if(plan.venues[v].held){for(const prefix of prefixes(v,day)){
  const page=await env.SHADOW.list({prefix,limit:1000});
  if(page.truncated)throw Error("artifact list truncated");
  for(const obj of page.objects)keys.add(obj.key);
 }}
 const rows=observe(plan,v,keys,ms);
 const at=new Date(ms).toISOString();
 if(env.CONTROL){
  await env.CONTROL.prepare(UPSERT).bind(JSON.stringify(rows),at).run();
 }else{
  // Existing shadow bucket is the fallback when D1 is not authorized. One writer per venue/day,
  // write only on changes; no official-source requests or changes to existing race objects.
  const key="phase3/control/v1/progress/"+day+"/"+v+".json",prev=await env.SHADOW.get(key),old=prev?await prev.json():null;
  if(!old||JSON.stringify(old.rows)!==JSON.stringify(rows)){
   const body=JSON.stringify({schema:1,scope:"shadow_control_observe_only",date:day,venue:v,observed_at:at,rows});
   await env.SHADOW.put(key,body);
   const check=await env.SHADOW.get(key);if(!check||await check.text()!==body)throw Error("control progress readback");
  }
 }
 return {state:"observed",day,venue:v,races:rows.length,mode:"observe_only",backend:env.CONTROL?"d1":"r2"};
}
export default {async fetch(){return new Response("Not found",{status:404});},async scheduled(event,env,ctx){ctx.waitUntil(tick(env,event.scheduledTime).then(x=>console.log(JSON.stringify(x))));}};
