const fs = require("fs");
const assert = require("assert");
const vm = require("vm");

const app = fs.readFileSync("app.js", "utf8");
const css = fs.readFileSync("styles.css", "utf8");

assert.match(app, /currentPayload\?\.venueId === "omura"[\s\S]*p\.omuraAttack\?\.scope === "omura_only_independent"/);
assert.match(app, />頭飛び確率 /);
assert.match(app, />完全飛び確率</);
assert.match(app, />主攻め艇</);
assert.match(app, />連動攻め艇</);
assert.match(app, />AI予測スリット・攻防マップ</);
assert.match(app, /直前補正係数は未検証/);
assert.match(css, /\.ai-attack-map-card/);
assert.match(css, /\.attack-map-row\.primary/);
assert.match(css, /@media\(max-width:520px\)/);

// The new display is guarded by Omura and does not join any dedicated ticket set.
assert.doesNotMatch(app, /isDedicatedFlyVenue[^;]*omura/);

const element = () => ({
  addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} },
  dataset: {}, insertAdjacentHTML() {}, style: {},
});
const context = {
  console, URLSearchParams, setInterval: () => 1, clearInterval() {}, setTimeout,
  fetch: async () => ({ ok: true, json: async () => ({ date: "2026-12-07", venues: [] }) }),
  history: { replaceState() {} }, location: { pathname: "/", search: "", hash: "" },
  document: { hidden: false, getElementById: () => element(), querySelectorAll: () => [] },
  window: { matchMedia: () => ({ matches: true }), getComputedStyle: () => ({ overflowX: "visible" }) },
};
context.window.window = context.window;
vm.createContext(context);
vm.runInContext(fs.readFileSync("scores.js", "utf8"), context);
vm.runInContext(`${app}
globalThis.showOmuraAttack = (payload) => {
  currentVenueSlug = payload.venueId;
  currentPayload = payload;
  currentRaceNo = 1;
  currentPredictionAvailable = true;
  return renderPrediction();
};`, context);

const probability = Object.fromEntries([1, 2, 3, 4, 5, 6].map((lane) => [lane, lane === 1 ? 40 : 12]));
const attack = {
  status: "complete", scope: "omura_only_independent", stage: "final",
  headFlyProbability: 34.2, completeFlyProbability: 9.8,
  primaryAttacker: 3, linkedAttacker: 4, lane1Defense: 61.1, lane1Survival: 57.3,
  entryOrder: [1, 2, 3, 4, 5, 6], pairComparisonCount: 15,
  boats: [2, 3, 4, 5, 6].map((lane) => ({
    lane, entryCourse: lane, attack: 55 + lane, wall: 48 + lane,
    breakthrough: 52 + lane, linkage: 50 + lane,
    attackType: lane === 3 ? "ability_breakthrough" : "linked_attack",
  })),
};
const prediction = {
  status: "complete", sab: "A", win: probability, second: probability, third: probability,
  ai: [], aiUpset: [], omuraAttack: attack,
  predictionStage: { label: "本予想", badge: "本予想", statusText: "直前反映" },
};
const omuraHtml = context.showOmuraAttack({
  venueId: "omura", venue: "大村", date: "2026-12-07",
  races: [{ race: 1, prediction, odds: {} }],
});
assert.match(omuraHtml, /頭飛び確率[\s\S]*34\.2%/);
assert.match(omuraHtml, /完全飛び確率[\s\S]*9\.8%/);
assert.match(omuraHtml, /主攻め艇[\s\S]*3号艇/);
assert.match(omuraHtml, /連動攻め艇[\s\S]*4号艇/);
assert.match(omuraHtml, /艇間比較（15通り）/);
assert.match(omuraHtml, /attack-map-row primary/);
assert.match(omuraHtml, /attack-map-row linked/);
assert.match(omuraHtml, /予測ST[\s\S]*未取得/);

const todaHtml = context.showOmuraAttack({
  venueId: "toda", venue: "戸田", date: "2026-12-07",
  races: [{ race: 1, prediction, odds: {} }],
});
assert.match(todaHtml, /戸田 独立評価：必要データ未取得/);
assert.doesNotMatch(todaHtml, /34\.2%/); // Omura evaluation must never leak to Toda.
console.log("Omura independent attack display contract passed");

