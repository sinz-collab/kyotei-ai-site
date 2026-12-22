#!/usr/bin/env bash
set -euo pipefail
capture() (
set -euo pipefail
set +x
api=https://api.cloudflare.com/client/v4
auth="Authorization: Bearer $CF_TOKEN"
if [[ -z "$CF_ACCOUNT" ]]; then CF_ACCOUNT=$(curl -fsS --max-time 20 -H "$auth" "$api/accounts?per_page=50" | jq -er 'select(.success and (.result|length)==1)|.result[0].id'); fi
[[ "$CF_ACCOUNT" =~ ^[a-f0-9]{32}$ ]]
echo "::add-mask::$CF_ACCOUNT"
worker="kyotei-ashiya-diagnostic-$GITHUB_RUN_ID-capture"
root="$api/accounts/$CF_ACCOUNT/workers/scripts/$worker"
cleanup(){ curl -fsS --max-time 20 -X DELETE -H "$auth" "$root" >/dev/null || true; }
trap cleanup EXIT
nonce=$(openssl rand -hex 32); echo "::add-mask::$nonce"
jq -n --arg schedule "$(cat "$GITHUB_WORKSPACE/cloudflare-data/phase3-ashiya-deadline-overrides.json")" --arg key "$nonce" '{main_module:"phase3-ashiya-archive-check.mjs",compatibility_date:"2026-12-15",bindings:[{type:"plain_text",name:"PROBE_KEY",text:$key},{type:"plain_text",name:"VERIFIED_SCHEDULE",text:$schedule}]}' > "$RUNNER_TEMP/ashiya-meta.json"
curl -fsS --max-time 30 -X PUT -H "$auth" -F "metadata=@$RUNNER_TEMP/ashiya-meta.json;type=application/json" -F "phase3-ashiya-archive-check.mjs=@cloudflare-collector/phase3-ashiya-archive-check.mjs;type=application/javascript+module" -F "ashiya-karatsu.mjs=@cloudflare-collector/ashiya-karatsu.mjs;type=application/javascript+module" "$root" | jq -e '.success' >/dev/null
curl -fsS --max-time 20 -X POST -H "$auth" -H 'Content-Type: application/json' -d '{"enabled":true,"previews_enabled":false}' "$root/subdomain" | jq -e '.success' >/dev/null
sub=$(curl -fsS --max-time 20 -H "$auth" "$api/accounts/$CF_ACCOUNT/workers/subdomain" | jq -er '.result.subdomain')
test "$sub" = sinz1981
export CF_ACCOUNT ASHIYA_API="https://$worker.$sub.workers.dev" ASHIYA_KEY="$nonce"
sleep 5
python -u scripts/phase3_ashiya_display_session.py
)
engine() (
set -euo pipefail
api=https://api.cloudflare.com/client/v4
auth="Authorization: Bearer $CF_TOKEN"
if [[ -z "$CF_ACCOUNT" ]]; then CF_ACCOUNT=$(curl -fsS --max-time 20 -H "$auth" "$api/accounts?per_page=50" | jq -er 'select(.success and (.result|length)==1)|.result[0].id'); fi
[[ "$CF_ACCOUNT" =~ ^[a-f0-9]{32}$ ]]
echo "::add-mask::$CF_ACCOUNT"
worker="kyotei-ashiya-gate-$GITHUB_RUN_ID"
root="$api/accounts/$CF_ACCOUNT/workers/scripts/$worker"
cleanup(){ curl -fsS --max-time 20 -X DELETE -H "$auth" "$root" >/dev/null || true; }
trap cleanup EXIT
nonce=$(openssl rand -hex 32); echo "::add-mask::$nonce"
node --check cloudflare-collector/phase3-ashiya-official-gate-probe.mjs
python -m py_compile scripts/phase3_ashiya_engine_adapter.py
jq -n --arg key "$nonce" '{main_module:"phase3-ashiya-official-gate-probe.mjs",compatibility_date:"2026-12-15",bindings:[{type:"plain_text",name:"PROBE_KEY",text:$key}]}' > "$RUNNER_TEMP/ashiya-meta.json"
curl -fsS --max-time 30 -X PUT -H "$auth" -F "metadata=@$RUNNER_TEMP/ashiya-meta.json;type=application/json" -F "phase3-ashiya-official-gate-probe.mjs=@cloudflare-collector/phase3-ashiya-official-gate-probe.mjs;type=application/javascript+module" -F "national-deadlines.mjs=@cloudflare-collector/national-deadlines.mjs;type=application/javascript+module" "$root" | jq -e '.success' >/dev/null
curl -fsS --max-time 20 -X POST -H "$auth" -H 'Content-Type: application/json' -d '{"enabled":true,"previews_enabled":false}' "$root/subdomain" | jq -e '.success' >/dev/null
sub=$(curl -fsS --max-time 20 -H "$auth" "$api/accounts/$CF_ACCOUNT/workers/subdomain" | jq -er '.result.subdomain')
sleep 5
node --check cloudflare-collector/phase3-ashiya-read-only.mjs
jq -n '{main_module:"phase3-ashiya-read-only.mjs",compatibility_date:"2026-12-15",bindings:[{type:"r2_bucket",name:"SHADOW",bucket_name:"kyotei-cloudflare-shadow"}]}' > "$RUNNER_TEMP/status-meta.json"
curl -fsS --max-time 20 -X PUT -H "$auth" -F "metadata=@$RUNNER_TEMP/status-meta.json;type=application/json" -F "phase3-ashiya-read-only.mjs=@cloudflare-collector/phase3-ashiya-read-only.mjs;type=application/javascript+module" "$api/accounts/$CF_ACCOUNT/workers/scripts/kyotei-phase3-ashiya-display" | jq -e '.success' >/dev/null
export CF_ACCOUNT GATE_URL="https://$worker.$sub.workers.dev/" GATE_KEY="$nonce"
python -m py_compile scripts/phase3_ashiya_engine_session.py
python -u scripts/phase3_ashiya_engine_session.py
)
odds() (
set -euo pipefail
api=https://api.cloudflare.com/client/v4
auth="Authorization: Bearer $CF_TOKEN"
if [[ -z "$CF_ACCOUNT" ]]; then CF_ACCOUNT=$(curl -fsS --max-time 20 -H "$auth" "$api/accounts?per_page=50" | jq -er 'select(.success and (.result|length)==1)|.result[0].id'); fi
[[ "$CF_ACCOUNT" =~ ^[a-f0-9]{32}$ ]]
echo "::add-mask::$CF_ACCOUNT"
worker="kyotei-ashiya-or-source-$GITHUB_RUN_ID"
root="$api/accounts/$CF_ACCOUNT/workers/scripts/$worker"
trap 'curl -fsS --max-time 20 -X DELETE -H "$auth" "$root" >/dev/null || true' EXIT
key=$(openssl rand -hex 32); echo "::add-mask::$key"
jq -n --arg schedule "$(cat "$GITHUB_WORKSPACE/cloudflare-data/phase3-ashiya-deadline-overrides.json")" --arg key "$key" '{main_module:"phase3-ashiya-odds-result-source.mjs",compatibility_date:"2026-12-15",bindings:[{type:"plain_text",name:"PROBE_KEY",text:$key},{type:"plain_text",name:"VERIFIED_SCHEDULE",text:$schedule}]}' > meta.json
curl -fsS --max-time 30 -X PUT -H "$auth" -F "metadata=@meta.json;type=application/json" -F "phase3-ashiya-odds-result-source.mjs=@cloudflare-collector/phase3-ashiya-odds-result-source.mjs;type=application/javascript+module" "$root" | jq -e '.success'
curl -fsS --max-time 20 -X POST -H "$auth" -H 'Content-Type: application/json' -d '{"enabled":true,"previews_enabled":false}' "$root/subdomain" | jq -e '.success'
sub=$(curl -fsS --max-time 20 -H "$auth" "$api/accounts/$CF_ACCOUNT/workers/subdomain" | jq -er '.result.subdomain')
node --check cloudflare-collector/phase3-ashiya-odds-result-reader.mjs
node --check cloudflare-collector/phase3-ashiya-odds-result-source.mjs
python -m py_compile scripts/phase3_ashiya_odds_result_session.py
reader=kyotei-phase3-ashiya-odds-result-reader
readroot="$api/accounts/$CF_ACCOUNT/workers/scripts/$reader"
jq -n '{main_module:"phase3-ashiya-odds-result-reader.mjs",compatibility_date:"2026-12-15",bindings:[{type:"r2_bucket",name:"SHADOW",bucket_name:"kyotei-cloudflare-shadow"}]}' > reader-meta.json
curl -fsS --max-time 30 -X PUT -H "$auth" -F "metadata=@reader-meta.json;type=application/json" -F "phase3-ashiya-odds-result-reader.mjs=@cloudflare-collector/phase3-ashiya-odds-result-reader.mjs;type=application/javascript+module" "$readroot" | jq -e '.success'
curl -fsS --max-time 20 -X POST -H "$auth" -H 'Content-Type: application/json' -d '{"enabled":true,"previews_enabled":false}' "$readroot/subdomain" | jq -e '.success'
export CF_ACCOUNT SOURCE_URL="https://$worker.$sub.workers.dev/" SOURCE_KEY="$key"
python -u scripts/phase3_ashiya_odds_result_session.py
)
export ASHIYA_FIRST=6 ASHIYA_LAST=12 ASHIYA_ONCE=0 ASHIYA_PRE_CUTOFF_ONLY=1 ASHIYA_RECOVERY_LATEST_ONLY=1
export BASE_RUNNER_TEMP="$RUNNER_TEMP"
mkdir -p "$BASE_RUNNER_TEMP/capture" "$BASE_RUNNER_TEMP/engine" "$BASE_RUNNER_TEMP/odds"
(RUNNER_TEMP="$BASE_RUNNER_TEMP/capture"; capture) & a=$!
(RUNNER_TEMP="$BASE_RUNNER_TEMP/engine"; engine) & b=$!
(RUNNER_TEMP="$BASE_RUNNER_TEMP/odds"; odds) & c=$!
rc=0
wait "$a" || rc=1
wait "$b" || rc=1
wait "$c" || rc=1
exit "$rc"
