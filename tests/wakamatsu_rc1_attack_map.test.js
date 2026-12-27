const fs = require("node:fs");
const assert = require("node:assert/strict");
const vm = require("node:vm");

const app = fs.readFileSync("app.js", "utf8");
const css = fs.readFileSync("styles.css", "utf8");
const html = fs.readFileSync("index.html", "utf8");

assert.match(app, /lane1FlyProbabilityModel === "wakamatsu_fly_v1\.0_rc1"/);
assert.match(app, /RC1使用中/);
assert.match(app, /旧モデル使用中/);
assert.match(css, /\.attack-map-model span\{[^}]*min-width:0[^}]*overflow-wrap:anywhere[^}]*word-break:break-word/);
assert.match(css, /@media\(max-width:520px\)\{[\s\S]*?\.attack-map-model\{[^}]*flex-direction:column/);
assert.match(html, /styles\.css\?v=20261227-heiwajima-attack-display/);
assert.match(app, /const SITE_BUILD = "20261227-heiwajima-attack-display";/);
assert.match(app, /rcCompleteFlyProbabilityPct/);
assert.match(app, /wakamatsuAttack\?\.scope === "wakamatsu_rc1_internal"/);
assert.match(app, /wakamatsuSlitDisplay\?\.scope === "wakamatsu_display_only"/);
assert.match(app, /朝予想（機力は朝データ評価）/);
assert.match(app, /RC1攻防評価が公開JSONにないため、隊形と評価値は表示しません/);
assert.match(app, /艇間比較（\$\{pairCount \?\? 15\}通り）/);
assert.match(css, /\.attack-map-metric\.level-very-strong/);
assert.match(css, /\.attack-map-metric\.level-very-weak/);
assert.match(css, /\.attack-map-plot::after/);
assert.doesNotMatch(app, /class="attack-map-start"/);
assert.match(app, /estimated-unknown/);
assert.match(app, /推定不能/);
assert.match(app, /motorPowerBadge/);
assert.match(css, /\.motor-power-grade\.grade-s/);
assert.match(css, /\.motor-power-grade\.grade-c/);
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

if (process.env.WAKAMATSU_ACTUAL_JSON) {
  const element = () => ({
    addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} },
    dataset: {}, insertAdjacentHTML() {}, style: {},
  });
  const browser = {
    console, URLSearchParams, setInterval: () => 1, clearInterval() {}, setTimeout,
    fetch: async () => ({ ok: true, json: async () => ({ date: "2026-12-11", venues: [] }) }),
    history: { replaceState() {} }, location: { pathname: "/", search: "", hash: "" },
    document: { hidden: false, getElementById: () => element(), querySelectorAll: () => [] },
    window: { matchMedia: () => ({ matches: true }), getComputedStyle: () => ({ overflowX: "visible" }) },
  };
  browser.window.window = browser.window;
  vm.createContext(browser);
  vm.runInContext(fs.readFileSync("scores.js", "utf8"), browser);
  vm.runInContext(`${app}
globalThis.showActualWakamatsu = (payload) => {
  currentVenueSlug = "wakamatsu";
  currentPayload = payload;
  currentRaceNo = 1;
  currentPredictionAvailable = true;
  return renderPrediction();
};`, browser);
  const payload = JSON.parse(fs.readFileSync(process.env.WAKAMATSU_ACTUAL_JSON, "utf8"));
  const html = browser.showActualWakamatsu(payload);
  assert.match(html, /RC1使用中/);
  assert.match(html, /頭飛び確率[\s\S]*32\.3%/);
  assert.match(html, /完全飛び確率[\s\S]*17\.6%/);
  assert.match(html, /主攻め艇[\s\S]*3号艇/);
  assert.match(html, /連動攻め艇[\s\S]*4号艇/);
  assert.match(html, /防御[\s\S]*67\.7/);
  assert.match(html, /残存[\s\S]*82\.4/);
  assert.match(html, /攻撃 <b>62\.2<\/b>/);
  assert.match(html, /壁 <b>71\.3<\/b>/);
  assert.match(html, /艇間比較（15通り）/);
  assert.equal((html.match(/class="attack-map-boat(?: estimated-unknown)?"/g) || []).length, 6);
  assert.match(html, /機力/);
  const grid = html.match(/<div class="probgrid">([\s\S]*?)<\/div>\s*<div class="note">軸候補/)[1];
  assert.equal((grid.match(/class="probcard/g) || []).length, 6);
}

console.log("Wakamatsu RC1 model status and attack-map unavailable states passed");






