const origin="https://cloudflare-auth-test.kyotei-ai-site.pages.dev";
const headers={"access-control-allow-origin":origin,"cache-control":"no-store","content-type":"application/json"};
export default {async fetch(request,env){
 const u=new URL(request.url),m=u.pathname.match(/^\/(display|diagnostic|status)\/(\d{4}-\d{2}-\d{2})\/ashiya\/(0[1-9]|1[0-2])\.json$/);
 if(request.method!=="GET"||!m)return Response.json({error:"not_found"},{status:404,headers});
 const folder=m[1]==="display"?"display-only":m[1]==="status"?"engine-status":"engine-diagnostic";
 const o=await env.SHADOW.get("phase3/ashiya/"+folder+"/"+m[2]+"/"+m[3]+".json");
 return o?new Response(o.body,{headers}):Response.json({error:"not_found"},{status:404,headers});
}};
