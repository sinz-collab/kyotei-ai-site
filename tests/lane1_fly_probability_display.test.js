const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

assert.match(app, /firstValue\(p\.lane1FlyProbability, p\.flyPrediction\?\.probability\)/);
assert.match(app, /const lane1FlyStageLabel = \["wakamatsu", "naruto", "kiryu"\]\.includes\(currentPayload\?\.venueId\)/);
assert.match(app, /isFinalStage \? "LIVE" : "朝"/);
assert.match(app, /1号艇飛び確率\$\{lane1FlyStageLabel/);
assert.doesNotMatch(app, /ashiyaFlyProbabilityCard|ashiya-comparison/);
assert.match(app, /const flyProbabilityCard = `<div class="probcard lane1-fly \$\{lane1FlyClass\}"/);
assert.match(app, /raceData\?\.prediction\?\.lane1FlyProbability/);
assert.match(app, /if \(v === undefined \|\| v === null \|\| v === ""\) return "—"/);
assert.doesNotMatch(app, /<span>荒れ指数<\/span>/);
assert.doesNotMatch(app, /flyProbabilityCard = currentVenueSlug/);

assert.match(app, /const lane1FlyProbabilityValue = lane1FlyProbabilityText\(lane1FlyProbability\);/);

const start = app.indexOf("const lane1FlyProbabilityText");
const end = app.indexOf("const WIND_DIRECTIONS", start);
assert.ok(start >= 0 && end > start);
const context = {};
vm.createContext(context);
vm.runInContext(app.slice(start, end) + "\n globalThis.format = lane1FlyProbabilityText;", context);
for (const [input, expected] of [
  [67.758683, "67.8%"], ["67.758683%", "67.8%"], ["67.758683", "67.8%"],
  [52, "52.0%"], [0, "0.0%"], [100, "100.0%"],
  [undefined, "—"], [null, "—"], ["", "—"], [" ", "—"],
  ["未取得", "—"], [NaN, "—"], [Infinity, "—"], [false, "—"],
]) assert.equal(context.format(input), expected);

console.log("Common lane 1 fly probability display passed");
