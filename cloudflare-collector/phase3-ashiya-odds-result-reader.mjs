const origin="https://cloudflare-auth-test.kyotei-ai-site.pages.dev";
const json=(x,status=200)=>Response.json(x,{status,headers:{"access-control-allow-origin":origin,"cache-control":"no-store","x-content-type-options":"nosniff"}});
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,"0")).join("");
const finishStatus=new Set(["F","L","F艇","L艇","失","失格","転","転覆","落","落水","妨","妨害失格","不","不完走","欠","欠場","エ","エンスト","沈","沈没"]);
const validPlaces=d=>{let stopped=false;return d.entries.every((x,i)=>{if(x.place===i+1&&!stopped&&x.finish_status==null)return true;if(i>=3&&d.origin==="ashiya_official_display_result"&&x.place===null&&finishStatus.has(x.finish_status)){stopped=true;return true;}return false;});};
const six=a=>Array.isArray(a)&&a.length===6&&a.slice().sort((x,y)=>x-y).join(",")==="1,2,3,4,5,6";
export default {async fetch(req,env){
 const u=new URL(req.url),m=u.pathname.match(/^\/(odds|result|status)\/(\d{4}-\d{2}-\d{2})\/ashiya\/(0[1-9]|1[0-2])\.json$/);
 if(req.method!=="GET"||!m||u.search)return json({error:"not_found"},404);
 const [,kind,date,race]=m,prefix="phase3/ashiya/odds-result/"+date+"/"+race+"/";
 if(date!==new Date(Date.now()+9*3600000).toISOString().slice(0,10))return json({error:"not_found"},404);
 try{
 let key=prefix+(kind==="status"?"status.json":"result.json");
 if(kind==="odds"){
  const page=await env.SHADOW.list({prefix:prefix+"odds-",limit:10});
  if(page.truncated)throw Error("limit");
  const candidates=page.objects.filter(x=>/^odds-(25|10|5|2|1)\.json$/.test(x.key.slice(prefix.length))).sort((a,b)=>Number(a.key.match(/odds-(\d+)/)[1])-Number(b.key.match(/odds-(\d+)/)[1]));
  const latest=await env.SHADOW.get(prefix+"latest.json");
  if(latest&&(!candidates.length||new Date(latest.uploaded)>=new Date(candidates[0].uploaded)))key=prefix+"latest.json";else if(candidates.length)key=candidates[0].key;else return json({error:"not_found"},404);
 }
 const o=await env.SHADOW.get(key);if(!o)return json({error:"not_found"},404);
 if(o.size>20000)throw Error("size");
 const e=await o.json();if(typeof e.payload!=="string"||await hash(e.payload)!==e.sha256)throw Error("hash");
 const d=JSON.parse(e.payload);
 if(kind==="status"){if(d.schema!==1||d.date!==date||d.race!==Number(race)||d.venue!=="ashiya"||d.diagnostic_only!==true||typeof d.status!=="string"||d.status.length>160||!Number.isFinite(Date.parse(d.updated_at)))throw Error("status");return json(d);}
 const c=Date.parse(date+"T"+d.deadline+":00+09:00"),f=Date.parse(d.fetched_at),stored=new Date(o.uploaded).getTime();
 if(d.schema!==1||d.venue!=="ashiya"||d.date!==date||d.race!==Number(race)||d.prediction_input!==false||! /^[a-f0-9]{40}$/.test(d.morning_commit)||![c,f,stored].every(Number.isFinite)||f>stored||stored>Date.now())throw Error("identity");
 if(kind==="odds"){
  const updated=Date.parse(d.source_updated_at),latest=key.endsWith("/latest.json"),slot=latest?null:Number(key.match(/odds-(\d+)/)[1]);
  const timeOK=latest?f>=c-25*60000&&f<c:f>=c-slot*60000&&f<Math.min(c,c-(slot-1)*60000);
  const sourceTimeOK=(d.origin==="ashiya_official_display_odds"&&d.source_updated_at===null)||(d.origin==="official_venue_odds"&&Number.isFinite(updated)&&updated<=f&&updated>=f-60*60000);
  if(!sourceTimeOK||d.slot!==slot||!timeOK||stored>=c||Object.keys(d.odds??{}).length!==120||!Object.entries(d.odds).every(([k,v])=>/^[1-6]-[1-6]-[1-6]$/.test(k)&&new Set(k.split("-")).size===3&&typeof v==="number"&&Number.isFinite(v)&&v>=1))throw Error("odds");
 }else{
  if(!((d.origin==="official_venue_result"&&Number.isInteger(d.popularity3t)&&d.popularity3t>=1&&d.popularity3t<=120)||(d.origin==="ashiya_official_display_result"&&d.popularity3t===null&&d.source==="https://www.boatrace-ashiya.com/modules/yosou/group-odds-result.php?day="+date.replaceAll("-","")+"&race="+Number(race)+"&if=1"))||f<c+9*60000||!six(d.entries?.map(x=>x.lane))||!six(d.entries?.map(x=>x.course))||!validPlaces(d)||d.entries.some((x,i)=>!Number.isInteger(x.player_id)||!/^(?:F|L)?0?\.\d{2}$/.test(x.start_raw))||d.order?.join(",")!==d.entries.slice(0,3).map(x=>x.lane).join(",")||!Number.isSafeInteger(d.payout3t)||d.payout3t<1||!["逃げ","差し","まくり","まくり差し","抜き","恵まれ"].includes(d.kimarite))throw Error("result");
 }
 return json(d);
 }catch{return json({error:"unverified"},503);}
}};
