// Shadow-only: no production writes.
const clean=s=>s.replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/\s+/g," ").trim().normalize("NFKC");
const num=s=>/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s??"")?Number(s):null;
const st=s=>/^F?\.\d{2}$/.test(s??"")?Number(s.replace(/^F/,"-")):null;
const tables=h=>[...h.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map(m=>({text:clean(m[0]),rows:[...m[0].matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].map(r=>[...r[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>clean(c[1])))}));
const valid=(rows,k)=>rows.length===6&&rows.map(r=>r[k]).sort().join(",")==="1,2,3,4,5,6";
const originalOK=r=>valid(r,"lane")&&r.every(x=>Number.isFinite(x.tilt)&&["exhibition_time","lap_time","turn_time","straight_time"].every(k=>Number.isFinite(x[k])&&x[k]>0));
const positive=x=>Number.isFinite(x)&&x>0;
// Only Ashiya permits missing lap measurements; the other three must be actual positive times.
export const ashiyaOriginalOK=r=>valid(r,"lane")&&r.every(x=>Number.isFinite(x.tilt)&&["exhibition_time","turn_time","straight_time"].every(k=>positive(x[k]))&&(x.lap_time===null||positive(x.lap_time)));
export function parseAshiyaOriginalRows(table){
 const header=(table?.rows??[]).filter(x=>! /^[1-6]$/.test(x[0])).flat().join(" ");
 const hasLap=/一周|1周/.test(table?.text??header);
 if(!hasLap&&!( /チルト/.test(header)&&/展示/.test(header)&&/まわり足/.test(header)&&/直線/.test(header)))return [];
 // The official table can either retain a blank lap column or omit it.
 // Never shift a malformed row when the header says a lap column exists.
 return (table?.rows??[]).filter(x=>/^[1-6]$/.test(x[0])&&x.length>=(hasLap?7:6)).map(x=>{
  const lap=hasLap?num(x[4]):null;
  return {lane:+x[0],tilt:num(x[2]),exhibition_time:num(x[3]),lap_time:positive(lap)?lap:null,turn_time:num(x[hasLap?5:4]),straight_time:num(x[hasLap?6:5])};
 });
}
const beforeOK=r=>valid(r,"lane")&&valid(r,"exhibition_course")&&r.every(x=>Number.isInteger(x.player_id)&&Number.isFinite(x.start_time));
const get=async(url,headers={})=>{const r=await fetch(url,{headers,signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("official HTTP "+r.status);return r.text();};
function weather(h){const s=clean(h);const m=s.match(/水面気象状況[(: ]*(\d{1,2}R終了時点|\d{1,2}:\d{2}現在)[) ]*天候 風向 風速 波高 気温 水温\s+(\S+)\s+([^()]+)\(([^)]+)\)\s+([\d.]+)m\s+([\d.]+)cm\s+(-?[\d.]+)°C\s+(-?[\d.]+)°C/);return m?{observation_label:m[1],observation_phase:m[1].includes("終了")?"post_race":"current",weather:m[2],wind_direction_text:m[3].trim(),wind_relative:m[4],wind_speed:+m[5],wave_height:+m[6],air_temperature:+m[7],water_temperature:+m[8],observation_date_verified:false}:null;}
export async function collectAshiyaKaratsu(venue,date,race,{diagnostics=false}={}){
 if(!["ashiya","karatsu"].includes(venue)||!/^\d{8}$/.test(date)||!Number.isInteger(race)||race<1||race>12)throw Error("invalid request");
 if(date!==new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Tokyo"}).replace(/-/g,""))throw Error("live date mismatch");
 let original,before,met,sources,shape,venue_conditions=null;
 if(venue==="ashiya"){
 const root="https://www.boatrace-ashiya.com/sp/",url=root+"ajax/ajax_yosou.php?targetday="+date+"&race="+race+"&req=cyokuzen&run=0";
 const h=await get(url,{"X-Requested-With":"XMLHttpRequest","Referer":root+"index.php?page=yosou-yosou","Accept":"text/html, */*; q=0.01"}),t=tables(h);
 if(diagnostics)shape={html_chars:h.length,table_count:t.length,text_prefix:clean(h).slice(0,350),tables:t.map(x=>({rows:x.rows.length,heading:x.text.slice(0,180),first_rows:x.rows.slice(0,2)}))};
 const ids=t.find(x=>/登番/.test(x.text)&&/チルト/.test(x.text)),o=t.find(x=>/まわり足/.test(x.text)&&/直線/.test(x.text)&&/展示/.test(x.text)&&/チルト/.test(x.text)),b=t.find(x=>/今節平均ST/.test(x.text)&&/スタート展示/.test(x.text));
 const map=new Map((ids?.rows??[]).filter(x=>/^[1-6]$/.test(x[0])&&/^\d{4}\s/.test(x[2]??"")).map(x=>[+x[0],+x[2].slice(0,4)]));
 original=parseAshiyaOriginalRows(o);
 const raw=(b?.rows??[]).filter(x=>/^[1-6]$/.test(x[0])&&/^[1-6]$/.test(x[1])),starts=raw.flatMap(x=>x.slice(3)).join(" ").match(/(?:[FL])?\.\d{2}/g)??[];
 before=starts.length===6?raw.map(x=>({lane:+x[1],player_id:map.get(+x[1]),exhibition_course:+x[0],start_time:st(starts[+x[0]-1]),start_raw:starts[+x[0]-1],series_avg_st:num(x[2])})):[];
 met=weather(h);sources=[url];
 try{venue_conditions=await parseAshiyaVenueConditions(h,date,race,url);}catch(e){if(diagnostics)shape.conditions_error=String(e);}

 }else{
 const root="https://www.boatrace-karatsu.jp/modules/yosou/group-cyokuzen.php?day="+date+"&race="+race+"&if=1";
 sources=[root+"&kind=1",root+"&kind=2"];
 const [bh,oh]=await Promise.all(sources.map(u=>get(u)));
 const b=tables(bh).find(x=>/スタート展示/.test(x.text)&&/登番/.test(x.text)),o=tables(oh).find(x=>/一周/.test(x.text)&&/まわり足/.test(x.text));
 before=(b?.rows??[]).filter(x=>/^[1-6]$/.test(x[0])&&/^[1-6]$/.test(x[1])&&/^\d{4}\s/.test(x[2]??"")).map(x=>({lane:+x[1],player_id:+x[2].slice(0,4),exhibition_course:+x[0],start_time:st(x.at(-1)),start_raw:x.at(-1),series_avg_st:num(x[4]),series_st_rank:num(x[5]),start_style:x[6]}));
 original=(o?.rows??[]).filter(x=>/^[1-6]$/.test(x[0])&&/^\d{4}\s/.test(x[1]??"")&&x.length>=10).map(x=>({lane:+x[0],player_id:+x[1].slice(0,4),tilt:num(x[4]),exhibition_time:num(x[5]),lap_time:num(x[6]),turn_time:num(x[7]),straight_time:num(x[8]),exhibition_rating:num(x[9])}));
 if(original.some(x=>before.find(y=>y.lane===x.lane)?.player_id!==x.player_id))throw Error("racer identity mismatch between tabs");
 met=weather(bh);
 }
 return {venue,date,race_no:race,sources,original,before,complete:venue==="ashiya"?ashiyaOriginalOK(original):originalOK(original),before_complete:beforeOK(before),weather:met,...(venue==='ashiya'?{venue_conditions}:{}),...(diagnostics&&shape?{diagnostics:shape}:{})};
}

/** Parse only the venue's explicit header assignments; never execute source JS. */
export async function parseAshiyaVenueConditions(h,date,race,source) {
 const assignments=(selector)=>{
  const pattern=new RegExp("\\$\\(\\s*[\"']\\."+selector+"[\"']\\s*,\\s*parent\\.document\\s*\\)\\.html\\(\\s*(\"(?:\\\\.|[^\"\\\\])*\")\\s*\\)","g");
  const matches=[...h.matchAll(pattern)];
  if(matches.length!==1)throw Error("venue header missing or ambiguous: "+selector);
  return JSON.parse(matches[0][1]);
 };
 const tabs=assignments("yosou_race_tab_list");
 const selected=[...tabs.matchAll(/<a\b[^>]*>/gi)].filter(x=>/\bclass=['"][^'"]*\bselected\b/.test(x[0]));
 if(selected.length!==1)throw Error("venue selection missing");
 const attrs=Object.fromEntries([...selected[0][0].matchAll(/([\w-]+)=['"]([^'"]*)['"]/g)].map(x=>[x[1],x[2]]));
 if(attrs["data-day"]!==date||attrs["data-race"]!==String(race)||attrs["data-req"]!=="cyokuzen"||!attrs.class.split(/\s+/).includes("not-yet"))throw Error("venue race/date or open state mismatch");
 const deadlineText=clean(assignments("race_deadline").replace(/<\/span\s*$/i,"</span>"));
 const m=deadlineText.match(/^締切時刻\s*((?:[01]\d|2[0-3]):[0-5]\d)$/);
 if(!m)throw Error("official venue cutoff missing");
 const tags=assignments("info_tag_block");
 const flags=(clean(tags)+" "+[...tags.matchAll(/(?:alt|title)=['"]([^'"]*)['"]/gi)].map(x=>x[1]).join(" ")).normalize("NFKC").trim();
 if(/安定板\s*(?:非使用|不使用|使用なし|なし|使用しない)|周回短縮\s*(?:なし|中止)|(?:欠場|中止|不成立|延期)/.test(flags))throw Error("ambiguous venue conditions");
 const stabilizer=/安定板/.test(flags);
 const lap_shortened=/周回短縮|2\s*周(?:回|レース)?|1200\s*m/.test(flags);
 // An explicit empty information-tag block is the official "no special condition" state.
 // The official 4R fixed-entry label is independent of stabilizer/lap-shortening flags.
 // Nonempty special tags must be recognized; unknown tags fail closed.
 const residue=flags.replace(/進入固定|安定板(?:を)?(?:使用|装着)?|周回短縮|2\s*周(?:回|レース)?|1200\s*m|[\s・、,／/()]+/g,"");
 if(residue)throw Error("unrecognized venue condition tag");
 const conditions_sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(h))),x=>x.toString(16).padStart(2,"0")).join("");
 return {date:date.slice(0,4)+"-"+date.slice(4,6)+"-"+date.slice(6),venue:"ashiya",race_no:race,deadline:m[1],stabilizer,lap_shortened,conditions_sha256,source,source_kind:"official_venue_same_response"};
}
