// Isolated source probe. No predictions, no captures admitted to R2.
// Collapse consecutive tags, entities and whitespace in one pass.
export const compact = s => s.replace(/(?:<[^>]*>|&nbsp;|&#160;|\s)+/g," ").trim();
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
// Only the current race's complete, recognized official section may establish absence.
export function inspectRaceConditions(html, verifiedSection){
 if(!verifiedSection)return null;
 const clean=html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi," ");
 const headings=[...clean.matchAll(/<h1\b[^>]*\bid=["']cyokuzen["'][^>]*>[\s\S]*?<\/h1>/gi)];
 if(headings.length!==1)return null;
 const tail=clean.slice(headings[0].index);
 const end=tail.search(/<h[1-3]\b[^>]*>\s*全国コース別成績\s*<\/h[1-3]>/i);
 if(end<0)return null;
 const visible=s=>compact(s.replace(/<(?:img|span|div)\b[^>]*\b(?:alt|title)=["\']([^"\']*(?:安定板|周回短縮)[^"\']*)["\'][^>]*>/gi," $1 ")).normalize("NFKC");
 const section=visible(tail.slice(0,end));
 if(!/締切時刻/.test(section)||!section.includes("記者の直前予想")||!section.includes("部品交換"))return null;
 let wholeVisible;
 const flag=(term,negative,positive)=>{
   if(negative.test(section))return positive.test(section.replace(negative,""))?null:false;
   if(positive.test(section))return true;
   // Ambiguous or outside-section references require manual verification, not a false value.
   if(term.test(wholeVisible??=visible(clean)))return null;
   return false;
 };
 const stabilizer=flag(/安定板/,/安定板\s*(?:非使用|不使用|使用なし|なし|使用しない)/,/安定板\s*(?:を\s*)?(?:使用|装着)/);
 const shortened_laps=flag(/周回短縮|2\s*周(?:レース|回)/,/周回短縮\s*(?:なし|解除|しない)/,/周回短縮|2\s*周(?:レース|回)/);
 return {stabilizer,shortened_laps,basis:"official_current_race_section"};
}
export function inspectOmura(html,nativeTable=null,{deferConditions=false}={}){
 const normalized = s => s.normalize("NFKC").replace(/\s/g,"");
 const date = html.includes("の出走表")?(compact(html).match(/20\d{2}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日\s*の出走表/)?.[0]??null):null;
 const selected=[...html.matchAll(/<option\b[^>]*selected[^>]*>[\s\S]*?<\/option>/gi)].map(m=>m[0].slice(0,240)).slice(-5);
 const matches=[];
 for(const table of html.matchAll(/<table\b(?=[^>]*\bclass=["'][^"']*\bchokuzen\b)[^>]*>[\s\S]*?<\/table>/gi)){
   if(!/展示/.test(table[0])||!/まわり足|回り足/.test(table[0])||!/直線/.test(table[0])) continue;
   if(nativeTable&&nativeTable.index===table.index&&nativeTable.end===table.index+table[0].length){
     matches.push({index:table.index,end:table.index+table[0].length,rows:nativeTable.rows,lanes:nativeTable.rows.slice(1)});continue;
   }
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
 const complete=!!found&&found.lanes.length===6&&new Set(found.lanes.map(row=>normalized(row[0]))).size===6&&found.lanes.every(row=>/^(?:F|L)?(?:0?\.\d{2}|\d{1,2})$/.test(normalized(row[1]))&&[2,4,5].every(i=>/^\d+\.\d+$/.test(normalized(row[i])))&&(/^\d+\.\d+$/.test(normalized(row[3]))||normalized(row[3])==="測定不能"));
 const weather=inspectWeather(after);
 return {date_label:date,selected,has_exhibition_section:html.includes("直前予想・展示情報"),
         matching_tables:matches.length,exhibition_rows:found?.rows??[],exhibition_values_present:complete,
         deadline_label:deadline,update_label:update,
         ...weather,race_conditions:deferConditions?null:inspectRaceConditions(html,complete&&!!deadline&&!!update&&!!weather.weather)};
}

// Source evidence only; never writes job or prediction namespaces.
export function admitSourceCapture(probe,now=new Date(),{requireJoined=false,expectedDeadline=null}={}){
 const day=v=>new Date(v.getTime()+9*3600000).toISOString().slice(0,10);
 const jst=day(now),date=jst.replace(/-/g,"");
 if(probe.date!==date)return {state:"ignored_not_today"};
 const observed=new Date(probe.fetched_at);
 if(!Number.isFinite(observed.getTime())||observed>now||day(observed)!==jst)return {state:"unverified_capture_time"};
 const id=probe.date_label?.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
 const chosen=(probe.selected??[]).map(x=>Number(x.match(/>\s*(\d{1,2})R\s*<\/option>/)?.[1])).filter(Number.isFinite);
 const explicitDate=id?id[1]+id[2].padStart(2,"0")+id[3].padStart(2,"0"):null;
 const start=probe.start_evidence;
 const stValue=value=>{
   const str=String(value).normalize("NFKC").trim();
   return /^[FL]?(?:0?\.\d{2}|\d{1,2})$/.test(str)?(str[0]==="F"||str[0]==="L"?str[0]:"")+str.replace(/^[FL]/,"").replace(/^0(?=\.)/,""):null;
 };
 const joined=!!start?.entries_complete&&start.day_navigation_verified&&start.requested_race===probe.race&&
   start.entries.every(e=>probe.card_player_ids?.includes(e.player_id)&&probe.exhibition_rows?.slice(1).some(r=>Number(r[0])===e.lane&&stValue(r[1])!==null&&stValue(r[1])===stValue(e.st_raw)));
 if((explicitDate&&explicitDate!==date)||((requireJoined||!explicitDate)&&!joined)||!chosen.length||chosen.some(n=>n!==probe.race))return {state:"pending_identity"};
 if(!probe.exhibition_values_present||!probe.weather)return {state:"pending_data"};
 // Official measurements may be unavailable only when the current race independently confirms stabilizer use.
 if(probe.exhibition_rows?.slice(1).some(r=>String(r[3]).normalize("NFKC").replace(/\s/g,"")==="測定不能")&&(!joined||probe.race_conditions?.basis!=="official_current_race_section"||probe.race_conditions?.stabilizer!==true))return {state:"pending_data"};
 const d=probe.deadline_label?.match(/(\d{1,2}):(\d{2})/),u=probe.update_label?.match(/(\d{1,2}):(\d{2})/);
 if(!d||!u)return {state:"pending_time_labels"};
 const time=m=>Date.parse(jst+"T"+m[1].padStart(2,"0")+":"+m[2]+":00+09:00");
 const actualDeadline=d[1].padStart(2,"0")+":"+d[2];
 if(expectedDeadline!==null&&actualDeadline!==expectedDeadline)return {state:"schedule_changed",official_deadline:actualDeadline};
 const cutoff=time(d),updated=time(u);
 if(!Number.isFinite(cutoff)||!Number.isFinite(updated)||updated>=cutoff||updated>observed.getTime())return {state:"unverified_source_times"};
 if(observed.getTime()<cutoff-25*60000)return {state:"outside_capture_window"};
 if(observed.getTime()>=cutoff||now.getTime()>=cutoff)return {state:"cutoff_passed"};
 return {state:"ready_evidence_only",payload:{schema:1,venue:"omura",date:jst,race:probe.race,source:probe.source,deadline:d[1].padStart(2,"0")+":"+d[2],source_updated_at:new Date(updated).toISOString(),exhibition_rows:probe.exhibition_rows,weather:probe.weather,race_conditions:joined?probe.race_conditions??null:null,origin:"official_venue_source",start_evidence:joined?start.entries:null,identity_basis:explicitDate?"explicit_date_label":"official_start_day_navigation_plus_six_ids_and_st",engine_ready:false,blockers:["registration_and_course_not_verified",...(joined&&typeof probe.race_conditions?.stabilizer==="boolean"&&typeof probe.race_conditions?.shortened_laps==="boolean"?[]:["race_conditions_not_verified"])]}};
}
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,"0")).join("");
// Versioned, private R2 parse checkpoint: only exact source bytes may hit.
// Captures still run all admission checks with the newly fetched timestamps.
const cacheKey=(date,race)=>"phase3/parse-checkpoints/v1/"+date+"/omura/"+String(race).padStart(2,"0")+".json";
const hexHash=s=>/^[a-f0-9]{64}$/.test(s??"");
async function readCheckpoint(bucket,date,race){
 try{
   const obj=await bucket.get(cacheKey(date,race));if(!obj||obj.size>64000)return null;
   const record=await obj.json();
   const {checksum,...value}=record;
   if(value.version!==1||value.date!==date||value.race!==race||!hexHash(value.card?.hash)||!hexHash(value.start?.hash)||!value.card?.parsed||!value.start?.parsed||!Array.isArray(value.card?.ids)||!hexHash(checksum)||await digest(JSON.stringify(value))!==checksum)return null;
   return value;
 }catch{return null;}
}
async function writeCheckpoint(bucket,date,race,card,start){
 try{
   const value={version:1,date,race,card,start},serialized=JSON.stringify(value);
   if(serialized.length>60000)return false;
   await bucket.put(cacheKey(date,race),JSON.stringify({...value,checksum:await digest(serialized)}),{httpMetadata:{contentType:"application/json"}});
   return true;
 }catch{return false;}
}
export async function storeSourceCapture(bucket,probe,html,now=new Date(),options={}){
 const checked=admitSourceCapture(probe,now,options);
 if(checked.state!=="ready_evidence_only")return checked;
 const serialized=JSON.stringify(checked.payload);
 const hash=await digest(serialized);
 const key="phase3/source-captures/"+checked.payload.date+"/omura/"+String(probe.race).padStart(2,"0")+"/"+hash+".json";
 // Identical evidence is immutable. Read and verify it instead of hashing
 // a second full HTML page or attempting a duplicate conditional write.
 let stored=await bucket.get(key),saved=null;
 if(!stored){
   const body=JSON.stringify({...checked.payload,content_sha256:hash,fetched_at:probe.fetched_at,source_html_sha256:hexHash(options.sourceHtmlHash)?options.sourceHtmlHash:await digest(html)});
   saved=await bucket.put(key,body,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
   stored=await bucket.get(key);
 }
 if(!stored)return {state:"r2_readback_failed"};
 const record=await stored.json();
 const {content_sha256,fetched_at,source_html_sha256,...payload}=record;
 if(content_sha256!==hash||JSON.stringify(payload)!==serialized||record.engine_ready!==false||! /^[a-f0-9]{64}$/.test(source_html_sha256??""))return {state:"r2_integrity_failed"};
 return {state:saved?"stored_evidence":"existing_evidence",key,readback_verified:true,engine_ready:false};
}

export function inspectStart(html,day,race){
 const clean=html.replace(/<!--[\s\S]*?-->/g,"");
 const text=s=>compact(s).normalize("NFKC");
 const matches=[];
 for(const table of clean.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)){
   if(!table[0].includes("toban=")||!table[0].includes("コース"))continue;
   const rows=[...table[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>[...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>({html:c[1],text:text(c[1]).replace(/\s/g,"")})));
   const h=rows.findIndex(row=>row.map(c=>c.text).join("|")==="枠番|選手名|コース|ST");
   if(h<0)continue;
   const entries=[];
   for(const cells of rows.slice(h+1)){
     if(cells.length!==4||!/^[1-6]$/.test(cells[0].text)||!/^[1-6]$/.test(cells[2].text)||!/^(?:F|L)?(?:0?\.\d{2}|\d{1,2})$/.test(cells[3].text))continue;
     const ids=[...cells[1].html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map(m=>{
        try{const u=new URL(m[1].replace(/&amp;/g,"&"),"https://www.boatrace.jp");return u.hostname==="www.boatrace.jp"&&u.pathname.includes("/racersearch/")?u.searchParams.get("toban"):null;}catch{return null;}
     }).filter(x=>/^\d{4}$/.test(x??""));
     if(ids.length!==1)continue;
     entries.push({lane:Number(cells[0].text),player_id:Number(ids[0]),name:cells[1].text,exhibition_course:Number(cells[2].text),st_raw:cells[3].text});
   }
   matches.push(entries);
 }
 const entries=matches.length===1?matches[0]:[];
 const valid=entries.length===6&&["lane","player_id","exhibition_course"].every(k=>new Set(entries.map(x=>x[k])).size===6);
 const nav=new Set();
 for(const m of clean.matchAll(/href\s*=\s*["']([^"']+)["']/gi)){
   // URL parsing is expensive for unrelated racer, asset, and navigation links.
   // The canonical path is literal; query-only links resolve against start.php.
   if(!m[1].includes("?"))continue; // verified race/day links must have a query
   const href=m[1].replace(/[\t\r\n]/g,"").trim();
   if(!href.includes("start.php")&&!href.startsWith("?"))continue;
   try{
     const u=new URL(href.replace(/&amp;/g,"&"),"https://omurakyotei.jp/yosou/start.php");
     if(u.hostname!=="omurakyotei.jp"||u.pathname!=="/yosou/start.php"||u.searchParams.get("day")!==day)continue;
     const n=Number(u.searchParams.get("race"));
     if(Number.isInteger(n)&&n>=1&&n<=12)nav.add(n);
     if(nav.size===12)break;
   }catch{}
 }
 return {matching_tables:matches.length,entries,entries_complete:valid,day_navigation_verified:nav.size===12,requested_race:race};
}
// Diagnostic native parser: compare only the exhibition table. It must
// never replace evidence parsing until every required field is equivalent.
export async function inspectExhibitionRewriter(html,Rewriter=globalThis.HTMLRewriter){
 if(typeof Rewriter!=="function")return {available:false};
 const tables=[];let table=null,row=null,cell=null;
 const cells={element(e){
   if(!row)return;
   const target=row,parts=[];cell=parts;
   e.onEndTag(()=>{target.push(compact(parts.join("")));if(cell===parts)cell=null;});
 },text(t){if(cell){cell.push(t.text);if(t.lastInTextNode)cell.push(" ");}}};
 const rewriter=new Rewriter()
   .on("table.chokuzen",{element(e){const current=[];table=current;e.onEndTag(()=>{tables.push(current);if(table===current)table=null;});}})
   .on("table.chokuzen tr",{element(e){if(!table)return;const parent=table,current=[];row=current;e.onEndTag(()=>{parent.push(current);if(row===current)row=null;});}})
   .on("table.chokuzen tr th",cells).on("table.chokuzen tr td",cells);
 await rewriter.transform(new Response(html,{headers:{"content-type":"text/html; charset=utf-8"}})).arrayBuffer();
 const normalized=s=>s.normalize("NFKC").replace(/\s/g,"");
 const matches=[];
 for(const rows of tables){
   const h=rows.findIndex(row=>{const x=row.map(normalized);return x[0]==="枠"&&x[1]==="ST"&&x[2]==="展示タイム"&&x[3]==="一周"&&/^(まわり足|回り足)$/.test(x[4])&&x[5]==="直線"&&x[6]==="チルト";});
   if(h<0)continue;
   matches.push([rows[h],...rows.slice(h+1).filter(row=>/^[1-6]$/.test(normalized(row[0]??""))&&row.length>=7).slice(0,6)]);
 }
 return {available:true,matching_tables:matches.length,exhibition_rows:matches.length===1?matches[0]:[]};
}
// Candidate hybrid: run the native parser only on the small exhibition
// table, not the full page, and preserve every other existing check.
export async function inspectOmuraHybrid(html,Rewriter=globalThis.HTMLRewriter){
 const candidates=[...html.matchAll(/<table\b(?=[^>]*\bclass=["'][^"']*\bchokuzen\b)[^>]*>[\s\S]*?<\/table>/gi)].filter(t=>/展示/.test(t[0])&&/まわり足|回り足/.test(t[0])&&/直線/.test(t[0]));
 if(candidates.length!==1)return {parsed:inspectOmura(html),native_used:false};
 const match=candidates[0];
 try{
   const n=await inspectExhibitionRewriter(match[0],Rewriter);
   if(n.available&&n.matching_tables===1&&n.exhibition_rows.length===7)return {parsed:inspectOmura(html,{index:match.index,end:match.index+match[0].length,rows:n.exhibition_rows}),native_used:true};
 }catch{}
 return {parsed:inspectOmura(html),native_used:false};
}
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
// Timing is elapsed I/O time, not per-stage CPU time. Worker clocks do not
// advance reliably during pure JS computation; aggregate CPU comes from Tail.
async function officialPage(source,allowRedirect,fetcher=fetch,clock=()=>new Date()){
 const began=clock().getTime();
 let response=await fetcher(source,{redirect:"manual",signal:AbortSignal.timeout(12000)});
 if(allowRedirect&&response.status>=300&&response.status<400){
   const location=response.headers.get("location");
   if(!location)throw Error("redirect_without_location");
   const target=new URL(location,source);
   if(target.protocol!=="https:"||!["omurakyotei.jp","www.omurakyotei.jp"].includes(target.hostname))throw Error("unexpected_redirect");
   response=await fetcher(target.href,{redirect:"manual",signal:AbortSignal.timeout(12000)});
 }
 const html=response.ok?await response.text():null;
 const ended=clock();
 return {http:response.status,ok:response.ok,html,fetched_at:ended.toISOString(),wall_ms:ended.getTime()-began};
}
export async function captureOfficial(request,env,{fetcher=fetch,clock=()=>new Date(),onSummary,enableCache=false}={}){
 if(!env.PROBE_KEY||request.headers.get("x-phase3-key")!==env.PROBE_KEY)return json({error:"unauthorized"},401);
 const u=new URL(request.url),date=u.searchParams.get("date"),race=Number(u.searchParams.get("race"));
 if(!/^\d{8}$/.test(date??"")||!Number.isInteger(race)||race<1||race>12)return json({error:"invalid_request"},400);
 if(!["/","/capture","/start-probe"].includes(u.pathname)||(u.pathname==="/capture"&&request.method!=="POST"))return json({error:"invalid_route"},405);
 const isCapture=u.pathname==="/capture",isStart=u.pathname==="/start-probe";
 const plannedDeadline=u.searchParams.get("deadline");
 if(plannedDeadline!==null&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(plannedDeadline))return json({error:"invalid_deadline"},400);
 const plannedCutoff=plannedDeadline===null?Infinity:Date.parse(date.slice(0,4)+"-"+date.slice(4,6)+"-"+date.slice(6,8)+"T"+plannedDeadline+":00+09:00");
 if(isCapture&&clock().getTime()>=plannedCutoff)return json({capture:{state:"cutoff_passed"}});
 if(isCapture&&!env.SHADOW)return json({error:"capture_binding_missing"},503);
 const query="?day="+date+"&race="+String(race).padStart(2,"0");
 const startUrl="https://omurakyotei.jp/yosou/start.php"+query;
 const source=isStart?startUrl:"https://omurakyotei.jp/yosou/sp/syussou/"+query;
 const began=clock().getTime();
 try{
   // Fetch two independent same-race official documents concurrently. Both
   // must join by six registrations/ST and be admitted before the deadline.
   const [main,sr,previous]=await Promise.all([
     officialPage(source,true,fetcher,clock),
     isCapture?officialPage(startUrl,false,fetcher,clock):Promise.resolve(null),
     isCapture&&enableCache?readCheckpoint(env.SHADOW,date,race):Promise.resolve(null)
   ]);
   if(!main.ok)return json({source_status:main.http},502);
   const html=main.html;
   if(html.length>400000)return json({error:"source_too_large"},502);
   if(isStart)return json({source,date,race,http:main.http,...inspectStart(html,date,race),fetched_at:main.fetched_at,diagnostic_only:true});
   if(!isCapture&&u.searchParams.get("compare_rewriter")==="1"){
     const legacy=inspectOmura(html),native=await inspectExhibitionRewriter(html);
     const expected={matching_tables:legacy.matching_tables,exhibition_rows:legacy.exhibition_rows};
     return json({date,race,html_chars:html.length,native_available:native.available,table_equal:native.available&&JSON.stringify(expected)===JSON.stringify({matching_tables:native.matching_tables,exhibition_rows:native.exhibition_rows}),legacy_rows:legacy.exhibition_rows.length,native_rows:native.exhibition_rows?.length??0,diagnostic_only:true});
   }
   const completePair=isCapture&&sr.ok&&sr.html.length<=400000;
   const useCache=completePair&&enableCache;
   const [cardHash,startHash]=useCache?await Promise.all([digest(html),digest(sr.html)]):[null,null];
   const cardHit=!!(useCache&&previous?.card.hash===cardHash),startHit=!!(useCache&&previous?.start.hash===startHash);
   const cardParsed=cardHit?previous.card.parsed:inspectOmura(html);
   const probe={source,date,race,http:main.http,wall_ms:main.wall_ms,html_chars:html.length,...cardParsed,fetched_at:main.fetched_at,diagnostic_only:true};
   if(isCapture){
      if(completePair){
        probe.start_evidence=startHit?previous.start.parsed:inspectStart(sr.html,date,race);
        probe.card_player_ids=cardHit?previous.card.ids:[...new Set([...html.matchAll(/toban=(\d{4})/g)].map(m=>Number(m[1])))];
      }
      const storeStarted=clock().getTime();
      const capture=storeStarted>=plannedCutoff?{state:"cutoff_passed"}:await storeSourceCapture(env.SHADOW,probe,html,clock(),{requireJoined:true,expectedDeadline:u.searchParams.get("strict_deadline")==="1"?plannedDeadline:null,sourceHtmlHash:cardHash});
      let checkpoint_saved=false;
      if(useCache&&capture.readback_verified&&(!cardHit||!startHit)&&clock().getTime()<plannedCutoff){
        checkpoint_saved=await writeCheckpoint(env.SHADOW,date,race,{hash:cardHash,parsed:cardParsed,ids:probe.card_player_ids},{hash:startHash,parsed:probe.start_evidence});
      }
      const end=clock().getTime();
      const timing={card_ms:main.wall_ms,start_ms:sr.wall_ms,parallel_pair_ms:storeStarted-began,r2_ms:end-storeStarted,capture_ms:end-began,card_chars:html.length,start_chars:sr.html?.length??0,cache:enableCache?{card_hit:cardHit,start_hit:startHit,checkpoint_saved}:null};
      if(u.searchParams.get("summary")==="1"){
        const summary={capture,race_conditions:probe.race_conditions,timing};
        onSummary?.(summary);
        return json(summary);
      }
      return json({...probe,capture,timing});
   }
   return json(probe);
 }catch(e){return json({error:String(e).slice(0,200)},502);}
}
export {officialPage};
export default {fetch: captureOfficial};
