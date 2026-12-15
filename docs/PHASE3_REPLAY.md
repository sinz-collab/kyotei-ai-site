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
