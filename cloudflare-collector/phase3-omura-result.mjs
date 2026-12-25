// Isolated post-cutoff Omura result collector. Never reads/writes prediction inputs.
const plain=s=>s.replace(/<[^>]*>/g,"").replace(/&nbsp;|&#160;/gi," ").normalize("NFKC").replace(/\s+/g,"").trim();
const table=(html,id)=>{const re=new RegExp('<table\\b[^>]*\\bid=["\']'+id+'["\'][^>]*>([\\s\\S]*?)<\\/table>','gi'),m=[...html.matchAll(re)];if(m.length!==1)throw Error("pending_"+id);return m[0][1];};
const rows=s=>[...s.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>[...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c=>c[1]));
const six=xs=>xs.length===6&&[...xs].sort((a,b)=>a-b).join(",")==="1,2,3,4,5,6";
const lane=s=>Number(s.match(/\/images\/common\/s([1-6])\.gif/i)?.[1]);
const yen=s=>/^[\d,]+円$/.test(s)?Number(s.replace(/[,円]/g,"")):NaN;
const positive=v=>Number.isSafeInteger(v)&&v>0;
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,"0")).join("");
export function parseResultPage(html,date,race,ids){
 const day=date.replaceAll("-",""),rr=String(race).padStart(2,"0");
 const identity=new RegExp('href=["\'][^"\']*/yosou/sp/result/\\?day='+day+'(?:&amp;|&)race='+rr+'["\']','i');
 const selected=[...html.matchAll(/<option\b[^>]*\bselected(?:\s*=\s*["'][^"']*["'])?[^>]*>/gi)].map(m=>Number(m[0].match(/\bvalue\s*=\s*["']?(\d+)/i)?.[1]));
 if(!identity.test(html)||!selected.includes(race))throw Error("page_identity");
 const finish=rows(table(html,"tbl_race"));
 if(finish.length!==7||finish[0].map(plain).join("|")!=="着|枠|選手名|コース|ST|タイム")throw Error("finish_layout");
 const entries=finish.slice(1).map((r,i)=>{
   if(r.length!==6)throw Error("irregular_finish");
   const placeText=plain(r[0]),place=placeText==="転"&&i>=3?"転":Number(placeText);
   if(place!==i+1&&place!=="転")throw Error("irregular_finish");
   const l=lane(r[1]),p=Number(r[2].match(/toban=(\d{4})/i)?.[1]),c=Number(plain(r[3])),st=plain(r[4]),time=plain(r[5]);
   if(ids[String(l)]!==p||!/^\.?\d{2}$|^0\.\d{2}$/.test(st)||(!/^\d+'\d{2}"\d$/.test(time)&&!(i>=3&&time===""))||(place==="転"&&time!==""))throw Error("result_identity_or_ST");
   return {place,lane:l,player_id:p,course:c,start_raw:st,race_time:time};
 });
 if(entries.some((x,i)=>i>0&&entries[i-1].place==="転"&&x.place!=="転"))throw Error("finish_order");
 if(!six(entries.map(x=>x.lane))||!six(entries.map(x=>x.course)))throw Error("six_entries");
 const payouts=rows(table(html,"tbl_harai"));
 const k=payouts.filter(r=>plain(r[0])==="決まり手");
 if(k.length!==1||!["逃げ","差し","まくり","まくり差し","抜き","恵まれ"].includes(plain(k[0][1])))throw Error("kimarite_missing");
 const detail=rows(table(html,"tbl_detail")),matches=detail.filter(r=>plain(r[0])==="3連勝単式");
 if(matches.length!==1)throw Error("payout_layout");
 const row=matches[0],order=entries.slice(0,3).map(x=>x.lane),payout3t=yen(plain(row[2])),popularity3t=Number(plain(row[3]));
 if(plain(row[1])!==order.join("-")||!positive(payout3t)||payout3t%10||!positive(popularity3t)||popularity3t>120)throw Error("payout_mismatch");
 const payoutSum=payouts.filter(r=>r.some(c=>plain(c)==="3連勝単式"));
 if(payoutSum.length!==1){throw Error("payout_summary");}
 const ix=payoutSum[0].findIndex(c=>plain(c)==="3連勝単式");
 if(yen(plain(payoutSum[0][ix+2]))!==payout3t||[...payoutSum[0][ix+1].matchAll(/\/images\/common\/s([1-6])\.gif/gi)].map(m=>Number(m[1])).join("-")!==order.join("-"))throw Error("payout_summary_mismatch");
 // Admit verified non-refund results including official trailing capsizes and missing lower-place times.
 const refundIndex=detail.findIndex(r=>r.some(c=>plain(c)==="返還"));
 if(refundIndex<0||!detail[refundIndex+1]||plain(detail[refundIndex+1].at(-1))!=="")throw Error("refund_unverified");
 const index=detail.indexOf(row);if(!detail[index+1]||plain(detail[index+1][0])!==""||plain(detail[index+1][1])!=="")throw Error("multiple_payouts");
 return {order,entries,kimarite:plain(k[0][1]),payout3t,popularity3t};
}
const source=(date,race)=>"https://omurakyotei.jp/yosou/sp/result/?day="+date.replaceAll("-","")+"&race="+String(race).padStart(2,"0");
export async function captureResult(req,env,{clock=()=>new Date(),fetcher=fetch}={}){
 if(!env.PROBE_KEY||req.headers.get("x-phase3-key")!==env.PROBE_KEY||req.method!=="POST"||new URL(req.url).pathname!=="/capture")return Response.json({error:"not_found"},{status:404});
 try{
   const {date,race,deadline,ids,morning_commit}=await req.json(),now=clock(),today=new Date(now.getTime()+9*3600000).toISOString().slice(0,10),cutoff=Date.parse(date+"T"+deadline+":00+09:00");
   if(date!==today||date!==env.PILOT_DATE||!Number.isFinite(Number(env.PILOT_EXPIRES))||now.getTime()>=Number(env.PILOT_EXPIRES)||!Number.isInteger(race)||race<1||race>12||!/^([01]\d|2[0-3]):[0-5]\d$/.test(deadline)||!Number.isFinite(cutoff)||!ids||Object.keys(ids).sort().join("")!=="123456"||new Set(Object.values(ids)).size!==6||!Object.values(ids).every(x=>Number.isInteger(x)&&x>=1000&&x<=9999)||!/^[a-f0-9]{40}$/.test(morning_commit))return Response.json({error:"invalid_request"},{status:400});
   if(now.getTime()<cutoff+9*60000)return Response.json({state:"outside_result_window"});
   const url=source(date,race),opts={redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(12000)};let res=await fetcher(url,opts);
   if(res.status>=300&&res.status<400){const location=res.headers.get("location");if(!location)throw Error("result_redirect_missing");const dest=new URL(location,url),expected=new URL(url);if(dest.protocol!=="https:"||!["omurakyotei.jp","www.omurakyotei.jp"].includes(dest.hostname)||dest.pathname!==expected.pathname||dest.search!==expected.search)throw Error("result_redirect_identity");res=await fetcher(dest.href,opts);}
   if(!res.ok)return Response.json({state:"source_unavailable",http:res.status},{status:502});
   const html=await res.text(),fetched=clock();if(html.length>400000||fetched.getTime()>=Number(env.PILOT_EXPIRES))throw Error("source_size_or_expiry");
   const parsed=parseResultPage(html,date,race,ids);
   const payload={schema:1,venue:"omura",date,race,deadline,morning_commit,origin:"official_venue_result",prediction_input:false,...parsed};
   const sha=await hash(JSON.stringify(payload)),key="phase3/results/"+date+"/omura/"+String(race).padStart(2,"0")+"/"+sha+".json";
   let existing=await env.SHADOW.get(key),state="existing_result";
   if(!existing){await env.SHADOW.put(key,JSON.stringify({...payload,content_sha256:sha,fetched_at:fetched.toISOString(),source:url}),{onlyIf:{etagDoesNotMatch:"*"}});existing=await env.SHADOW.get(key);state="stored_result";}
   if(!existing)throw Error("readback_missing");
   const record=await existing.json(),{content_sha256,fetched_at,source:storedSource,...body}=record;
   if(content_sha256!==sha||storedSource!==url||await hash(JSON.stringify(body))!==sha||!Number.isFinite(Date.parse(fetched_at))||Date.parse(fetched_at)<cutoff+9*60000)throw Error("readback_mismatch");
   console.log("omura-result",JSON.stringify({race,date,state,readback:true}));
   return Response.json({state,key,readback:true,result:record});
 }catch(e){return Response.json({state:"unverified_result",reason:String(e).slice(0,120)},{status:422});}
}
export default {fetch:captureResult};
