// Authenticated, validation-only Fukuoka source. Not a public proxy.
import {collectKyushu} from "./kyushu.mjs";
import {collectNationalDeadlines} from "./national-deadlines.mjs";
export default {async fetch(req,env){
 const u=new URL(req.url),date=u.searchParams.get("date"),race=Number(u.searchParams.get("race")),page=u.searchParams.get("page");
 const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 if(req.method!=="GET"||req.headers.get("x-probe-key")!==env.PROBE_KEY||date!==today||Date.now()>Number(env.EXPIRES))return new Response("Not found",{status:404});
 try{
 if(u.pathname==="/health")return Response.json({status:"ready",venue:"fukuoka",date});
 if(u.pathname==="/schedule")return Response.json(await collectNationalDeadlines("fukuoka",date));
 if(u.pathname!=="/source"||!Number.isInteger(race)||race<1||race>12||!["beforeinfo","odds3t","raceresult","native"].includes(page))return new Response("Not found",{status:404});
 const base={date,venue:"fukuoka",race,page};
 if(page==="native"){const d=await collectKyushu("fukuoka",date.replace(/-/g,""),race);return Response.json({...base,fetched_at:new Date().toISOString(),native:d});}
 const q=new URLSearchParams({jcd:"22",hd:date.replace(/-/g,""),rno:String(race)});
 const r=await fetch("https://www.boatrace.jp/owpc/pc/race/"+page+"?"+q,{cache:"no-store",signal:AbortSignal.timeout(12000)});
 if(!r.ok)return new Response("upstream="+r.status,{status:502});
 return Response.json({...base,fetched_at:new Date().toISOString(),html:await r.text()});
 }catch(e){return new Response(String(e).slice(0,250),{status:502});}
}};
