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
 if(b.admit===true){
  const final=new URL(r.url),day=b.date.replace(/-/g,"");
  const same=final.hostname==="www.boatrace.jp"&&final.pathname.endsWith("/beforeinfo")&&final.searchParams.get("rno")===String(b.race)&&final.searchParams.get("jcd")==="21"&&final.searchParams.get("hd")===day;
  const md=b.date.match(/^\d{4}-(\d\d)-(\d\d)$/),label=Number(md[1])+"月"+Number(md[2])+"日";
  const ts=selected.filter(x=>/^\d{2}:\d{2}$/.test(x));
  const expected=b.starts,rows=visible.match(/スタート展示 コース 並び ST\s+((?:[1-6]\s+(?:F|L)?0?\.\d{2}\s+){6})水面/);
  const entries=rows?[...rows[1].matchAll(/([1-6])\s+((?:F|L)?0?\.\d{2})/g)].map(m=>[Number(m[1]),m[2].replace(/^0(?=\.)/,"")]):[];
  const heading=[...h.matchAll(/<h[1-4][^>]*>([^]*?)<\/h[1-4]>/gi)].map(m=>plain(m[1]));
  const distance=heading.filter(x=>/\b(?:1800|1200)m\b/.test(x));
  const cutoff=Date.parse(b.date+"T"+b.deadline+":00+09:00");
  const checked=Date.now();
  if(!same||!selected.some(x=>x.includes(label))||ts.length!==1||ts[0]!==b.deadline||!selected.includes("直前情報")||distance.length!==1||!Array.isArray(expected)||JSON.stringify(entries)!==JSON.stringify(expected)||!Number.isFinite(cutoff)||checked>=cutoff||checked<cutoff-25*60000||!/^([a-f0-9]{64})$/.test(b.display_sha256??""))return Response.json({state:"conditions_identity_unverified",selected,entries,distance});
  // Include text in relevant alternative labels, not just visible text. Ambiguity fails closed.
  const labelText=[...h.matchAll(/(?:alt|title)=["']([^"']*(?:安定板|周回短縮)[^"']*)["']/g)].map(m=>m[1]).join(" ");
  const flagText=visible+" "+labelText;
  const stabilizer=/安定板/.test(flagText)?(/安定板\s*(?:を\s*)?(?:使用|装着)/.test(flagText)&&!/安定板\s*(?:非使用|不使用|使用なし|なし|使用しない)/.test(flagText)?true:null):false;
  const lap=distance[0].includes("1200m")?true:/周回短縮|2\s*周(?:レース|回)/.test(flagText)?null:distance[0].includes("1800m")?false:null;
  if(stabilizer===null||lap===null)return Response.json({state:"ambiguous_conditions",terms,distance});
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(h))),x=>x.toString(16).padStart(2,"0")).join("");
  return Response.json({status:"verified_official_race_conditions",venue:"ashiya",date:b.date,race_no:b.race,deadline:b.deadline,official_deadline_verified:true,display_sha256:b.display_sha256,conditions_sha256:sha,stabilizer,lap_shortened:lap,fetched_at:new Date(checked).toISOString(),source:url});
 }
 return Response.json({state:"structure_only",date:b.date,race:b.race,http:r.status,fetched_at:new Date().toISOString(),size:h.length,terms,selected,links,headings:[...h.matchAll(/<h[1-4][^>]*>([^]*?)<\/h[1-4]>/gi)].map(m=>plain(m[1])).slice(0,20)});
}};
