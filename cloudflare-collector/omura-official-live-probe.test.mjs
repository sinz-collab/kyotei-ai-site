import assert from "node:assert/strict";
import {inspectRaceConditions,compact,inspectOmura,inspectWeather,admitSourceCapture,storeSourceCapture,inspectStart,captureOfficial} from "./omura-official-live-probe.mjs";
const misleading='<table><tr><td>枠</td><td>コース別 平均ST</td></tr><tr><td>1</td><td>0.14</td></tr></table>';
const header='<tr><th>枠</th><!--<th>選手名</th>--><th>ST</th><th>展示<br>タイム</th><th><a>一周</a></th><th>まわり足</th><th>直線</th><th>チルト</th></tr>';
const rows=Array.from({length:6},(_,i)=>'<tr><td>'+(i+1)+'</td><td>F.12</td><td>6.83</td><td>36.70</td><td>6.13</td><td>7.20</td><td>-0.5</td></tr>').join("");
const a=inspectOmura('<h1>2026年12月16日の出走表</h1><select><option selected>1R</option></select><a>直前予想・展示情報</a>'+misleading+'<h2>直前予想・展示情報</h2>締切時刻 14:58 更新時間:14:40<table class="data chokuzen">'+header+rows+'</table>〖天候〗晴れ〖気温〗13度〖風速〗1M');
assert.equal(a.date_label,"2026年12月16日の出走表");
assert.equal(a.deadline_label,"締切時刻 14:58");
assert.equal(a.update_label,"更新時間:14:40");
assert.equal(a.exhibition_rows[1][1],"F.12");
assert.equal(a.exhibition_values_present,true);
assert.equal(inspectOmura(misleading).matching_tables,0);
assert.equal(inspectOmura('<table class="data chokuzen">'+header+'</table>').exhibition_values_present,false);
assert.equal(inspectOmura('<table class="data chokuzen">'+header+rows+'</table><table class="data chokuzen">'+header+rows+'</table>').exhibition_values_present,false);
const weather='〖天候〗晴れ〖気温〗１３度〖水温〗１７度〖波高〗１センチ<br>〖スタートライン〗右追い風〖風向〗南〖風速〗１Ｍ';
const section='<h2>記者の直前予想</h2>'+weather+'<h2>部品交換</h2>';
assert.deepEqual(inspectWeather(section).weather,{condition:"晴れ",air_c:13,water_c:17,wave_cm:1,relative_wind:"右追い風",wind_direction:"南",wind_mps:1,observation_time:null});
assert.equal(inspectWeather(section.replace('〖水温〗１７度','')).weather,null);
assert.equal(inspectWeather('<h2>記者の直前予想</h2><!--'+weather+'--><h2>部品交換</h2>').weather,null);
assert.equal(inspectWeather('<h2>全国コース別成績</h2>'+weather).weather,null);
assert.equal(inspectWeather('<h2>記者の直前予想</h2>'+weather+weather).weather,null);
const now=new Date("2026-12-16T05:45:00Z");
const probe={date:"20261216",race:1,date_label:"2026年12月16日の出走表",selected:['<option selected>1R</option>'],deadline_label:"締切時刻 14:58",update_label:"更新時間:14:40",exhibition_values_present:true,exhibition_rows:a.exhibition_rows,weather:inspectWeather(section).weather,source:"https://omurakyotei.jp/yosou/sp/syussou/?day=20261216&race=01",fetched_at:now.toISOString()};
assert.equal(admitSourceCapture(probe,now).state,"ready_evidence_only");
assert.equal(admitSourceCapture({...probe,date:"20261215"},now).state,"ignored_not_today");
assert.equal(admitSourceCapture({...probe,selected:['<option selected>2R</option>']},now).state,"pending_identity");
assert.equal(admitSourceCapture({...probe,weather:null},now).state,"pending_data");
assert.equal(admitSourceCapture({...probe,update_label:"更新時間:14:50"},now).state,"unverified_source_times");
assert.equal(admitSourceCapture(probe,new Date("2026-12-16T05:58:00Z")).state,"cutoff_passed");
const entries=new Map();
const bucket={put:async(k,v)=>{if(entries.has(k))return null;entries.set(k,v);return{}},get:async(k)=>entries.has(k)?{json:async()=>JSON.parse(entries.get(k))}:null};
const saved=await storeSourceCapture(bucket,probe,"source fixture",now);
assert.equal(saved.state,"stored_evidence");assert.equal(saved.readback_verified,true);
assert.equal((await storeSourceCapture(bucket,probe,"source fixture",now)).state,"existing_evidence");
assert.equal(entries.size,1);
assert.equal(JSON.parse(entries.get(saved.key)).engine_ready,false);
const startHeader="<tr><th>枠番</th><th>選手名</th><th>コース</th><th>ST</th></tr>";
const startRows=Array.from({length:6},(_,i)=>'<tr><td>'+(i+1)+'</td><td><a href="https://www.boatrace.jp/owpc/pc/data/racersearch/profile?toban='+(4000+i)+'">選手</a></td><td>'+(6-i)+'</td><td>F.12</td></tr>').join("");
const start=inspectStart("<table>"+startHeader+startRows+"</table>","20261216",1);
assert.equal(start.entries_complete,true);assert.equal(start.entries[0].exhibition_course,6);
assert.equal(inspectStart("<table>"+startHeader+startRows.replace("4000","4001")+"</table>","20261216",1).entries_complete,false);
const joinedProbe={...probe,date_label:null,card_player_ids:start.entries.map(x=>x.player_id),start_evidence:{...start,day_navigation_verified:true}};
assert.equal(admitSourceCapture(joinedProbe,now).state,"ready_evidence_only");
assert.equal(admitSourceCapture({...joinedProbe,card_player_ids:[]},now).state,"pending_identity");
assert.equal(admitSourceCapture({...joinedProbe,date_label:"2026年12月15日の出走表"},now).state,"pending_identity");
console.log("Omura official source and evidence tests passed");

// New captures distinguish verified absent notices from failed or ambiguous parsing.
const racePage='<h1 id="cyokuzen">直前予想・展示情報</h1>締切時刻 14:58 更新時間:14:40<table class="data chokuzen">'+header+rows+'</table>'+section+'<h1>全国コース別成績</h1>';
assert.deepEqual(inspectOmura(racePage).race_conditions,{stabilizer:false,shortened_laps:false,basis:"official_current_race_section"});
assert.deepEqual(inspectOmura(racePage.replace("締切時刻","安定板使用 周回短縮 締切時刻")).race_conditions,{stabilizer:true,shortened_laps:true,basis:"official_current_race_section"});
assert.equal(inspectOmura(racePage.replace('id="cyokuzen"','id="unknown"')).race_conditions,null);
assert.equal(inspectOmura("安定板使用"+racePage).race_conditions.stabilizer,null);
assert.equal(inspectOmura(racePage.replace("締切時刻","安定板使用なし 周回短縮なし 締切時刻")).race_conditions.stabilizer,false);

 // Query-only and full-path official navigation both retain all 12 race identities.
 const nav=Array.from({length:12},(_,i)=>'<a href="'+(i%2?'https://omurakyotei.jp/yosou/start.php':'')+'?day=20261216&amp;race='+(i+1)+'">R</a>').join("");
 const noise=Array.from({length:400},(_,i)=>'<a href="https://example.jp/other?race='+i+'">他リンク</a>').join("");
 assert.equal(inspectStart(noise+'<table>'+startHeader+startRows+'</table>'+nav,"20261216",1).day_navigation_verified,true);
 assert.equal(inspectStart(noise+'<table>'+startHeader+startRows+'</table>'+nav.replace("race=12","race=11"),"20261216",1).day_navigation_verified,false);
 assert.equal(inspectStart(noise+'<table>'+startHeader+startRows+'</table>'+nav.replace("race=12","race=12").replace('https://omurakyotei.jp/yosou/start.php?day=20261216&amp;race=12','https://example.jp/yosou/start.php?day=20261216&amp;race=12'),"20261216",1).day_navigation_verified,false);
 assert.equal(inspectOmura(noise+racePage).date_label,null);
 assert.equal(inspectOmura('<h1>2026年12月16日の出走表</h1>'+noise+racePage).date_label,"2026年12月16日の出走表");
 assert.equal(inspectOmura(noise+'安定板使用'+racePage).race_conditions.stabilizer,null);

 // Both official requests must begin before either response becomes available.
 const captureCard='<h1>2026年12月16日の出走表</h1><select><option selected>1R</option></select>'+racePage+startRows;
 const startPage='<table>'+startHeader+startRows+'</table>'+nav;
 const pending=new Map(), memory=new Map();
 let puts=0,gets=0,instant=now;
 const shadow={get:async k=>{gets++;return memory.has(k)?{json:async()=>JSON.parse(memory.get(k))}:null},put:async(k,v)=>{puts++;if(memory.has(k))return null;memory.set(k,v);return {}}};
 const req=()=>new Request("https://internal.invalid/capture?date=20261216&race=1&summary=1",{method:"POST",headers:{"x-phase3-key":"key"}});
 const env={PROBE_KEY:"key",SHADOW:shadow};
 const opts={clock:()=>instant,fetcher:url=>new Promise(resolve=>pending.set(url,resolve))};
 const task=captureOfficial(req(),env,opts);
 assert.equal(pending.size,2,"card and start must be requested concurrently");
 const [cardUrl,startUrl]=[...pending.keys()];
 assert(cardUrl.includes("sp/syussou"));assert(startUrl.includes("start.php"));
 pending.get(startUrl)(new Response(startPage));
 pending.get(cardUrl)(new Response(captureCard));
 const response=await task;
 assert.equal(response.status,200);
 const body=await response.json();
 assert.equal(body.capture.state,"stored_evidence");
 assert.equal(body.capture.readback_verified,true);
 assert.equal(body.race_conditions.stabilizer,false);
 assert.equal(puts,1);assert.equal(gets,2);
 const fetcher=async url=>new Response(url.includes("start.php")?startPage:captureCard);
 const repeat=await (await captureOfficial(req(),env,{clock:()=>instant,fetcher})).json();
 assert.equal(repeat.capture.state,"existing_evidence");assert.equal(puts,1);assert.equal(gets,3);
 // Explicit date is not sufficient when start IDs or ST are inconsistent.
 const strictRequest=new Request(req().url+"&deadline=14%3A57&strict_deadline=1",{method:"POST",headers:{"x-phase3-key":"key"}});
 const mismatch=await (await captureOfficial(strictRequest,env,{clock:()=>instant,fetcher})).json();assert.equal(mismatch.capture.state,"schedule_changed");assert.equal(puts,1);
 const wrong=await (await captureOfficial(req(),env,{clock:()=>instant,fetcher:async url=>new Response(url.includes("start.php")?startPage.replace("4000","4999"):captureCard)})).json();
 assert.equal(wrong.capture.state,"pending_identity");assert.equal(puts,1);
 const lost=await (await captureOfficial(req(),env,{clock:()=>instant,fetcher:async url=>url.includes("start.php")?new Response("",{status:503}):new Response(captureCard)})).json();
 assert.equal(lost.capture.state,"pending_identity");assert.equal(puts,1);
 // A late second response cannot be admitted, even when the first was pre-cutoff.
 pending.clear();
 const lateTask=captureOfficial(req(),env,opts);
 pending.get(cardUrl)(new Response(captureCard));
 await new Promise(resolve=>setTimeout(resolve,0));
 instant=new Date("2026-12-16T05:58:00Z");
 pending.get(startUrl)(new Response(startPage));
 const late=await (await lateTask).json();
 assert.equal(late.capture.state,"cutoff_passed");assert.equal(puts,1);
 // Earlier planner cutoff must hold even if official source still shows 14:58.
 instant=now;pending.clear();
 const planned=new Request(req().url+"&deadline=14%3A50",{method:"POST",headers:{"x-phase3-key":"key"}});
 const plannedTask=captureOfficial(planned,env,opts);
 pending.get(cardUrl)(new Response(captureCard));
 await new Promise(resolve=>setTimeout(resolve,0));
 instant=new Date("2026-12-16T05:50:00Z");
 pending.get(startUrl)(new Response(startPage));
 assert.equal((await (await plannedTask).json()).capture.state,"cutoff_passed");
 assert.equal(puts,1);
 console.log("Parallel acquisition, duplicate read-only path and both cutoff tests passed");

 // Compare old two-pass text conversion with the optimized conversion on
 // combinations of tags, entities, whitespace, malformed tags, and Japanese.
 const oldCompact=s=>s.replace(/<[^>]*>|&nbsp;|&#160;/g," ").replace(/\s+/g," ").trim();
 const tokens=["<td>","</td>","<a href='?x=1'>","&nbsp;","&#160;"," ","\t","\n","\u3000","選手","安定板","2周","<","&","x",">","\u00a0"];
 let seed=12345;
 for(let i=0;i<1000;i++){let value="";for(let j=0;j<40;j++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;value+=tokens[seed%tokens.length];}assert.equal(compact(value),oldCompact(value));}
 assert.equal(compact(" ".repeat(400000)),"");
 assert.equal(compact(noise+captureCard),oldCompact(noise+captureCard));
 // Ensure normal summary path reports the same object without cloning/parsing.
 instant=now;let reported;
 const same=await captureOfficial(req(),env,{clock:()=>instant,fetcher,onSummary:value=>{reported=value;}});
 assert.deepEqual(reported,await same.json());
 assert.equal(reported.capture.state,"existing_evidence");
 // Tampered payload cannot pass exact serialized readback validation.
 const badBucket={get:async()=>({json:async()=>({...JSON.parse([...memory.values()][0]),race:2})})};
 const tampered=await (await captureOfficial(req(),{...env,SHADOW:badBucket},{clock:()=>instant,fetcher})).json();
 assert.equal(tampered.capture.state,"r2_integrity_failed");
 console.log("One-pass text, summary and readback equivalence tests passed");

 // Persisted checkpoint: exact source hashes only; response fetch and cutoff
 // must be rechecked on each call, including when a prior capture was valid.
 const cachedObjects=new Map();
 const cacheBucket={
   get:async k=>cachedObjects.has(k)?{size:cachedObjects.get(k).length,json:async()=>JSON.parse(cachedObjects.get(k))}:null,
   put:async(k,v,opts)=>{if(opts?.onlyIf&&cachedObjects.has(k))return null;cachedObjects.set(k,v);return {};}
 };
 const ce={...env,SHADOW:cacheBucket},co={clock:()=>instant,fetcher,enableCache:true};
 instant=now;
 const firstCache=await (await captureOfficial(req(),ce,co)).json();
 assert.equal(firstCache.capture.state,"stored_evidence");
 assert.deepEqual(firstCache.timing.cache,{card_hit:false,start_hit:false,checkpoint_saved:true});
 const sameCache=await (await captureOfficial(req(),ce,co)).json();
 assert.equal(sameCache.capture.key,firstCache.capture.key);
 assert.deepEqual(sameCache.timing.cache,{card_hit:true,start_hit:true,checkpoint_saved:false});
 const changedCard=await (await captureOfficial(req(),ce,{...co,fetcher:async u=>new Response(u.includes("start.php")?startPage:captureCard+" ")})).json();
 assert.equal(changedCard.capture.key,firstCache.capture.key);
 assert.deepEqual(changedCard.timing.cache,{card_hit:false,start_hit:true,checkpoint_saved:true});
 const changedStart=await (await captureOfficial(req(),ce,{...co,fetcher:async u=>new Response(u.includes("start.php")?startPage.replace("4000","4999"):captureCard+" ")})).json();
 assert.equal(changedStart.capture.state,"pending_identity");
 assert.equal(changedStart.timing.cache.start_hit,false);
 const badKey=[...cachedObjects.keys()].find(k=>k.includes("parse-checkpoints"));
 const bad=JSON.parse(cachedObjects.get(badKey));bad.card.ids=[0];cachedObjects.set(badKey,JSON.stringify(bad));
 const recovered=await (await captureOfficial(req(),ce,co)).json();
 assert.equal(recovered.capture.state,"existing_evidence");
 assert.equal(recovered.timing.cache.card_hit,false);
 instant=new Date("2026-12-16T05:58:00Z");
 const expired=await (await captureOfficial(req(),ce,co)).json();
 assert.equal(expired.capture.state,"cutoff_passed");
 console.log("Exact input checkpoint, independent invalidation, integrity and cutoff tests passed");

 // Split parser must reproduce the full parser exactly, including fail-closed cases.
 for(const h of [racePage, racePage.replace("締切時刻","安定板使用 周回短縮 締切時刻"),"安定板使用"+racePage,racePage.replace('id="cyokuzen"','id="unknown"'),racePage.replace("〖水温〗１７度",""),misleading]){
   const p=inspectOmura(h,null,{deferConditions:true});
   const verified=p.exhibition_values_present&&!!p.deadline_label&&!!p.update_label&&!!p.weather;
   assert.deepEqual({...p,race_conditions:inspectRaceConditions(h,verified)},inspectOmura(h));
 }
 console.log("Split card/conditions equivalence passed");

 // Same actual capture path with private service bindings, using fixed pre-cutoff fixture.
 const pipeline=await import("./phase3-omura-split-pipeline.mjs");
 const splitMemory=new Map(),splitBucket={get:async k=>splitMemory.has(k)?{json:async()=>JSON.parse(splitMemory.get(k))}:null,put:async(k,v)=>{if(splitMemory.has(k))return null;splitMemory.set(k,v);return{}}};
 let splitNow=now;
 const makeRole=(role,bindings={})=>({fetch:request=>pipeline.runParser(request,{ROLE:role,PROBE_KEY:"key",...bindings},{clock:()=>splitNow,fetcher,log:()=>{}})});
 const COND=makeRole("conditions"),CARD=makeRole("card",{CONDITIONS:COND}),START=makeRole("start");
 const splitEnv={PROBE_KEY:"key",SHADOW:splitBucket,CARD,START};
 const splitReq=new Request(req().url+"&deadline=14%3A58&strict_deadline=1&run_id=fixture",{method:"POST",headers:{"x-phase3-key":"key"}});
 const split=await (await pipeline.captureSplit(splitReq,splitEnv,{clock:()=>splitNow})).json();
 assert.equal(split.capture.state,"stored_evidence");
 assert.equal(split.capture.key,body.capture.key);
 assert.equal(splitMemory.get(split.capture.key),memory.get(body.capture.key));
 assert.equal((await (await pipeline.captureSplit(splitReq,splitEnv,{clock:()=>splitNow})).json()).capture.state,"existing_evidence");
 assert.equal(splitMemory.size,1);
 const badSplit={...splitEnv,START:{fetch:async()=>Response.json({error:"test"},{status:503})}};
 assert.equal((await pipeline.captureSplit(splitReq,badSplit,{clock:()=>splitNow})).status,502);
 assert.equal(splitMemory.size,1);
 splitNow=new Date("2026-12-16T05:58:00Z");
 assert.equal((await (await pipeline.captureSplit(splitReq,splitEnv,{clock:()=>splitNow})).json()).capture.state,"outside_window");
 assert.equal(splitMemory.size,1);
 console.log("Private parser pipeline: identical R2 evidence, deduplication, failure and cutoff passed");

const missingLap=inspectOmura(racePage.replaceAll("36.70","測定不能").replace("締切時刻","安定板使用・周回短縮 締切時刻"));
assert.equal(missingLap.exhibition_values_present,true);
assert.equal(missingLap.race_conditions.stabilizer,true);
const partialProbe={...joinedProbe,exhibition_rows:missingLap.exhibition_rows,race_conditions:missingLap.race_conditions};
assert.equal(admitSourceCapture(partialProbe,now,{requireJoined:true}).state,"ready_evidence_only");
assert.equal(admitSourceCapture({...partialProbe,race_conditions:null},now,{requireJoined:true}).state,"pending_data");
assert.equal(admitSourceCapture({...partialProbe,race_conditions:{...missingLap.race_conditions,stabilizer:false}},now,{requireJoined:true}).state,"pending_data");
assert.equal(inspectOmura(racePage.replaceAll("36.70","")).exhibition_values_present,false);
assert.equal(inspectOmura(racePage.replaceAll("6.13","測定不能")).exhibition_values_present,false);
