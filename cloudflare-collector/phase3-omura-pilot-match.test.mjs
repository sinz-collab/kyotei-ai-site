import assert from "node:assert/strict";
import {makeMatcher,roles} from "./phase3-omura-pilot-match.mjs";
const date="2026-12-17",id1=date+"/1/1797489600000",id2=date+"/1/1797489780000",hash="a".repeat(64),key="phase3/source-captures/"+date+"/omura/01/"+hash+".json";
function feed(m,id,{keyValue=key,cpu=4,state="stored_evidence",race=1}={}){
 let result=null;
 for(const role of roles){
   const r={run_id:id,race,readback:true,state,key:keyValue};
   result=m(role,"ok",role==="card"?cpu:4,[role==="p"?{runs:[r]}:role==="c"?r:{id}]);
 }
 return result;
}
const m=makeMatcher(date);assert.equal(feed(m,id1),null);assert.equal(feed(m,id2,{state:"existing_evidence"}).key,key);
const bad=makeMatcher(date);feed(bad,id1,{cpu:11});assert.equal(feed(bad,id2),null);
const wrong=makeMatcher(date);feed(wrong,id1,{keyValue:key.replace("/01/","/02/")});assert.equal(feed(wrong,id2,{state:"existing_evidence"}),null);
const dedup=makeMatcher(date);feed(dedup,id1);assert.equal(feed(dedup,id1),null);
const old=makeMatcher(date);feed(old,id1.replace(date,"2026-12-16"));assert.equal(feed(old,id2),null);
console.log("Five-Worker correlation and exact capture handoff passed");
