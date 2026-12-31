#!/usr/bin/env python3
"""Bounded shadow-only prediction runner; polls already stored evidence, never official pages."""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timedelta
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

JST = ZoneInfo("Asia/Tokyo")
READER = "https://kyotei-phase3-omura-evidence-reader.sinz1981.workers.dev"
API = "https://api.cloudflare.com/client/v4"
HASH = re.compile(r"[a-f0-9]{64}")


def timestamp(s):
    t = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if t.tzinfo is None:
        raise ValueError("timezone required")
    return t


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def get_json(url, *, method="GET", headers=None, data=None, missing_ok=False, timeout=8):
    request = Request(url, data=data, headers={"User-Agent": "kyotei-shadow-test", **(headers or {})}, method=method)
    try:
        with urlopen(request, timeout=timeout) as response:
            payload = response.read(300001)
            need(len(payload) <= 300000, "response exceeds limit")
            return json.loads(payload)
    except HTTPError as e:
        if missing_ok and e.code == 404:
            return None
        raise RuntimeError(f"HTTP {e.code}") from None


def source_identity(e, date, race, now):
    need(e["date"] == date and e["venue"] == "omura" and e["race_no"] == race, "source target mismatch")
    need(e["source"] == "official_venue_source" and e["status"] == "verified_source_evidence" and e["engine_ready"] is False, "source not verified")
    sha = e["content_sha256"]
    need(isinstance(sha, str) and HASH.fullmatch(sha) and e["evidence_key"] == f"phase3/source-captures/{date}/omura/{race:02d}/{sha}.json", "source key mismatch")
    cutoff = timestamp(date+"T"+e["deadline"]+":00+09:00")
    fetched = timestamp(e["fetched_at"])
    need(cutoff-timedelta(minutes=25) <= fetched <= now < cutoff, "source outside cutoff")
    return sha, cutoff


def preview_identity(p, date, race, sha):
    return (p is not None and p.get("date") == date and p.get("race") == race and
            p.get("venue") == "omura" and p.get("evidence_sha256") == sha and
            p.get("diagnostic_only") is True and p.get("publishable") is False and
            p.get("status") == "verified_engine_diagnostic")


def emit(state, race, **fields):
    print(json.dumps({"state": state, "race": race, **fields}, ensure_ascii=False), flush=True)


class OtherGrade(Exception):
    """A concurrent legacy session owns grades other than the repair target."""


def run_race(date, race, morning_cutoff, *, clock, sleep, source, preview, generate, interval=15, allow_revised_deadline=False):
    """Return one terminal outcome; do not block later races on a failed capture."""
    attempts = {}
    # Only the verified reader can supply a revised deadline. The grace window
    # polls stored evidence, never the official site, and cannot authorize a late forecast.
    grace = timedelta(minutes=90) if allow_revised_deadline else timedelta(0)
    stop = morning_cutoff + grace
    opened = morning_cutoff-timedelta(minutes=45 if allow_revised_deadline else 25)
    if clock() < opened:
        sleep(max(0, (opened-clock()).total_seconds()))
    while clock() < stop:
        try:
            e = source(race)
            if e is not None:
                sha, cutoff = source_identity(e, date, race, clock())
                need(abs(cutoff-morning_cutoff) <= grace, "unverified deadline change outside bounded window")
                if cutoff != morning_cutoff:
                    emit("verified_revised_deadline", race, morning=morning_cutoff.isoformat(), official=cutoff.isoformat())
                if not allow_revised_deadline:
                    stop = cutoff
                p = preview(race, sha)
                if p is not None:
                    need(preview_identity(p, date, race, sha), "existing preview mismatch")
                    emit("already_verified", race)
                    return True
                if attempts.get(sha, 0) < 3 and (cutoff-clock()).total_seconds() > 15:
                    attempts[sha] = attempts.get(sha, 0)+1
                    p = generate(race, e, cutoff)
                    need(preview_identity(p, date, race, sha), "preview readback mismatch")
                    emit("verified_preview", race, attempts=attempts[sha])
                    return True
        except OtherGrade:
            emit("legacy_session_grade", race)
            return True
        except Exception as e:
            # Reader/network errors are retryable; never reveal auth or response bodies.
            emit("retry", race, reason=str(e)[:160])
        remaining = (stop-clock()).total_seconds()
        if remaining > 0:
            sleep(min(interval, remaining))
    emit("cutoff_without_verified_preview", race)
    return False


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--first", type=int, required=True)
    p.add_argument("--last", type=int, required=True)
    p.add_argument("--engine-root", type=Path, required=True)
    p.add_argument("--only-grade", choices=["見"], help="Repair only engine pass grades rejected by the legacy runner")
    p.add_argument("--only-missing-lap", action="store_true", help="Isolated recovery for stabilizer lap-unavailable evidence")
    a = p.parse_args()
    need(1 <= a.first <= a.last <= 12, "invalid race range")
    root = Path(__file__).resolve().parents[1]
    mirror = root/"cloudflare-data"
    req = json.loads((mirror/"phase3-omura-day-live-request.json").read_text())
    now = lambda: datetime.now(JST)
    date = now().date().isoformat()
    need(req["date"] == date and req["venue"] == "omura" and req.get("engine_session") is True, "day engine not armed")
    prov = json.loads((mirror/"phase3-morning-provenance.json").read_text())
    morning_commit = prov["source_commit"]
    need(prov["date"] == date and prov["origin"] == "shared_existing_morning" and prov["venues"]["omura"]["status"] == "shared_morning_ready" and re.fullmatch(r"[a-f0-9]{40}", morning_commit), "morning provenance")
    raw = (mirror/"venues"/"omura"/(date.replace("-", "")+".json")).read_bytes()
    need(hashlib.sha256(raw).hexdigest() == prov["venues"]["omura"]["sha256"], "morning hash mismatch")
    rows = json.loads(raw)["races"]
    need([int(r["race"]) for r in rows] == list(range(1, 13)), "morning schedule identity")
    cutoffs = [timestamp(date+"T"+r["deadline"]+":00+09:00") for r in rows]
    need(all(a < b for a,b in zip(cutoffs,cutoffs[1:])), "unordered cutoffs")
    need(cutoffs[a.last-1]-now() < timedelta(hours=5,minutes=15), "session too early; start near first race")
    token = os.environ["CF_TOKEN"]
    auth = {"Authorization": "Bearer "+token}
    account = os.environ.get("CF_ACCOUNT") or ""
    if not account:
        accounts = get_json(API+"/accounts?per_page=50", headers=auth)
        need(accounts["success"] is True and len(accounts["result"]) == 1, "ambiguous Cloudflare account")
        account = accounts["result"][0]["id"]
    need(re.fullmatch(r"[a-f0-9]{32}", account), "account identity")
    print("::add-mask::"+account, flush=True)
    url = lambda kind,race: f"{READER}/{kind}/{date}/omura/{race:02d}.json"
    source = lambda race: get_json(url("source",race), missing_ok=True)
    preview = lambda race,sha: get_json(url("diagnostic",race)+"?sha256="+sha, missing_ok=True)
    from phase3_omura_preview import prepare

    def generate(race,e,cutoff):
        if a.only_missing_lap and not (e.get("stabilizer") is True and any(r.get("lap_time") is None for r in e["entries"])):
            raise OtherGrade()
        sha = e["content_sha256"]
        with tempfile.TemporaryDirectory(prefix="omura-auto-") as folder:
            f = Path(folder)
            evidence, artifact = f/"evidence.json", f/"diagnostic.json"
            evidence.write_text(json.dumps(e), encoding="utf-8")
            budget = min(120, (cutoff-now()).total_seconds()-10)
            need(budget > 5, "insufficient time before cutoff")
            subprocess.run([sys.executable, str(root/"scripts/phase3_omura_evidence_replay.py"),
                            "--engine-root", str(a.engine_root.resolve()), "--evidence", str(evidence),
                            "--date", date, "--race", str(race), "--morning-commit", morning_commit,
                            "--allow-revised-deadline",
                            "--diagnostic-output", str(artifact)], check=True, timeout=budget, cwd=root)
            result = prepare(json.loads(artifact.read_text()), now())
            need(preview_identity(result,date,race,sha), "prepared preview identity")
            if a.only_grade and result["sab"] != a.only_grade:
                raise OtherGrade()
            key = f"phase3/preview-diagnostics/{date}/omura/{race:02d}/{sha}.json"
            payload = json.dumps(result,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode()
            # Recheck latest independently verified evidence before publishing.
            latest = source(race)
            need(latest is not None and source_identity(latest, date, race, now()) == (sha, cutoff), "official evidence changed before upload")
            # Avoid a new upload after cutoff, or within the final seconds of an uncertain upload.
            need((cutoff-now()).total_seconds() > 8, "cutoff imminent; refuse upload")
            saved = get_json(f"{API}/accounts/{account}/r2/buckets/kyotei-cloudflare-shadow/objects/{key}",
                             method="PUT",headers={**auth,"Content-Type":"application/json"},data=payload,timeout=7)
            need(saved.get("success") is True, "R2 save failed")
            readback = preview(race,sha)
            need(readback == result, "R2 readback different")
            return readback

    def run_one(race):
        return run_race(date,race,cutoffs[race-1],clock=now,sleep=time.sleep,
                        source=source,preview=preview,generate=generate,allow_revised_deadline=True)
    # A postponed or missing race must not consume the next race's window.
    races = list(range(a.first,a.last+1))
    with ThreadPoolExecutor(max_workers=len(races)) as executor:
        failed = [race for race, ok in zip(races, executor.map(run_one, races)) if not ok]
    print(json.dumps({"failed_races":failed,"scope":"shadow_only"}),flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
