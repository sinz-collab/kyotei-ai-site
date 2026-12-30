const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const model=require("../karatsu-attack-display");
const racers=Array.from({length:6},(_,i)=>({lane:i+1,player_id:100+i,class:"A2",avg_st:.15+i*.005,nat_win:6,motor_2:33,motor_3:52,
recent_course_6m_by_course:Object.fromEntries(Array.from({length:6},(_,j)=>[j+1,{starts:20,average_st:.15,aptitude_score:50,win_rate:.2,top3_rate:.6,kimarite:{"逃げ":4,"差し":2,"まくり":1,"まくり差し":1}}])),
boaters_escape_rate:60,season_groups:[{day:"初日",runs:[{race:"1R",st:.13,finish:"2着"}]}]}));
const date="2026-12-30",raw={race:1,deadline:"10:00",racers,prediction:{tickets:[{combo:"1-2-3"}]}},payload={date,venueId:"ashiya",eventDay:2,races:[raw]};
const target=structuredClone(raw),source=fs.readFileSync("app.js","utf8");
const start=source.indexOf("function renderAiAttackMap("),end=source.indexOf("function renderSlit(",start);
const ctx={ShadowAshiyaSlit:model,currentPayload:payload,currentRaceNo:1,currentVenuePayloadFreshness:payload,race:()=>target,
firstValue:(...xs)=>xs.find(v=>v!==null&&v!==undefined),safe:(v,d="-")=>v??d,pct1:v=>Number(v).toFixed(1)+"%",
attackMapNumber:v=>v===null||v===undefined?NaN:Number(v),attackMapMetric:(k,v)=>k+" "+v,lane:n=>String(n),slitBoatSvg:n=>String(n),motorPowerBadge:m=>m?.grade||""};
vm.createContext(ctx);vm.runInContext(source.slice(start,end)+";globalThis.render=renderAiAttackMap;",ctx);
const before=JSON.stringify(payload),morning=ctx.render({});
assert(morning.includes("芦屋 独立評価（朝"));assert(morning.includes("ashiya_attack_independent_v1_trial_20261228"));assert.equal((morning.match(/class="attack-map-row/g)||[]).length,6);
const order=[1,3,2,4,6,5],doc=data=>({date,venue:"ashiya",race_no:1,status:"complete",fetched_at:date+"T09:40:00+09:00",data});
const docs={direct:doc({actual_entry:order,wind_speed:4,wave_height:2}),exhibition:doc({entries:order.map((lane,i)=>({lane,exhibition_course:i+1,start_time:.1+i*.01,exhibition_time:6.6+i*.02}))}),original_exhibition:doc({entries:order.map((lane,i)=>({lane,lap_time:37+i*.1,turn_time:5.2+i*.02,straight_time:7.7+i*.02}))})};
target._phase3AshiyaAttackDocs=docs;const live=ctx.render({});assert(live.includes("芦屋 独立評価（直前"));assert.equal((live.match(/class="attack-map-row/g)||[]).length,6);assert.deepEqual(model.evaluate(payload,raw,docs).entryOrder,order);
docs.direct.fetched_at=date+"T10:00:00+09:00";assert(ctx.render({}).includes("芦屋 独立評価（朝"));assert.equal(JSON.stringify(payload),before);
delete target._phase3AshiyaAttackDocs;
raw.racers[5].withdrawn=true;let five=ctx.render({});assert(five.includes("欠場")&&five.includes("艇間比較（10通り）"));delete raw.racers[5].withdrawn;
raw.phase3MorningUnavailable="source_commit_after_deadline";assert(ctx.render({}).includes("必要データ未取得"));delete raw.phase3MorningUnavailable;
ctx.currentPayload={venueId:"fukuoka"};assert.equal(ctx.render({}),"");
console.log("Ashiya identical production evaluator: morning, live, cutoff, withdrawal, display isolation passed");

const begin=source.indexOf("const ShadowAshiyaSlit ="),finish=source.indexOf("let manifest =",begin);
const bundled=vm.runInNewContext(source.slice(begin,finish)+";ShadowAshiyaSlit;");
assert.deepEqual(JSON.parse(JSON.stringify(bundled.evaluate(payload,raw))),model.evaluate(payload,raw));
console.log("Bundled evaluator matches production module");