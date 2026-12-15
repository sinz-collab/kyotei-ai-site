import assert from "node:assert/strict";
import { discoverJobs } from "./phase2-batch-api.mjs";

const objects = [
  "karatsu/01/direct", "karatsu/01/exhibition", "karatsu/01/original_exhibition",
  "fukuoka/02/direct", "fukuoka/02/exhibition",
  "unsupported/01/direct", "unsupported/01/exhibition", "unsupported/01/original_exhibition",
].map((suffix, index) => ({ key: `shadow/live/2026-12-15/${suffix}.json`, uploaded: new Date(1000 + index) }));
const bucket = { async list() { return { objects, truncated: false }; } };
const jobs = await discoverJobs(bucket, "2026-12-15");
assert.deepEqual(jobs.map(job => [job.venue, job.race]), [["karatsu", 1]]);
assert.equal(jobs[0].ready, true);
assert.deepEqual(jobs[0].kinds, ["direct", "exhibition", "original_exhibition"]);
console.log("phase2 batch API: 3 assertions passed");
