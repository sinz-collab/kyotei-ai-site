// Private service-bound parser pipeline. Archived diagnostics never write R2.
import {inspectOmura,inspectRaceConditions,inspectStart,officialPage,admitSourceCapture,storeSourceCapture} from "./omura-official-live-probe.mjs";
const json=(value,status=200)=>Response.json(value,{status,headers:{"cache-control":"no-store"}});
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,"0")).join("");
const auth=(request,env)=>!!env.PROBE_KEY&&request.headers.get("x-phase3-key")===env.PROBE_KEY;
const valid=(date,race)=>/^\d{8}$/.test(date??"")&&Number.isInteger(race)&&race>=1&&race<=12;
const service=async(binding,path,key,body)=>{
 if(!binding)throw Error("missing_parser_binding");
 const request=new Request("https://internal.invalid"+path,{method:"POST",headers:{"x-phase3-key":key},...(body===undefined?{}:{body})});
 const res=await binding.fetch(request);if(!res.ok)throw Error("parser_http_"+res.status);
 return res.json();
};
const query=(date,race,id)=>"?date="+date+"&race="+race+"&run_id="+encodeURIComponent(id);
export async function readSplitPair(env,date,race,id){
 const q=query(date,race,id);
 const [card,start]=await Promise.all([service(env.CARD,"/card"+q,env.PROBE_KEY),service(env.START,"/start"+q,env.PROBE_KEY)]);
 if(card.date!==date||card.race!==race||start.date!==date||start.race!==race||card.run_id!==id||start.run_id!==id||!card.parsed||!Array.isArray(card.ids)||!start.parsed||!/^([a-f0-9]{64})$/.test(card.sha256??""))throw Error("parser_identity_mismatch");
 return {card,start};
}
export function joinedProbe(card,start,date,race){
 return {source:card.source,date,race,http:card.http,wall_ms:card.wall_ms,html_chars:card.html_chars,...card.parsed,fetched_at:card.fetched_at,diagnostic_only:true,start_evidence:start.parsed,card_player_ids:card.ids};
}
export async function captureSplit(request,env,{clock=()=>new Date(),onSummary}={}){
 if(!auth(request,env))return json({error:"unauthorized"},401);
 const u=new URL(request.url),date=u.searchParams.get("date"),race=Number(u.searchParams.get("race")),id=u.searchParams.get("run_id"),deadline=u.searchParams.get("deadline");
 if(request.method!=="POST"||u.pathname!=="/capture"||!valid(date,race)||!id||!/^([01]\d|2[0-3]):[0-5]\d$/.test(deadline??""))return json({error:"invalid_request"},400);
 if(!env.SHADOW)return json({error:"capture_binding_missing"},503);
 const cutoff=Date.parse(date.slice(0,4)+"-"+date.slice(4,6)+"-"+date.slice(6,8)+"T"+deadline+":00+09:00"),began=clock().getTime();
 if(began>=cutoff||began<cutoff-25*60000)return json({capture:{state:"outside_window"}});
 try{
   const {card,start}=await readSplitPair(env,date,race,id);
   const probe=joinedProbe(card,start,date,race),storeStarted=clock().getTime();
   const capture=storeStarted>=cutoff?{state:"cutoff_passed"}:await storeSourceCapture(env.SHADOW,probe,"",clock(),{requireJoined:true,expectedDeadline:deadline,sourceHtmlHash:card.sha256});
   const end=clock().getTime();
   const timing={card_ms:card.wall_ms,start_ms:start.wall_ms,parallel_pair_ms:storeStarted-began,r2_ms:end-storeStarted,capture_ms:end-began,card_chars:card.html_chars,start_chars:start.html_chars,split:true,cache:null};
   const summary={capture,race_conditions:probe.race_conditions,timing};
   onSummary?.(summary);
   return json(u.searchParams.get("summary")==="1"?summary:{...probe,capture,timing});
 }catch(e){return json({error:String(e).slice(0,160)},502);}
}
export async function runParser(request,env,{fetcher=fetch,clock=()=>new Date(),log=console.log}={}){
 if(!auth(request,env))return json({error:"unauthorized"},401);
 const u=new URL(request.url),date=u.searchParams.get("date"),race=Number(u.searchParams.get("race")),id=u.searchParams.get("run_id"),role=env.ROLE;
 if(request.method!=="POST"||u.pathname!=="/"+role||!valid(date,race)||!id||id.length>100)return json({error:"invalid_request"},400);
 try{
   if(role==="diagnostic"){
     const {card,start}=await readSplitPair(env,date,race,id);
     const probe=joinedProbe(card,start,date,race);
     const admission=admitSourceCapture(probe,clock(),{requireJoined:true});
     // Never store or launch predictions from archived data, even if admission says ready.
     log("omura-split-pipeline",JSON.stringify({role,id,state:admission.state}));
     return json({probe,admission:admission.state,read_only:true});
   }
   if(role==="conditions"){
     const html=await request.text();if(html.length>400000)return json({error:"source_too_large"},413);
     const race_conditions=inspectRaceConditions(html,u.searchParams.get("verified")==="1");
     log("omura-split-pipeline",JSON.stringify({role,id}));
     return json({date,race,run_id:id,race_conditions});
   }
   if(!["card","start"].includes(role))return json({error:"invalid_role"},400);
   const source="https://omurakyotei.jp/yosou/"+(role==="start"?"start.php":"sp/syussou/")+"?day="+date+"&race="+String(race).padStart(2,"0");
   const res=await officialPage(source,role==="card",fetcher,clock);
   if(!res.ok||res.html.length>400000)return json({error:"source_unavailable"},502);
   const html=res.html;
   let result;
   if(role==="start")result={parsed:inspectStart(html,date,race)};
   else{
     const parsed=inspectOmura(html,null,{deferConditions:true});
     const verified=parsed.exhibition_values_present&&!!parsed.deadline_label&&!!parsed.update_label&&!!parsed.weather;
     const [c,sha256]=await Promise.all([service(env.CONDITIONS,"/conditions"+query(date,race,id)+"&verified="+Number(verified),env.PROBE_KEY,html),digest(html)]);
     if(c.date!==date||c.race!==race||c.run_id!==id||!Object.hasOwn(c,"race_conditions"))throw Error("conditions_identity_mismatch");
     parsed.race_conditions=c.race_conditions;
     result={parsed,sha256,ids:[...new Set([...html.matchAll(/toban=(\d{4})/g)].map(m=>Number(m[1])))]};
   }
   log("omura-split-pipeline",JSON.stringify({role,id}));
   return json({date,race,run_id:id,source,http:res.http,fetched_at:res.fetched_at,wall_ms:res.wall_ms,html_chars:html.length,...result});
 }catch(e){return json({error:String(e).slice(0,160)},502);}
}
export default {fetch:runParser};
