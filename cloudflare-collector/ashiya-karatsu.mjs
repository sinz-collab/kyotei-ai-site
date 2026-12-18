// Shadow-only: no production writes.
const clean=s=>s.replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/\s+/g," ").trim().normalize("NFKC");
const num=s=>/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s??"")?Number(s):null;
const st=s=>/^F?\.\d{2}$/.test(s??"")?Number(s.replace(/^F/,"-")):null;
const tables=h=>[...h.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map(m=>({text:clean(m[0]),rows:[...m[0].matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].map(r=>[...r[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>clean(c[1])))}));
const valid=(rows,k)=>rows.length===6&&rows.map(r=>r[k]).sort().join(",")==="1,2,3,4,5,6";
const originalOK=r=>valid(r,"lane")&&r.every(x=>Number.isFinite(x.tilt)&&["exhibition_time","lap_time","turn_time","straight_time"].every(k=>Number.isFinite(x[k])&&x[k]>0));
const beforeOK=r=>valid(r,"lane")&&valid(r,"exhibition_course")&&r.every(x=>Number.isInteger(x.player_id)&&Number.isFinite(x.start_time));
const get=async(url,headers={})=>{const r=await fetch(url,{headers,signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("official HTTP "+r.status);return r.text();};
function weather(h){const s=clean(h);const m=s.match(/水面気象状況[(: ]*(\d{1,2}R終了時点|\d{1,2}:\d{2}現在)[) ]*天候 風向 風速 波高 気温 水温\s+(\S+)\s+([^()]+)\(([^)]+)\)\s+([\d.]+)m\s+([\d.]+)cm\s+(-?[\d.]+)°C\s+(-?[\d.]+)°C/);return m?{observation_label:m[1],observation_phase:m[1].includes("終了")?"post_race":"current",weather:m[2],wind_direction_text:m[3].trim(),wind_relative:m[4],wind_speed:+m[5],wave_height:+m[6],air_temperature:+m[7],water_temperature:+m[8],observation_date_verified:false}:null;}
export async function collectAshiyaKaratsu(venue,date,race,{diagnostics=false}={}){
 if(!["ashiya","karatsu"].includes(venue)||!/^\d{8}$/.test(date)||!Number.isInteger(race)||race<1||race>12)throw Error("invalid request");
 if(date!==new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Tokyo"}).replace(/-/g,""))throw Error("live date mismatch");
 let original,before,met,sources,shape;
 if(venue==="ashiya"){
 const root="https://www.boatrace-ashiya.com/sp/",url=root+"ajax/ajax_yosou.php?targetday="+date+"&race="+race+"&req=cyokuzen&run=0";
 const h=await get(url,{"X-Requested-With":"XMLHttpRequest","Referer":root+"index.php?page=yosou-yosou","Accept":"text/html, */*; q=0.01"}),t=tables(h);
 if(diagnostics)shape={html_chars:h.length,table_count:t.length,text_prefix:clean(h).slice(0,350),tables:t.map(x=>({rows:x.rows.length,heading:x.text.slice(0,180),first_rows:x.rows.slice(0,2)}))};
 const ids=t.find(x=>/登番/.test(x.text)&&/チルト/.test(x.text)),o=t.find(x=>/一周/.test(x.text)&&/まわり足/.test(x.text)&&/チルト/.test(x.text)),b=t.find(x=>/今節平均ST/.test(x.text)&&/スタート展示/.test(x.text));
 const map=new Map((ids?.rows??[]).filter(x=>/^[1-6]$/.test(x[0])&&/^\d{4}\s/.test(x[2]??"")).map(x=>[+x[0],+x[2].slice(0,4)]));
 original=(o?.rows??[]).filter(x=>/^[1-6]$/.test(x[0])&&x.length>=7).map(x=>({lane:+x[0],tilt:num(x[2]),exhibition_time:num(x[3]),lap_time:num(x[4]),turn_time:num(x[5]),straight_time:num(x[6])}));
 const raw=(b?.rows??[]).filter(x=>/^[1-6]$/.test(x[0])&&/^[1-6]$/.test(x[1])),starts=raw.flatMap(x=>x.slice(3)).join(" ").match(/(?:[FL])?\.\d{2}/g)??[];
 before=starts.length===6?raw.map(x=>({lane:+x[1],player_id:map.get(+x[1]),exhibition_course:+x[0],start_time:st(starts[+x[0]-1]),start_raw:starts[+x[0]-1],series_avg_st:num(x[2])})):[];
 met=weather(h);sources=[url];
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
 return {venue,date,race_no:race,sources,original,before,complete:originalOK(original),before_complete:beforeOK(before),weather:met,...(diagnostics&&shape?{diagnostics:shape}:{})};
}
