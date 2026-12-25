import assert from "node:assert/strict";
import {parseResultPage,captureResult} from "./phase3-omura-result.mjs";
const date="2026-12-17",ids=Object.fromEntries([1,2,3,4,5,6].map(n=>[n,4000+n])),request={date,race:1,deadline:"14:58",ids,morning_commit:"a".repeat(40)};
const td=s=>"<td>"+s+"</td>",tr=xs=>"<tr>"+xs.map(td).join("")+"</tr>",tbl=(id,rs)=>'<table id="'+id+'">'+rs.map(tr).join("")+"</table>";
const img=n=>'<img src="/images/common/s'+n+'.gif">';
const order=[2,3,1,4,5,6];
const html='<a href="/yosou/sp/result/?day=20261217&race=01">結果</a><select><option value="1" selected>1R</option></select>'+tbl("tbl_race",[["着","枠","選手名","ｺｰｽ","ST","タイム"],...order.map((n,i)=>[i+1,img(n),'<a href="?toban='+ids[n]+'">選手</a>',n,".13","1\x2748\"2"])])+tbl("tbl_harai",[["2連勝単式",img(2)+img(3),"250円","3連勝<br>単式",img(2)+'<img src="/images/common/s1-.gif">'+img(3)+img(1),"1,020円"],["決まり手","差し"]])+tbl("tbl_detail",[["3連勝単式","2-3-1","1,020円","4","満潮時刻","─"],["","","","干潮時刻","─"],["3連勝複式","1=2=3","500円","2","返　還"],["","","",""]]);
assert.equal(parseResultPage(html,date,1,ids).payout3t,1020);
assert.throws(()=>parseResultPage(html,date,2,ids));assert.throws(()=>parseResultPage(html,date,1,{...ids,2:7777}));assert.throws(()=>parseResultPage(html.replace("2-3-1","1-3-2"),date,1,ids));assert.throws(()=>parseResultPage(html.replace("返　還","未確定"),date,1,ids));
const clock=()=>new Date(date+"T15:10:00+09:00"),map=new Map();let puts=0;
const env={PROBE_KEY:"test",PILOT_DATE:date,PILOT_EXPIRES:String(clock().getTime()+60000),SHADOW:{get:async k=>map.has(k)?{json:async()=>JSON.parse(map.get(k))}:null,put:async(k,v)=>{puts++;map.set(k,v)}}};
const req=()=>new Request("https://test.invalid/capture",{method:"POST",headers:{"x-phase3-key":"test"},body:JSON.stringify(request)});
const options={clock,fetcher:async()=>new Response(html)};
assert.equal((await (await captureResult(req(),env,{...options,clock:()=>new Date(date+"T14:59:00+09:00")})).json()).state,"outside_result_window");
assert.equal((await (await captureResult(req(),env,options)).json()).state,"stored_result");
assert.equal((await (await captureResult(req(),env,options)).json()).state,"existing_result");assert.equal(puts,1);
console.log("Omura ordinary result, identity, payout cross-check, post-cutoff, readback and dedup PASS");

import {readEvidence} from "./phase3-omura-evidence-reader.mjs";
const storedKey=[...map.keys()][0],storedText=map.get(storedKey);const bucket={list:async()=>({objects:[{key:storedKey,uploaded:clock()}]}),get:async()=>({size:storedText.length,uploaded:clock(),json:async()=>JSON.parse(storedText)})};const url="https://test.invalid/result/"+date+"/omura/01.json";
assert.equal((await readEvidence(new Request(url),{SHADOW:bucket},{clock})).status,200);
assert.equal((await readEvidence(new Request(url),{SHADOW:{...bucket,get:async()=>({size:storedText.length,uploaded:clock(),json:async()=>({...JSON.parse(storedText),payout3t:999})})}},{clock})).status,503);
console.log("Independent result reader and tamper rejection PASS");

// Official Omura 2026-12-25 patterns: 5/6 lower-place times blank; trailing capsizes.
const noTime=html.replaceAll(tr([5,img(5),'<a href="?toban='+ids[5]+'">選手</a>',5,".13","1\x2748\"2"]),tr([5,img(5),'<a href="?toban='+ids[5]+'">選手</a>',5,".13",""])).replaceAll(tr([6,img(6),'<a href="?toban='+ids[6]+'">選手</a>',6,".13","1\x2748\"2"]),tr([6,img(6),'<a href="?toban='+ids[6]+'">選手</a>',6,".13",""]));
assert.equal(parseResultPage(noTime,date,1,ids).entries[4].race_time,"");
const capsized=noTime.replace(tr([5,img(5),'<a href="?toban='+ids[5]+'">選手</a>',5,".13",""]),tr(["転",img(5),'<a href="?toban='+ids[5]+'">選手</a>',5,".13",""])).replace(tr([6,img(6),'<a href="?toban='+ids[6]+'">選手</a>',6,".13",""]),tr(["転",img(6),'<a href="?toban='+ids[6]+'">選手</a>',6,".13",""]));
assert.equal(parseResultPage(capsized,date,1,ids).entries[4].place,"転");
assert.throws(()=>parseResultPage(capsized.replace("<td>1</td><td>","<td>転</td><td>"),date,1,ids));
const irregular=await (await captureResult(req(),env,{clock,fetcher:async()=>new Response(capsized)})).json();assert.equal(irregular.state,"stored_result");
const key2=irregular.key,raw2=map.get(key2),b2={list:async()=>({objects:[{key:key2,uploaded:clock()}]}),get:async()=>({size:raw2.length,uploaded:clock(),json:async()=>JSON.parse(raw2)})};
assert.equal((await readEvidence(new Request(url),{SHADOW:b2},{clock})).status,200);
console.log("Verified lower missing times and trailing capsizes PASS");
