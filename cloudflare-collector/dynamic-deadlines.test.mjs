import assert from "node:assert/strict";
import {reconcileSchedule,planRefresh,selectAfterRefresh} from "./dynamic-deadlines.mjs";
const date="2026-12-14",venue="wakamatsu";
const time=m=>String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
const at=s=>new Date(date+"T"+s+":00+09:00");
const deadlines=Array.from({length:12},(_,i)=>({race:i+1,deadline:time(15*60+i*30),status:"pending"}));
const base={date,venue,deadlines,verified:true,fetched_at:at("09:00").toISOString()};
const manifest={date,updatedAt:base.fetched_at,venues:[{...base,open:true}]};
const revised={...base,fetched_at:at("20:20").toISOString(),deadlines:deadlines.map((r,i)=>i<11?{...r,status:"finished"}:{...r,deadline:"20:45"})};
assert.equal(planRefresh(manifest,at("14:14")).jobs.length,0);
assert.equal(planRefresh(manifest,at("14:15")).jobs.length,1);
assert.equal(planRefresh(manifest,at("20:40")).jobs.length,1);
assert.equal(reconcileSchedule(base,revised).accepted,true);
assert.equal(selectAfterRefresh(revised,at("20:40"),{refreshSucceeded:true}).deadline,"20:45");
assert.equal(selectAfterRefresh(revised,at("20:40")).action,"refresh_only");
assert.equal(reconcileSchedule(revised,base).accepted,false);
assert.equal(reconcileSchedule(revised,{...revised,date:"2026-12-15"}).accepted,false);
assert.equal(reconcileSchedule(revised,{...revised,deadlines:[]}).accepted,false);
assert.equal(reconcileSchedule(revised,{...revised,verified:false}).accepted,false);
const done={...revised,deadlines:revised.deadlines.map(r=>({...r,status:"finished"}))};
assert.equal(planRefresh(manifest,at("20:50"),{wakamatsu:done}).jobs.length,0);
assert.equal(selectAfterRefresh(done,at("20:50"),{refreshSucceeded:true}).action,"refresh_only");
const cancelled={...revised,deadlines:revised.deadlines.map((r,i)=>i===11?{...r,status:"cancelled"}:r)};
assert.equal(planRefresh(manifest,at("20:40"),{wakamatsu:cancelled}).jobs.length,0);
assert.equal(reconcileSchedule(done,{...revised,fetched_at:at("20:55").toISOString()}).accepted,false);
console.log("Dynamic deadline management: 14 assertions passed");

// Schedule refresh can start earlier, but LIVE collection starts at T-25.
assert.equal(selectAfterRefresh(base,at("14:34"),{refreshSucceeded:true}).action,"refresh_only");
assert.equal(selectAfterRefresh(base,at("14:35"),{refreshSucceeded:true}).action,"collect");

// Check static planner matches the live collection boundary.
const {planLive}=await import("./live-plan.mjs");
assert.equal(planLive(manifest,at("14:34")).jobs.length,0);
assert.equal(planLive(manifest,at("14:35")).jobs.length,1);
