# Phase 3 offline replay — 2026-12-16

Validation only; do not deploy or switch production. Data/engine pin:
`9e1629ff437d120aec7a691cad25fad3aa748948`. Official ZIP SHA-256:
`8716ff24d6f2856dd315e57ec740132ac3c128f8047e983a10ecec95ed74f291`.

Run in disposable Linux checkout with the existing engine dependencies (including
LightGBM, CatBoost and psutil). Do not upload VPS raw fixtures to a public repo.

```sh
python -m unittest discover -s scripts -p test_phase3_replay.py
python scripts/phase3_replay.py --archive /path/to/cloudflare_migration_additional_20261216.zip \
  --bundle /path/to/cloudflare_migration_additional_20261216_final \
  --engine-root /path/to/clean/pinned/kyotei-ai-data \
  --output /path/to/phase3-replay-report.json
```

The harness verifies all 134 hashes, 36 historical Git blobs and all 6 tracked
dependencies for acceptance. It runs the adopted commands unmodified, compares
all target-race prediction fields and the top-level preds entry, and separates
timestamp, probability, ticket, SAB and other diagnostic differences. Nonzero
exit, unchanged predictions, absent required raw data, or partial checkout do
not qualify. The Python network guard blocks historical fetches; OS-level
network isolation is also recommended. The raw input cutoff is strictly before
both the deadline and the expected commit time. Result files never enter the
runtime. The expected output is not written to the engine input directories.

## Diagnostic findings

- Bundle size and SHA-256 confirmed, all 134 member hashes match. Six dependency
  Git blob IDs independently match the fixed commit.
- All 12 venues attempted on Linux with a partially materialized fixed-commit
  checkout; full clone was unavailable in the current environment.
- Karatsu, Biwako and Fukuoka: target prediction and daily JSON exact on
  diagnostic replay. The other venues are **not accepted**.
- Biwako/Fukuoka CLI calculates `live_root.parent / f"{race:02d}"`.
  Phase 2's flat `live` path silently skips updates. The replay harness uses
  an explicitly numbered directory. Apply this to the R2 production candidate
  when its independent morning-input adapter is implemented and tested.
- Tokoname: result-complete raw file was incorrectly supplied in the earlier
  replay; filtering removes the finished-race skip. The current partial
  checkout still lacks model assets, so no validated output.
- Omura: the canonical inputs pass the existing live document checks and reach
  master loading; missing player master prevents further validation.
- Naruto: probability and ticket paths have no differences in the exploratory
  comparison; expected output includes result-evaluation fields and history
  differences. Do not reproduce those using post-deadline information.
- Toda: original exhibition timestamp is exactly at the scheduled deadline,
  and odds are later. Strict cutoff excludes both. New prediction is not exact.
  Obtain earlier original raw if one exists; never synthesize it.
- Shimonoseki: partial master checkout yields a nonmatching prediction,
  not a meaningful full-engine comparison.
- Ashiya: missing binary model assets; prior Windows LightGBM crash not yet
  tested on a fully provisioned Linux setup.
- Heiwajima: missing SQLite. Kiryu: missing CatBoost. Wakamatsu: missing engine
  dependencies and needs validated historical tide input, not fresh online
  tide retrieval. Prior 90s timeout cannot yet be attributed conclusively.
- Result/status documents were captured after deadline across all twelve;
  some odds were after cutoff. The old harness passed all documents through.
- Prior batch subprocess code used undrained stdout/stderr pipes; this harness
  spools output to files and enforces a bounded process-group timeout.

Existing Phase 2 workflow, engine code, R2 and production deployment deliberately
unchanged, since editing its batch script auto-runs a Cloudflare gateway workflow
using mutable main data. Next step: full Linux replay, then independently pinned
R2 morning/pre/LIVE staging and validation batch integration.

## Phase 3 second checkpoint

Partial Linux replay now matches target prediction and daily JSON exactly for
Biwako, Fukuoka, Karatsu, Omura and Shimonoseki (5/12). Omura required the
existing `apply_omura_odds.py` after its final prediction engine. Omura and
Shimonoseki missing masters were fetched and verified by Git blob ID.
No forecast engine was changed. The larger binary dependency fetches still
failed, so these are diagnostic results, not formal full-checkout acceptance.

New validation-only components:
- `scripts/phase3_snapshot.py`: gzip, content-addressed immutable input objects,
  independent morning/pre/raw metadata, cutoff and racer identity gates.
- `scripts/phase3_snapshot_batch.py`: isolated execution against staged inputs;
  historical fixtures can only produce local diagnostics. Candidate publication is disabled.
- `scripts/phase3_r2_transport.py` and `cloudflare-collector/phase3-r2-input-api.mjs`:
  authenticated immutable input upload/download, pagination, content hashes,
  and rejection of historical fixture uploads. Tested with mock storage; not deployed.
- 14 Python unit tests and 11 Node assertions pass. All five matching venues
  also reproduce from compressed staged inputs.
- Seven-day storage estimate from actual fixture gzip sizes: 0.56 GiB for
  one morning snapshot and twelve pre snapshots per venue per day. Thirty days
  about 2.41 GiB, excluding raw, predictions, other bucket objects and revisions.

Current collector needs a source-side weather-observation timestamp/race,
explicit stabilizer/shortened-laps evidence and complete status contract.
It previously defaulted missing wind to 0; the new independent input gate
rejects incomplete evidence. Wakamatsu needs a validated tide provider; its
snapshot runner rejects this venue rather than treating an unavailable v3
tide model as a complete prediction. No live gateway or workflow deployed.

## Third checkpoint: targeted remaining-venue work

- Naruto: strict replay has an exact target forecast payload when only
  generated timestamps, archived prediction history and result-evaluation
  fields are classified separately. The complete JSON is NOT exact (3 timestamp,
  3 history, 14 result-evaluation differences). No result input used.
- Toda: still nonmatching. Original exhibition captured at its official cutoff;
  odds captured afterward. Obtain genuine earlier raw if available.
- Wakamatsu: the new adapter calls the pinned existing run_pipeline and supplies
  verified tide through the existing publish_v3 provider argument in an isolated
  process. Missing/late/stale tide rejects staging, and an unavailable target
  v3 is an error. Existing ZIP lacks a validated tide payload with fetchedAt.
  Unit tested with fake publisher; not yet run against complete model/DB.
- The new one-shot Linux wrapper performs a pinned sparse partial clone,
  installs the existing dependency list plus LightGBM/psutil (same as Phase 2),
  checks the original archive and invokes strict full replay. No upload, no VPS
  interaction, no deployment. Run from a Linux/WSL machine that can fetch
  large GitHub blobs:
  `bash scripts/phase3_full_linux.sh /path/to/cloudflare_migration_additional_20261216.zip /path/to/new-work-dir`
  Only phase3-replay-report.json and replay.log are needed for review; preserve
  the full local work directory for cheap retries. An exit code of one is a
  valid validation failure report, not an instruction to alter any coefficients.
- Existing incomplete environment cannot fetch large binary models/DBs for
  Ashiya, Heiwajima, Toda, Wakamatsu and Tokoname or install CatBoost/LightGBM.
  Do not fill them with substitutes.
- 19 Python tests and 12 Node assertions pass; no runtime deployment.
