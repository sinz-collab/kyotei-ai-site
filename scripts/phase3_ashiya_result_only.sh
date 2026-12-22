#!/usr/bin/env bash
export ASHIYA_FIRST=1 ASHIYA_LAST=12 ASHIYA_RESULT_ONLY=1 ASHIYA_RECOVERY_LATEST_ONLY=0
set -euo pipefail
api=https://api.cloudflare.com/client/v4
auth="Authorization: Bearer $CF_TOKEN"
if [[ -z "$CF_ACCOUNT" ]]; then CF_ACCOUNT=$(curl -fsS --max-time 20 -H "$auth" "$api/accounts?per_page=50" | jq -er 'select(.success and (.result|length)==1)|.result[0].id'); fi
[[ "$CF_ACCOUNT" =~ ^[a-f0-9]{32}$ ]]
echo "::add-mask::$CF_ACCOUNT"
worker="kyotei-ashiya-result-source-$GITHUB_RUN_ID"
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
