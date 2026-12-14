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
  const responses=await Promise.all(urls.map(url=>fetch(url,{signal:AbortSignal.timeout(15000)})));
  if(responses.some(r=>!r.ok))throw Error("official XML unavailable");
  const [xml,entry]=await Promise.all(responses.map(r=>r.text()));
  return {venue:"toda",date:date.replace(/^(\d{4})(\d{2})(\d{2})$/,"$1-$2-$3"),race_no:race,sources:urls,fetched_at:new Date().toISOString(),...parseBefore(xml,entry,date,race)};
}
