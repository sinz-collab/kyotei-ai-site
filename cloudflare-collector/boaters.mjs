// Shadow-only fallback; explicit date/race identity, no production writes.
export async function collectBoaters(name,date,race,kind){
 if(!["shimonoseki","omura"].includes(name)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isInteger(race)||race<1||race>12||!["before","original"].includes(kind))throw Error("invalid request");
 const t=Date.now();
const base="https://boaters-boatrace.com/race/"+name+"/"+date+"/"+race+"R/last-minute";
const url=base+(kind==="original"?"?last-minute-content=original-tenji":"");
  const r=await fetch(url,{signal:AbortSignal.timeout(15000)}),h=await r.text();
  if(!r.ok||!h.includes('rel="canonical" href="'+base+'"'))throw Error("HTTP or canonical mismatch");
  const clean=s=>s.replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<style\b[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/\s+/g," ").trim().normalize("NFKC");
  const plain=clean(h),i=plain.indexOf("直前情報 オリジナル展示"),p=plain.slice(i,i+4200);
  if(i<0)throw Error("missing data section");
  const ids=new Map(),names=new Map();
  for(const m of h.matchAll(/"__typename":"CrawledRaceRacer","id":"\d+","name":"([^"]+)","rank":"[AB][12]","boatNumber":([1-6]),"regN":(\d{4})/g)){
    const lane=+m[2],id=+m[3];if(ids.has(lane)&&ids.get(lane)!==id)throw Error("ambiguous racer identity");
    ids.set(lane,id);names.set(lane,m[1].normalize("NFKC").replace(/\s/g,""));
  }
  const valid=rows=>rows.length===6&&rows.map(x=>x.lane).sort().join(",")==="1,2,3,4,5,6"&&rows.every(x=>Number.isInteger(x.player_id));
  let rows,weather=null;
  if(kind==="before"){
    const split=p.split("スタート情報 枠 並び ST");
    if(split.length!==2)throw Error("missing start section");
    const re=/(?:^|\s)([1-6])\s+(.+?)\s+[AB][12]\s+(?:-|[\d.]+\s*kg)\s+[\d.]+\s*kg\s+(\d+\.\d+)\s+(-?\d+\.\d+)\s+.*?(?=\s[1-6]\s+\S|直前情報について|$)/g;
    const a=[...split[0].matchAll(re)].map(m=>({lane:+m[1],name:m[2].replace(/\s/g,""),player_id:ids.get(+m[1]),exhibition_time:+m[3],tilt:+m[4]}));
    const starts=[...split[1].split("水面気象情報")[0].matchAll(/([1-6])\s+(F?\.\d{2})(?=\s|$)/g)];
    rows=a.map(x=>{const j=starts.findIndex(m=>+m[1]===x.lane),v=starts[j]?.[2];if(x.name!==names.get(x.lane)||j<0)throw Error("racer/start mismatch");return {...x,exhibition_course:j+1,start_time:Number(v.replace(/^F/,"-"))};});
    if(starts.length!==6)throw Error("missing starts");
    const w=split[1].match(/水面気象情報 風速 ([\d.]+) m\/s 風向 (\S+) 天候 (\S+) 気温 (-?[\d.]+) °C 波高 ([\d.]+) cm 水温 (-?[\d.]+) °C/);
    if(w)weather={wind_speed:+w[1],wind_direction_text:w[2],weather:w[3],air_temperature:+w[4],wave_height:+w[5],water_temperature:+w[6],observation_date_verified:false};
  }else{
    const body=p.split("SUM理論")[0];
    rows=[...body.matchAll(/(?:^|\s)([1-6])\s+(.+?)\s+[AB][12]\s+(\d+\.\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)(?=\s|$)/g)].map(m=>{const lane=+m[1];if(m[2].replace(/\s/g,"")!==names.get(lane))throw Error("racer mismatch");return {lane,player_id:ids.get(lane),lap_time:+m[3],turn_time:+m[4],straight_time:+m[5],exhibition_time:+m[6]};});
  }
  if(!valid(rows))throw Error("incomplete rows");
  return {venue:name,date,race_no:race,kind,rows,weather,source:url,elapsed_ms:Date.now()-t};

}
