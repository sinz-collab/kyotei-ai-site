async function noticeMatches(b,env){
 // Only display evidence, never prediction admission. The confirmed full-day schedule is a sealed deployment input.
 if(env.VERIFIED_SCHEDULE){try{const d=JSON.parse(env.VERIFIED_SCHEDULE);return d.date===b.date&&d.venue==='ashiya'&&d.races.some(x=>x.race===b.race&&x.deadline===b.deadline&&x.morning_deadline===b.morning_deadline);}catch{return false;}}

 if(!b.morning_deadline||b.morning_deadline===b.deadline)return true;
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(b.deadline))return false;
 const response=await fetch("https://www.boatrace-ashiya.com/",{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(10000)});
 if(!response.ok)return false;
 const h=(await response.text()).replace(/<[^>]+>/g," ").normalize("NFKC").replace(/\s+/g,"");
 const [,month,day]=b.date.split("-").map(Number);
 return h.includes("本日"+month+"月"+day+"日")&&new RegExp("第"+b.race+"Rのスタート展示は\\d{1,2}:\\d{2}[、,]発売締切予定時刻は"+b.deadline+"となっております").test(h);
}
export default {async fetch(req,env){
 if(req.method!=="POST"||req.headers.get("x-probe-key")!==env.PROBE_KEY)return new Response("Not found",{status:404});
 const b=await req.json(),date=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 if(b.date!==date||!Number.isInteger(b.race)||b.race<1||b.race>12||!["odds3t","raceresult","racelist"].includes(b.page))return new Response("Bad request",{status:400});
 if(b.page==="odds3t"){try{if(!await noticeMatches(b,env))return Response.json({state:"deadline_notice_unverified"},{status:409});}catch{return Response.json({state:"deadline_notice_unverified"},{status:409});}}
 if(b.page==="raceresult"){const c=Date.parse(date+"T"+b.deadline+":00+09:00");if(!Number.isFinite(c)||Date.now()<c+9*60000)return Response.json({state:"result_not_due"},{status:409});}
 const url=["odds3t","raceresult"].includes(b.page)?"https://www.boatrace-ashiya.com/modules/yosou/group-odds-result.php?day="+date.replaceAll("-","")+"&race="+b.race+"&if=1":"https://www.boatrace.jp/owpc/pc/race/"+b.page+"?rno="+b.race+"&jcd=21&hd="+date.replaceAll("-","");
 let r;try{r=await fetch(url,{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(12000)});}catch{return Response.json({state:"official_fetch_error"},{status:502});}
 if(!r.ok)return Response.json({state:"source_http",http:r.status},{status:502});
 if(r.url&&r.url!==url)return Response.json({state:"official_redirect_identity_unverified"},{status:502});
 return new Response(r.body,{headers:{"content-type":"text/html;charset=utf-8","cache-control":"no-store"}});
}};
