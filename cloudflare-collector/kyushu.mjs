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
export function parseOriginalRows(html,venue){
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
      if(a.every(Number.isFinite)&&a[0]>=-1&&a[0]<=3&&a[1]>=5&&a[1]<=9&&a[2]>=30&&a[2]<=50&&a[3]>=3&&a[3]<=9&&a[4]>=4&&a[4]<=10)hits.push(a);
    }
    if(hits.length!==1)continue;
    const [tilt,exhibition_time,lap_time,turn_time,straight_time]=hits[0];
    out.push({lane:Number(row[0]),tilt,exhibition_time,lap_time,turn_time,straight_time});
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
    if(!p.ok)throw Error("race page unavailable");
    page=await p.text();
    const vars=["prmD","targetD","prmR"].map(k=>page.match(new RegExp("\\b"+k+"\\s*=\\s*[\"']([^\"']*)[\"']"))?.[1]??null);
    if(vars.some(x=>x===null)||vars[2]!=="&race="+race||/[<>\s]/.test(vars.join("")))throw Error("query identity mismatch");
    url=root+"ajax/ajax_cyokuzen.php?"+vars.join("");
  }
  const r=await fetch(url,{headers:headers(venue==="fukuoka"?root+"index.php?page=yosou-cyokuzen&race="+race:root),signal:AbortSignal.timeout(12000)});
  const html=await r.text();if(!r.ok||!html.trim())throw Error("empty official response");
  const original=parseOriginalRows(html,venue);
  return {venue,date,race_no:race,source:url,complete:original.length===6&&original.map(x=>x.lane).sort().join(",")==="1,2,3,4,5,6",original,diagnostic:inspectOfficial(html,venue),weather_sample:clean(page??html).match(/水面気象状況.{0,200}/)?.[0]??null};
}
