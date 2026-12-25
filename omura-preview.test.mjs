import assert from "node:assert/strict";
import "./omura-preview.js";
const {valid,render,project,status}=globalThis.OmuraPreview;
const date="2026-12-16",sha="a".repeat(64),morning="b".repeat(40),e={date,race_no:1,deadline:"14:58",fetched_at:date+"T14:40:00+09:00",content_sha256:sha};
const combos=[];for(let a=1;a<=6;a++)for(let b=1;b<=6;b++)for(let c=1;c<=6;c++)if(new Set([a,b,c]).size===3)combos.push({combo:[a,b,c].join("-"),probability:1});
const map=Object.fromEntries([1,2,3,4,5,6].map(n=>[n,100/6]));
const d={schema:1,status:"verified_engine_diagnostic",diagnostic_only:true,publishable:false,venue:"omura",date,race:1,engine_commit:"9e1629ff437d120aec7a691cad25fad3aa748948",morning_commit:morning,evidence_sha256:sha,deadline:e.deadline,source_fetched_at:e.fetched_at,prepared_at:date+"T14:45:00+09:00",win:map,second:map,third:map,sab:"A",head_fly:40,complete_fly:12,normal:combos.slice(0,10),fly:combos.slice(20,30),trifecta_count:120,missing:["<unsafe>"]};
assert.equal(valid(d,e,morning),true);
assert.equal(valid({...d,evidence_sha256:"c".repeat(64)},e,morning),false);
assert.equal(valid({...d,publishable:true},e,morning),false);
assert.equal(valid({...d,prepared_at:date+"T14:58:00+09:00"},e,morning),false);
assert.equal(valid({...d,fly:d.fly.slice(1)},e,morning),false);
assert.equal(valid(d,e,"c".repeat(40)),false);
assert.match(render(d),/検証専用/);assert.match(render(d),/&lt;unsafe&gt;/);assert.ok(!render(d).includes("<unsafe>"));
assert.match(render(null),/朝予想を維持/);
console.log("Preview display guard, exact provenance and escaping PASS");

const p=project(d);assert.deepEqual(p.win,d.win);assert.equal(p.sab,d.sab);assert.equal(p.ai.length,10);assert.equal(p.flyPrediction.tickets.length,10);assert.deepEqual(p.ai.map(t=>t.combo),d.normal.map(t=>t.combo));assert.deepEqual(p.flyPrediction.tickets.map(t=>t.combo),d.fly.map(t=>t.combo));assert.equal(p.omuraAttack,undefined);assert.equal(p.readability,undefined);assert.equal(p.top3[1],50);assert.ok(status(d).includes("本予想未切替"));assert.ok(status(d).includes("&lt;unsafe&gt;"));p.win[1]=0;assert.notEqual(d.win[1],0);
console.log("Integrated projection exact tickets; no stale morning attack fields PASS");

assert.equal(valid({...d,sab:"見"},e,morning),true);assert.equal(project({...d,sab:"見"}).sab,"見");assert.equal(valid({...d,sab:"unknown"},e,morning),false);
