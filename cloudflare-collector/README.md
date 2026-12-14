# Official-first collector migration (shadow only)
- Preserve production main, VPS, existing prediction engines and public JSON schema.
- Per venue and field: prefer verified official XML/JSON/HTML; fallback to national official or existing BOATERS collector where permitted. Never replace complete data with missing, stale or mismatched records.
- Track date, venue, race, lane, source, observation timestamp, fetched_at, completeness and errors. Separate exhibition course from lane. Preserve F/L ST, cancellations, shortened races and stabilizer flags.
- Toda venue code 02; official XML endpoint /xml/kaisai/{YYYYMMDD}/race_table_original_{NN}.xml. Discover date via /xml/system.xml; verify requested date. Prior historical national probe used code 03 (Edogawa), not Toda; redo national comparison with code 02.
- Toda 2026-12-14 races 1–2: 48 published exhibition/lap/turn/straight values matched official XML. Rank zero is not a valid ordinal rank; preserve raw value separately.
- Wakamatsu and Fukuoka: discovery only; no verified original-exhibition adapter yet.
- All other venues: pending discovery, no automatic promotion.
- Shadow output only, no writes to production data. Respect source terms and rate limits; bounded concurrency, backoff and no retry storms.
- Acceptance: compare by date/venue/race/lane/player ID and observation time; 100% matching comparable fields and same engine outputs on fixed input, report missing separately. Measure availability latency versus existing VPS, actual CPU and wall time. Test 4 and 8 venues with bounded concurrency, then 7 days shadow operation. Do not cancel VPS until verified cutover and rollback plan.
