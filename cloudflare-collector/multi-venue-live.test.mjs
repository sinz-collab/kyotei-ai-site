import assert from "node:assert/strict";
import {normalizeLive} from "./multi-venue-live.mjs";

const before=[6.93,7.06,7.04,6.95,7.02,6.97].map((exhibition_time,index)=>({
  lane:index+1,player_id:5000+index,exhibition_time,exhibition_course:index+1,
  start_time:[-0.01,0.02,0.22,0.17,0.17,0.11][index],tilt:0,
}));
const original=before.map(({lane,player_id,exhibition_time})=>({lane,player_id,exhibition_time,lap_time:37+lane/100,straight_time:7+lane/100,turn_time:6+lane/100}));
const result=normalizeLive({venue:"omura",date:"2026-12-15",race_no:1,deadline:"19:00"},before,original,"2026-12-15T10:00:00Z");
assert.equal(result.status,"complete");
assert.deepEqual(result.exhibition.data.entries.map(x=>x.exhibition_rank),[1,6,5,2,4,3]);
assert.deepEqual(result.exhibition.data.entries.map(x=>x.start_rank),[1,2,6,4,4,3]);
assert.deepEqual(result.exhibition.data.entries.map(x=>x.exhibition_gap),[0,0.13,0.11,0.02,0.09,0.04]);
console.log("multi-venue live normalization tests passed");
