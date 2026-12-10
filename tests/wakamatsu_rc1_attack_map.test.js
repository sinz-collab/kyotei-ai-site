const fs = require("node:fs");
const assert = require("node:assert/strict");
const vm = require("node:vm");

const app = fs.readFileSync("app.js", "utf8");
const css = fs.readFileSync("styles.css", "utf8");

assert.match(app, /lane1FlyProbabilityModel === "wakamatsu_fly_v1\.0_rc1"/);
assert.match(app, /RC1使用中/);
assert.match(app, /旧モデル使用中/);
assert.match(app, /rcCompleteFlyProbabilityPct/);
assert.match(app, /公開JSONに未収録/);
assert.match(app, /艇間比較（\$\{pairCount \?\? 15\}通り）/);
assert.match(css, /\.attack-map-metric\.level-very-strong/);
assert.match(css, /\.attack-map-metric\.level-very-weak/);
assert.doesNotMatch(css, /\.ai-attack-map-card[^}]*overflow-x:auto/);

const levelStart = app.indexOf("function attackMapNumber");
const levelEnd = app.indexOf("function renderAiAttackMap", levelStart);
const context = {};
vm.createContext(context);
vm.runInContext(`${app.slice(levelStart, levelEnd)}; globalThis.level = attackMapLevel; globalThis.metric = attackMapMetric;`, context);
assert.equal(context.level(undefined), "unknown");
assert.equal(context.level(81), "very-strong");
assert.equal(context.level(61), "strong");
assert.equal(context.level(41), "medium");
assert.equal(context.level(21), "weak");
assert.equal(context.level(19), "very-weak");
assert.match(context.metric("攻撃", undefined), /level-unknown[\s\S]*未取得/);

console.log("Wakamatsu RC1 model status and attack-map unavailable states passed");
