// Shadow-only official HTML collectors. No production writes.
const roots={wakamatsu:"https://www.wmb.jp/sp/",fukuoka:"https://boatrace-fukuoka.com/sp/"};
const headers=root=>({"X-Requested-With":"XMLHttpRequest","Referer":root,"Accept":"text/html, */*; q=0.01"});
const clean=s=>s.replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&emsp;|&#160;/gi," ").replace(/\s+/g," ").trim().normalize("NFKC");
const num=s=>/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s??"")?Number(s):null;
export function parseST(s){const m=s.match(/^([FL])?(\.\d{2}|0\.\d{2})$/);return m&&m[1]!=="L"?(m[1]==="F"?-1:1)*Number(m[2]):null;}
const tables=html=>[...html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map(m=>({text:clean(m[0]),rows:[...m[0].matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].map(r=>[...r[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>clean(c[1])))}));
export function inspectOfficial(html,venue){
  const t=tables(html);
  const candidates=t.filter(x=>/展示\s*タイム|スタート展示|まわり足|回り足|登録番号/.test(x.text));
  return {venue,tables:candidates.map(x=>({header:x.rows.slice(0,2),rows:x.rows.slice(2,10)})),table_count:t.length};
}
export function parseOriginalRows(html,venue,{allowPartial=false}={}){
  const t=tables(html).find(x=>/一周/.test(x.text)&&/まわり足|回り足/.test(x.text)&&/直線/.test(x.text)&&/チルト/.test(x.text));
  if(!t)return [];
  const out=[];
  for(const row of t.rows){
    if(!/^[1-6]$/.test(row[0]??""))continue;
    // Venue table column layouts differ. Refuse ambiguous rows.
    const fields=venue==="wakamatsu"?row.slice(2):row.slice(1);
    const values=fields.map(s=>s.split(/\s+/).filter(Boolean));
    const flat=values.flat();
    if(flat.length<6)continue;
    // Find consecutive tilt, exhibition, lap, turn, straight values.
    const hits=[];
    for(let i=0;i+4<flat.length;i++){
      const a=flat.slice(i,i+5).map(num);
      const raw=flat.slice(i,i+5),bounds=[[30,50],[3,9],[4,10]];
      const measured=(v,k)=>Number.isFinite(v)&&v>=bounds[k][0]&&v<=bounds[k][1];
      const partial=allowPartial&&venue==="wakamatsu";
      const valid=bounds.every((_,k)=>measured(a[k+2],k)||(partial&&a[k+2]===null&&/^-+\.-+$/.test(raw[k+2])));
      if(Number.isFinite(a[0])&&a[0]>=-1&&a[0]<=3&&Number.isFinite(a[1])&&a[1]>=5&&a[1]<=9&&valid&&a.slice(2).some((v,k)=>measured(v,k)))hits.push(a);
    }
    if(hits.length!==1)continue;
    const [tilt,exhibition_time,lap_time,turn_time,straight_time]=hits[0];
    // Preserve only an explicitly stated registration number in the same original row.
    // Do not infer identity from lane number alone.
    const idMatches=[...row.slice(1).join(" ").matchAll(/(?:^|\s)(\d{4})\s*\//g)].map(m=>Number(m[1]));
    const player_id=idMatches.length===1?idMatches[0]:undefined;
    out.push({lane:Number(row[0]),...(player_id?{player_id}:{}),tilt,exhibition_time,lap_time,turn_time,straight_time});
  }
  return out;
}
export async function collectKyushu(venue,date,race){
  if(!roots[venue]||!/^\d{8}$/.test(date)||!Number.isInteger(race)||race<1||race>12)throw Error("invalid request");
  const root=roots[venue],today=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Tokyo"}).replace(/-/g,"");
  if(date!==today)throw Error("live date mismatch");
  let url,page=null;
  if(venue==="wakamatsu")url=root+"ajax/ajax_yosou.php?"+new URLSearchParams({targetday:date,race:String(race),req:"cyokuzen",run:"0"});
  else{
    const pageUrl=root+"index.php?page=yosou-cyokuzen&race="+race;
    const p=await fetch(pageUrl,{signal:AbortSignal.timeout(12000)});
    if(!p.ok)throw Error("race page unavailable HTTP "+p.status);
    page=await p.text();
    const vars=["prmD","targetD","prmR"].map(k=>page.match(new RegExp("\\b"+k+"\\s*=\\s*[\"']([^\"']*)[\"']"))?.[1]??null);
    if(vars.some(x=>x===null)||vars[2]!=="&race="+race||/[<>\s]/.test(vars.join("")))throw Error("query identity mismatch");
    // An empty date query is an unverified current-event page, not the requested race.
    if(!vars[0]&&!vars[1]){
      // The official current-meeting page intentionally omits historical date parameters.
      // Require explicit displayed date/race, today's JST date, and separately checked lineup.
      const day=Number(date.slice(4,6))+"月"+Number(date.slice(6,8))+"日";
      if(!clean(page).includes(day+" "+race+"R "))throw Error("Fukuoka displayed date/race not verified");
      url=root+"ajax/ajax_cyokuzen.php?"+new URLSearchParams({race:String(race)});
    }else{
      if(!vars.join("").includes(date))throw Error("Fukuoka query date not verified");
      url=root+"ajax/ajax_cyokuzen.php?"+vars.join("");
    }
  }
  const r=await fetch(url,{headers:headers(venue==="fukuoka"?root+"index.php?page=yosou-cyokuzen&race="+race:root),signal:AbortSignal.timeout(12000)});
  const html=await r.text();if(!r.ok||!html.trim())throw Error("empty official response"+(venue==="fukuoka"?" HTTP "+r.status:""));
  let original=parseOriginalRows(html,venue);
  const before=parseBeforeRows(html,venue);
  if(venue==="fukuoka"){
    // Original table has no registration numbers; establish identity from the same
    // official response, its separate exhibition table, and exact tilt/time match.
    const t=tables(html).find(x=>/登録番号/.test(x.text)&&/展示\s*タイム/.test(x.text)&&/チルト/.test(x.text));
    const rows=(t?.rows??[]).filter(r=>/^[1-6]$/.test(r[0]??""));
    const ids=rows.map(r=>({lane:Number(r[0]),player_id:Number(r[1]?.match(/(\d{4})\s*\//)?.[1]),exhibition_time:num(r[3]),tilt:num(r[4])}));
    if(ids.length===6&&ids.map(x=>x.lane).sort().join(",")==="1,2,3,4,5,6"&&ids.every(x=>Number.isInteger(x.player_id))&&new Set(ids.map(x=>x.player_id)).size===6){
      original=original.map(o=>{
        const x=ids.find(a=>a.lane===o.lane);
        return x&&x.exhibition_time===o.exhibition_time&&x.tilt===o.tilt&&(!o.player_id||o.player_id===x.player_id)?{...o,player_id:x.player_id}:o;
      });
    }
  }
  const weatherSamples=[html,page].filter(Boolean).map(h=>clean(h).match(/水面気象状況.{0,240}/)?.[0]).filter(Boolean);
  const weatherSample=weatherSamples.find(s=>parseWeatherSample(s,venue))??weatherSamples[0]??null;
  return {venue,date,race_no:race,source:url,complete:original.length===6&&original.map(x=>x.lane).sort().join(",")==="1,2,3,4,5,6",original,before,before_complete:before.length===6&&before.every(x=>Number.isInteger(x.player_id)&&Number.isFinite(x.start_time)&&Number.isInteger(x.exhibition_course))&&before.map(x=>x.exhibition_course).sort().join(',')==='1,2,3,4,5,6',weather:parseWeatherSample(weatherSample,venue),weather_sample:weatherSample};
}

export function parseBeforeRows(html,venue){
  const t=tables(html),out=new Map();
  const put=(lane,v)=>out.set(lane,{...out.get(lane),lane,...v});
  const lanes=rows=>rows.filter(r=>/^[1-6]$/.test(r[0]??""));
  if(venue==="wakamatsu"){
    const ids=t.find(x=>/級別\/登録番号/.test(x.text));
    for(const r of ids?.rows??[])for(let i=0;i+1<r.length;i+=2){
      const m=r[i+1].match(/^[AB][12]\s+(\d{4})\b/);
      if(/^[1-6]$/.test(r[i])&&m)put(Number(r[i]),{player_id:Number(m[1])});
    }
    const st=t.find(x=>/今節平均\s*ST/.test(x.text)&&/スタート展示/.test(x.text));
    const rows=lanes(st?.rows??[]);
    const raw=rows.flatMap(r=>r.slice(5)).join(" ");
    let starts=[...raw.matchAll(/(?:^|\s)([SD])\s+([FL]?\.\d{2})(?=\s|$)/g)];
    // Wakamatsu sometimes renders SD as an image without text. The six explicit
    // ST values remain ordered by exhibition course; do not invent style.
    if(starts.length!==6){
      const values=raw.trim().split(/\s+/);
      if(values.length===6&&values.every(v=>/^[FL]?(?:0)?\.\d{2}$/.test(v)))
        starts=values.map(v=>[v,undefined,v]);
    }
    if(rows.length===6&&starts.length===6)for(const r of rows){
      const course=Number(r[0]),lane=Number(r[1]),m=starts[course-1];
      if(m&&/^[1-6]$/.test(r[1]))put(lane,{exhibition_course:course,name:r[2],series_avg_st:num(r[3]),series_st_rank:num(r[4]),start_raw:m[2],start_time:parseST(m[2]),start_style:m[1]});
    }
  }else{
    const ids=t.find(x=>/登録番号/.test(x.text)&&/展示\s*タイム/.test(x.text));
    for(const r of lanes(ids?.rows??[])){
      const m=r[1]?.match(/(\d{4})\s*\//);
      if(m)put(Number(r[0]),{player_id:Number(m[1])});
    }
    const st=t.find(x=>/スタート展示/.test(x.text)&&/S\/D/.test(x.text));
    const rows=lanes(st?.rows??[]);
    if(rows.length===6)rows.forEach((r,i)=>{
      if(!/^[SD]$/.test(r[1])||!/^([FL])?\.\d{2}$/.test(r.at(-1)))return;
      put(Number(r[0]),{exhibition_course:i+1,start_style:r[1],start_raw:r.at(-1),start_time:parseST(r.at(-1))});
    });
    const series=t.find(x=>/今節平均ST/.test(x.text)&&/今節ST順/.test(x.text));
    for(const r of lanes(series?.rows??[])){
      const a=r.at(-1).split(/\s+/);
      if(a.length===2)put(Number(r[0]),{series_avg_st:num(a[0]),series_st_rank:num(a[1])});
    }
  }
  return [...out.values()].sort((a,b)=>a.lane-b.lane);
}
export function parseWeatherSample(s,venue){
  if(!s)return null;
  const m=venue==="wakamatsu"?s.match(/水面気象状況[: ]+(\d{1,2}:\d{2}現在|\d{1,2}R終了時点)\s+天候 風向 風速\s+(\S+)\s+([^()]+)\(([^)]+)\)\s+([\d.]+)m\s+波高 気温 水温\s+([\d.]+)cm\s+(-?[\d.]+)°C\s+(-?[\d.]+)°C/):s.match(/水面気象状況\s+(\d{1,2}\s*:\s*\d{2})\s*現在\s+天候 風向 波高\s+(\S+)\s+(\S+)\s+(\S+)\s+([\d.]+)cm\s+風速 気温 水温\s+([\d.]+)m\s+(-?[\d.]+)°C\s+(-?[\d.]+)°C/);
  if(!m)return null;
  return {observation_label:m[1].includes(":")?m[1].replace(/\s/g,"").replace("現在","")+"現在":m[1],observation_time:m[1].includes(":")?m[1].replace(/\s/g,"").replace("現在",""):null,observation_race:m[1].includes("R終了時点")?Number(m[1].split("R")[0]):null,observation_phase:m[1].includes("R終了時点")?"post_race":"current",weather:m[2]==="くもり"?"曇り":m[2],wind_direction_text:m[3].trim(),wind_relative:m[4],wind_speed:Number(m[venue==="wakamatsu"?5:6]),wave_height:Number(m[venue==="wakamatsu"?6:5]),air_temperature:Number(m[7]),water_temperature:Number(m[8]),observation_date_verified:false};
}
