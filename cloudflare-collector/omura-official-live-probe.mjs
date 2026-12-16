// Isolated source probe. No predictions, no captures admitted to R2.
const compact = s => s.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/\s+/g," ").trim();
// Weather is from the selected race's reporter section, not a timed weather observation.
export function inspectWeather(section){
 const text=compact(section.replace(/<!--[\s\S]*?-->/g,"").replace(/&(?:#([0-9]+)|#x([0-9a-f]+));/gi,(m,d,h)=>{
   const n=d?Number(d):parseInt(h,16);
   return n>=0&&n<=0x10ffff?String.fromCodePoint(n):m;
 })).normalize("NFKC");
 const start=text.indexOf("記者の直前予想");
 if(start<0)return {weather_label:null,weather:null};
 const tail=text.slice(start);
 const stop=tail.search(/部品交換|全国コース別成績/);
 const block=stop>=0?tail.slice(0,stop):tail;
 const candidates=[...block.matchAll(/[〖【〔]天候[〗】〕]\s*([^〖【〔]{1,16}?)\s*[〖【〔]気温[〗】〕]\s*(-?\d+(?:\.\d+)?)\s*(?:度|°C|℃)\s*[〖【〔]水温[〗】〕]\s*(-?\d+(?:\.\d+)?)\s*(?:度|°C|℃)\s*[〖【〔]波高[〗】〕]\s*(\d+(?:\.\d+)?)\s*(?:センチ|cm|CM)\s*[〖【〔]スタートライン[〗】〕]\s*([^〖【〔]{1,24}?)\s*[〖【〔]風向[〗】〕]\s*([^〖【〔]{1,12}?)\s*[〖【〔]風速[〗】〕]\s*(\d+(?:\.\d+)?)\s*(?:M|m|メートル)(?:\/s)?/g)];
 if(candidates.length!==1)return {weather_label:null,weather:null};
 const [label,condition,air,water,wave,relative,direction,speed]=candidates[0];
 return {weather_label:label,weather:{condition:condition.trim(),air_c:Number(air),water_c:Number(water),wave_cm:Number(wave),relative_wind:relative.trim(),wind_direction:direction.trim(),wind_mps:Number(speed),observation_time:null}};
}
export function inspectOmura(html){
 const normalized = s => compact(s).normalize("NFKC").replace(/\s/g,"");
 const date = compact(html).match(/20\d{2}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日\s*の出走表/)?.[0]??null;
 const selected=[...html.matchAll(/<option\b[^>]*selected[^>]*>[\s\S]*?<\/option>/gi)].map(m=>m[0].slice(0,240)).slice(-5);
 const matches=[];
 for(const table of html.matchAll(/<table\b(?=[^>]*\bclass=["'][^"']*\bchokuzen\b)[^>]*>[\s\S]*?<\/table>/gi)){
   if(!/展示/.test(table[0])||!/まわり足|回り足/.test(table[0])||!/直線/.test(table[0])) continue;
   const visible=table[0].replace(/<!--[\s\S]*?-->/g,"");
   const rows=[...visible.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>[...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>compact(c[1])));
   const headerIndex=rows.findIndex(row=>{const h=row.map(normalized);return h[0]==="枠"&&h[1]==="ST"&&h[2]==="展示タイム"&&h[3]==="一周"&&/^(まわり足|回り足)$/.test(h[4])&&h[5]==="直線"&&h[6]==="チルト";});
   if(headerIndex<0)continue;
   const lanes=rows.slice(headerIndex+1).filter(row=>/^[1-6]$/.test(normalized(row[0]??""))&&row.length>=7).slice(0,6);
   matches.push({index:table.index,end:table.index+table[0].length,rows:[rows[headerIndex],...lanes],lanes});
 }
 const found=matches.length===1?matches[0]:null;
 const before=found?compact(html.slice(Math.max(0,found.index-12000),found.index)):"";
 const after=found?html.slice(found.end,found.end+60000):"";
 const lastMatch=(s,re)=>[...s.matchAll(re)].at(-1)?.[0]??null;
 const deadline=lastMatch(before,/締切時刻\s*[:：]?\s*\d{1,2}:\d{2}/g);
 const update=lastMatch(before,/更新時間\s*[:：]?\s*\d{1,2}:\d{2}/g);
 const complete=!!found&&found.lanes.length===6&&new Set(found.lanes.map(row=>normalized(row[0]))).size===6&&found.lanes.every(row=>/^(?:F|L)?(?:0?\.\d{2}|\d{1,2})$/.test(normalized(row[1]))&&row.slice(2,6).every(cell=>/^\d+\.\d+$/.test(normalized(cell))));
 return {date_label:date,selected,has_exhibition_section:html.includes("直前予想・展示情報"),
         matching_tables:matches.length,exhibition_rows:found?.rows??[],exhibition_values_present:complete,
         deadline_label:deadline,update_label:update,
         ...inspectWeather(after)};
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
