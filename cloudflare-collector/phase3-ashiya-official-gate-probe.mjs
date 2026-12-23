import {collectAshiyaKaratsu} from "./ashiya-karatsu.mjs";
export default {async fetch(req,env){
 if(req.method!=="POST"||req.headers.get("x-probe-key")!==env.PROBE_KEY)return new Response("Not found",{status:404});
 const b=await req.json(),today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const cutoff=Date.parse(b.date+"T"+b.deadline+":00+09:00");
 if(b.date!==today||!Number.isInteger(b.race)||b.race<1||b.race>12||!["venue_conditions","racelist","beforeinfo"].includes(b.page)||!Number.isFinite(cutoff)||Date.now()>=cutoff||Date.now()<cutoff-25*60000||!/^([a-f0-9]{64})$/.test(b.display_sha256??""))return Response.json({state:"bad_request"},{status:400});
 try{
  // Legacy display records lack captured safety metadata. Read only the existing venue feed, never the unavailable national gate.
  const d=await collectAshiyaKaratsu("ashiya",b.date.replace(/-/g,""),b.race,{diagnostics:true});
  const v=d.venue_conditions,checked=Date.now();
  if(!v||v.deadline!==b.deadline||checked>=cutoff||!d.before_complete||!d.complete)return Response.json({state:"venue_conditions_unverified"});
  if(b.page==="racelist")return Response.json({state:"schedule_verified",date:b.date,race:b.race,deadline:v.deadline,fetched_at:new Date(checked).toISOString()});
  const starts=d.before.slice().sort((x,y)=>x.exhibition_course-y.exhibition_course).map(x=>[x.exhibition_course,x.start_raw]);
  const ids=d.before.slice().sort((x,y)=>x.lane-y.lane).map(x=>x.player_id);
  if(JSON.stringify(starts)!==JSON.stringify(b.starts)||(b.page==="venue_conditions"&&JSON.stringify(ids)!==JSON.stringify(b.ids)))return Response.json({state:"venue_capture_identity_mismatch"});
  return Response.json({...v,status:"verified_official_race_conditions",official_deadline_verified:true,display_sha256:b.display_sha256,fetched_at:new Date(checked).toISOString()});
 }catch(e){return Response.json({state:"venue_fetch_error",message:String(e).slice(0,100)},{status:502});}
}};
