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
const missing=structuredClone(race);delete missing.racers[0].avg_st;delete missing.racers[0].recent_course_6m_by_course;assert.equal(evaluate(payload,missing).status,"partial");
const source=fs.readFileSync("app.js","utf8");
const start=source.indexOf("function renderAiAttackMap("),end=source.indexOf("function renderSlit(",start);
const context={KaratsuAttackDisplay:{evaluate},currentPayload:payload,currentRaceNo:1,independentAttackDocs:new Map(),currentVenuePayloadFreshness:{...payload,races:[race]},race:()=>race,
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
context.currentPayload={venueId:"suminoe"};assert.equal(context.render({}),"");
if(process.env.KARATSU_ACTUAL_JSON){
  const p=JSON.parse(fs.readFileSync(process.env.KARATSU_ACTUAL_JSON,"utf8")),r=p.races.find(r=>r.race===1),snapshot=JSON.stringify(p),a=evaluate(p,r);
  assert.equal(a.headFlyProbability,10.4);assert.equal(a.completeFlyProbability,1.2);assert.equal(a.lane1Defense,65.9);assert.equal(a.lane1Survival,58.9);assert.equal(a.primaryAttacker,6);
  assert.deepEqual(a.boats.map(b=>b.stFusion.fusedSt.toFixed(3)),["0.130","0.140","0.150","0.147","0.194","0.125"]);
  for(const race of p.races){assert.equal(evaluate(p,race).pairComparisons.length,15);}
  assert.equal(JSON.stringify(p),snapshot);
}
console.log("Karatsu display isolation, cutoff, rendering and fixture tests passed");

// Official five-boat fixture. Includes prior six-boat prediction and a
// withdrawal marker, as the six-boat server runner may not produce a final.
const five=structuredClone(race);
for(const r of five.racers){
  const base=r.recent_course_6m_by_course[r.lane];
  r.recent_course_6m_by_course=Object.fromEntries([1,2,3,4,5,6].map(c=>[c,structuredClone(base)]));
}
delete five.predictionFinal;
delete five.live;
const rawDoc=(data,stamp="2026-12-24T08:29:29+09:00")=>({date:payload.date,venue:"karatsu",race_no:1,status:"partial",fetched_at:stamp,data});
function withdrawalDocs(n,order) {
  return {direct:rawDoc({actual_entry:order,racers:[1,2,3,4,5,6].map(lane=>({lane,withdrawn:lane===n})),withdrawals:[String(n)],wind_speed:3,wave_height:3}),
    exhibition:rawDoc({entries:order.filter(l=>l!==n).map((lane,i)=>({lane,exhibition_course:i+1,start_time:.10,exhibition_time:6.7}))}),
    original_exhibition:rawDoc({entries:order.filter(l=>l!==n).map(lane=>({lane,lap_time:37,turn_time:5.2,straight_time:7.7}))})};
}
for(const absent of [1,2,3,4,5,6]){
  const active=[1,2,3,4,5,6].filter(l=>l!==absent);
  if(absent===3)active.splice(1,0,active.pop()); // changed actual entry
  const docs=withdrawalDocs(absent,active), before=JSON.stringify({five,docs});
  const result=evaluate(payload,five,docs);
  assert.equal(result.stage,"final");assert.equal(result.status,"complete");assert.equal(result.withdrawnLane,absent);
  assert.deepEqual(result.entryOrder,[...active,absent]);assert.equal(result.boats.length,5);assert.equal(result.pairComparisons.length,10);
  assert(result.boats.every(b=>b.lane!==absent));assert(result.pairComparisons.every(p=>p.insideLane!==absent&&p.outsideLane!==absent));
  assert.notEqual(result.primaryAttacker,absent);assert.notEqual(result.linkedAttacker,absent);
  if(absent===1){assert.equal(result.headFlyProbability,null);assert.equal(result.completeFlyProbability,null);assert.equal(result.lane1Defense,null);}
  assert.equal(JSON.stringify({five,docs}),before);
  context.currentPayload=payload;context.currentVenuePayloadFreshness={...payload,races:[five]};
  context.independentAttackDocs=new Map([[payload.date+":karatsu:1",docs]]);
  const html=context.render({lane1FlyProbability:88});
  const rows=html.match(/<div class="attack-map-row[^"]*">[\s\S]*?(?=<div class="attack-map-row|<div class="attack-map-legend)/g);
  // Use the exact DOM string branch; withdrawn row has an extra style attribute.
  assert.equal((html.match(/class="attack-map-row/g)||[]).length,6);
  const withdrawn=html.slice(html.indexOf('class="attack-map-row withdrawn"'),html.indexOf('class="attack-map-legend"'));
  assert(withdrawn.includes("6コース"));assert(withdrawn.includes("欠場"));
  assert(!withdrawn.includes("予測ST"));assert(!withdrawn.includes("機力"));assert(!withdrawn.includes("攻撃"));assert(!withdrawn.includes("防御"));
  assert(html.includes("艇間比較（10通り）"));
  if(absent===1){assert(html.includes("頭飛び確率 <b>対象外"));assert(html.includes("完全飛び確率 <b>対象外"));}
}
const partial=withdrawalDocs(3,[1,2,4,5,6]);partial.direct.data.racers.forEach(r=>r.withdrawn=false);partial.direct.data.withdrawals=[];
assert.equal(evaluate(payload,five,partial).withdrawnLane,null); // no inference from missing row
const lateDocs=withdrawalDocs(3,[1,2,4,5,6]);lateDocs.direct.fetched_at="2026-12-24T08:35:01+09:00";
assert.equal(evaluate(payload,five,lateDocs).withdrawnLane,null);
const missingRunner=structuredClone(five);missingRunner.racers=missingRunner.racers.filter(r=>r.lane!==3);
assert.equal(evaluate(payload,missingRunner,withdrawalDocs(3,[1,2,4,5,6])).withdrawnLane,3);
const incomplete=structuredClone(five);delete incomplete.racers[0].nat_win;
const incom=evaluate(payload,incomplete,withdrawalDocs(3,[1,2,4,5,6]));assert.equal(incom.status,"partial");assert.equal(incom.withdrawnLane,3);assert.equal(incom.entryOrder.at(-1),3);
console.log("Five-boat withdrawal tests passed for lanes 1–6, changed entry, incomplete/late inputs, blank withdrawn row and 10 pairs");


// Kiryu reuses the independent evaluator but has a half-lap LIVE field and
// independently timestamped source documents. No normal/fly prediction changes.
const kp={...payload,venueId:"kiryu",venue:"桐生"};
const kr=structuredClone(five);
kr.deadline="08:35";
const kiryuDoc=data=>({...rawDoc(data),venue:"kiryu"});
const changed=[1,3,2,4,6,5];
const kiryuDocs={
  direct:kiryuDoc({actual_entry:changed,racers:changed.map(lane=>({lane,withdrawn:false})),wind_speed:5,wave_height:3}),
  exhibition:kiryuDoc({entries:changed.map((lane,i)=>({lane,exhibition_course:i+1,start_time:.08+i*.02,exhibition_time:6.6+i*.02}))}),
  original_exhibition:kiryuDoc({entries:changed.map((lane,i)=>({lane,half_lap_time:18+i*.1,turn_time:5.2+i*.01,straight_time:7.7+i*.02}))})
};
const kBefore=JSON.stringify({kp,kr,kiryuDocs}),km=evaluate(kp,kr),kf=evaluate(kp,kr,kiryuDocs);
assert.equal(km.stage,"morning");assert.equal(kf.stage,"final");assert.equal(kf.scope,"kiryu_display_only");assert.equal(kf.pairComparisonCount,15);assert.deepEqual(kf.entryOrder,changed);
assert.equal(JSON.stringify({kp,kr,kiryuDocs}),kBefore);
const changedHalf=structuredClone(kiryuDocs);
changedHalf.original_exhibition.data.entries[0].half_lap_time=99;
assert.notEqual(evaluate(kp,kr,changedHalf).boats[0].attack,kf.boats[0].attack);
const kLate=structuredClone(kiryuDocs);kLate.direct.fetched_at="2026-12-24T08:35:00+09:00";
assert.equal(evaluate(kp,kr,kLate).stage,"morning");
const wrongVenue=structuredClone(kiryuDocs);wrongVenue.direct.venue="karatsu";assert.equal(evaluate(kp,kr,wrongVenue).stage,"morning");
const embedded=structuredClone(kr);embedded.live={direct:kiryuDocs.direct.data,exhibition:kiryuDocs.exhibition.data,original_exhibition:kiryuDocs.original_exhibition.data,sourceFetchedAt:Object.fromEntries(Object.entries(kiryuDocs).map(([k,d])=>[k,d.fetched_at]))};
assert.deepEqual(evaluate(kp,embedded),kf);
for(const n of [1,2,3,4,5,6]){
  const kd=withdrawalDocs(n,changed.filter(l=>l!==n));for(const d of Object.values(kd))d.venue="kiryu";
  const result=evaluate(kp,kr,kd);assert.equal(result.withdrawnLane,n);assert.equal(result.entryOrder.at(-1),n);assert.equal(result.pairComparisonCount,10);
}
context.currentPayload=kp;context.currentVenuePayloadFreshness={...kp,races:[kr]};
context.independentAttackDocs=new Map([[kp.date+":kiryu:1",kiryuDocs]]);
const kHtml=context.render({lane1FlyProbability:99});
assert(kHtml.includes("桐生 独立評価（直前"));assert(kHtml.includes("kiryu_attack_independent_v1_trial"));
assert.equal((kHtml.match(/class="attack-map-row/g)||[]).length,6);
assert(kHtml.includes("艇間比較（15通り）"));
if(process.env.KIRYU_ACTUAL_JSON){
 const p=JSON.parse(fs.readFileSync(process.env.KIRYU_ACTUAL_JSON,"utf8")),before=JSON.stringify(p);
 for(const r of p.races){const a=evaluate(p,r);assert.equal(a.boats.length,6);assert.equal(a.pairComparisonCount,15);assert(a.completeFlyProbability<=a.headFlyProbability);}
 assert.equal(JSON.stringify(p),before);
}
console.log("Kiryu actual 12R fixture, half-lap LIVE, pre-close timestamps, independent rendering, all withdrawal patterns passed");


// Toda uses the same display-only pre-close raw document path, full lap,
// no tide adjustment. Existing fly rates and ticket fields remain untouched.
const tp={...payload,venueId:"toda",venue:"戸田"};
const tr=structuredClone(five);
tr.prediction={flyPrediction:{status:"pre",headFlyProbability:80,tickets:[{combo:"2-3-4"}]},ai:[{combo:"1-2-3"}]};
const td=structuredClone(kiryuDocs);
for(const d of Object.values(td))d.venue="toda";
for(const r of td.original_exhibition.data.entries){r.lap_time=r.half_lap_time*2;delete r.half_lap_time;}
const tBefore=JSON.stringify({tp,tr,td}),tf=evaluate(tp,tr,td);
assert.equal(tf.scope,"toda_display_only");assert.equal(tf.stage,"final");assert.deepEqual(tf.entryOrder,changed);assert.equal(tf.pairComparisonCount,15);
assert.equal(JSON.stringify({tp,tr,td}),tBefore);
const slow=structuredClone(td);slow.original_exhibition.data.entries[0].lap_time=99;
assert.notEqual(evaluate(tp,tr,slow).boats[0].attack,tf.boats[0].attack);
assert.deepEqual(evaluate({...tp,tide:{phase:"満潮",height:300}},tr,td),tf);
const expired=structuredClone(td);expired.exhibition.fetched_at="2026-12-24T08:35:00+09:00";
assert.equal(evaluate(tp,tr,expired).stage,"morning");
const cross=structuredClone(td);cross.direct.venue="kiryu";assert.equal(evaluate(tp,tr,cross).stage,"morning");
const pending=structuredClone(td);pending.exhibition.status="pending";assert.equal(evaluate(tp,tr,pending).stage,"morning");
const tEmbedded=structuredClone(tr);
tEmbedded.live={direct:td.direct.data,exhibition:td.exhibition.data,original_exhibition:td.original_exhibition.data,sourceFetchedAt:Object.fromEntries(Object.entries(td).map(([k,d])=>[k,d.fetched_at]))};
assert.deepEqual(evaluate(tp,tEmbedded),tf);
for(const n of [1,2,3,4,5,6]){
 const docs=withdrawalDocs(n,changed.filter(l=>l!==n));for(const d of Object.values(docs))d.venue="toda";
 const t=evaluate(tp,tr,docs);assert.equal(t.withdrawnLane,n);assert.equal(t.entryOrder.at(-1),n);assert.equal(t.pairComparisonCount,10);
 context.currentPayload=tp;context.currentVenuePayloadFreshness={...tp,races:[tr]};context.independentAttackDocs=new Map([[tp.date+":toda:1",docs]]);
 const h=context.render(tr.prediction);const withdrawn=h.slice(h.indexOf('class="attack-map-row withdrawn"'),h.indexOf('class="attack-map-legend"'));
 assert(h.includes("艇間比較（10通り）"));assert(withdrawn.includes("6コース")&&withdrawn.includes("欠場"));assert(!/予測ST|機力|攻撃|防御/.test(withdrawn));
 if(n===1)assert(h.includes("頭飛び確率 <b>対象外"));
}
context.currentPayload=tp;context.currentVenuePayloadFreshness={...tp,races:[tr]};context.independentAttackDocs=new Map([[tp.date+":toda:1",td]]);
const tHtml=context.render(tr.prediction);assert(tHtml.includes("戸田 独立評価（直前"));assert(tHtml.includes("toda_attack_independent_v1_trial"));assert(tHtml.includes("艇間比較（15通り）"));
if(process.env.TODA_ACTUAL_JSON){
 const p=JSON.parse(fs.readFileSync(process.env.TODA_ACTUAL_JSON,"utf8")),before=JSON.stringify(p);
 const dir=process.env.TODA_ACTUAL_LIVE_DIR;
 for(const r of p.races){
  const a=evaluate(p,r);
  assert.equal(a.boats.length,6);assert.equal(a.pairComparisonCount,15);
  if(dir&&r.race<=6){
   const docs=Object.fromEntries(["direct","exhibition","original_exhibition"].map(k=>[k,JSON.parse(fs.readFileSync(dir+"/"+String(r.race).padStart(2,"0")+"/"+k+".json","utf8"))]));
   const b=evaluate(p,r,docs);assert.equal(b.stage,"final");assert.equal(b.pairComparisonCount,15);
   if(r.race===6)assert.deepEqual(b.entryOrder,[1,2,3,5,6,4]);
  }
 }
 assert.equal(JSON.stringify(p),before);
}
console.log("Toda actual morning/LIVE, changed entry, cutoff, no tide, withdrawal and isolation tests passed");


// Fukuoka: independent display, full-lap time and pre-close direct weather.
// Do not change Fukuoka's existing independent flyPrediction or ticket sets.
const fp={...payload,venueId:"fukuoka",venue:"福岡"};
const fr=structuredClone(tr);
fr.prediction={flyPrediction:{status:"live",headFlyProbability:77,tickets:[{combo:"2-3-4"}]},ai:[{combo:"1-2-3"}]};
const fd=structuredClone(td);for(const d of Object.values(fd))d.venue="fukuoka";
const fBefore=JSON.stringify({fp,fr,fd}),ff=evaluate(fp,fr,fd);
assert.equal(ff.scope,"fukuoka_display_only");assert.equal(ff.stage,"final");assert.deepEqual(ff.entryOrder,changed);assert.equal(ff.pairComparisonCount,15);
assert.equal(JSON.stringify({fp,fr,fd}),fBefore);
const fSlow=structuredClone(fd);fSlow.original_exhibition.data.entries[0].lap_time=99;
assert.notEqual(evaluate(fp,fr,fSlow).boats[0].attack,ff.boats[0].attack);
const fWeather=structuredClone(fd);fWeather.direct.data.wind_speed=9;fWeather.direct.data.wave_height=6;
assert.notEqual(evaluate(fp,fr,fWeather).boats[0].attack,ff.boats[0].attack);
const fLate=structuredClone(fd);fLate.direct.fetched_at="2026-12-24T08:35:00+09:00";
assert.equal(evaluate(fp,fr,fLate).stage,"morning");
const fCross=structuredClone(fd);fCross.direct.venue="toda";assert.equal(evaluate(fp,fr,fCross).stage,"morning");
const fPending=structuredClone(fd);fPending.exhibition.status="pending";assert.equal(evaluate(fp,fr,fPending).stage,"morning");
const fMissing=structuredClone(fr);delete fMissing.racers[0].nat_win;assert.equal(evaluate(fp,fMissing,fd).status,"partial");
for(const n of [1,2,3,4,5,6]){
 const docs=withdrawalDocs(n,changed.filter(l=>l!==n));for(const d of Object.values(docs))d.venue="fukuoka";
 const f=evaluate(fp,fr,docs);assert.equal(f.withdrawnLane,n);assert.equal(f.entryOrder.at(-1),n);assert.equal(f.pairComparisonCount,10);
 context.currentPayload=fp;context.currentVenuePayloadFreshness={...fp,races:[fr]};context.independentAttackDocs=new Map([[fp.date+":fukuoka:1",docs]]);
 const h=context.render(fr.prediction);const withdrawn=h.slice(h.indexOf('class="attack-map-row withdrawn"'),h.indexOf('class="attack-map-legend"'));
 assert(h.includes("艇間比較（10通り）"));assert(withdrawn.includes("6コース")&&withdrawn.includes("欠場"));assert(!/予測ST|機力|攻撃|防御/.test(withdrawn));
 if(n===1)assert(h.includes("頭飛び確率 <b>対象外"));
}
context.currentPayload=fp;context.currentVenuePayloadFreshness={...fp,races:[fr]};context.independentAttackDocs=new Map([[fp.date+":fukuoka:1",fd]]);
const fHtml=context.render(fr.prediction);assert(fHtml.includes("福岡 独立評価（直前"));assert(fHtml.includes("fukuoka_attack_independent_v1_trial"));assert(fHtml.includes("艇間比較（15通り）"));
if(process.env.FUKUOKA_ACTUAL_JSON){
 const p=JSON.parse(fs.readFileSync(process.env.FUKUOKA_ACTUAL_JSON,"utf8")),before=JSON.stringify(p);
 const dir=process.env.FUKUOKA_ACTUAL_LIVE_DIR;
 for(const r of p.races){
  const a=evaluate(p,r);
  assert.equal(a.boats.length,6);assert.equal(a.pairComparisonCount,15);
  if(dir){
   const docs=Object.fromEntries(["direct","exhibition","original_exhibition"].map(k=>[k,JSON.parse(fs.readFileSync(dir+"/"+String(r.race).padStart(2,"0")+"/"+k+".json","utf8"))]));
   const b=evaluate(p,r,docs);
   
   assert.equal(b.stage,"final");assert.equal(b.pairComparisonCount,15);assert.deepEqual(b.entryOrder,docs.direct.data.actual_entry);
   if(b.status==="complete")assert(b.completeFlyProbability<=b.headFlyProbability);
  }
 }
 assert.equal(JSON.stringify(p),before);
}
console.log("Fukuoka actual morning/LIVE, changed entry, weather, cutoff, withdrawal and isolation tests passed");


// Tokoname: full-lap exhibition and raw pre-close LIVE only.
const op={...payload,venueId:"tokoname",venue:"常滑"};
const or=structuredClone(fr);
const od=structuredClone(fd);for(const d of Object.values(od))d.venue="tokoname";
const oBefore=JSON.stringify({op,or,od}),of=evaluate(op,or,od);
assert.equal(of.scope,"tokoname_display_only");assert.equal(of.stage,"final");assert.deepEqual(of.entryOrder,changed);assert.equal(of.pairComparisonCount,15);
assert.equal(JSON.stringify({op,or,od}),oBefore);
const oSlow=structuredClone(od);oSlow.original_exhibition.data.entries[0].lap_time=99;
assert.notEqual(evaluate(op,or,oSlow).boats[0].attack,of.boats[0].attack);
const oWeather=structuredClone(od);oWeather.direct.data.wind_speed=9;oWeather.direct.data.wave_height=6;
assert.notEqual(evaluate(op,or,oWeather).boats[0].attack,of.boats[0].attack);
const oLate=structuredClone(od);oLate.direct.fetched_at="2026-12-24T08:35:00+09:00";
assert.equal(evaluate(op,or,oLate).stage,"morning");
const oCross=structuredClone(od);oCross.direct.venue="toda";assert.equal(evaluate(op,or,oCross).stage,"morning");
const oPending=structuredClone(od);oPending.exhibition.status="pending";assert.equal(evaluate(op,or,oPending).stage,"morning");
const oMissing=structuredClone(or);delete oMissing.racers[0].nat_win;assert.equal(evaluate(op,oMissing,od).status,"partial");
for(const n of [1,2,3,4,5,6]){
 const docs=withdrawalDocs(n,changed.filter(l=>l!==n));for(const d of Object.values(docs))d.venue="tokoname";
 const f=evaluate(op,or,docs);assert.equal(f.withdrawnLane,n);assert.equal(f.entryOrder.at(-1),n);assert.equal(f.pairComparisonCount,10);
 context.currentPayload=op;context.currentVenuePayloadFreshness={...op,races:[or]};context.independentAttackDocs=new Map([[op.date+":tokoname:1",docs]]);
 const h=context.render(or.prediction);const withdrawn=h.slice(h.indexOf('class="attack-map-row withdrawn"'),h.indexOf('class="attack-map-legend"'));
 assert(h.includes("艇間比較（10通り）"));assert(withdrawn.includes("6コース")&&withdrawn.includes("欠場"));assert(!/予測ST|機力|攻撃|防御/.test(withdrawn));
 if(n===1)assert(h.includes("頭飛び確率 <b>対象外"));
}
context.currentPayload=op;context.currentVenuePayloadFreshness={...op,races:[or]};context.independentAttackDocs=new Map([[op.date+":tokoname:1",od]]);
const oHtml=context.render(or.prediction);assert(oHtml.includes("常滑 独立評価（直前"));assert(oHtml.includes("tokoname_attack_independent_v1_trial_20261225"));assert(oHtml.includes("艇間比較（15通り）"));
if(process.env.TOKONAME_ACTUAL_JSON){
 const p=JSON.parse(fs.readFileSync(process.env.TOKONAME_ACTUAL_JSON,"utf8")),before=JSON.stringify(p);
 const dir=process.env.TOKONAME_ACTUAL_LIVE_DIR;
 for(const r of p.races){
  const a=evaluate(p,r);
  assert.equal(a.boats.length,6);assert.equal(a.pairComparisonCount,15);
  if(dir&&r.race<=2){
   const docs=Object.fromEntries(["direct","exhibition","original_exhibition"].map(k=>[k,JSON.parse(fs.readFileSync(dir+"/"+String(r.race).padStart(2,"0")+"/"+k+".json","utf8"))]));
   const b=evaluate(p,r,docs);
   assert.equal(b.stage,"final");assert.equal(b.pairComparisonCount,15);assert.deepEqual(b.entryOrder,docs.direct.data.actual_entry);
   if(b.status==="complete")assert(b.completeFlyProbability<=b.headFlyProbability);
   if(r.race===1)assert.deepEqual(b.entryOrder,[1,2,3,5,6,4]);
  }
 }
 assert.equal(JSON.stringify(p),before);
}
console.log("Tokoname actual morning/LIVE, changed entry, weather, cutoff, withdrawal and isolation tests passed");



// Partial scores: preserve each independently calculable metric, never use
// existing fly probabilities as a replacement, and keep confirmed withdrawal.
for(const venue of ["karatsu","kiryu","toda","fukuoka","tokoname","heiwajima","naruto","ashiya"]){
 const p={...payload,venueId:venue},r=structuredClone(five);
 const docs=structuredClone(od);for(const d of Object.values(docs))d.venue=venue;
 const missingBoat=r.racers[5];
 missingBoat.avg_st="-";missingBoat.recent_course_6m_by_course={};
 missingBoat.official_course_st_3m={course:6,average_st:.33,starts:18};
 // Use identity entry for this fixture.
 docs.direct.data.actual_entry=[1,2,3,4,5,6];
 docs.exhibition.data.entries.forEach(e=>e.exhibition_course=e.lane);
 const before=JSON.stringify({r,docs}),a=evaluate(p,r,docs);
 assert.equal(a.status,"partial");assert.equal(a.boats.length,6);assert.equal(a.withdrawnLane,null);
 const b=a.boats.find(b=>b.lane===6);
 assert(Number.isFinite(b.stFusion.fusedSt));assert.equal(b.attack,null);assert.equal(b.wall,null);assert(b.motorPower.available);
 assert.equal(a.headFlyProbability,null);assert.equal(a.completeFlyProbability,null);
 assert.equal(a.primaryAttacker,null);assert.equal(a.linkedAttacker,null);
 assert(Number.isFinite(a.lane1Defense));assert.equal(a.lane1Survival,null);
 assert.equal(a.pairComparisons.filter(p=>p.outsideAdvantage!==null).length,10);
 assert.equal(a.pairComparisonCount,15);assert.equal(JSON.stringify({r,docs}),before);
 context.currentPayload=p;context.currentVenuePayloadFreshness={...p,races:[r]};context.independentAttackDocs=new Map([[p.date+":"+venue+":1",docs]]);
 const h=context.render({lane1FlyProbability:99});
 assert(h.includes("一部データ未取得"));assert(h.includes("頭飛び確率 <b>未取得"));assert(h.includes("完全飛び確率 <b>未取得"));assert(!h.includes("99.0%"));assert(!h.includes("attack-map-row withdrawn"));
 assert.equal((h.match(/class="attack-map-row/g)||[]).length,6);
 assert(h.includes("外優位 未取得"));
 const missingSt=structuredClone(r);
 delete missingSt.racers[5].official_course_st_3m;delete missingSt.racers[5].season_groups;
 const noSt=evaluate(p,missingSt,docs).boats.find(b=>b.lane===6);
 assert.equal(noSt.stFusion.fusedSt,null);assert.equal(noSt.attack,null);assert.equal(noSt.wall,null);
 const missingMotor=structuredClone(r);delete missingMotor.racers[5].motor_2;delete missingMotor.racers[5].motor_3;
 assert.equal(evaluate(p,missingMotor,docs).boats.find(b=>b.lane===6).motorPower.available,false);
 // With only technique absent, the wall and ST remain available.
 const techniqueOnly=structuredClone(five);
 for(const k of ["boaters_makuri_rate","boaters_makuri_sashi_rate"])delete techniqueOnly.racers[5][k];
 const course6=techniqueOnly.racers[5].recent_course_6m_by_course[6];
 course6.starts=0;
 const t=evaluate(p,techniqueOnly,docs).boats.find(b=>b.lane===6);
 assert.equal(t.attack,null);assert(Number.isFinite(t.wall));
}
console.log("Partial data tests passed across all five independent venues");
