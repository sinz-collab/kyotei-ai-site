import {collectAshiyaKaratsu} from "./ashiya-karatsu.mjs";
async function noticeMatches(b,env){
 // Only display evidence, never prediction admission. The confirmed full-day schedule is a sealed deployment input.
 if(env.VERIFIED_SCHEDULE){try{const d=JSON.parse(env.VERIFIED_SCHEDULE);return d.date===b.date&&d.venue==='ashiya'&&d.races.some(x=>x.race===b.race&&x.deadline===b.deadline&&x.morning_deadline===b.morning_deadline);}catch{return false;}}

 if(!b.morning_deadline||b.morning_deadline===b.deadline)return true;
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(b.deadline))return false;
 const response=await fetch("https://www.boatrace-ashiya.com/",{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(10000)});
 if(!response.ok)return false;
 const h=(await response.text()).replace(/<[^>]+>/g," ").normalize("NFKC").replace(/\s+/g,"");
 const [,month,day]=b.date.split("-").map(Number);
 return h.includes("本日"+month+"月"+day+"日")&&new RegExp("第"+b.race+"Rのスタート展示は\\d{1,2}:\\d{2}[、,]発売締切予定時刻は"+b.deadline+"となっております").test(h);
}
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"cache-control":"no-store"}});
export default {async fetch(request,env){
 if(request.method!=="POST"||request.headers.get("x-probe-key")!==env.PROBE_KEY)return new Response("Not found",{status:404});
 const b=await request.json(),archived=b.mode==="archived_first_race_diagnostic",now=Date.now(),date=new Date(now+9*3600000).toISOString().slice(0,10),end=Date.parse(b.date+"T"+b.deadline+":00+09:00");
 if(b.date!==date||!Number.isInteger(b.race)||b.race<1||b.race>12||!Array.isArray(b.ids)||b.ids.length!==6||!b.ids.every(Number.isInteger)||new Set(b.ids).size!==6||!Number.isFinite(end)||(archived?(end>now):(end<=now||end-now>25*60000)))return json({state:"outside_window"},409);
 try{
 if(!await noticeMatches(b,env))return json({state:"deadline_notice_unverified"},409);
 const d=await collectAshiyaKaratsu("ashiya",date.replace(/-/g,""),b.race,{diagnostics:true});
 if(!archived&&Date.now()>=end)return json({state:"cutoff_passed"},409);
 const match=d.before_complete&&d.before.every(r=>b.ids[r.lane-1]===r.player_id);
 const weather=d.weather&&["wind_speed","wave_height","air_temperature","water_temperature"].every(k=>Number.isFinite(d.weather[k]));
 return json({state:d.complete&&match&&weather?"exhibition_identity_verified":"pending_or_incomplete",date,race:b.race,fetched_at:new Date().toISOString(),original_count:d.original.length,before_count:d.before.length,original_complete:d.complete,before_complete:d.before_complete,registration_match:match,weather_present:!!weather,mode:archived?"archived_first_race_diagnostic":"pre_cutoff_diagnostic",diagnostic_only:true,publishable:false,structure:d.diagnostics,verified_observation:match&&d.complete&&weather?{before:d.before,original:d.original,weather:d.weather,venue_conditions:d.venue_conditions}:null});
 }catch(e){return json({state:"source_error",error:String(e)},502);}
}};
