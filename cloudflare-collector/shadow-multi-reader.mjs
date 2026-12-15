// Read-only access to verified Cloudflare snapshots; never expose the bucket itself.
import {validateSnapshot} from "./shadow-storage.mjs";
import {weatherSnapshot} from "./weather-storage.mjs";
const origin="https://cloudflare-auth-test.kyotei-ai-site.pages.dev";
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Access-Control-Allow-Origin":origin,"X-Content-Type-Options":"nosniff"};
const json=(d,status=200)=>Response.json(d,{status,headers});
export default {async fetch(req,env){
 if(req.method!=="GET")return json({error:"method_not_allowed"},405);
 const u=new URL(req.url);
 const m=u.pathname.match(/^\/live\/(\d{4}-\d{2}-\d{2})\/(karatsu|fukuoka|omura)\/(0[1-9]|1[0-2])\/(exhibition|original_exhibition|weather)\.json$/);
 if(!m)return json({error:"not_found"},404);
 const [,date,venue,race,kind]=m;
 if(kind==="weather"&&!["karatsu","fukuoka"].includes(venue))return json({error:"not_found"},404);
 const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 if(date!==today)return json({error:"not_found"},404);
 const object=await env.SHADOW.get("shadow"+u.pathname);
 if(!object)return json({error:"not_found"},404);
 const d=await object.json();
 if(kind==="weather"){
  const verified=d.source==="cloudflare"&&d.trigger==="scheduled"&&d.venue===venue&&d.date===date&&d.race_no===Number(race)&&d.eligible_for_prediction===false&&d.data?.observation_date_verified===false&&Boolean(weatherSnapshot(d,d.data,d.fetched_at));
  if(!verified)return json({error:"unverified_snapshot"},503);
  return json({...d,status:"observation_unverified"});
 }
 if(!validateSnapshot(d,kind)||d.source!=="cloudflare"||d.trigger!=="scheduled"||d.venue!==venue||d.date!==date||d.race_no!==Number(race))return json({error:"unverified_snapshot"},503);
 if(!d.data.entries.every(x=>Number.isInteger(x.player_id)))return json({error:"unverified_racer_identity"},503);
 return json({...d,status:"complete"});
}};
