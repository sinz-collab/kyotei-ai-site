const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const {evaluate}=require("../karatsu-attack-display");
const racers=Array.from({length:6},(_,i)=>({lane:i+1,class:"A2",avg_st:.15+i*.005,nat_win:6,motor_2:33,motor_3:52,
  recent_course_6m_by_course:{[i+1]:{starts:20,average_st:.15,aptitude_score:50,win_rate:.2,top3_rate:.6,kimarite:{"逃げ":4,"差し":2,"まくり":1,"まくり差し":1}}},
  boaters_escape_rate:60,season_groups:[{day:"初日",runs:[{race:"1R",st:.13,finish:"2着"}]}]}));
const payload={venueId:"karatsu",venue:"唐津",date:"2026-12-24",eventDay:2};
const prediction={status:"complete",phase:"final",finalPredictionStatus:"complete",generatedAt:"2026-12-24T08:29:29+09:00",liveInput:{fetchedAt:"2026-12-24T08:29:29+09:00"}};
const race={race:1,deadline:"08:35",racers,predictionFinal:prediction,live:{actual_entry:[1,2,3,4,5,6],weather:{wind_speed:3,wave_height:3},exhibition:{entries:racers.map(r=>({lane:r.lane,start_time:.10,exhibition_time:6.7}))},original:{entries:racers.map(r=>({lane:r.lane,lap_time:37,turn_time:5.2,straight_time:7.7}))}}};
const before=JSON.stringify({payload,race}),out=evaluate(payload,race);
assert.equal(out.stage,"final");assert.equal(out.boats.length,6);assert.equal(out.pairComparisons.length,15);assert(out.completeFlyProbability<=out.headFlyProbability);
assert.equal(JSON.stringify({payload,race}),before);
const late=structuredClone(race);late.predictionFinal.liveInput.fetchedAt="2026-12-24T08:35:00+09:00";assert.equal(evaluate(payload,late).stage,"morning");
const morning=structuredClone(race);delete morning.live;assert.equal(evaluate(payload,morning).stage,"morning");
assert.equal(evaluate({...payload,venueId:"omura"},race),null);
const missing=structuredClone(race);delete missing.racers[0].avg_st;delete missing.racers[0].recent_course_6m_by_course;assert.equal(evaluate(payload,missing),null);
const source=fs.readFileSync("app.js","utf8");
const start=source.indexOf("function renderAiAttackMap("),end=source.indexOf("function renderSlit(",start);
const context={KaratsuAttackDisplay:{evaluate},currentPayload:payload,currentRaceNo:1,currentVenuePayloadFreshness:{...payload,races:[race]},race:()=>race,
  firstValue:(...xs)=>xs.find(v=>v!==null&&v!==undefined),safe:(v,d="-")=>v??d,
  pct1:v=>Number(v).toFixed(1)+"%",attackMapNumber:v=>v===null||v===undefined?NaN:Number(v),
  attackMapMetric:(k,v)=>k+" "+v,lane:n=>String(n),slitBoatSvg:n=>String(n),motorPowerBadge:m=>m?.grade||""};
vm.createContext(context);vm.runInContext(source.slice(start,end)+";globalThis.render=renderAiAttackMap;",context);
const html=context.render({});
assert(html.includes("唐津 独立評価（直前"));
assert.equal((html.match(/class="attack-map-row/g)||[]).length,6);
assert(html.includes("艇間比較（15通り）"));
context.race=()=>({...race,live:{...race.live,original:{},weather:{wind:9,wave:9}}});
assert.equal(context.render({}),html);
context.currentPayload={venueId:"toda"};assert.equal(context.render({}),"");
if(process.env.KARATSU_ACTUAL_JSON){
  const p=JSON.parse(fs.readFileSync(process.env.KARATSU_ACTUAL_JSON,"utf8")),r=p.races.find(r=>r.race===1),snapshot=JSON.stringify(p),a=evaluate(p,r);
  assert.equal(a.headFlyProbability,10.4);assert.equal(a.completeFlyProbability,1.2);assert.equal(a.lane1Defense,65.9);assert.equal(a.lane1Survival,58.9);assert.equal(a.primaryAttacker,6);
  assert.deepEqual(a.boats.map(b=>b.stFusion.fusedSt.toFixed(3)),["0.130","0.140","0.150","0.147","0.194","0.125"]);
  for(const race of p.races){assert.equal(evaluate(p,race).pairComparisons.length,15);}
  assert.equal(JSON.stringify(p),snapshot);
}
console.log("Karatsu display isolation, cutoff, rendering and fixture tests passed");
