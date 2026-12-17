import assert from "node:assert/strict";
import {parseOdds,collect,tick} from "./phase3-omura-odds.mjs";
const date="2026-12-17",race=4,names=Object.fromEntries([1,2,3,4,5,6].map(n=>[n,"選手 "+n]));
const make=()=>'<a href="/yosou/sp/odds/?day=20261217&race=04">オッズ</a><option value="4" selected>4R</option><p class="lastdate">最終更新日：16:01</p><div id="tbloddsrt3">'+[1,2,3,4,5,6].map(a=>'<table><tr><td class="tei'+a+'">'+a+'</td><td class="playercell">選手'+a+'</td></tr>'+[1,2,3,4,5,6].filter(b=>b!==a).map(b=>[1,2,3,4,5,6].filter(c=>c!==a&&c!==b).map((c,i)=>'<tr>'+(i===0?'<td rowspan="4">'+b+'</td>':'')+'<td>'+c+'</td><td class="oddsitem">'+(100*a+10*b+c)+'.0</td></tr>').join('')).join('')+'</table>').join('')+'</div>';
const html=make(),v=parseOdds(html,date,race,names);
assert.equal(Object.keys(v.odds).length,120);assert.equal(v.odds["6-5-4"],654);
assert.throws(()=>parseOdds(html.replace("最終更新日：16:01","締切時オッズ"),date,race,names));
assert.throws(()=>parseOdds(html.replace("選手4","別選手"),date,race,names));
assert.throws(()=>parseOdds(html.replace("123.0","-"),date,race,names));
let data=null;const env={PILOT_DATE:date,PILOT_EXPIRES:String(Date.parse(date+"T23:00:00+09:00")),SHADOW:{get:async()=>data?{json:async()=>JSON.parse(data),text:async()=>data,etag:"x"}:null,put:async(k,v)=>{data=v;return true;}}};
const req={date,race,deadline:"16:25",names,morning_commit:"a".repeat(40)};
const opts={clock:()=>new Date(date+"T16:02:00+09:00"),fetcher:async()=>new Response(html)};
assert.equal((await collect(req,env,opts)).state,"stored_odds");
assert.equal((await collect(req,env,opts)).state,"unchanged");
assert.equal((await collect(req,env,{...opts,clock:()=>new Date(date+"T16:25:00+09:00")})).state,"outside_window");
console.log("120 combinations, identity, final-odds rejection, missing values, dedup and cutoff PASS");

const scheduleEnv={...env,ODDS_RACES:JSON.stringify([req])};
const calls=[];
for(let i=25;i>=0;i--){
  const time=new Date(Date.parse(date+"T16:25:00+09:00")-i*60000+1000);
  const actual=await tick(scheduleEnv,time,{clock:()=>time,fetcher:async()=>{calls.push(i);return new Response(html.replace("16:01","15:59"));}});
  if(![25,10,5,2,1].includes(i))assert.equal(actual.state,"not_due");
}
assert.deepEqual(calls,[25,10,5,2,1]);
console.log("exactly five source requests per race, all other minutes and post-cutoff skipped PASS");
