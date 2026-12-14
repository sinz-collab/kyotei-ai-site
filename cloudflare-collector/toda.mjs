// Shadow-only Toda official adapter. Never writes production data.
const root="https://www.boatrace-toda.jp/";
const tag=(s,k)=>s.match(new RegExp("<"+k+"(?:\\s[^>]*)?>([\\s\\S]*?)</"+k+">","i"))?.[1]?.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").trim()??"";
const numeric=v=>/^[+-]?\d+(?:\.\d+)?$/.test(v)?Number(v):null;
export function parseOriginal(xml){
  return Array.from(xml.matchAll(/<record(?:\s[^>]*)?>([\s\S]*?)<\/record>/gi),(m,i)=>{
    const fields={exhibition_time:"ttime",lap_time:"rnd",turn_time:"cnr",straight_time:"str",tilt:"tiltc",weight:"taiju",adjustment_weight:"ctaiju"};
    return {lane:i+1,...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,numeric(tag(m[1],v))]))};
  });
}
export function complete(rows){return rows.length===6&&rows.every((r,i)=>r.lane===i+1&&["exhibition_time","lap_time","turn_time","straight_time"].every(k=>Number.isFinite(r[k])&&r[k]>0));}
export async function collectToda(date,races=[1,2]){
  if(!/^\d{8}$/.test(date)||races.length>4||races.some(n=>!Number.isInteger(n)||n<1||n>12))throw Error("invalid request");
  const system=await fetch(root+"xml/system.xml",{signal:AbortSignal.timeout(15000)});
  if(!system.ok||tag(await system.text(),"date")!==date)throw Error("official date mismatch");
  const open=await fetch(root+"xml/kaisai/"+date+"/open_table.xml",{signal:AbortSignal.timeout(15000)});
  const openXml=await open.text();
  if(!open.ok||!/<honjo>\s*<jcd>02<\/jcd>/i.test(openXml))throw Error("Toda not confirmed open");
  return Promise.all(races.map(async race=>{
    const source=root+"xml/kaisai/"+date+"/race_table_original_"+String(race).padStart(2,"0")+".xml";
    const t=Date.now(),res=await fetch(source,{signal:AbortSignal.timeout(15000)});
    const entries=res.ok?parseOriginal(await res.text()):[];
    return {venue:"toda",date:date.replace(/^(\d{4})(\d{2})(\d{2})$/,"$1-$2-$3"),race_no:race,source,fetched_at:new Date().toISOString(),http_status:res.status,elapsed_ms:Date.now()-t,complete:res.ok&&complete(entries),data:{entries}};
  }));
}

export function parseBefore(xml,entryXml,date,race){
  for(const s of [xml,entryXml]){
    if(tag(s,"hdate")!==date||tag(s,"jcd")!=="02"||Number(tag(s,"rno"))!==race)throw Error("race identity mismatch");
  }
  const records=s=>Array.from(s.matchAll(/<record(?:\s[^>]*)?>([\s\S]*?)<\/record>/gi),m=>m[1]);
  const entries=records(entryXml),before=records(xml);
  const lanes=a=>a.map(s=>Number(tag(s,"teiban"))).sort((a,b)=>a-b).join(",");
  if(lanes(entries)!=="1,2,3,4,5,6"||lanes(before)!=="1,2,3,4,5,6")throw Error("incomplete lanes");
  const byLane=new Map(entries.map(s=>[Number(tag(s,"teiban")),s]));
  const norm=s=>s.normalize("NFKC").replace(/\s/g,"");
  const rows=before.map(s=>{
    const lane=Number(tag(s,"teiban")),e=byLane.get(lane),id=tag(e,"toban"),name=tag(s,"name"),rawId=tag(s,"toban");
    if(!/^\d{4}$/.test(id)||!name||norm(name)!==norm(tag(e,"name"))||(/^\d{4}$/.test(rawId)&&rawId!==id))throw Error("racer identity mismatch");
    const raw=tag(s,"sst"),flag=tag(s,"sjiko").toUpperCase(),match=raw.match(/^(?:0)?\.(\d{2})$/);
    // Accident encodings have not been verified against a real F/L example.
    const start_time=!flag&&match?Number(raw):null;
    return {lane,player_id:Number(id),name,exhibition_course:Number(tag(s,"scs")),start_time,start_raw:raw,start_flag:flag,exhibition_time:numeric(tag(s,"ttime")),tilt:numeric(tag(s,"tiltc"))};
  }).sort((a,b)=>a.lane-b.lane);
  const complete=rows.every(x=>x.start_time!==null&&x.exhibition_time>0&&Number.isFinite(x.tilt))&&rows.map(x=>x.exhibition_course).sort((a,b)=>a-b).join(",")==="1,2,3,4,5,6";
  return {complete,entries:rows,slit_source:rows.map(x=>({lane:x.lane,course:x.exhibition_course,start_time:x.start_time,start_raw:x.start_raw})).sort((a,b)=>a.course-b.course),distance_m:numeric(tag(entryXml,"kyori")),deadline:tag(entryXml,"stime")};
}
export async function collectTodaBefore(date,race){
  if(!/^\d{8}$/.test(date)||!Number.isInteger(race)||race<1||race>12)throw Error("invalid request");
  const prefix=root+"xml/kaisai/"+date+"/",suffix=String(race).padStart(2,"0")+".xml";
  const urls=[prefix+"race_table_before_"+suffix,prefix+"race_table_"+suffix];
  // Retry only transient upstream errors. 404 can mean not published or withdrawn.
  const read=async(url,kind)=>{
    for(let attempt=1;attempt<=2;attempt++){
      let r;
      try{r=await fetch(url,{signal:AbortSignal.timeout(8000)});}
      catch(e){if(attempt===1){await new Promise(resolve=>setTimeout(resolve,500));continue;}throw Error("Toda "+kind+" network failure");}
      if(r.ok)return r.text();
      const status=r.status;
      if(attempt===1&&[408,500,502,503,504].includes(status)){await new Promise(resolve=>setTimeout(resolve,500));continue;}
      throw Error("Toda "+kind+" HTTP "+status+(status===404?" (not published or withdrawn)":""));
    }
  };
  const [xml,entry]=await Promise.all(urls.map((url,i)=>read(url,i===0?"before":"entry")));
  return {venue:"toda",date:date.replace(/^(\d{4})(\d{2})(\d{2})$/,"$1-$2-$3"),race_no:race,sources:urls,fetched_at:new Date().toISOString(),...parseBefore(xml,entry,date,race)};
}

export function parseWeather(xml){
  const records=[...xml.matchAll(/<record(?:\s[^>]*)?>([\s\S]*?)<\/record>/gi)];
  if(records.length!==1)throw Error("weather record count");
  const s=records[0][1],race=numeric(tag(s,"rno"));
  const data={weather:tag(s,"tenko")||null,air_temperature:numeric(tag(s,"kion")),water_temperature:numeric(tag(s,"suion")),wave_height:numeric(tag(s,"hako")),wind_speed:numeric(tag(s,"fusoku")),wind_direction_text:tag(s,"fuko1")||null,wind_relative:tag(s,"fuko2")||null,water_level_raw:tag(s,"suii")||null,current_speed_raw:tag(s,"ryusoku")||null};
  return {reported_race:race,complete:Number.isInteger(race)&&race>=1&&race<=12&&["air_temperature","water_temperature","wave_height","wind_speed"].every(k=>Number.isFinite(data[k]))&&!!data.weather,data};
}
export async function collectTodaWeather(date){
  const urls=[root+"xml/system.xml",root+"xml/weather.xml"];
  const res=await Promise.all(urls.map(url=>fetch(url,{signal:AbortSignal.timeout(15000)})));
  if(res.some(r=>!r.ok))throw Error("weather unavailable");
  const [sys,xml]=await Promise.all(res.map(r=>r.text()));
  if(tag(sys,"date")!==date)throw Error("weather system date mismatch");
  return {date,source:urls[1],fetched_at:new Date().toISOString(),observation_date_verified:false,...parseWeather(xml)};
}
export function raceConditions(distance,explicitText){
  const shortened=distance===1800?false:distance===1200?true:null;
  const stabilizer=/安定板使用/.test(explicitText)?true:/安定板不使用|安定板なし/.test(explicitText)?false:null;
  return {distance_m:distance,lap_shortened:shortened,stabilizer};
}

// Deadline-only read independent of exhibition publication.
// A deadline by itself never proves a race finished, cancelled or postponed.
export function parseTodaDeadline(xml,date,race){
  if(!/^\d{8}$/.test(date)||!Number.isInteger(race)||race<1||race>12)throw Error("invalid request");
  if(tag(xml,"hdate")!==date||tag(xml,"jcd")!=="02"||Number(tag(xml,"rno"))!==race)throw Error("deadline identity mismatch");
  const raw=tag(xml,"stime").normalize("NFKC");
  const m=raw.match(/^([01]?\d|2[0-3]):([0-5]\d)$/)??raw.match(/^([01]\d|2[0-3])([0-5]\d)$/);
  if(!m)throw Error("deadline format unavailable");
  return {race,deadline:m[1].padStart(2,"0")+":"+m[2]};
}
export async function collectTodaDeadline(date,race){
  if(!/^\d{8}$/.test(date)||!Number.isInteger(race)||race<1||race>12)throw Error("invalid request");
  const source=root+"xml/kaisai/"+date+"/race_table_"+String(race).padStart(2,"0")+".xml";
  const r=await fetch(source,{signal:AbortSignal.timeout(10000),cache:"no-store"});
  if(!r.ok)throw Error("Toda deadline HTTP "+r.status);
  return {venue:"toda",date:date.replace(/^(\d{4})(\d{2})(\d{2})$/,"$1-$2-$3"),...parseTodaDeadline(await r.text(),date,race),source,fetched_at:new Date().toISOString(),verified:true};
}
