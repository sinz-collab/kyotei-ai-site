const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync(require("path").join(__dirname, "..", "app.js"), "utf8");
assert.match(source, /currentPayload\?\.venueId === "omura"[\s\S]*omura_attack_probability_fusion_v1_20261207/);
assert.match(source, /isDedicatedFlyVenue[\s\S]*isOmuraFly/);

const start = source.indexOf("function dedicatedFlyTicketSets");
const end = source.indexOf("function uniqueTicketsByCombo", start);
const context = {};
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);
const normal = Array.from({ length: 10 }, (_, index) => ({ combo: `1-2-${index}` }));
const fly = Array.from({ length: 10 }, (_, index) => ({ combo: `2-1-${index}` }));
const sets = context.dedicatedFlyTicketSets({ ai: normal, aiUpset: [], flyPrediction: { tickets: fly } });
assert.equal(sets.normal.length, 10);
assert.equal(sets.fly.length, 10);
assert.deepEqual(JSON.parse(JSON.stringify(sets.fly)), fly);

console.log("omura probability fusion display tests passed");
