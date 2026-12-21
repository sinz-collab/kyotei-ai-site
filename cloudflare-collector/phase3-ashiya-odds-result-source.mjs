export default {async fetch(req,env){
 if(req.method!=="POST"||req.headers.get("x-probe-key")!==env.PROBE_KEY)return new Response("Not found",{status:404});
 const b=await req.json(),date=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 if(b.date!==date||!Number.isInteger(b.race)||b.race<1||b.race>12||!["odds3t","raceresult","racelist"].includes(b.page))return new Response("Bad request",{status:400});
 const url=b.page==="odds3t"?"https://www.boatrace-ashiya.com/modules/yosou/group-odds-result.php?day="+date.replaceAll("-","")+"&race="+b.race+"&if=1":"https://www.boatrace.jp/owpc/pc/race/"+b.page+"?rno="+b.race+"&jcd=21&hd="+date.replaceAll("-","");
 let r;try{r=await fetch(url,{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(12000)});}catch{return Response.json({state:"official_fetch_error"},{status:502});}
 if(!r.ok)return Response.json({state:"source_http",http:r.status},{status:502});
 if(r.url&&r.url!==url)return Response.json({state:"official_redirect_identity_unverified"},{status:502});
 return new Response(r.body,{headers:{"content-type":"text/html;charset=utf-8","cache-control":"no-store"}});
}};
