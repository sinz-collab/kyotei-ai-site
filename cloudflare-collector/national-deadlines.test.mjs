import assert from "node:assert/strict";
import {OFFICIAL_VENUE_CODES,parseNationalDeadlines} from "./national-deadlines.mjs";
const date="2026-12-23",times=["09:00","09:26","09:52","10:18","10:47","11:18","11:47","12:18","12:50","13:23","13:58","14:39"];
const mockHtml=(code,day="20261223",values=times)=>'<table><tr><th>レース</th>'+times.map((_,i)=>'<td><a href="/owpc/pc/race/racelist?rno='+(i+1)+'&amp;jcd='+code+'&amp;hd='+day+'">'+(i+1)+'R</a></td>').join("")+'</tr><tr><th>締切予定時刻</th>'+values.map(t=>'<td>'+t+'</td>').join("")+'</tr></table>';
assert.equal(Object.keys(OFFICIAL_VENUE_CODES).length,24);
assert.equal(new Set(Object.values(OFFICIAL_VENUE_CODES)).size,24);
for(const [venue,code] of Object.entries(OFFICIAL_VENUE_CODES)){
 assert.deepEqual(parseNationalDeadlines(mockHtml(code),venue,date).map(r=>r.deadline),times);
 assert.throws(()=>parseNationalDeadlines(mockHtml(code,"20261222"),venue,date));
}
assert.throws(()=>parseNationalDeadlines(mockHtml("23","20261223",times.slice(0,11)),"karatsu",date));
assert.throws(()=>parseNationalDeadlines(mockHtml("21"),"karatsu",date));
assert.throws(()=>parseNationalDeadlines(mockHtml("23","20261223",[...times.slice(0,11),"08:00"]),"karatsu",date));
console.log("24-venue schedule parser: 53 assertions passed");
