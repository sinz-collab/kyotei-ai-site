import {collectNationalDeadlines} from "./national-deadlines.mjs";
// Shadow-only public reader: one verified day file, no writes.
export default {async fetch(req,env){
 const u=new URL(req.url);
 if(req.method==="GET"&&u.pathname==="/schedule"&&req.headers.get("x-schedule-key")===env.SCHEDULE_KEY&&env.SCHEDULE_KEY?.length>=32){
   const day=u.searchParams.get("date"),today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
   if(day!==today)return new Response("Not found",{status:404});
   try{return Response.json(await collectNationalDeadlines("wakamatsu",day),{headers:{"Cache-Control":"no-store"}});}
   catch(e){return Response.json({error:String(e).slice(0,160)},{status:502});}
 }
 const m=u.pathname.match(/^\/tide\/(\d{4}-\d{2}-\d{2})\.json$/);
 const headers={"Access-Control-Allow-Origin":"https://cloudflare-auth-test.kyotei-ai-site.pages.dev","Cache-Control":"no-store","Content-Type":"application/json"};
 if(req.method!=="GET"||!m||u.search)return new Response("Not found",{status:404,headers});
 const obj=await env.SHADOW.get("phase3/wakamatsu/tide/"+m[1]+".json");
 if(!obj)return new Response("Not found",{status:404,headers});
 return new Response(obj.body,{headers});
}};
