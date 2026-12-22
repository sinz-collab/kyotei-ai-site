// Shadow-only national official schedule adapter. Never infers race completion.
export const OFFICIAL_VENUE_CODES=Object.freeze({kiryu:"01",toda:"02",edogawa:"03",heiwajima:"04",tamagawa:"05",hamanako:"06",gamagori:"07",tokoname:"08",tsu:"09",mikuni:"10",biwako:"11",suminoe:"12",amagasaki:"13",naruto:"14",marugame:"15",kojima:"16",miyajima:"17",tokuyama:"18",shimonoseki:"19",wakamatsu:"20",ashiya:"21",fukuoka:"22",karatsu:"23",omura:"24"});
const codes=OFFICIAL_VENUE_CODES;
const plain=s=>s.replace(/<!--[\s\S]*?-->/g," ").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().normalize("NFKC");
const mins=s=>Number(s.slice(0,2))*60+Number(s.slice(3));
export function parseNationalDeadlines(html,venue,date){
 const code=codes[venue],day=date.replace(/-/g,"");
 if(!code||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error("invalid schedule identity");
 // Require all twelve race links for the requested venue and date in the same schedule table.
 const tables=[...html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map(m=>m[0]);
 const hits=[];
 for(const table of tables){
  const rows=[...table.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].map(m=>m[0]);
  const header=rows.find(r=>/\b12R\b/.test(plain(r))&&/\b1R\b/.test(plain(r)));
  if(!header)continue;
  const ids=[];
  for(const m of header.matchAll(/href\s*=\s*["']([^"']+)["']/gi)){
   const href=m[1].replace(/&amp;/g,"&");
   const u=new URL(href,"https://www.boatrace.jp");
   if(u.hostname==="www.boatrace.jp"&&u.pathname.endsWith("/racelist")&&u.searchParams.get("jcd")===code&&u.searchParams.get("hd")===day)ids.push(Number(u.searchParams.get("rno")));
  }
  if(ids.join(",")!=="1,2,3,4,5,6,7,8,9,10,11,12")continue;
  const deadlineRows=rows.filter(r=>plain(r).startsWith("締切予定時刻"));
  if(deadlineRows.length!==1)continue;
  const cells=[...deadlineRows[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m=>plain(m[1]));
  if(cells.length!==13||cells[0]!=="締切予定時刻")continue;
  const times=cells.slice(1);
  if(times.some(t=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||times.some((t,i)=>i&&mins(t)<=mins(times[i-1])))continue;
  hits.push(times.map((deadline,i)=>({race:i+1,deadline})));
 }
 if(hits.length!==1)throw Error("national schedule table unverified");
 return hits[0];
}
export async function collectNationalDeadlines(venue,date){
 const code=codes[venue];
 if(!code||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error("invalid request");
 const source="https://www.boatrace.jp/owpc/pc/race/racelist?rno=1&jcd="+code+"&hd="+date.replace(/-/g,"");
 for(let attempt=1;attempt<=2;attempt++){
  let r,html;
  try{
   r=await fetch(source,{cache:"no-store",signal:AbortSignal.timeout(12000)});
   if(r.ok)html=await r.text();
  }catch(e){
   if(attempt===1){await new Promise(resolve=>setTimeout(resolve,500));continue;}
   throw Error("national schedule network failure: "+String(e));
  }
  if(!r.ok){
   if(attempt===1&&[408,500,502,503,504].includes(r.status)){await new Promise(resolve=>setTimeout(resolve,500));continue;}
   throw Error("national schedule HTTP "+r.status);
  }
  const deadlines=parseNationalDeadlines(html,venue,date);
  return {venue,date,deadlines,source,verified:true,fetched_at:new Date().toISOString(),terminal_status_verified:false,attempts:attempt};
 }
}
