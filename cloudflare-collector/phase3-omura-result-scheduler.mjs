// Day-bound shadow result scheduler. No public endpoint, no prediction writes.
export async function tick(env,now=new Date()){
  const time=now.getTime(),date=new Date(time+9*3600000).toISOString().slice(0,10);
  if(date!==env.PILOT_DATE||time>=Number(env.PILOT_EXPIRES))return {state:"inactive"};
  const races=JSON.parse(env.RESULT_RACES);
  const due=races.filter(r=>r.date===date&&time>=Date.parse(date+"T"+r.deadline+":00+09:00")+9*60000);
  if(!due.length)return {state:"not_due"};
  const prefix="phase3/results/"+date+"/omura/";
  const list=await env.SHADOW.list({prefix,limit:1000});
  if(list.truncated)throw Error("result_list_truncated");
  const saved=new Set(list.objects.map(x=>x.key.slice(prefix.length)).filter(x=>/^\d{2}\/[a-f0-9]{64}\.json$/.test(x)).map(x=>Number(x.slice(0,2))));
  const pending=due.filter(r=>!saved.has(r.race));
  if(!pending.length)return {state:"caught_up"};
  // Rotate unresolved races so an irregular or delayed result cannot block the rest.
  const next=pending[Math.floor(time/60000)%pending.length];
  const res=await env.RESULT.fetch("https://result.internal/capture",{method:"POST",headers:{"x-phase3-key":env.PROBE_KEY,"Content-Type":"application/json"},body:JSON.stringify(next)});
  const body=await res.json();
  return {state:body.state??"unknown",race:next.race,http:res.status,readback:body.readback===true,reason:body.reason};
}
export default {fetch(){return new Response("Not found",{status:404});},async scheduled(event,env){try{const r=await tick(env);console.log("omura-result-scheduled",JSON.stringify(r));}catch(e){console.log("omura-result-scheduled",JSON.stringify({state:"error",reason:String(e).slice(0,120)}));throw e;}}};
