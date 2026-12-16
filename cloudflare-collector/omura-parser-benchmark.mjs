// Isolated, authenticated diagnostic only. No R2 or prediction bindings.
import {inspectOmura,inspectOmuraHybrid,officialPage} from "./omura-official-live-probe.mjs";
export default {async fetch(request,env){
 if(!env.PROBE_KEY||request.headers.get("x-phase3-key")!==env.PROBE_KEY)return Response.json({error:"unauthorized"},{status:401});
 const u=new URL(request.url);
 try{
   if(request.method==="GET"&&u.pathname==="/snapshot"){
     const d=u.searchParams.get("date"),r=Number(u.searchParams.get("race"));
     if(!/^\d{8}$/.test(d??"")||!Number.isInteger(r)||r<1||r>12)return Response.json({error:"invalid_identity"},{status:400});
     const source="https://omurakyotei.jp/yosou/sp/syussou/?day="+d+"&race="+String(r).padStart(2,"0");
     const out=await officialPage(source,true);
     if(!out.ok||out.html.length>400000)return Response.json({error:"source_unavailable"},{status:502});
     return new Response(out.html,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
   }
   if(request.method!=="POST"||u.pathname!=="/bench")return Response.json({error:"invalid_route"},{status:404});
   const mode=u.searchParams.get("mode"),id=u.searchParams.get("id");
   if(!["legacy","native"].includes(mode)||!/^[-a-z0-9]{1,48}$/.test(id??""))return Response.json({error:"invalid_request"},{status:400});
   const html=await request.text();
   if(html.length>400000)return Response.json({error:"source_too_large"},{status:413});
   const result=mode==="native"?await inspectOmuraHybrid(html):{parsed:inspectOmura(html),native_used:false};
   console.log("omura-parser-bench",JSON.stringify({id,mode,native_used:result.native_used,chars:html.length,rows:result.parsed.exhibition_rows.length}));
   return Response.json(result);
 }catch(e){return Response.json({error:String(e).slice(0,160)},{status:502});}
}};
