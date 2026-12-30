const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'scores.js'), 'utf8');
const context = { Intl, Date };
vm.createContext(context);
vm.runInContext(source, context);
const final = { phase: 'final', tickets: { main: [{ combination: '1-2-3' }], deviation: ['2-1-3'], upset: ['3-2-1'] } };
const result = { status: 'complete', order: ['1', '2', '3'], payout3t: '1,240円', hitAi: false };
const hit = context.scoresRow(1, { predictionFinal: final }, null, result);
assert.equal(hit.hit, true);
assert.equal(hit.payout, 1240);
assert.equal(context.scoresCombo('123'), '1-2-3');
assert.equal(context.scoresCombo('1-2-3-4'), '');
const miss = context.scoresRow(2, { predictionFinal: final }, null, { ...result, order: '6-5-4', hitAi: true });
assert.equal(miss.hit, false, 'Stored hit flags must not override ticket matching');
for (const order of ['2-1-3', '3-2-1']) assert.equal(context.scoresRow(3, { predictionFinal: final }, null, { ...result, order }).hit, true);
const waiting = context.scoresRow(4, {}, null, { ...result, status: 'pending' });
assert.equal(waiting.status, '結果待ち');
for (const status of ['cancelled', 'not_established', '中止', '不成立']) {
  const cancelled = context.scoresRow(5, {}, null, { ...result, status });
  assert.equal(cancelled.status, '中止');
  assert.equal(cancelled.confirmed, false);
}
assert.equal(context.scoresRow(6, {}, { ai: ['1-2-3'], predictionStage: { label: '仮予想' } }, result).hit, false);
assert.equal(context.scoresRow(7, {}, { ai: ['1-2-3'], predictionStage: { label: '本予想' } }, result).hit, true);
assert.equal(context.scoresRow(8, { prediction_history: { final: [{ prediction: final }] } }, { ai: ['6-5-4'] }, result).hit, true);
assert.equal(context.scoresRow(9, {}, null, { ...result, order: '1-1-2' }).confirmed, false);
const total = context.scoresTotal([hit, miss, waiting, context.scoresRow(5, {}, null, { status: 'cancelled' })]);
assert.equal(total.hits, 1);
assert.equal(total.confirmed, 2);
assert.equal(total.payout, 1240);
assert.match(context.scoresSummary(total), /50.0%/);
assert.match(context.scoresSummary(context.scoresTotal([])), /0.0%/);
console.log('scores judgement, final-only tickets, cancellation, payout and totals passed');

const karatsuFinal = {
  predictionStage: { code: 'final' },
  generatedAt: '2026-12-30T11:00:00+09:00',
  normalTickets: [{ combo: '1-2-3' }, { combo: '2-1-3' }],
  lane1FlyProbability: 40.5,
  flyPrediction: { status: 'complete', modelVersion: 'karatsu_lane1_fly_v1', tickets: [
    { combo: '4-1-3' }, { combo: '2-1-3' }
  ] },
};
const karatsuResult = { status: 'complete', fetchedAt: '2026-12-30T11:10:00+09:00', payout3t: '1,370円' };
const karatsuRows = ['1-2-3', '4-1-3', '2-1-3', '6-5-4'].map((order, i) =>
  context.scoresRow(i + 1, { predictionFinal: karatsuFinal }, null, { ...karatsuResult, order }, 'karatsu'));
assert.equal(context.scoresFlyVenue('karatsu'), true);
assert.deepEqual(karatsuRows.map(row => row.hitType), ['normal', 'fly', 'both', '']);
assert.deepEqual({ ...context.scoresHitBreakdown(karatsuRows) }, { normal: 1, fly: 1, both: 1 });
assert.deepEqual({ ...context.scoresTotal(karatsuRows) }, { hits: 3, confirmed: 4, payout: 4110 });
assert.equal(karatsuRows[1].flyRate, 40.5);
assert.equal(context.scoresRow(5, { predictionFinal: { ...karatsuFinal, generatedAt: '2026-12-30T11:20:00+09:00' } }, null,
  { ...karatsuResult, order: '4-1-3' }, 'karatsu').hit, false);
assert.equal(context.scoresRow(6, { predictionFinal: { ...karatsuFinal, flyPrediction: undefined } }, null,
  { ...karatsuResult, order: '4-1-3' }, 'karatsu').hit, false);
console.log('Karatsu normal, fly, both, miss, post-result and missing fly ticket cases passed');
