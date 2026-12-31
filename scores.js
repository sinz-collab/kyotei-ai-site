// Read public predictions/results only; never run or alter a prediction engine.
let scoresRequest = 0;
const SCORES_FLY_VENUES = new Set(['toda', 'fukuoka', 'ashiya', 'tokoname', 'wakamatsu', 'biwako', 'naruto']);
SCORES_FLY_VENUES.add('heiwajima');
SCORES_FLY_VENUES.add('kiryu');
SCORES_FLY_VENUES.add('karatsu');

function scoresFlyVenue(venueSlug) {
  return SCORES_FLY_VENUES.has(venueSlug);
}

function scoresCombo(value) {
  const raw = Array.isArray(value) ? value.join('-') : String(value || '').trim();
  const parts = /^[1-6]{3}$/.test(raw) ? raw.split('') : raw.split(/[-,\s＞>→]+/);
  return parts.length === 3 && new Set(parts).size === 3 && parts.every((p) => /^[1-6]$/.test(p)) ? parts.join('-') : '';
}

function scoresToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type) => parts.find((p) => p.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function scoresTime(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : NaN;
}

function scoresItemTime(item) {
  const source = item?.prediction || item || {};
  return [item?.published_at, item?.publishedAt, item?.generated_at, item?.generatedAt,
    item?.input_cutoff_at, source?.published_at, source?.publishedAt, source?.generated_at, source?.generatedAt]
    .map(scoresTime).find(Number.isFinite);
}

function scoresResultTime(result) {
  return [result?.confirmed_at, result?.confirmedAt, result?.fetched_at, result?.fetchedAt,
    result?.updated_at, result?.updatedAt].map(scoresTime).find(Number.isFinite);
}

function scoresFinal(raceData, legacy, result, venueSlug) {
  const history = raceData?.prediction_history || legacy?.prediction_history || raceData?.prediction?.prediction_history;
  const finalHistory = [
    ...(Array.isArray(history?.final) ? history.final : []),
    ...(['ashiya', 'naruto', 'kiryu'].includes(venueSlug) && Array.isArray(history?.live) ? history.live : []),
  ];
  const resultTime = scoresResultTime(result);
  const eligibleHistory = Number.isFinite(resultTime)
    ? finalHistory.filter((item) => {
      const itemTime = scoresItemTime(item);
      return !Number.isFinite(itemTime) || itemTime <= resultTime;
    })
    : finalHistory;
  const snapshot = eligibleHistory.sort((left, right) => {
    const leftTime = scoresItemTime(left);
    const rightTime = scoresItemTime(right);
    return (Number.isFinite(leftTime) ? leftTime : 0) - (Number.isFinite(rightTime) ? rightTime : 0);
  }).at(-1);
  if (snapshot) return snapshot.prediction || snapshot;
  const candidates = [raceData?.predictionFinal, legacy, raceData?.prediction];
  return candidates.find((p) => (!Number.isFinite(resultTime) || !Number.isFinite(scoresItemTime(p)) || scoresItemTime(p) <= resultTime)
    && p && !['error', 'fetch_error', 'parse_error', 'pending'].includes(p.status)
    && (p.finalPredictionStatus === 'complete' || p.phase === 'final' || p.stage === 'final'
      || p.predictionStage === 'final' || (['naruto', 'kiryu'].includes(venueSlug) && p.predictionStage === 'live') || p.predictionStage?.code === 'final'
      || p.predictionStage?.label === '本予想' || p.predictionStage?.badge === '本予想')) || null;
}

function scoresNormalTickets(p, venueSlug) {
  if (!p) return [];
  const tickets = p.tickets;
  return [p.normalTickets, p.ai, p.balance, venueSlug === 'biwako' ? null : p.aiUpset, Array.isArray(tickets) ? tickets : null,
    tickets?.main, tickets?.deviation, tickets?.upset, tickets?.insurance]
    .flatMap((rows) => Array.isArray(rows) ? rows : []);
}

function scoresFlyTickets(p, venueSlug) {
  if (!scoresFlyVenue(venueSlug)) return [];
  if (Array.isArray(p?.flyPrediction?.tickets)) return p.flyPrediction.tickets;
  return Array.isArray(p?.flyTickets) ? p.flyTickets : [];
}

function scoresFlyRate(p) {
  const raw = p?.lane1FlyProbability ?? p?.flyPrediction?.probability ?? p?.probabilities?.lane1Fly;
  if (raw === undefined || raw === null || raw === '') return null;
  const value = Number(String(raw).replace(/[％%\s]/g, ''));
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

function scoresCancelled(result) {
  return ['cancelled', 'canceled', 'aborted', 'void', 'no_race', 'not_established'].includes(result?.status)
    || /中止|不成立/.test(String(result?.status || '') + String(result?.message || ''));
}

function scoresRow(raceNo, raceData, legacy, result, venueSlug) {
  if (scoresCancelled(result)) return { race: raceNo, status: '中止', icon: '−', confirmed: false, hit: false, order: '', payout: null };
  const order = scoresCombo(result?.order);
  const confirmed = Boolean(order) && ['ok', 'complete', 'confirmed'].includes(result?.status);
  const payoutText = String(result?.payout3t ?? '').replace(/[¥￥円,\s]/g, '');
  const payout = /^\d+$/.test(payoutText) ? Number(payoutText) : null;
  const dedicatedFlyVenue = scoresFlyVenue(venueSlug);
  const final = scoresFinal(raceData, legacy, result, venueSlug);
  const ticketHit = (tickets) => tickets.some((ticket) => scoresCombo(typeof ticket === 'string' ? ticket : ticket?.combo || ticket?.combination || ticket?.ticket || ticket?.bet) === order);
  const normalHit = confirmed && ticketHit(scoresNormalTickets(final, venueSlug));
  const flyHit = confirmed && ticketHit(scoresFlyTickets(final, venueSlug));
  const hit = normalHit || flyHit;
  const hitType = !hit ? '' : normalHit && flyHit ? 'both' : normalHit ? 'normal' : 'fly';
  return { race: raceNo, order: confirmed ? order : '', confirmed, hit, payout: confirmed ? payout : null,
    status: confirmed ? (hit ? '的中' : '不的中') : '結果待ち', icon: confirmed ? (hit ? '✅' : '❌') : '⏳',
    note: confirmed && !final ? '公開済み最終買い目なし' : '',
    flyRate: dedicatedFlyVenue ? scoresFlyRate(final) : null, hitType };
}

function scoresTotal(rows) {
  return rows.reduce((total, row) => ({ hits: total.hits + Number(row.hit), confirmed: total.confirmed + Number(row.confirmed),
    payout: total.payout + (row.hit ? row.payout || 0 : 0) }), { hits: 0, confirmed: 0, payout: 0 });
}

function scoresSummary(total) {
  return `<b>${total.hits}/${total.confirmed}的中</b><b>${total.confirmed ? (100 * total.hits / total.confirmed).toFixed(1) : '0.0'}%</b><b>払戻 ¥${total.payout.toLocaleString('ja-JP')}</b>`;
}

function scoresHitBreakdown(rows) {
  return rows.reduce((counts, row) => {
    if (row.hitType === 'normal') counts.normal += 1;
    if (row.hitType === 'fly') counts.fly += 1;
    if (row.hitType === 'both') counts.both += 1;
    return counts;
  }, { normal: 0, fly: 0, both: 0 });
}

function scoresHitBreakdownHtml(rows) {
  const counts = scoresHitBreakdown(rows);
  return `<div class="scores-hit-breakdown"><b class="normal">通常的中 <span>${counts.normal}</span></b><b class="fly">飛び的中 <span>${counts.fly}</span></b><b class="both">両方的中 <span>${counts.both}</span></b></div>`;
}

function scoresRaceMeta(row, dedicatedFlyVenue) {
  if (!dedicatedFlyVenue) return row.note ? `<small>${esc(row.note)}</small>` : '';
  const rate = row.flyRate == null ? '--' : `${row.flyRate.toFixed(1)}%`;
  return `<small class="scores-fly-rate">飛び率 ${rate}</small>${row.note ? `<small>${esc(row.note)}</small>` : ''}`;
}

function scoresHitLabel(row) {
  const labels = {
    normal: '<em class="scores-hit-label normal">通常的中</em>',
    fly: '<em class="scores-hit-label fly">飛び的中</em>',
    both: '<em class="scores-hit-label both">両方的中</em>',
  };
  return labels[row.hitType] || '';
}

async function loadScoresVenue(venue, date) {
  let payload = null;
  let failed = false;
  const payloadPaths = [...new Set([venue.dataPath, venue.latestPath].filter(Boolean))];
  for (const path of payloadPaths) {
    try {
      const candidate = await fetchJson(path);
      if (candidate.date !== date) throw new Error('wrong date');
      payload = candidate;
      break;
    } catch (_) { /* Try the venue's latest public snapshot next. */ }
  }
  if (!payload) failed = true;
  const rows = [];
  // Limit concurrent requests while reusing the existing LIVE result documents.
  for (let first = 1; first <= 12; first += 4) {
    const batch = await Promise.all(Array.from({ length: 4 }, async (_, offset) => {
      const raceNo = first + offset;
      const raceData = payload?.races?.find((r) => Number(r.race) === raceNo);
      const legacy = payload?.preds?.[String(raceNo)];
      let result = raceData?.result && Object.keys(raceData.result).length ? raceData.result : legacy?.result || {};
      if (!scoresCancelled(result) && !(scoresCombo(result.order) && ['ok', 'complete', 'confirmed'].includes(result.status))) {
        try {
          const live = await fetchLiveJson(`${date}/${venue.slug}/${String(raceNo).padStart(2, '0')}/result.json`);
          if (live && live.date === date && live.venue === venue.slug && Number(live.race_no) === raceNo) {
            if (scoresCancelled(live)) result = { ...live.data, status: live.status, message: live.message };
            else if (['ok', 'complete', 'confirmed'].includes(live.status) && live.data) result = {
              ...live.data,
              status: live.status,
              fetchedAt: live.fetched_at || live.generated_at,
            };
          }
        } catch (_) { failed = true; }
      }
      return scoresRow(raceNo, raceData, legacy, result, venue.slug);
    }));
    rows.push(...batch);
  }
  return { venue, rows, failed };
}

// Scores snapshots are generated from the same scoring rules on the publisher.
// Keep the detailed-data path as a fallback for stale, missing or invalid snapshots.
const SCORES_SNAPSHOT_URL = 'https://raw.githubusercontent.com/sinz-collab/kyotei-ai-data/scores-public/data/scores/latest.json';
const SCORES_SNAPSHOT_MAX_AGE_MS = 12 * 60 * 1000;
let scoresLastSnapshot = null;

function validScoresSnapshot(snapshot, today) {
  if (!snapshot || snapshot.version !== 1 || snapshot.date !== today ||
      !Number.isFinite(scoresTime(snapshot.updatedAt)) || !Array.isArray(snapshot.venues) ||
      snapshot.venues.length > 24 || !snapshot.venues.every(v =>
        v?.venue && typeof v.venue.name === 'string' && /^[a-z]+$/.test(v.venue.slug) &&
        v.failed === false && Array.isArray(v.rows) && v.rows.length === 12 &&
        v.rows.every((row, i) => row?.race === i + 1 &&
          typeof row.confirmed === 'boolean' && typeof row.hit === 'boolean' &&
          ['中止', '結果待ち', '的中', '不的中'].includes(row.status) &&
          ['−', '⏳', '✅', '❌'].includes(row.icon) &&
          typeof row.order === 'string' && (row.order === '' || Boolean(scoresCombo(row.order))) &&
          (row.payout === null || (Number.isFinite(row.payout) && row.payout >= 0)) &&
          (row.flyRate == null || (Number.isFinite(row.flyRate) && row.flyRate >= 0 && row.flyRate <= 100)) &&
          ['', 'normal', 'fly', 'both', undefined].includes(row.hitType)
        ))) return false;
  return new Set(snapshot.venues.map(v => v.venue.slug)).size === snapshot.venues.length;
}

async function loadScoresSnapshot(today) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(SCORES_SNAPSHOT_URL + '?t=' + Date.now(), { cache: 'no-store', signal: controller.signal });
    if (!response.ok) return null;
    const snapshot = await response.json();
    if (!validScoresSnapshot(snapshot, today)) return null;
    if (!validScoresSnapshot(scoresLastSnapshot, today) ||
        scoresTime(snapshot.updatedAt) >= scoresTime(scoresLastSnapshot.updatedAt)) scoresLastSnapshot = snapshot;
    return scoresLastSnapshot;
  } catch (_) { return null; }
  finally { clearTimeout(timer); }
}

function scoresSnapshotNotice(snapshot, suffix = '') {
  const time = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(snapshot.updatedAt));
  return '成績更新 ' + time + (suffix ? '・' + suffix : '');
}

function renderScoresResults(target, today, results, notice = '') {
  const allRows = results.flatMap((r) => r.rows);
  const total = scoresTotal(allRows);
  target.innerHTML = `<div class="card"><h2>${esc(today)} 本日の成績</h2><div class="scores-summary">${scoresSummary(total)}</div>
      ${scoresHitBreakdownHtml(allRows)}${notice ? `<p class="note">${esc(notice)}</p>` : ''}
      <p class="note">確定レースのみ集計（中止・不成立を除外）。払戻合計は的中した3連単の公式払戻（各100円）。</p></div>`
      + (results.map(({ venue, rows, failed }) => `<article class="card scores-venue"><h2>${esc(venue.name)}</h2>
        <div class="scores-summary">${scoresSummary(scoresTotal(rows))}</div>
        ${scoresHitBreakdownHtml(rows)}
        ${failed ? '<p class="note">一部データを読み込めませんでした。再読み込みで更新してください。</p>' : ''}
        <div class="scores-races">${rows.map((row) => `<div class="scores-row"><b>${row.race}R</b>
          <span class="scores-race-status">${row.icon} ${row.status}${scoresRaceMeta(row, scoresFlyVenue(venue.slug))}</span>
          <span class="scores-hit-slot">${scoresHitLabel(row)}</span>
          <b>${esc(row.order || '−')}</b><span>${row.payout !== null ? `¥${row.payout.toLocaleString('ja-JP')}` : '−'}</span></div>`).join('')}</div></article>`).join('')
        || '<div class="card note">本日の開催場はありません。</div>');
}

async function renderScores() {
  const request = ++scoresRequest;
  const target = $('scoresContent');
  const today = scoresToday();
  let displayed = false;
  if (validScoresSnapshot(scoresLastSnapshot, today)) {
    renderScoresResults(target, today, scoresLastSnapshot.venues, scoresSnapshotNotice(scoresLastSnapshot, '更新確認中'));
    displayed = true;
  } else {
    target.innerHTML = '<div class="card note">成績を読み込み中...</div>';
  }
  try {
    if (typeof refreshSiteBuildIfStale === 'function' && await refreshSiteBuildIfStale()) return;
    if (request !== scoresRequest) return;
    const snapshot = await loadScoresSnapshot(today);
    if (request !== scoresRequest) return;
    if (snapshot) {
      const age = Date.now() - scoresTime(snapshot.updatedAt);
      const fresh = age >= -60000 && age <= SCORES_SNAPSHOT_MAX_AGE_MS;
      renderScoresResults(target, today, snapshot.venues, scoresSnapshotNotice(snapshot, fresh ? '' : '最新結果を確認中'));
      displayed = true;
      if (fresh) return;
    }
    // Fallback remains correct even before the first snapshot is published.
    const latest = await fetchJson('manifest.json');
    if (request !== scoresRequest) return;
    if (latest.date !== today) {
      if (!displayed) target.innerHTML = '<div class="card"><h2>' + esc(today) + ' の成績</h2><p class="note">本日の開催データはまだ公開されていません。</p></div>';
      return;
    }
    const venues = (latest.venues || []).filter(v => v.open && v.date === today);
    const results = [];
    for (let first = 0; first < venues.length; first += 3) {
      results.push(...await Promise.all(venues.slice(first, first + 3).map(v => loadScoresVenue(v, today))));
      if (request !== scoresRequest) return;
    }
    if (displayed && results.some(v => v.failed)) {
      renderScoresResults(target, today, scoresLastSnapshot.venues, scoresSnapshotNotice(scoresLastSnapshot, '最新確認に失敗・再読み込みしてください'));
      return;
    }
    renderScoresResults(target, today, results);
  } catch (_) {
    if (request !== scoresRequest) return;
    if (displayed && validScoresSnapshot(scoresLastSnapshot, today)) {
      renderScoresResults(target, today, scoresLastSnapshot.venues, scoresSnapshotNotice(scoresLastSnapshot, '最新確認に失敗・再読み込みしてください'));
    } else target.innerHTML = '<div class="card error">成績データを読み込めませんでした。再読み込みで更新してください。</div>';
  }
}
