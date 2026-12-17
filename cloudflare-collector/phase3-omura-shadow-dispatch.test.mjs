import assert from "node:assert/strict";
import worker,{dispatch} from "./phase3-omura-shadow-dispatch.mjs";
const calls=[];const binding=path=>({fetch:async r=>{assert.equal(r.method,"POST");assert.equal(new URL(r.url).pathname,path);assert.equal(r.headers.get("x-phase3-key"),"test");calls.push(path);return new Response("ok");}});
const date="2026-12-17",now=new Date(date+"T19:25:00+09:00");
const env={PILOT_DATE:date,PILOT_EXPIRES:String(now.getTime()+60000),PROBE_KEY:"test",LIVE:binding("/tick"),ODDS:binding("/capture")};
assert.deepEqual(await dispatch(env,now),{state:"dispatched",live:200,odds:200});assert.equal(calls.length,2);
assert.equal((await dispatch(env,new Date(now.getTime()+60000))).state,"inactive");
assert.equal((await dispatch({...env,LIVE:{fetch:async()=>{throw Error("network")}}},now)).odds,200);
assert.equal(worker.fetch().status,404);console.log("Private independent Cron fanout passed");
