// Isolated source probe. No predictions, no captures admitted to R2.
const compact = s => s.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/\s+/g," ").trim();
export function inspectOmura(html){
 const pos=html.indexOf("直前予想・展示情報");
 const section=pos>=0?html.slice(pos,pos+26000):"";
 const table=section.match(/<table\b[^>]*>[\s\S]*?<\/table>/i)?.[0]??"";
 const rows=[...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>[...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>compact(c[1])));
 const before=pos>=0?html.slice(0,pos):html;
 const date=compact(before).match(/20\d{2}年\d{1,2}月\d{1,2}日の出走表/)?.[0]??null;
 const selected=[...before.matchAll(/<option\b[^>]*selected[^>]*>[\s\S]*?<\/option>/gi)].map(m=>m[0].slice(0,240)).slice(-5);
 const text=compact(section);
 return {date_label:date,selected,has_exhibition_section:pos>=0,exhibition_rows:rows.slice(0,10),
         deadline_label:text.match(/締切時刻\s*\d{1,2}:\d{2}/)?.[0]??null,
         update_label:text.match(/更新時間\s*[:：]?\s*\d{1,2}:\d{2}/)?.[0]??null,
         weather_label:text.match(/〖天候〗.{0,200}?〖風速〗\s*[^〖 ]+/)?.[0]??null};
}
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export default {async fetch(request,env){
 if(request.headers.get("x-phase3-key")!==env.PROBE_KEY)return json({error:"unauthorized"},401);
 const u=new URL(request.url),date=u.searchParams.get("date"),race=Number(u.searchParams.get("race"));
 if(!/^\d{8}$/.test(date??"")||!Number.isInteger(race)||race<1||race>12)return json({error:"invalid_request"},400);
 const source="https://omurakyotei.jp/yosou/sp/syussou/?day="+date+"&race="+String(race).padStart(2,"0");
 const start=Date.now();
 try{
   let r=await fetch(source,{redirect:"manual",signal:AbortSignal.timeout(12000)});
   if(r.status>=300&&r.status<400){
     const location=r.headers.get("location");
     if(!location)return json({error:"redirect_without_location"},502);
     const target=new URL(location,source);
     if(target.protocol!=="https:"||!["omurakyotei.jp","www.omurakyotei.jp"].includes(target.hostname))return json({error:"unexpected_redirect"},502);
     r=await fetch(target.href,{redirect:"manual",signal:AbortSignal.timeout(12000)});
   }
   if(!r.ok)return json({source_status:r.status},502);
   const html=await r.text();
   if(html.length>400000)return json({error:"source_too_large"},502);
   return json({source,date,race,http:r.status,wall_ms:Date.now()-start,html_chars:html.length,...inspectOmura(html),fetched_at:new Date().toISOString(),diagnostic_only:true});
 }catch(e){return json({error:String(e).slice(0,200)},502);}
}};
