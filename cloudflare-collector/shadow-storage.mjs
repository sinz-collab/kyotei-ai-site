// Shadow-only storage contract. No production writes. Requires an isolated R2 binding.
const allowed=new Set(["ashiya","biwako","fukuoka","heiwajima","karatsu","kiryu","naruto","omura","shimonoseki","toda","tokoname","wakamatsu"]);
const lanes=rows=>Array.isArray(rows)&&rows.length===6&&rows.map(r=>r.lane).sort().join(",")==="1,2,3,4,5,6";
const finite=(r,keys)=>keys.every(k=>Number.isFinite(r[k]));
export function validateSnapshot(d,kind){
 if(!d||!allowed.has(d.venue)||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!Number.isInteger(d.race_no)||d.race_no<1||d.race_no>12||!["direct","exhibition","original_exhibition"].includes(kind)||d.complete!==true||!Number.isFinite(Date.parse(d.fetched_at??"")))return false;
 if(kind==="direct")return lanes(d.data?.racers)&&lanes((d.data?.actual_entry??[]).map(lane=>({lane})))&&Number.isFinite(d.data?.wind_speed);
 const a=d.data?.entries;
 if(!lanes(a))return false;
 if(kind==="exhibition")return a.every(r=>Number.isInteger(r.player_id)&&r.player_id>=1000&&finite(r,["start_time","exhibition_time","tilt"])&&r.exhibition_time>0)&&a.map(r=>r.exhibition_course).sort().join(",")==="1,2,3,4,5,6";
 return a.every(r=>finite(r,["lap_time","turn_time","straight_time"])&&["lap_time","turn_time","straight_time"].every(k=>r[k]>0));
}
export function shadowKey(d,kind){
 if(!validateSnapshot(d,kind))throw Error("invalid snapshot");
 return "shadow/live/"+d.date+"/"+d.venue+"/"+String(d.race_no).padStart(2,"0")+"/"+kind+".json";
}
export async function saveShadow(bucket,candidate,kind){
 if(!validateSnapshot(candidate,kind))return {accepted:false,reason:"invalid_or_incomplete"};
 const key=shadowKey(candidate,kind);
 // Conditional R2 writes prevent concurrent older results from replacing newer results.
 for(let n=0;n<3;n++){
  const prior=await bucket.get(key);
  let old=null;
  if(prior){
   old=await prior.json();
   if(!validateSnapshot(old,kind)||shadowKey(old,kind)!==key)throw Error("invalid existing snapshot; manual review required");
   if(Date.parse(old.fetched_at)>=Date.parse(candidate.fetched_at))return {accepted:false,reason:"older_or_duplicate",key};
   if(kind==="exhibition"&&candidate.data.entries.some(r=>old.data.entries.find(x=>x.lane===r.lane)?.player_id!==r.player_id))return {accepted:false,reason:"racer_mismatch",key};
  }
  const onlyIf=prior?{etagMatches:prior.etag}:{etagDoesNotMatch:"*"};
  const stored=await bucket.put(key,JSON.stringify(candidate),{onlyIf,httpMetadata:{contentType:"application/json"}});
  if(stored)return {accepted:true,key};
 }
 return {accepted:false,reason:"concurrent_update"};
}
