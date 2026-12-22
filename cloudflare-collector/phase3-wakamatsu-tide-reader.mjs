// Shadow-only public reader: one verified day file, no writes.
export default {async fetch(req,env){
 const u=new URL(req.url),m=u.pathname.match(/^\/tide\/(\d{4}-\d{2}-\d{2})\.json$/);
 const headers={"Access-Control-Allow-Origin":"https://cloudflare-auth-test.kyotei-ai-site.pages.dev","Cache-Control":"no-store","Content-Type":"application/json"};
 if(req.method!=="GET"||!m||u.search)return new Response("Not found",{status:404,headers});
 const obj=await env.SHADOW.get("phase3/wakamatsu/tide/"+m[1]+".json");
 if(!obj)return new Response("Not found",{status:404,headers});
 return new Response(obj.body,{headers});
}};
