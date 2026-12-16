// Diagnostic-only CPU partition benchmark. No R2, engine, or public data writes.
import {inspectOmura,inspectRaceConditions,inspectStart,officialPage} from "./omura-official-live-probe.mjs";
export default {async fetch(request,env){
 if(!env.PROBE_KEY||request.headers.get("x-phase3-key")!==env.PROBE_KEY)return Response.json({error:"unauthorized"},{status:401});
 const u=new URL(request.url),d=u.searchParams.get("date"),r=Number(u.searchParams.get("race"));
 try{
   if(!/^\d{8}$/.test(d??"")||!Number.isInteger(r)||r<1||r>12)return Response.json({error:"invalid_identity"},{status:400});
   if(request.method==="GET"&&u.pathname==="/snapshot"){
     const start=u.searchParams.get("source")==="start";
     const source="https://omurakyotei.jp/yosou/"+(start?"start.php":"sp/syussou/")+"?day="+d+"&race="+String(r).padStart(2,"0");
     const out=await officialPage(source,!start);
     if(!out.ok||out.html.length>400000)return Response.json({error:"source_unavailable"},{status:502});
     return new Response(out.html,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
   }
   if(request.method!=="POST"||u.pathname!=="/bench")return Response.json({error:"invalid_route"},{status:404});
   const mode=u.searchParams.get("mode"),id=u.searchParams.get("id");
   if(!["legacy","card","conditions","start"].includes(mode)||!/^[-a-z0-9]{1,48}$/.test(id??""))return Response.json({error:"invalid_request"},{status:400});
   const html=await request.text();
   if(html.length>400000)return Response.json({error:"source_too_large"},{status:413});
   let result;
   if(mode==="conditions")result={race_conditions:inspectRaceConditions(html,u.searchParams.get("verified")==="1")};
   else if(mode==="start")result={start:inspectStart(html,d,r)};
   else result={parsed:inspectOmura(html,null,{deferConditions:mode==="card"}),ids:[...new Set([...html.matchAll(/toban=(\d{4})/g)].map(m=>Number(m[1])))]};
   console.log("omura-parser-bench",JSON.stringify({id,mode,chars:html.length}));
   return Response.json(result);
 }catch(e){return Response.json({error:String(e).slice(0,160)},{status:502});}
}};
