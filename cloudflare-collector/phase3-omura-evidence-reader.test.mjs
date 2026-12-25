import assert from "node:assert/strict";
import {project,readEvidence} from "./phase3-omura-evidence-reader.mjs";
const payload={schema:1,venue:"omura",date:"2026-12-15",race:12,origin:"official_venue_source",deadline:"20:40",source_updated_at:"2026-12-15T11:22:00Z",engine_ready:false,exhibition_rows:[["枠", "ST"],...Array.from({length:6},(_,i)=>[String(i+1),".02","6.80","36.0","6.0","7.0","-0.5"])],start_evidence:Array.from({length:6},(_,i)=>({lane:i+1,player_id:4000+i,exhibition_course:i+1,st_raw:".02"})),weather:{condition:"晴れ",air_c:13,water_c:17,wave_cm:1,wind_mps:1,wind_direction:"南",relative_wind:"右追い風",observation_time:null}};
const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(payload)))),x=>x.toString(16).padStart(2,"0")).join("");
const d={...payload,content_sha256:digest,fetched_at:"2026-12-15T11:23:00Z",source_html_sha256:"a".repeat(64)};
const key="phase3/source-captures/2026-12-15/omura/12/"+digest+".json";
assert.equal((await project(d,"2026-12-15",12,key)).entries.length,6);
await assert.rejects(()=>project({...d,engine_ready:true},"2026-12-15",12,key));
await assert.rejects(()=>project({...d,fetched_at:"2026-12-15T11:40:00Z"},"2026-12-15",12,key));
console.log("Source evidence reader tests passed");

assert.equal((await project(d,"2026-12-15",12,key)).stabilizer,null);
async function projectNew(changes){
 const p={...payload,...changes};
 const h=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(p)))),x=>x.toString(16).padStart(2,"0")).join("");
 return project({...d,...p,content_sha256:h},"2026-12-15",12,"capture/"+h+".json");
}
const flags=await projectNew({race_conditions:{basis:"official_current_race_section",stabilizer:false,shortened_laps:true},weather:{...payload.weather,observation_time:"2026-12-15T11:20:00Z"}});
assert.equal(flags.stabilizer,false);assert.equal(flags.shortened_laps,true);assert.equal(flags.weather.observation_time,"2026-12-15T11:20:00Z");
assert.equal((await projectNew({race_conditions:{stabilizer:false,shortened_laps:false}})).stabilizer,null);

const url="https://example.invalid/source/2026-12-15/omura/12.json", clock=()=>new Date("2026-12-15T11:39:00Z");
let gets=0,lists=0;
const env={SHADOW:{get:async k=>{gets++;return k===key?{json:async()=>d}:null},list:async()=>{lists++;return {objects:[{key,uploaded:new Date("2026-12-15T11:23:00Z")}]}}}};
const exact=await readEvidence(new Request(url+"?sha256="+digest),env,{clock});
assert.equal(exact.status,200);assert.equal((await exact.json()).evidence_key,key);assert.equal(gets,1);assert.equal(lists,0);
assert.equal((await readEvidence(new Request(url+"?sha256="+"f".repeat(64)),env,{clock})).status,404);
assert.equal((await readEvidence(new Request(url+"?sha256=bad"),env,{clock})).status,400);
assert.equal((await readEvidence(new Request(url+"?sha256="+digest+"&sha256="+digest),env,{clock})).status,400);
assert.equal((await readEvidence(new Request(url),env,{clock})).status,200);assert.equal(lists,1);
assert.equal((await readEvidence(new Request(url+"?sha256="+digest),env,{clock:()=>new Date("2026-12-16T11:39:00Z")})).status,404);
console.log("Exact immutable capture read and legacy latest endpoint tests passed");

const previewKey="phase3/preview-diagnostics/2026-12-15/omura/12/"+digest+".json";
const preview={schema:1,venue:"omura",date:"2026-12-15",race:12,evidence_sha256:digest,diagnostic_only:true,publishable:false,status:"verified_engine_diagnostic",deadline:"20:40",source_fetched_at:"2026-12-15T11:23:00Z",prepared_at:"2026-12-15T11:25:00Z"};
const request=new Request("https://example.invalid/diagnostic/2026-12-15/omura/12.json?sha256="+digest);
const bucket=(payload,uploaded)=>({SHADOW:{get:async k=>k===previewKey?{size:500,uploaded:new Date(uploaded),json:async()=>payload}:null}});
assert.equal((await readEvidence(request,bucket(preview,"2026-12-15T11:26:00Z"),{clock})).status,200);
assert.equal((await readEvidence(request,bucket(preview,"2026-12-15T11:40:00Z"),{clock})).status,503);
assert.equal((await readEvidence(request,bucket({...preview,publishable:true},"2026-12-15T11:26:00Z"),{clock})).status,503);
assert.equal((await readEvidence(request,bucket({...preview,evidence_sha256:"b".repeat(64)},"2026-12-15T11:26:00Z"),{clock})).status,503);
console.log("Diagnostic read-only route, exact source and late upload guards passed");

const partialRows=payload.exhibition_rows.map((r,i)=>i?[...r.slice(0,3),"測定不能",...r.slice(4)]:r);
const partialConditions={basis:"official_current_race_section",stabilizer:true,shortened_laps:true};
const partialResult=await projectNew({exhibition_rows:partialRows,race_conditions:partialConditions});
assert(partialResult.entries.every(r=>r.lap_time===null&&r.turn_time===6&&r.straight_time===7));
await assert.rejects(()=>projectNew({exhibition_rows:partialRows,race_conditions:{...partialConditions,stabilizer:false}}));
await assert.rejects(()=>projectNew({exhibition_rows:partialRows,race_conditions:null}));
