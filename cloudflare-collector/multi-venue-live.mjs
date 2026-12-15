// Shared normalization for independent Fukuoka/Omura LIVE pilots.
// Never claim completeness from a lane-only match when identity is missing.
import {collectKyushu} from "./kyushu.mjs";
import {collectBoaters} from "./boaters.mjs";
import {validateSnapshot} from "./shadow-storage.mjs";
export function normalizeLive(job,before,original,fetched_at){
 const common={venue:job.venue,date:job.date,race_no:job.race_no,deadline:job.deadline,source:"cloudflare",trigger:"scheduled",fetched_at,complete:true};
 const lanes=a=>Array.isArray(a)&&a.length===6&&a.map(x=>x.lane).sort().join(",")==="1,2,3,4,5,6";
 if(!lanes(before)||!lanes(original))return {status:"pending_or_incomplete"};
 const b=new Map(before.map(x=>[x.lane,x]));
 if(original.some(o=>!Number.isInteger(o.player_id)||o.player_id!==b.get(o.lane)?.player_id))return {status:"identity_unverified"};
 const exhibitionTimes=before.map((x)=>x.exhibition_time??original.find(y=>y.lane===x.lane)?.exhibition_time);
 const startTimes=before.map((x)=>x.start_time);
 const competitionRank=(values,value)=>1+values.filter((candidate)=>candidate<value).length;
 const bestExhibition=Math.min(...exhibitionTimes);
 const e={...common,data:{entries:before.map((x,index)=>{const o=original.find(y=>y.lane===x.lane);const exhibition_time=exhibitionTimes[index];const start_time=startTimes[index];return {...x,exhibition_time,exhibition_rank:competitionRank(exhibitionTimes,exhibition_time),exhibition_gap:Number((exhibition_time-bestExhibition).toFixed(2)),start_raw:start_time,start_rank:competitionRank(startTimes,start_time),tilt:x.tilt??o.tilt}})}};
 const o={...common,data:{entries:original}};
 if(!validateSnapshot(e,"exhibition")||!validateSnapshot(o,"original_exhibition"))return {status:"invalid_or_incomplete"};
 return {status:"complete",exhibition:e,original_exhibition:o};
}
export async function collectMultiVenue(job){
 const supported=new Set(["ashiya","biwako","fukuoka","heiwajima","karatsu","kiryu","naruto","omura","shimonoseki","toda","tokoname","wakamatsu"]);
 if(!supported.has(job.venue)||!/^\d{4}-\d{2}-\d{2}$/.test(job.date)||!Number.isInteger(job.race_no)||job.race_no<1||job.race_no>12)throw Error("invalid job");
 let before,original,weather;
 if(job.venue==="fukuoka"){
  const d=await collectKyushu(job.venue,job.date.replace(/-/g,""),job.race_no);
  if(d.venue!==job.venue||d.date!==job.date.replace(/-/g,"")||d.race_no!==job.race_no)throw Error("identity mismatch");
  before=d.before;original=d.original;weather=d.weather;
 }else{
  const results=await Promise.allSettled(["before","original"].map(k=>collectBoaters(job.venue,job.date,job.race_no,k)));
  if(results.some(x=>x.status!=="fulfilled"))return {status:"pending_or_source_error",details:results.map(x=>x.status==="fulfilled"?{rows:x.value.rows.length}:String(x.reason))};
  const [b,o]=results.map(x=>x.value);
  if([b,o].some(x=>x.venue!==job.venue||x.date!==job.date||x.race_no!==job.race_no))throw Error("identity mismatch");
  before=b.rows;original=o.rows;weather=b.weather;
 }
 const fetched_at=new Date().toISOString();
 const normalized=normalizeLive(job,before,original,fetched_at);
 if(normalized.status!=="complete")return {...normalized,before_count:before?.length??0,original_count:original?.length??0,weather:weather??null,fetched_at};
 const ordered=[...before].sort((a,b)=>a.exhibition_course-b.exhibition_course).map(x=>x.lane);
 const direct={venue:job.venue,date:job.date,race_no:job.race_no,deadline:job.deadline,source:"cloudflare",trigger:"scheduled",fetched_at,complete:true,data:{actual_entry:ordered,entry_changed:ordered.some((lane,i)=>lane!==i+1),racers:before.map(x=>({lane:x.lane,player_id:x.player_id,name:x.name??"",tilt:x.tilt,withdrawn:false})),weather:weather?.weather??null,wind_speed:weather?.wind_speed??0,wind_direction:weather?.wind_direction??weather?.wind_direction_text??null,wave_height:weather?.wave_height??null,air_temperature:weather?.air_temperature??null,water_temperature:weather?.water_temperature??null}};
 return {...normalized,direct,before_count:before?.length??0,original_count:original?.length??0,weather:weather??null,fetched_at};
}
