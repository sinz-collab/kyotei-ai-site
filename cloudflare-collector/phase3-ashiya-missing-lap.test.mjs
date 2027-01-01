import assert from "node:assert/strict";
import {ashiyaOriginalOK,parseAshiyaOriginalRows} from "./ashiya-karatsu.mjs";
const table=(lapHeader=true,lapValue="37.12")=>{
 const header=["艇","選手","チルト","展示タイム",...(lapHeader?["一周"]:[]),"まわり足","直線"];
 return {text:header.join(" "),rows:[header,...Array.from({length:6},(_,i)=>[String(i+1),"選手","0","6.72",...(lapHeader?[lapValue]:[]),"5.50","7.05"])]};
};
for(const [t,expected] of [[table(),37.12],[table(true,"-"),null],[table(false),null]]){
 const rows=parseAshiyaOriginalRows(t);
 assert.equal(rows.length,6);
 assert(ashiyaOriginalOK(rows));
 for(const row of rows){assert.equal(row.lap_time,expected);assert.equal(row.turn_time,5.50);assert.equal(row.straight_time,7.05);assert.equal(row.exhibition_time,6.72);}
}
const bad=table();bad.rows[1].splice(4,1);
assert(!ashiyaOriginalOK(parseAshiyaOriginalRows(bad)));
for(const field of ["turn_time","straight_time","exhibition_time"]){
 const rows=parseAshiyaOriginalRows(table(true,"-"));rows[2][field]=null;
 assert(!ashiyaOriginalOK(rows));
}
console.log("Ashiya original missing-lap parser checks passed");
