#!/usr/bin/env bash
# One-shot Linux validation only. No deployment, VPS operations, or uploads.
set -euo pipefail
ZIP=$(realpath "${1:?usage: phase3_full_linux.sh official.zip [new-work-directory]}")
WORK=$(realpath -m "${2:-./phase3-linux-validation}")
HERE=$(cd "$(dirname "$0")" && pwd)
PIN=9e1629ff437d120aec7a691cad25fad3aa748948
SHA=8716ff24d6f2856dd315e57ec740132ac3c128f8047e983a10ecec95ed74f291
[[ $(sha256sum "$ZIP" | cut -d' ' -f1) == "$SHA" ]]
[[ $(uname -s) == Linux ]] || { echo "Linux required (WSL/Docker acceptable)"; exit 2; }
PYTHON=${PHASE3_PYTHON:-python3.12}
"$PYTHON" -c 'import sys; assert sys.version_info[:2]==(3,12), "Python 3.12 required"'
mkdir -p "$WORK"
# Reuse the same work directory on retries but never mutate a production checkout.
ENGINE="$WORK/pinned-engine"
if [[ ! -d "$ENGINE/.git" ]]; then
    git clone --filter=blob:none --no-checkout https://github.com/sinz-collab/kyotei-ai-data.git "$ENGINE"
    git -C "$ENGINE" sparse-checkout init --cone
    git -C "$ENGINE" sparse-checkout set automation engines scripts data/venues/biwako/db
    git -C "$ENGINE" checkout --detach "$PIN"
fi
[[ $(git -C "$ENGINE" rev-parse HEAD) == "$PIN" ]]
[[ -z $(git -C "$ENGINE" status --porcelain) ]]
if [[ ! -x "$WORK/venv/bin/python" ]]; then
    "$PYTHON" -m venv "$WORK/venv"
fi
P="$WORK/venv/bin/python"
"$P" -m pip install -r "$ENGINE/automation/requirements.txt" lightgbm psutil
"$P" -m pip freeze > "$WORK/python-dependencies.txt"
"$P" - "$ZIP" "$WORK" <<'PY'
import sys, zipfile
from pathlib import Path
src, work=Path(sys.argv[1]),Path(sys.argv[2])
root=work/"bundle"
root.mkdir(exist_ok=True)
with zipfile.ZipFile(src) as z:
    for item in z.infolist():
        if not (root/item.filename).resolve().is_relative_to(root.resolve()):
            raise ValueError("invalid archive path")
    z.extractall(root)
PY
BUNDLE="$WORK/bundle/cloudflare_migration_additional_20261216_final"
set +e
"$P" "$HERE/phase3_replay.py" --archive "$ZIP" --bundle "$BUNDLE" --engine-root "$ENGINE" --output "$WORK/phase3-replay-report.json" --timeout 180 2>&1 | tee "$WORK/replay.log"
RC=${PIPESTATUS[0]}
set -e
printf 'Replay exit code: %s\nReport: %s\n' "$RC" "$WORK/phase3-replay-report.json"
exit "$RC"
