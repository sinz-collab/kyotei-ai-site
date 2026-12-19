import {parseNationalDeadlines} from "./national-deadlines.mjs";
const plain=s=>s.replace(/<!--[^]*?-->|<script\b[^]*?<\/script>|<style\b[^]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim().normalize("NFKC");
export default {async fetch(req,env){
 if(req.method!=="POST"||req.headers.get("x-probe-key")!==env.PROBE_KEY)return new Response("Not found",{status:404});
 const b=await req.json(),today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 if(b.date!==today||!Number.isInteger(b.race)||b.race<1||b.race>12||!["racelist","beforeinfo"].includes(b.page))return Response.json({state:"bad_request"},{status:400});
 const url="https://www.boatrace.jp/owpc/pc/race/"+b.page+"?rno="+b.race+"&jcd=21&hd="+b.date.replace(/-/g,"");
 let r;try{r=await fetch(url,{signal:AbortSignal.timeout(12000),cache:"no-store"});}catch(e){return Response.json({state:"official_fetch_error",message:String(e).slice(0,160),page:b.page},{status:502});}
 if(new URL(r.url).hostname!=="www.boatrace.jp")return Response.json({state:"official_redirect_identity_unverified"},{status:502});
 if(!r.ok)return Response.json({state:"source_http",http:r.status,page:b.page},{status:502});
 const h=await r.text();
 if(h.length>500000)return Response.json({state:"too_large"},{status:502});
 if(b.page==="racelist"){
  try{return Response.json({state:"schedule_verified",date:b.date,race:b.race,deadline:parseNationalDeadlines(h,"ashiya",b.date).find(x=>x.race===b.race)?.deadline,fetched_at:new Date().toISOString()});}
  catch(e){return Response.json({state:"schedule_unverified",reason:String(e)});}
 }
 const visible=plain(h),terms=[...visible.matchAll(/.{0,28}(?:安定板|周回短縮|2周レース|締切予定時刻|スタート展示|水面気象情報).{0,50}/g)].slice(0,16).map(m=>m[0]);
 const selected=[...h.matchAll(/<(?:li|td|a)\b[^>]*(?:is-active|is-current|is-selected)[^>]*>[^]*?<\/(?:li|td|a)>/gi)].slice(0,20).map(m=>plain(m[0]).slice(0,160));
 const links=[...h.matchAll(/href=["']([^"']*beforeinfo[^"']*)["']/ig)].slice(0,15).map(m=>m[1]);
 return Response.json({state:"structure_only",date:b.date,race:b.race,http:r.status,fetched_at:new Date().toISOString(),size:h.length,terms,selected,links,headings:[...h.matchAll(/<h[1-4][^>]*>([^]*?)<\/h[1-4]>/gi)].map(m=>plain(m[1])).slice(0,20)});
}};
