// Validation-only R2 gateway for the existing Python engines.
// Authentication is an ephemeral value injected by GitHub Actions.
import { collectMultiVenue } from "./multi-venue-live.mjs";
import { saveShadow } from "./shadow-storage.mjs";
const venues = new Set([
  "ashiya", "biwako", "fukuoka", "heiwajima", "karatsu", "kiryu",
  "naruto", "omura", "shimonoseki", "toda", "tokoname", "wakamatsu",
]);
const kinds = ["direct", "exhibition", "original_exhibition"];
const dateOk = value => /^\d{4}-\d{2}-\d{2}$/.test(value || "");
const raceOk = value => Number.isInteger(value) && value >= 1 && value <= 12;
const racePart = value => String(value).padStart(2, "0");
const rawPrefix = (date, venue, race) => `shadow/live/${date}/${venue}/${racePart(race)}/`;

function authorized(request, env) {
  const supplied = request.headers.get("x-phase2-key") || new URL(request.url).searchParams.get("phase2_key") || "";
  return supplied.length >= 32 && supplied === env.PHASE2_KEY;
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}

async function load(bucket, key) {
  const object = await bucket.get(key);
  if (!object) return null;
  return { etag: object.etag, uploaded: object.uploaded?.toISOString?.() || null, value: await object.json() };
}

export async function discoverJobs(bucket, date) {
  const listing = await bucket.list({ prefix: `shadow/live/${date}/`, limit: 1000 });
  const grouped = new Map();
  for (const object of listing.objects) {
    const match = object.key.match(/^shadow\/live\/(\d{4}-\d{2}-\d{2})\/([^/]+)\/(\d{2})\/([^/]+)\.json$/);
    if (!match || match[1] !== date || !venues.has(match[2])) continue;
    const race = Number(match[3]);
    const kind = match[4];
    if (!raceOk(race) || !kinds.includes(kind)) continue;
    const id = `${match[2]}:${race}`;
    const current = grouped.get(id) || { venue: match[2], date, race, kinds: [], newest_uploaded: null };
    current.kinds.push(kind);
    const uploaded = object.uploaded?.toISOString?.() || null;
    if (uploaded && (!current.newest_uploaded || uploaded > current.newest_uploaded)) current.newest_uploaded = uploaded;
    grouped.set(id, current);
  }
  return [...grouped.values()]
    .map(job => ({ ...job, kinds: [...new Set(job.kinds)].sort(), ready: kinds.every(kind => job.kinds.includes(kind)) }))
    .filter(job => job.ready)
    .sort((a, b) => a.venue.localeCompare(b.venue) || a.race - b.race);
}

export default {
  async fetch(request, env) {
    if (!authorized(request, env)) return new Response("Not found", { status: 404 });
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/jobs") {
      const date = url.searchParams.get("date");
      if (!dateOk(date)) return json({ error: "invalid_date" }, 400);
      const discovered = await discoverJobs(env.SHADOW, date);
      const jobs = [];
      for (const job of discovered) {
        const prior = await load(env.SHADOW, `phase2/predictions/${date}/${job.venue}/${racePart(job.race)}.json`);
        const priorInput = prior?.value?.timing?.r2_ready_at || null;
        if (!priorInput || !job.newest_uploaded || priorInput < job.newest_uploaded) jobs.push(job);
      }
      return json({ date, jobs, discovered_jobs: discovered.length, observed_at: new Date().toISOString() });
    }
    if ((request.method === "GET" || request.method === "POST") && url.pathname === "/collect") {
      const job = request.method === "POST" ? await request.json() : {
        venue: url.searchParams.get("venue"), date: url.searchParams.get("date"),
        race_no: Number(url.searchParams.get("race")), deadline: url.searchParams.get("deadline"),
      };
      if (!dateOk(job.date) || !venues.has(job.venue) || !raceOk(job.race_no) || !/^\d{1,2}:\d{2}$/.test(job.deadline || "")) return json({ error: "invalid_job" }, 400);
      try {
        const collected = await collectMultiVenue(job);
        if (collected.status !== "complete") return json({ state: collected.status, details: collected.details || null }, 409);
        const writes = {};
        for (const kind of kinds) {
          const key = rawPrefix(job.date, job.venue, job.race_no) + `${kind}.json`;
          const prior = await load(env.SHADOW, key);
          writes[kind] = prior && JSON.stringify(prior.value.data) === JSON.stringify(collected[kind].data)
            ? { accepted: false, reason: "unchanged", key }
            : await saveShadow(env.SHADOW, collected[kind], kind);
        }
        return json({ state: kinds.every(kind => writes[kind].accepted || ["older_or_duplicate", "unchanged"].includes(writes[kind].reason)) ? "complete" : "storage_rejected", writes, fetched_at: collected.fetched_at });
      } catch (error) {
        return json({ state: "source_error", error: String(error) }, 502);
      }
    }
    if (request.method === "GET" && url.pathname === "/input") {
      const date = url.searchParams.get("date");
      const venue = url.searchParams.get("venue");
      const race = Number(url.searchParams.get("race"));
      if (!dateOk(date) || !venues.has(venue) || !raceOk(race)) return json({ error: "invalid_identity" }, 400);
      const values = await Promise.all(kinds.map(kind => load(env.SHADOW, rawPrefix(date, venue, race) + `${kind}.json`)));
      if (values.some(value => !value)) return json({ error: "input_incomplete" }, 409);
      return json({ venue, date, race, fetched_at: new Date().toISOString(), documents: Object.fromEntries(kinds.map((kind, i) => [kind, values[i]])) });
    }
    if (request.method === "PUT" && url.pathname === "/prediction") {
      const body = await request.json();
      if (!dateOk(body.date) || !venues.has(body.venue) || !raceOk(body.race) || !body.prediction || typeof body.prediction !== "object") {
        return json({ error: "invalid_prediction" }, 400);
      }
      const key = `phase2/predictions/${body.date}/${body.venue}/${racePart(body.race)}.json`;
      const payload = { ...body, phase2: true, stored_at: new Date().toISOString() };
      await env.SHADOW.put(key, JSON.stringify(payload), { httpMetadata: { contentType: "application/json" } });
      return json({ accepted: true, key, stored_at: payload.stored_at });
    }
    if (request.method === "GET" && url.pathname === "/prediction") {
      const date = url.searchParams.get("date");
      const venue = url.searchParams.get("venue");
      const race = Number(url.searchParams.get("race"));
      if (!dateOk(date) || !venues.has(venue) || !raceOk(race)) return json({ error: "invalid_identity" }, 400);
      const key = `phase2/predictions/${date}/${venue}/${racePart(race)}.json`;
      const value = await load(env.SHADOW, key);
      return value ? json(value) : json({ error: "not_found" }, 404);
    }
    return new Response("Not found", { status: 404 });
  },
};
