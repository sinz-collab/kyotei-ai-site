import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import worker from "./phase3-ashiya-odds-result-reader.mjs";
globalThis.crypto ??= webcrypto;
const date="2026-12-31";
const realNow=Date.now;
Date.now=()=>Date.parse(date+"T15:00:00+09:00");
const entry=lane=>({lane,place:lane,course:lane,player_id:4000+lane,start_raw:".12",race_time:null});
const fixture={schema:1,venue:"ashiya",date,race:9,deadline:"13:00",morning_commit:"a".repeat(40),
 origin:"ashiya_official_display_result",source:"https://www.boatrace-ashiya.com/modules/yosou/group-odds-result.php?day=20261231&race=9&if=1",prediction_input:false,
 fetched_at:date+"T13:12:00+09:00",entries:[1,2,3,4,5,6].map(entry),order:[1,2,3],payout3t:1230,popularity3t:null,kimarite:"逃げ"};
async function status(d){
 const payload=JSON.stringify(d),sha256=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payload))).toString("hex");
 const env={SHADOW:{get:async()=>({size:payload.length,uploaded:new Date(date+"T13:13:00+09:00"),json:async()=>({payload,sha256})})}};
 const response=await worker.fetch(new Request("https://shadow.example/result/"+date+"/ashiya/09.json"),env);
 return response.status;
}
assert.equal(await status(fixture),200);
const special=structuredClone(fixture);special.entries[5].place=null;special.entries[5].finish_status="失";
assert.equal(await status(special),200);
const invalid=structuredClone(special);invalid.entries[2].place=null;invalid.entries[2].finish_status="失";
assert.equal(await status(invalid),503);
special.entries[5].finish_status="?";assert.equal(await status(special),503);
Date.now=realNow;
console.log("Ashiya reader: normal/special verified; unknown status and invalid top three rejected");
