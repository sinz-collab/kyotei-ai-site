// Shadow-only public reader: one verified day file, no writes.
export default {async fetch(req,env){
 const u=new URL(req.url);
 if(req.method==="GET"&&u.pathname==="/schedule"&&req.headers.get("x-schedule-key")===env.SCHEDULE_KEY&&env.SCHEDULE_KEY?.length>=32){
   const day=u.searchParams.get("date"),today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
   if(day!==today)return new Response("Not found",{status:404});
   try{
     const source="https://www.wmb.jp/sp/ajax/ajax_yosou.php?"+new URLSearchParams({targetday:day.replaceAll("-",""),race:"1",req:"cyokuzen",run:"0"});
     const r=await fetch(source,{cache:"no-store",redirect:"manual",signal:AbortSignal.timeout(12000),headers:{"X-Requested-With":"XMLHttpRequest","Referer":"https://www.wmb.jp/sp/","Accept":"text/html, */*; q=0.01"}});
     if(!r.ok)return new Response("upstream="+r.status,{status:502});
     if(r.url!==source)return new Response("source identity mismatch",{status:502});
     const html=await r.text();if(!html.trim()||html.length>700000)return new Response("invalid source",{status:502});
     return Response.json({date:day,venue:"wakamatsu",race:1,source,html,fetched_at:new Date().toISOString()},{headers:{"Cache-Control":"no-store"}});
   }
   catch(e){return Response.json({error:String(e).slice(0,160)},{status:502});}
 }
 const m=u.pathname.match(/^\/tide\/(\d{4}-\d{2}-\d{2})\.json$/);
 const headers={"Access-Control-Allow-Origin":"https://cloudflare-auth-test.kyotei-ai-site.pages.dev","Cache-Control":"no-store","Content-Type":"application/json"};
 if(req.method!=="GET"||!m||u.search)return new Response("Not found",{status:404,headers});
 const obj=await env.SHADOW.get("phase3/wakamatsu/tide/"+m[1]+".json");
 if(!obj)return new Response("Not found",{status:404,headers});
 return new Response(obj.body,{headers});
}};
