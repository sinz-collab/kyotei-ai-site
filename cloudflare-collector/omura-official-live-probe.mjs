// Isolated source probe. No predictions, no captures admitted to R2.
const compact = s => s.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/\s+/g," ").trim();
export function inspectOmura(html){
 const normalized = s => compact(s).normalize("NFKC").replace(/\s/g,"");
 const date = compact(html).match(/20\d{2}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日\s*の出走表/)?.[0]??null;
 const selected=[...html.matchAll(/<option\b[^>]*selected[^>]*>[\s\S]*?<\/option>/gi)].map(m=>m[0].slice(0,240)).slice(-5);
 const matches=[];
 for(const table of html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)){
   if(!/展示/.test(table[0])||!/まわり足|回り足/.test(table[0])||!/直線/.test(table[0])) continue;
   const rows=[...table[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>[...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>compact(c[1])));
   const headerIndex=rows.findIndex(row=>{const h=row.map(normalized);return h[0]==="枠"&&h[1]==="ST"&&h[2]==="展示タイム"&&h[3]==="一周"&&/^(まわり足|回り足)$/.test(h[4])&&h[5]==="直線"&&h[6]==="チルト";});
   if(headerIndex<0)continue;
   const lanes=rows.slice(headerIndex+1).filter(row=>/^[1-6]$/.test(normalized(row[0]??""))&&row.length>=7).slice(0,6);
   matches.push({index:table.index,end:table.index+table[0].length,rows:[rows[headerIndex],...lanes],lanes});
 }
 const found=matches.length===1?matches[0]:null;
 const header_diagnostics=[];
 if(!found){
   for(const hit of html.matchAll(/まわり足|回り足/g)){
     const at=hit.index;
     const fragment=html.slice(Math.max(0,at-1100),at+1300);
     const label=compact(fragment).slice(0,450);
     if(label.includes("直線")&&label.includes("展示")){
       header_diagnostics.push({label,raw:fragment.slice(0,2400)});
       if(header_diagnostics.length>=2)break;
     }
   }
 }
 const before=found?compact(html.slice(Math.max(0,found.index-12000),found.index)):"";
 const after=found?compact(html.slice(found.end,found.end+16000)):"";
 const lastMatch=(s,re)=>[...s.matchAll(re)].at(-1)?.[0]??null;
 const deadline=lastMatch(before,/締切時刻\s*[:：]?\s*\d{1,2}:\d{2}/g);
 const update=lastMatch(before,/更新時間\s*[:：]?\s*\d{1,2}:\d{2}/g);
 const complete=!!found&&found.lanes.length===6&&new Set(found.lanes.map(row=>normalized(row[0]))).size===6&&found.lanes.every(row=>/^(?:F|L)?(?:0?\.\d{2}|\d{1,2})$/.test(normalized(row[1]))&&row.slice(2,6).every(cell=>/^\d+\.\d+$/.test(normalized(cell))));
 return {date_label:date,selected,has_exhibition_section:html.includes("直前予想・展示情報"),
         matching_tables:matches.length,header_diagnostics,exhibition_rows:found?.rows??[],exhibition_values_present:complete,
         deadline_label:deadline,update_label:update,
         weather_label:after.match(/〖天候〗.{0,200}?〖風速〗\s*[^〖 ]+/)?.[0]??null};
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
