// Isolated weather storage; observation date is not assumed from retrieval date.
const finite=(x,min,max)=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
export function weatherSnapshot(job,weather,fetched_at){
 if(!["karatsu","fukuoka"].includes(job?.venue)||!/^\d{4}-\d{2}-\d{2}$/.test(job.date)||!Number.isInteger(job.race_no)||job.race_no<1||job.race_no>12||!/^([01]\d|2[0-3]):[0-5]\d$/.test(job.deadline)||!Number.isFinite(Date.parse(fetched_at)))return null;
 const w=weather;
 if(!w||typeof w.weather!=="string"||!w.weather.trim()||typeof w.wind_direction_text!=="string"||!w.wind_direction_text.trim()||!finite(w.wind_speed,0,100)||!finite(w.wave_height,0,500)||!finite(w.air_temperature,-40,60)||!finite(w.water_temperature,-10,50))return null;
 const label=w.observation_label;
 if(typeof label!=="string")return null;
 let observation_minute=null;
 if(w.observation_phase==="current"){
   const m=label.match(/^([01]?\d|2[0-3]):([0-5]\d)現在$/);
   if(!m)return null;
   observation_minute=Number(m[1])*60+Number(m[2]);
 }else if(w.observation_phase==="post_race"&&job.venue==="karatsu"){
   const m=label.match(/^(\d{1,2})R終了時点$/);
   if(!m||Number(m[1])<1||Number(m[1])>=job.race_no)return null;
 }else return null;
 const dt=new Date(fetched_at);
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(dt);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 if(p.year+"-"+p.month+"-"+p.day!==job.date)return null;
 if(Date.parse(job.date+"T"+job.deadline+":00+09:00")<=dt.getTime())return null;
 if(observation_minute!==null&&observation_minute>Number(p.hour)*60+Number(p.minute))return null;
 return {venue:job.venue,date:job.date,race_no:job.race_no,deadline:job.deadline,fetched_at,source:"cloudflare",trigger:"scheduled",status:"observation_unverified",data:{weather:w.weather,wind_direction_text:w.wind_direction_text,wind_relative:typeof w.wind_relative==="string"?w.wind_relative:null,wind_speed:w.wind_speed,wave_height:w.wave_height,air_temperature:w.air_temperature,water_temperature:w.water_temperature,observation_label:label,observation_phase:w.observation_phase,observation_date_verified:false,stable_board:null,shortened_laps:null},eligible_for_prediction:false};
}
// Stop polling only after the immediately preceding race observation is present.
export function weatherFinalForRace(job,record){
 if(!record||record.deadline!==job.deadline||!weatherSnapshot(job,record.data,record.fetched_at))return false;
 if(job.venue==="fukuoka")return false; // Continue polling timestamped weather until cutoff.
 return job.race_no===1?record.data.observation_phase==="current":record.data.observation_phase==="post_race"&&record.data.observation_label===String(job.race_no-1)+"R終了時点";
}
export async function saveWeather(bucket,job,weather,fetched_at){
 const candidate=weatherSnapshot(job,weather,fetched_at);
 if(!candidate)return {accepted:false,reason:"missing_or_unverified_fields"};
 const key="shadow/live/"+job.date+"/"+job.venue+"/"+String(job.race_no).padStart(2,"0")+"/weather.json";
 for(let i=0;i<3;i++){
  const prior=await bucket.get(key);
  if(prior){
   const old=await prior.json();
   if(old?.venue!==job.venue||old.date!==job.date||old.race_no!==job.race_no||!Number.isFinite(Date.parse(old.fetched_at)))throw Error("weather snapshot identity mismatch");
   if(old.data?.observation_date_verified===true)return {accepted:false,reason:"preserve_verified_observation",key};
   if(Date.parse(old.fetched_at)>=Date.parse(fetched_at))return {accepted:false,reason:"older_or_duplicate",key};
   if(old.data?.observation_phase==="post_race"&&old.data.observation_label===String(job.race_no-1)+"R終了時点"&&candidate.data.observation_phase==="current")return {accepted:false,reason:"preserve_previous_race_observation",key};
   if(old.data?.observation_phase===candidate.data.observation_phase){
    const rank=s=>s.match(/^(\d{1,2}):(\d{2})現在$/)?Number(s.split(":")[0])*60+Number(s.match(/:(\d{2})/)[1]):Number(s.match(/^(\d+)R/)?.[1]);
    if(rank(old.data.observation_label??"")>rank(candidate.data.observation_label))return {accepted:false,reason:"older_observation",key};
   }
   if(JSON.stringify(old.data)===JSON.stringify(candidate.data)&&old.deadline===candidate.deadline)return {accepted:false,reason:"unchanged_observation",key};
  }
  const stored=await bucket.put(key,JSON.stringify(candidate),{onlyIf:prior?{etagMatches:prior.etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
  if(stored)return {accepted:true,key};
 }
 return {accepted:false,reason:"concurrent_update",key};
}
