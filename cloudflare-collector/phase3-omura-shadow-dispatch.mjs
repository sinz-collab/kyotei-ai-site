// Private fanout on the existing shadow odds Cron. Each job has a separate CPU budget.
export async function dispatch(env,now=new Date()){
 const date=new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
 if(date!==env.PILOT_DATE||now.getTime()>=Number(env.PILOT_EXPIRES))return {state:"inactive"};
 if(!env.PROBE_KEY||!env.LIVE||!env.ODDS)throw Error("missing private bindings");
 const invoke=(binding,path)=>binding.fetch(new Request("https://internal.invalid/"+path,{method:"POST",headers:{"x-phase3-key":env.PROBE_KEY}}));
 const results=await Promise.allSettled([invoke(env.LIVE,"tick"),invoke(env.ODDS,"capture")]);
 const statuses=results.map(x=>x.status==="fulfilled"?x.value.status:0);
 for(const x of results)if(x.status==="fulfilled"&&x.value.body)await x.value.body.cancel().catch(()=>{});
 return {state:"dispatched",live:statuses[0],odds:statuses[1]};
}
export default {fetch(){return new Response("Not found",{status:404});},async scheduled(event,env){console.log("omura-shadow-dispatch",JSON.stringify(await dispatch(env)));}};
