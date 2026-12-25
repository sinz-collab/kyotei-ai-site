// Read-only projection of independently captured official source evidence.
const origin="https://cloudflare-auth-test.kyotei-ai-site.pages.dev";
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Access-Control-Allow-Origin":origin,"X-Content-Type-Options":"nosniff"}});
const six=xs=>Array.isArray(xs)&&xs.length===6&&xs.map(Number).sort((a,b)=>a-b).join(",")==="1,2,3,4,5,6";
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,"0")).join("");
export async function project(record,date,race,key){
 const {content_sha256,fetched_at,source_html_sha256,...payload}=record;
 if(payload.schema!==1||payload.venue!=="omura"||payload.date!==date||payload.race!==race||payload.origin!=="official_venue_source"||payload.engine_ready!==false||!key.endsWith("/"+content_sha256+".json")||await hash(JSON.stringify(payload))!==content_sha256||! /^[a-f0-9]{64}$/.test(source_html_sha256??""))throw Error("evidence_integrity");
 const fetched=Date.parse(fetched_at),cutoff=Date.parse(date+"T"+payload.deadline+":00+09:00"),updated=Date.parse(payload.source_updated_at);
 if(![fetched,cutoff,updated].every(Number.isFinite)||fetched<cutoff-25*60000||fetched>=cutoff||updated>fetched||fetched>Date.now())throw Error("evidence_time");
 const rows=payload.exhibition_rows?.slice(1),start=payload.start_evidence;
 if(!six(rows?.map(r=>r[0]))||!six(start?.map(x=>x.lane))||!six(start?.map(x=>x.exhibition_course))||new Set(start.map(x=>x.player_id)).size!==6||!start.every(x=>Number.isInteger(x.player_id)&&x.player_id>=1000&&x.player_id<=9999))throw Error("evidence_identity");
 const weather=payload.weather;
 if(!weather||!["air_c","water_c","wave_cm","wind_mps"].every(k=>Number.isFinite(weather[k]))||!["condition","wind_direction","relative_wind"].every(k=>typeof weather[k]==="string")||!(weather.observation_time==null||(typeof weather.observation_time==="string"&&Number.isFinite(Date.parse(weather.observation_time)))))throw Error("weather_unverified_format");
 const conditions=payload.race_conditions;
 const flags=conditions?.basis==="official_current_race_section"?{stabilizer:typeof conditions.stabilizer==="boolean"?conditions.stabilizer:null,shortened_laps:typeof conditions.shortened_laps==="boolean"?conditions.shortened_laps:null}: {stabilizer:null,shortened_laps:null};
 const entries=rows.map(r=>{const a=start.find(x=>x.lane===Number(r[0]));const measured=x=>typeof x==="string"&&x.trim()!==""&&Number.isFinite(Number(x));const missing=typeof r[3]==="string"&&r[3].normalize("NFKC").replace(/\s/g,"")==="測定不能";if(a.st_raw!==r[1]||![2,4,5,6].every(i=>measured(r[i]))||!(measured(r[3])||(missing&&flags.stabilizer===true)))throw Error("evidence_rows");return {lane:a.lane,player_id:a.player_id,exhibition_course:a.exhibition_course,start_raw:a.st_raw,exhibition_time:Number(r[2]),lap_time:missing?null:Number(r[3]),turn_time:Number(r[4]),straight_time:Number(r[5]),tilt:Number(r[6])};});
 return {date,venue:"omura",race_no:race,evidence_key:key,content_sha256,source:"official_venue_source",engine_ready:false,status:"verified_source_evidence",fetched_at,deadline:payload.deadline,source_updated_at:payload.source_updated_at,entries,...flags,weather:{condition:weather.condition,air_c:weather.air_c,water_c:weather.water_c,wave_cm:weather.wave_cm,wind_mps:weather.wind_mps,wind_direction:weather.wind_direction,relative_wind:weather.relative_wind,observation_time:weather.observation_time??null}};
}
export async function readEvidence(req,env,{clock=()=>new Date()}={}){
 if(req.method!=="GET")return json({error:"method_not_allowed"},405);
 const url=new URL(req.url),m=url.pathname.match(/^\/(source|diagnostic|archived-diagnostic|result|odds)\/(\d{4}-\d{2}-\d{2})\/omura\/(0[1-9]|1[0-2])\.json$/);
 if(!m)return json({error:"not_found"},404);
 const [,kind,date,race]=m,today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(clock());
 if(date!==today)return json({error:"not_found"},404);
 if(kind==="diagnostic"||kind==="archived-diagnostic")return readDiagnostic(url,env,date,race,clock,kind==="archived-diagnostic");
 if(kind==="result")return readResult(url,env,date,race,clock);
 if(kind==="odds")return readOdds(url,env,date,race,clock);
 try{
   const prefix="phase3/source-captures/"+date+"/omura/"+race+"/";
   const hashes=url.searchParams.getAll("sha256");
   if(hashes.length>1||(hashes.length===1&&!/^[a-f0-9]{64}$/.test(hashes[0])))return json({error:"invalid_hash"},400);
   let key;
   if(hashes.length===1)key=prefix+hashes[0]+".json";
   else{
     const page=await env.SHADOW.list({prefix,limit:100});
     if(page.truncated)return json({error:"capture_limit"},503);
     const objects=page.objects.filter(x=>/^([a-f0-9]{64})\.json$/.test(x.key.slice(prefix.length))).sort((a,b)=>new Date(b.uploaded)-new Date(a.uploaded));
     if(!objects.length)return json({error:"not_found"},404);
     key=objects[0].key;
   }
   const object=await env.SHADOW.get(key);
   if(!object)return json({error:"not_found"},404);
   return json(await project(await object.json(),date,Number(race),key));
 }catch{return json({error:"evidence_unverified"},503);}
}
export default {fetch:readEvidence};

async function readDiagnostic(url,env,date,race,clock,archived=false){
 const hashes=url.searchParams.getAll("sha256"),sha=hashes[0];
 if(hashes.length!==1||! /^[a-f0-9]{64}$/.test(sha??""))return json({error:"invalid_hash"},400);
 const key=(archived?"phase3/archived-preview-diagnostics/":"phase3/preview-diagnostics/")+date+"/omura/"+race+"/"+sha+".json";
 try{
   const obj=await env.SHADOW.get(key);
   if(!obj)return json({error:"not_found"},404);
   if(!Number.isFinite(obj.size)||obj.size>24000)return json({error:"diagnostic_unverified"},503);
   const d=await obj.json();
   const cutoff=Date.parse(date+"T"+d.deadline+":00+09:00"),fetched=Date.parse(d.source_fetched_at),prepared=Date.parse(d.prepared_at),stored=obj.uploaded instanceof Date?obj.uploaded.getTime():Date.parse(obj.uploaded);
   if(d.schema!==1||d.venue!=="omura"||d.date!==date||d.race!==Number(race)||d.evidence_sha256!==sha||d.diagnostic_only!==true||d.publishable!==false||d.status!=="verified_engine_diagnostic"||
      ![cutoff,fetched,prepared,stored].every(Number.isFinite)||fetched<cutoff-25*60000||fetched>prepared||prepared>stored||(!archived&&stored>=cutoff)||stored>clock().getTime())return json({error:"diagnostic_unverified"},503);
   if(archived){const created=Date.parse(d.archive_artifact_created_at);if(d.archive_only!==true||!Number.isFinite(created)||created<fetched||created>=cutoff||prepared>=cutoff||!/^sha256:[a-f0-9]{64}$/.test(d.archive_artifact_digest)||!Number.isSafeInteger(d.archive_run_id)||!d.omuraAttack)return json({error:"archive_unverified"},503);}
   return json(d);
 }catch{return json({error:"diagnostic_unverified"},503);}
}

async function readResult(url,env,date,race,clock){
 if(url.search)return json({error:"invalid_query"},400);
 try{
  const prefix="phase3/results/"+date+"/omura/"+race+"/",page=await env.SHADOW.list({prefix,limit:100});
  if(page.truncated)return json({error:"result_limit"},503);
  const objects=page.objects.filter(o=>/^[a-f0-9]{64}\.json$/.test(o.key.slice(prefix.length))).sort((a,b)=>new Date(b.uploaded)-new Date(a.uploaded));
  if(!objects.length)return json({error:"not_found"},404);
  const obj=await env.SHADOW.get(objects[0].key);
  if(!obj||!Number.isFinite(obj.size)||obj.size>16000)throw Error("result_size");
  const d=await obj.json(),{content_sha256,fetched_at,source,...body}=d;
  const fetchMs=Date.parse(fetched_at),cutoff=Date.parse(date+"T"+d.deadline+":00+09:00"),stored=new Date(obj.uploaded).getTime();
  if(d.schema!==1||d.venue!=="omura"||d.date!==date||d.race!==Number(race)||d.origin!=="official_venue_result"||d.prediction_input!==false||!/^[a-f0-9]{40}$/.test(d.morning_commit)||!objects[0].key.endsWith("/"+content_sha256+".json")||await hash(JSON.stringify(body))!==content_sha256||
    source!=="https://omurakyotei.jp/yosou/sp/result/?day="+date.replaceAll("-","")+"&race="+race||![fetchMs,cutoff,stored].every(Number.isFinite)||fetchMs<cutoff+9*60000||fetchMs>stored||stored>clock().getTime()||
    !Array.isArray(d.entries)||!six(d.entries.map(x=>x.lane))||!six(d.entries.map(x=>x.course))||d.entries.some((x,i)=>(x.place!==i+1&&!(i>=3&&x.place==="転"))||(i>0&&d.entries[i-1].place==="転"&&x.place!=="転")||!Number.isInteger(x.player_id)||x.player_id<1000||x.player_id>9999||typeof x.start_raw!=="string")||new Set(d.entries.map(x=>x.player_id)).size!==6||
    !Array.isArray(d.order)||d.order.join(",")!==d.entries.slice(0,3).map(x=>x.lane).join(",")||!Number.isSafeInteger(d.payout3t)||d.payout3t<=0||!Number.isInteger(d.popularity3t)||d.popularity3t<1||d.popularity3t>120||!["逃げ","差し","まくり","まくり差し","抜き","恵まれ"].includes(d.kimarite))throw Error("result_integrity");
  return json(d);
 }catch{return json({error:"result_unverified"},503);}
}

async function readOdds(url,env,date,race,clock){
 if(url.search)return json({error:"invalid_query"},400);
 try{
  const obj=await env.SHADOW.get("phase3/odds/"+date+"/omura/"+race+"/latest.json");
  if(!obj)return json({error:"not_found"},404);
  if(!Number.isFinite(obj.size)||obj.size>12000)throw Error("size");
  const d=await obj.json(),{content_sha256,...body}=d;
  const fetched=Date.parse(d.fetched_at),updated=Date.parse(d.source_updated_at),cutoff=Date.parse(date+"T"+d.deadline+":00+09:00"),stored=new Date(obj.uploaded).getTime();
  if(d.schema!==1||d.venue!=="omura"||d.date!==date||d.race!==Number(race)||d.origin!=="official_venue_odds"||d.prediction_input!==false||! /^[a-f0-9]{40}$/.test(d.morning_commit)||d.source!=="https://omurakyotei.jp/yosou/sp/odds/?day="+date.replaceAll("-","")+"&race="+race||await hash(JSON.stringify(body))!==content_sha256||![fetched,updated,cutoff,stored].every(Number.isFinite)||updated>fetched||fetched<cutoff-25*60000||fetched>=cutoff||fetched>stored||stored>=cutoff||stored>clock().getTime()||Object.keys(d.odds??{}).length!==120||!Object.entries(d.odds).every(([k,v])=>/^[1-6]-[1-6]-[1-6]$/.test(k)&&new Set(k.split("-")).size===3&&typeof v==="number"&&Number.isFinite(v)&&v>=1))throw Error("odds_integrity");
  return json(d);
 }catch{return json({error:"odds_unverified"},503);}
}
