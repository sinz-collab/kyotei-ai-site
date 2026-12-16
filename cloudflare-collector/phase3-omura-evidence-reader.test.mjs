import assert from "node:assert/strict";
import {project} from "./phase3-omura-evidence-reader.mjs";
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
