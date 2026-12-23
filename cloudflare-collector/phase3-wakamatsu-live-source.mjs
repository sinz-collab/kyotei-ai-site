import {collectNationalDeadlines} from "./national-deadlines.mjs";
export default {async fetch(req,env){
 if(req.method!=="GET"||!env.PROBE_KEY||req.headers.get("x-probe-key")!==env.PROBE_KEY)return new Response("Not found",{status:404});
 const u=new URL(req.url),day=u.searchParams.get("date"),today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),race=Number(u.searchParams.get("race")),page=u.searchParams.get("page");
 if(day!==today)return new Response("Invalid day",{status:400});
 if(u.pathname==="/schedule"){try{return Response.json(await collectNationalDeadlines("wakamatsu",day));}catch(e){return new Response(String(e).slice(0,180),{status:502});}}
 if(u.pathname!=="/source"||!Number.isInteger(race)||race<1||race>12||!["beforeinfo","odds3t","raceresult","native"].includes(page))return new Response("Invalid source",{status:400});
 const native=page==="native",url=native?"https://www.wmb.jp/sp/ajax/ajax_yosou.php?"+new URLSearchParams({targetday:day.replaceAll("-",""),race:String(race),req:"cyokuzen",run:"0"}):"https://www.boatrace.jp/owpc/pc/race/"+page+"?"+new URLSearchParams({rno:String(race),jcd:"20",hd:day.replaceAll("-","")});
 try{
  const r=await fetch(url,{cache:"no-store",redirect:"manual",signal:AbortSignal.timeout(12000),headers:native?{"X-Requested-With":"XMLHttpRequest","Referer":"https://www.wmb.jp/sp/","Accept":"text/html, */*; q=0.01"}:{}});
  if(!r.ok)return new Response("upstream="+r.status,{status:502});
  if(r.url!==url)return new Response("source identity mismatch",{status:502});
  const html=await r.text();if(!html.trim()||html.length>700000)return new Response("empty/large source",{status:502});
  return Response.json({date:day,venue:"wakamatsu",race,page,source:url,fetched_at:new Date().toISOString(),html},{headers:{"Cache-Control":"no-store"}});
 }catch(e){return new Response(String(e).slice(0,180),{status:502});}
}};
