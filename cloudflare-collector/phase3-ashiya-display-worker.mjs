import {collectAshiyaKaratsu} from "./ashiya-karatsu.mjs";
const origin="https://cloudflare-auth-test.kyotei-ai-site.pages.dev";
const json=(x,status=200)=>Response.json(x,{status,headers:{"access-control-allow-origin":origin,"cache-control":"no-store"}});
const key=(date,race)=>"phase3/ashiya/display-only/"+date+"/"+String(race).padStart(2,"0")+".json";
const six=a=>Array.isArray(a)&&a.length===6&&a.slice().sort((x,y)=>x-y).join(",")==="1,2,3,4,5,6";
export function verified(b,d){
 return d.venue==="ashiya"&&d.date===b.date.replace(/-/g,"")&&d.race_no===b.race&&d.complete===true&&d.before_complete===true&&six(d.before.map(x=>x.lane))&&six(d.before.map(x=>x.exhibition_course))&&six(d.original.map(x=>x.lane))&&d.before.every(x=>b.ids[x.lane-1]===x.player_id)&&d.original.every(x=>Number.isFinite(x.tilt)&&["exhibition_time","lap_time","turn_time","straight_time"].every(k=>Number.isFinite(x[k])&&x[k]>0))&&d.weather&&["wind_speed","wave_height","air_temperature","water_temperature"].every(k=>Number.isFinite(d.weather[k]))&&!!d.weather.weather&&!!d.weather.wind_direction_text;
}
export default {async fetch(request,env){
 const u=new URL(request.url);
 if(request.method==="GET"){
  const m=u.pathname.match(/^\/display\/(\d{4}-\d{2}-\d{2})\/ashiya\/(0[1-9]|1[0-2])\.json$/);
  if(!m)return json({error:"not_found"},404);
  const o=await env.SHADOW.get(key(m[1],Number(m[2])));
  return o?new Response(o.body,{headers:{"content-type":"application/json","cache-control":"no-store","access-control-allow-origin":origin}}):json({error:"not_found"},404);
 }
 if(request.method!=="POST"||u.pathname!=="/capture"||!env.PROBE_KEY||request.headers.get("x-probe-key")!==env.PROBE_KEY)return json({error:"not_found"},404);
 const b=await request.json(),now=Date.now(),today=new Date(now+9*3600000).toISOString().slice(0,10),end=Date.parse(b.date+"T"+b.deadline+":00+09:00");
 if(b.date!==today||!Number.isInteger(b.race)||b.race<1||b.race>12||!Array.isArray(b.ids)||b.ids.length!==6||!b.ids.every(Number.isInteger)||new Set(b.ids).size!==6||!Number.isFinite(end)||end-now>25*60000||!/^([a-f0-9]{40})$/.test(b.morning_commit||""))return json({state:"outside_window"},409);
 const k=key(b.date,b.race),prior=await env.SHADOW.get(k);
 if(prior){const old=await prior.json();if(old.morning_commit===b.morning_commit&&old.date===b.date&&old.race_no===b.race)return json({state:"already_stored",race:b.race,fetched_at:old.fetched_at,archive_only:old.archive_only});return json({state:"conflict"},409);}
 try{
 const d=await collectAshiyaKaratsu("ashiya",b.date.replace(/-/g,""),b.race),captured=Date.now();
 if(!verified(b,d))return json({state:"pending_or_incomplete",race:b.race,before_count:d.before?.length??0,original_count:d.original?.length??0,weather_present:!!d.weather},409);
 // This data is display-only even before the morning deadline. No official cutoff or safety flags certified.
 const record={schema:1,venue:"ashiya",date:b.date,race_no:b.race,deadline:b.deadline,morning_commit:b.morning_commit,fetched_at:new Date(captured).toISOString(),origin:"official_venue_display_exhibition",prediction_input:false,publishable:false,diagnostic_only:true,archive_only:captured>=end,official_deadline_verified:false,before:d.before,original:d.original,weather:d.weather};
 const put=await env.SHADOW.put(k,JSON.stringify(record),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
 return json({state:put?"stored":"concurrent",race:b.race,fetched_at:record.fetched_at,archive_only:record.archive_only});
 }catch(e){return json({state:"source_error",race:b.race,error:String(e)},502);}
}};
