import assert from "node:assert/strict";
import {inspectOmura} from "./omura-official-live-probe.mjs";
const a=inspectOmura('<h1>2026年12月16日の出走表</h1><select><option selected>1R</option></select><h2>直前予想・展示情報</h2>締切時刻 14:58 更新時間:14:40<table><tr><td>枠</td><td>ST</td></tr><tr><td>1</td><td>F.12</td></tr></table>');
assert.equal(a.date_label,"2026年12月16日の出走表");
assert.equal(a.deadline_label,"締切時刻 14:58");
assert.equal(a.exhibition_rows[1][1],"F.12");
assert.equal(inspectOmura("<h1>未発表</h1>").has_exhibition_section,false);
console.log("Omura official source probe parser passed");
