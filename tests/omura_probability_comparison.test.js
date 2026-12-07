const fs = require("fs");
const assert = require("assert");
const vm = require("vm");

const app = fs.readFileSync("app.js", "utf8");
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
globalThis.renderOmuraRace = (payload, raceNo) => {
  currentVenueSlug = payload.venueId;
  currentPayload = payload;
  currentRaceNo = raceNo;
  currentPredictionAvailable = true;
  return renderPrediction();
};`, context);

const probabilityMap = (values) => Object.fromEntries(values.map((value, index) => [String(index + 1), value]));
const pre = {
  status: "complete",
  win: probabilityMap([40, 20, 15, 10, 8, 7]),
  second: probabilityMap([20, 25, 18, 15, 12, 10]),
  third: probabilityMap([12, 18, 20, 20, 16, 14]),
  sab: "A", ai: [], aiUpset: [],
};
const final = {
  ...structuredClone(pre),
  phase: "final", finalPredictionStatus: "complete",
  predictionStage: { label: "本予想", badge: "本予想", color: "green" },
  probabilityFlow: { baseApplied: true, realtimeApplied: true, normalized: true },
  win: probabilityMap([42, 19, 14, 10, 8, 7]),
  second: probabilityMap([19, 26, 18, 15, 12, 10]),
  third: probabilityMap([11, 18, 21, 20, 16, 14]),
};
const payload = {
  venueId: "omura", venue: "大村", date: "2026-12-07",
  races: Array.from({ length: 12 }, (_, index) => ({
    race: index + 1,
    predictionPre: structuredClone(pre),
    predictionFinal: structuredClone(final),
    prediction: structuredClone(final),
    odds: {},
  })),
};

for (let raceNo = 1; raceNo <= 12; raceNo += 1) {
  const html = context.renderOmuraRace(payload, raceNo);
  assert.match(html, /修正前 40\.0%/);
  assert.match(html, /42\.0%<span class="prob-delta up">\+2\.0<\/span>/);
  assert.match(html, /修正前 25\.0%/);
  assert.match(html, /26\.0%<span class="prob-delta up">\+1\.0<\/span>/);
  assert.match(html, /修正前 20\.0%/);
  assert.match(html, /21\.0%<span class="prob-delta up">\+1\.0<\/span>/);
  assert.match(html, /<span class="done">3 再精査後の調整数字<\/span>/);
  assert.match(html, /上段は展示・スリット・直前情報を反映して再精査した修正後/);
}

if (process.env.OMURA_PAYLOAD) {
  const actual = JSON.parse(fs.readFileSync(process.env.OMURA_PAYLOAD, "utf8"));
  assert.equal(actual.races.length, 12);
  for (const race of actual.races) {
    const html = context.renderOmuraRace(actual, Number(race.race));
    assert.match(html, /全艇確率/);
    if (race.predictionPre && race.predictionFinal) {
      assert.match(html, /<span class="done">3 再精査後の調整数字<\/span>/);
      assert.match(html, /修正前 [\d.]+%/);
      assert.match(html, /prob-delta (?:up|down|flat)/);
    } else {
      assert.match(html, /<span class="wait">3 再精査後の調整数字<\/span>/);
    }
  }
}

console.log("Omura probability comparison passed for all 12 races");
