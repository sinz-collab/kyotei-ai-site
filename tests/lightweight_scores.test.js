const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../scores.js'), 'utf8');

function setup() {
  const target = { innerHTML: '' };
  const ctx = vm.createContext({ Intl, Date, AbortController, setTimeout, clearTimeout,
    $: () => target, esc: String, refreshSiteBuildIfStale: async () => false });
  vm.runInContext(source, ctx);
  const today = ctx.scoresToday();
  const venue = { slug: 'karatsu', name: '唐津' };
  const prediction = { phase: 'final', ai: ['1-2-3'], flyTickets: ['2-1-3'], lane1FlyProbability: 40 };
  const rows = Array.from({ length: 12 }, (_, i) => ctx.scoresRow(i+1, { predictionFinal: prediction }, null,
    i === 0 ? { status: 'complete', order: '2-1-3', payout3t: 1230 } :
    i === 1 ? { status: 'cancelled' } : { status: 'pending' }, venue.slug));
  const snapshot = { version: 1, date: today, updatedAt: new Date().toISOString(), venues: [{ venue, rows, failed: false }] };
  return { ctx, target, today, venue, rows, snapshot };
}
(async () => {
  {
    const { ctx, target, snapshot, today } = setup();
    let requests = 0;
    ctx.fetch = async () => { requests++; return { ok: true, json: async () => snapshot }; };
    ctx.fetchJson = async () => { throw Error('fresh snapshot must bypass detailed data'); };
    await ctx.renderScores();
    assert.equal(requests, 1);
    assert.equal(ctx.validScoresSnapshot(snapshot, today), true);
    assert.match(target.innerHTML, /1\/1的中/);
    assert.match(target.innerHTML, /飛び的中 <span>1/);
    assert.match(target.innerHTML, /中止/);
    assert.match(target.innerHTML, /成績更新/);
    assert.equal(ctx.validScoresSnapshot({ ...snapshot, date: '2000-01-01' }, today), false);
    assert.equal(ctx.validScoresSnapshot({ ...snapshot, venues: [{ ...snapshot.venues[0], rows: [] }] }, today), false);
  }
  {
    const { ctx, target, snapshot, today, venue, rows } = setup();
    snapshot.updatedAt = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    ctx.fetch = async () => ({ ok: true, json: async () => snapshot });
    let fallback = 0;
    ctx.fetchJson = async () => ({ date: today, venues: [{ ...venue, open: true, date: today }] });
    ctx.loadScoresVenue = async () => { fallback++; assert.match(target.innerHTML, /最新結果を確認中/); return { venue, rows, failed: false }; };
    await ctx.renderScores();
    assert.equal(fallback, 1);
    assert.match(target.innerHTML, /1\/1的中/);
    assert.doesNotMatch(target.innerHTML, /最新結果を確認中/);
  }
  {
    const { ctx, target, today, venue, rows } = setup();
    ctx.fetch = async () => ({ ok: false });
    ctx.fetchJson = async () => ({ date: today, venues: [{ ...venue, open: true, date: today }] });
    ctx.loadScoresVenue = async () => ({ venue, rows, failed: false });
    await ctx.renderScores();
    assert.match(target.innerHTML, /1\/1的中/);
  }
  console.log('Lightweight scores: fast path, invalid data, cancellation, stale and missing snapshot fallback passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
