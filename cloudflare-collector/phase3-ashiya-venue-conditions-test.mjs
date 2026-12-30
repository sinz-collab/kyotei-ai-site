import assert from "node:assert/strict";
import {parseAshiyaVenueConditions,collectAshiyaKaratsu} from "./ashiya-karatsu.mjs";
const date="20261223",race=2,url="https://www.boatrace-ashiya.com/sp/ajax/ajax_yosou.php?targetday=20261223&race=2&req=cyokuzen&run=0";
const f=(tags="",deadline="09:17",d=date,r=race,cls="tab_race not-yet selected")=>`<script>$(".yosou_race_tab_list", parent.document).html("<ul><li><a class='${cls}' data-day='${d}' data-race='${r}' data-req='cyokuzen'>2</a></li></ul>");$(".race_deadline", parent.document).html("締切時刻<span class='deadline'>${deadline}</span>");$(".info_tag_block", parent.document).html("${tags}");</script>`;
const a=await parseAshiyaVenueConditions(f(),date,race,url);
assert.equal(a.deadline,"09:17");assert.equal(a.stabilizer,false);assert.equal(a.lap_shortened,false);
assert.match(a.conditions_sha256,/^[a-f0-9]{64}$/);
const b=await parseAshiyaVenueConditions(f("<span>安定板使用</span><span>周回短縮</span>"),date,race,url);
assert.equal(b.stabilizer,true);assert.equal(b.lap_shortened,true);
for(const h of [f("","締切"),f("","09:17","20261222"),f("","09:17",date,3),f("","09:17",date,race,"tab_race selected"),f("不明"),f("安定板使用なし"),f().replace("info_tag_block","unknown")]) await assert.rejects(()=>parseAshiyaVenueConditions(h,date,race,url));
const fixed=await parseAshiyaVenueConditions(f("<span class='s_kotei'>進入固定</span>"),date,race,url);
assert.equal(fixed.stabilizer,false);assert.equal(fixed.lap_shortened,false);
const combined=await parseAshiyaVenueConditions(f("<span class='s_kotei'>進入固定</span><span>安定板使用</span><span>周回短縮</span>"),date,race,url);
assert.equal(combined.stabilizer,true);assert.equal(combined.lap_shortened,true);
for(const tags of ["進入固定 競走中止","進入固定 不明","進入固定解除","進入固定 安定板使用なし"]) await assert.rejects(()=>parseAshiyaVenueConditions(f(tags),date,race,url));
console.log("15 venue-header tests passed");
if(process.env.ASHIYA_VERIFY_LIVE==="1"){
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const d=day.replace(/-/g,"");
 const race=Number(process.env.ASHIYA_VERIFY_RACE||3);
 const live=await collectAshiyaKaratsu("ashiya",d,race,{diagnostics:true});
 assert.ok(live.venue_conditions,JSON.stringify(live.diagnostics?.conditions_error));
 assert.equal(live.venue_conditions.date,day);
 assert.equal(live.venue_conditions.race_no,race);
 console.log("Official venue header verified",JSON.stringify(live.venue_conditions));
}
