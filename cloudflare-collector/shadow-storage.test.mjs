// In-memory R2 contract tests: no external writes.
import assert from "node:assert/strict";
import {saveShadow,validateSnapshot,shadowKey} from "./shadow-storage.mjs";
class Bucket {
 data=new Map(); seq=0;
 async get(k){const v=this.data.get(k);return v?{etag:v.etag,json:async()=>JSON.parse(v.body)}:null;}
 async put(k,body,{onlyIf}){
  const old=this.data.get(k);
  if(onlyIf.etagDoesNotMatch==="*"&&old||onlyIf.etagMatches&&old?.etag!==onlyIf.etagMatches)return null;
  const next={etag:String(++this.seq),body};this.data.set(k,next);return next;
 }
}
const b=new Bucket(),base={venue:"wakamatsu",date:"2026-12-14",race_no:10,complete:true,fetched_at:"2026-12-14T19:07:22+09:00"};
const rows=Array.from({length:6},(_,i)=>({lane:i+1,player_id:3800+i,exhibition_course:i+1,start_time:-0.01,exhibition_time:7,tilt:-0.5}));
const e={...base,data:{entries:rows}},o={...base,fetched_at:"2026-12-14T19:10:36+09:00",data:{entries:rows.map(r=>({lane:r.lane,lap_time:37,turn_time:5.8,straight_time:6.2}))}};
assert(validateSnapshot(e,"exhibition"));
assert.equal((await saveShadow(b,e,"exhibition")).accepted,true);
assert.equal((await saveShadow(b,{...o,complete:false},"original_exhibition")).accepted,false);
assert.equal(b.data.size,1);
assert.equal((await saveShadow(b,o,"original_exhibition")).accepted,true);
assert.equal(b.data.size,2);
assert.equal((await saveShadow(b,{...e,complete:false},"exhibition")).accepted,false);
assert.equal((await saveShadow(b,e,"exhibition")).reason,"older_or_duplicate");
const later={...e,fetched_at:"2026-12-14T19:12:00+09:00"};
const wrong={...later,data:{entries:rows.map((r,i)=>i===0?{...r,player_id:9999}:r)}};
assert.equal((await saveShadow(b,wrong,"exhibition")).reason,"racer_mismatch");
assert.equal((await saveShadow(b,later,"exhibition")).accepted,true);
assert.equal((await b.get(shadowKey(e,"exhibition"))).etag,"3");
const a={...later,fetched_at:"2026-12-14T19:13:00+09:00"},z={...later,fetched_at:"2026-12-14T19:14:00+09:00"};
await Promise.all([saveShadow(b,z,"exhibition"),saveShadow(b,a,"exhibition")]);
assert.equal((await (await b.get(shadowKey(e,"exhibition"))).json()).fetched_at,z.fetched_at);
console.log("Shadow storage: 12 assertions passed; independent partial publication, stale/invalid rejection and concurrent update protection");
