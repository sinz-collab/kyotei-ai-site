export default {async fetch(req,env){
 const u=new URL(req.url),m=u.pathname.match(/^\/live\/(\d{4}-\d{2}-\d{2})\/(0[1-9]|1[0-2])\/(direct|exhibition|original_exhibition|original_exhibition_partial|odds|result|prediction|status)\.json$/);
 const headers={"Access-Control-Allow-Origin":"https://cloudflare-auth-test.kyotei-ai-site.pages.dev","Cache-Control":"no-store","Content-Type":"application/json"};
 if(req.method!=="GET"||!m||u.search)return new Response("Not found",{status:404,headers});
 const o=await env.SHADOW.get("phase3/wakamatsu/live/"+m[1]+"/"+m[2]+"/"+m[3]+".json");return o?new Response(o.body,{headers}):new Response("Not found",{status:404,headers});
}};
