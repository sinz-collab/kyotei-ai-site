// Shadow-only Omura trifecta odds; independent of forecast probabilities.
const plain=s=>s.replace(/<[^>]*>/g,"").replace(/&nbsp;|&#160;/gi," ").normalize("NFKC").replace(/\s+/g,"").trim();
const src=(date,race)=>"https://omurakyotei.jp/yosou/sp/odds/?day="+date.replaceAll("-","")+"&race="+String(race).padStart(2,"0");
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,"0")).join("");
export function parseOdds(html,date,race,names){
 const day=date.replaceAll("-",""),rr=String(race).padStart(2,"0");
 if(!new RegExp('href=["\'][^"\']*/yosou/sp/odds/\\?day='+day+'(?:&amp;|&)race='+rr+'["\']','i').test(html)||![...html.matchAll(/<option\b[^>]*\bselected(?:\s*=\s*["'][^"']*["'])?[^>]*>/gi)].some(m=>Number(m[0].match(/\bvalue\s*=\s*["']?(\d+)/i)?.[1])===race))throw Error("identity");
 const stamp=html.match(/<p\b[^>]*class=["']lastdate["'][^>]*>([\s\S]*?)<\/p>/i);
 const time=plain(stamp?.[1]??"").match(/^最終更新日:([01]\d|2[0-3]):([0-5]\d)$/);
 if(!time)throw Error("not_live_odds");
 const region=html.match(/<div\b[^>]*id=["']tbloddsrt3["'][^>]*>([\s\S]*?)<\/div>/i)?.[1];
 if(!region)throw Error("odds_table");
 const odds={},seen=new Set();
 for(const part of region.split(/<table\b/i).slice(1)){
   const leaf=part.split(/<\/table>/i)[0];
   if(!/\bplayercell\b/.test(leaf))continue;
   const rows=[...leaf.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>[...m[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)].map(c=>({attr:c[1],text:plain(c[2])})));
   if(rows.length!==21||rows[0].length!==2)throw Error("row_count");
   const first=Number(rows[0][0].text);
   if(!Number.isInteger(first)||first<1||first>6||seen.has(first)||rows[0][1].text!==plain(names[first]??""))throw Error("racer_identity");
   seen.add(first);let second=0;
   for(let i=1;i<21;i++){
     const cells=rows[i],group=(i-1)%4===0;
     if(cells.length!==(group?3:2))throw Error("row_shape");
     if(group){if(!/\browspan=["']?4\b/i.test(cells[0].attr))throw Error("rowspan");second=Number(cells[0].text);}
     const third=Number(cells.at(-2).text),value=cells.at(-1).text,key=[first,second,third].join("-");
     if(![first,second,third].every(n=>Number.isInteger(n)&&n>=1&&n<=6)||new Set([first,second,third]).size!==3||key in odds||!/\boddsitem\b/.test(cells.at(-1).attr)||!/^\d{1,4}\.\d$/.test(value)||Number(value)<1)throw Error("invalid_odds");
     odds[key]=Number(value);
   }
 }
 if(seen.size!==6||Object.keys(odds).length!==120)throw Error("incomplete_odds");
 return {source_updated_at:date+"T"+time[1]+":"+time[2]+":00+09:00",odds};
}
export async function collect(req,env,{clock=()=>new Date(),fetcher=fetch}={}){
 const now=clock(),{date,race,deadline,names,morning_commit}=req,cutoff=Date.parse(date+"T"+deadline+":00+09:00");
 if(date!==env.PILOT_DATE||date!==new Date(now.getTime()+9*3600000).toISOString().slice(0,10)||now.getTime()>=Number(env.PILOT_EXPIRES)||!Number.isInteger(race)||race<1||race>12||!Number.isFinite(cutoff)||!names||Object.keys(names).sort().join("")!=="123456"||!Object.values(names).every(n=>typeof n==="string"&&plain(n))||!/^[a-f0-9]{40}$/.test(morning_commit))throw Error("request_identity");
 if(now.getTime()<cutoff-25*60000||now.getTime()>=cutoff)return {state:"outside_window",race};
 const url=src(date,race),opts={redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(12000)};let res=await fetcher(url,opts);
 if(res.status>=300&&res.status<400){const loc=res.headers.get("location");if(!loc)throw Error("redirect");const dest=new URL(loc,url),expect=new URL(url);if(dest.protocol!=="https:"||!["omurakyotei.jp","www.omurakyotei.jp"].includes(dest.hostname)||dest.pathname!==expect.pathname||dest.search!==expect.search)throw Error("redirect_identity");res=await fetcher(dest.href,opts);}
 if(!res.ok)throw Error("source_http_"+res.status);
 const html=await res.text(),fetched=clock();if(html.length>400000||fetched.getTime()>=cutoff)throw Error("size_or_cutoff");
 const parsed=parseOdds(html,date,race,names),updated=Date.parse(parsed.source_updated_at);
 if(updated>fetched.getTime()||updated>=cutoff||updated<fetched.getTime()-60*60000)throw Error("source_time");
 const key="phase3/odds/"+date+"/omura/"+String(race).padStart(2,"0")+"/latest.json";
 const existing=await env.SHADOW.get(key);
 if(existing){const old=await existing.json();if(Date.parse(old.source_updated_at)>=updated)return {state:"unchanged",race,count:120};}
 const body={schema:1,venue:"omura",date,race,deadline,morning_commit,source:url,origin:"official_venue_odds",prediction_input:false,...parsed,fetched_at:fetched.toISOString()};
 const record={...body,content_sha256:await hash(JSON.stringify(body))};
 if(clock().getTime()>=cutoff)throw Error("cutoff_before_save");
 const saved=await env.SHADOW.put(key,JSON.stringify(record),{onlyIf:existing?{etagMatches:existing.etag}:{etagDoesNotMatch:"*"}});
 if(!saved)return {state:"concurrent_update",race};
 const check=await env.SHADOW.get(key);if(!check||await check.text()!==JSON.stringify(record))throw Error("readback");
 return {state:"stored_odds",race,count:120,readback:true,updated:parsed.source_updated_at};
}
export async function tick(env,now=new Date(),opts={}){
 const date=new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
 if(date!==env.PILOT_DATE||now.getTime()>=Number(env.PILOT_EXPIRES))return {state:"inactive"};
 const races=JSON.parse(env.ODDS_RACES),target=races.find(r=>{const c=Date.parse(date+"T"+r.deadline+":00+09:00"),minutes=Math.ceil((c-now.getTime())/60000);return now.getTime()<c&&[25,10,5,2,1].includes(minutes);});
 if(!target)return {state:"not_due"};
 return collect(target,env,opts);
}
export default {async fetch(req,env){if(req.method!=="POST"||new URL(req.url).pathname!=="/capture"||!env.PROBE_KEY||req.headers.get("x-phase3-key")!==env.PROBE_KEY)return new Response("Not found",{status:404});try{const result=await tick(env);console.log("omura-odds",JSON.stringify(result));return Response.json(result);}catch(e){return Response.json({state:"unverified",reason:String(e).slice(0,120)},{status:422});}},async scheduled(event,env){try{console.log("omura-odds",JSON.stringify(await tick(env)));}catch(e){console.log("omura-odds",JSON.stringify({state:"unverified",reason:String(e).slice(0,120)}));}}};
