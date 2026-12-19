export default {async fetch(req,env){
 if(req.method!=="POST"||req.headers.get("x-probe-key")!==env.PROBE_KEY)return new Response("Not found",{status:404});
 const b=await req.json(),date=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 if(b.date!==date||!Number.isInteger(b.race)||b.race<1||b.race>12||!["odds3t","raceresult","racelist"].includes(b.page))return new Response("Bad request",{status:400});
 const url="https://www.boatrace.jp/owpc/pc/race/"+b.page+"?rno="+b.race+"&jcd=21&hd="+date.replaceAll("-","");
 const r=await fetch(url,{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(12000)});
 if(!r.ok||r.url&&r.url!==url)return new Response("Official HTTP "+r.status,{status:502});
 return new Response(r.body,{headers:{"content-type":"text/html;charset=utf-8","cache-control":"no-store"}});
}};
