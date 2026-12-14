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
