#!/usr/bin/env python3
"""Read-only Omura engine adapter experiment. Never creates a publishable forecast."""
import argparse
import copy
import hashlib
import json
import math
import re
import subprocess
from datetime import date as calendar_date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from phase3_replay import execute_adopted, prediction, race_row, PIN
from phase3_shared_morning import guard

JST = ZoneInfo("Asia/Tokyo")
DATE = "2026-12-16"
RACE = 1
MORNING_COMMIT = "c3ef82036e0d6978467b9b57f0ee2d308931b67b"

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def timestamp(value):
    t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(t.tzinfo is not None, "missing timezone")
    return t

def number(value):
    require(type(value) in (int, float) and math.isfinite(value), "missing measurement")
    return value

def ids(rows):
    require(len(rows) == 6, "invalid lane count")
    result = {int(row["lane"]): int(row["player_id"]) for row in rows}
    require(set(result) == set(range(1, 7)) and len(set(result.values())) == 6, "invalid identity")
    return result

def st_value(raw):
    require(isinstance(raw, str) and re.fullmatch(r"F?0?\.\d{2}", raw), "invalid ST")
    return float(raw.replace("F", "-"))

def rank(values, value):
    return 1 + sum(x < value for x in values)

def documents(evidence, morning, commit_time, race_no=RACE, date=DATE, *, allow_revised_deadline=False):
    require(calendar_date.fromisoformat(date).isoformat() == date, "invalid date")
    require(morning.get("date") == date and morning.get("venueId") == "omura", "morning identity mismatch")
    require(type(race_no) is int and 1 <= race_no <= 12, "invalid race number")
    require((evidence["date"], evidence["venue"], evidence["race_no"], evidence["source"], evidence["status"], evidence["engine_ready"]) ==
            (date, "omura", race_no, "official_venue_source", "verified_source_evidence", False), "unverified evidence")
    row = race_row(morning, race_no)
    official = evidence["deadline"]
    require(isinstance(official, str) and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", official), "invalid official deadline")
    cutoff = timestamp(date + "T" + official + ":00+09:00")
    original_cutoff = timestamp(date + "T" + row["deadline"] + ":00+09:00")
    if cutoff != original_cutoff:
        sha = evidence.get("content_sha256")
        require(allow_revised_deadline and isinstance(sha, str) and re.fullmatch(r"[a-f0-9]{64}", sha)
                and evidence.get("evidence_key") == f"phase3/source-captures/{date}/omura/{race_no:02d}/{sha}.json"
                and abs(cutoff-original_cutoff) <= timedelta(minutes=90), "deadline mismatch")
    fetched, updated = timestamp(evidence["fetched_at"]), timestamp(evidence["source_updated_at"])
    require(commit_time <= updated <= fetched < cutoff and cutoff-fetched <= timedelta(minutes=25), "invalid source time")
    rows = evidence["entries"]
    require(ids(rows) == ids(row["racers"]), "morning/live identity mismatch")
    require(sorted(x["exhibition_course"] for x in rows) == list(range(1, 7)), "invalid exhibition courses")
    weather = evidence["weather"]
    # Observation time is optional; source update and fetch times remain mandatory.
    if weather.get("observation_time") is not None:
        require(timestamp(weather["observation_time"]) <= fetched, "future weather observation")
    for k in ("condition", "wind_direction", "relative_wind"):
        require(isinstance(weather[k], str) and weather[k].strip(), "invalid weather text")
    for k in ("air_c", "water_c", "wave_cm", "wind_mps"):
        number(weather[k])
    starts = [st_value(x["start_raw"]) for x in rows]
    times = [number(x["exhibition_time"]) for x in rows]
    original, exhibition, racers = [], [], []
    missing_lap = any(x["lap_time"] is None for x in rows)
    require(not missing_lap or evidence.get("stabilizer") is True, "unverified unavailable lap time")
    for x, st, et in zip(rows, starts, times):
        base = {k: x[k] for k in ("lane", "player_id", "exhibition_course")}
        tilt = number(x["tilt"])
        racers.append({**base, "tilt": tilt})
        exhibition.append({**base, "start_raw": st, "start_label": x["start_raw"], "start_time": st,
                           "start_rank": rank(starts, st), "exhibition_time": et,
                           "exhibition_rank": rank(times, et), "exhibition_gap": round(et-min(times), 2), "tilt": tilt})
        original.append({**base, "lap_time": None if x["lap_time"] is None else number(x["lap_time"]),
                         **{k: number(x[k]) for k in ("turn_time", "straight_time", "exhibition_time")}})
    # The engine's local file reader requires complete:true for direct/exhibition.
    # This is a temporary transport envelope only, not the publication completeness gate.
    # Missing safety/weather fields remain absent. The unchanged engine may apply defaults.
    order = [x["lane"] for x in sorted(rows, key=lambda x: x["exhibition_course"])]
    direct = {"actual_entry": order, "entry_changed": order != list(range(1, 7)),
              "racers": racers, "weather": weather["condition"],
              "wind_speed": weather["wind_mps"], "wind_direction": weather["wind_direction"],
              "wave_height": weather["wave_cm"], "air_temperature": weather["air_c"],
              "water_temperature": weather["water_c"]}
    for safety in ("stabilizer", "shortened_laps"):
        if type(evidence.get(safety)) is bool:
            direct[safety] = evidence[safety]
    common = {"date": date, "venue": "omura", "race_no": race_no, "deadline": official,
              "source": "official_venue_source", "fetched_at": evidence["fetched_at"],
              "trigger": "validation_replay", "diagnostic_only": True, "complete": True}
    return {"direct.json": {**common, "data": direct},
            "exhibition.json": {**common, "data": {"entries": exhibition}},
            "original_exhibition.json": {**common, **({"complete": False, "status": "partial"} if missing_lap else {}),
                                         "data": {"entries": original}}}

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--engine-root", type=Path, required=True)
    p.add_argument("--evidence", type=Path, required=True)
    p.add_argument("--date", default=DATE, help="JST target date")
    p.add_argument("--morning-commit", help="Immutable shared morning source commit; required for other dates")
    p.add_argument("--morning-root", type=Path, help="Shared morning mirror directory (default: cloudflare-data)")
    p.add_argument("--allow-revised-deadline", action="store_true", help="Admit verified live reader deadline changes in shadow only")
    p.add_argument("--diagnostic-output", type=Path, help="Optional isolated prediction JSON; never publishable")
    p.add_argument("--race", type=int, choices=range(1, 13), default=RACE)
    a = p.parse_args()
    race_no = a.race
    root = Path(__file__).resolve().parents[1]
    date = calendar_date.fromisoformat(a.date).isoformat()
    require(date == a.date, "invalid date")
    morning_commit = a.morning_commit or (MORNING_COMMIT if date == DATE else None)
    require(isinstance(morning_commit, str) and re.fullmatch(r"[0-9a-f]{40}", morning_commit), "exact morning commit required")
    mirror = a.morning_root or root / "cloudflare-data"
    morning_path = mirror / "venues" / "omura" / (date.replace("-", "") + ".json")
    provenance = read(mirror / "phase3-morning-provenance.json")
    require(provenance["date"] == date and provenance["source_commit"] == morning_commit and provenance["origin"] == "shared_existing_morning" and provenance["venues"]["omura"]["status"] == "shared_morning_ready", "morning provenance mismatch")
    require(hashlib.sha256(morning_path.read_bytes()).hexdigest() == provenance["venues"]["omura"]["sha256"], "morning hash mismatch")
    morning = read(morning_path)
    stamp = timestamp(provenance["source_commit_time"])
    require(stamp.astimezone(JST).date().isoformat() == date, "morning commit date mismatch")
    guard(morning, "omura", date, stamp)
    head = subprocess.check_output(["git", "-C", str(a.engine_root), "rev-parse", "HEAD"], text=True).strip()
    require(head == PIN, "engine commit mismatch")
    evidence = read(a.evidence)
    raw = documents(evidence, morning, stamp, race_no, date, allow_revised_deadline=a.allow_revised_deadline)
    pre = copy.deepcopy(morning)
    race_row(pre, race_no)["deadline"] = evidence["deadline"]
    # Verify fail-closed identity and time guards with deliberately invalid copies.
    for mutate in (lambda x: x["entries"][0].update(player_id=9999),
                   lambda x: x.update(fetched_at=date+"T"+evidence["deadline"]+":00+09:00"),
                   lambda x: x.update(engine_ready=True)):
        bad = copy.deepcopy(evidence); mutate(bad)
        try:
            documents(bad, morning, stamp, race_no, date, allow_revised_deadline=a.allow_revised_deadline)
        except ValueError:
            pass
        else:
            raise RuntimeError("negative guard test failed")
    actual, metrics = execute_adopted(a.engine_root.resolve(), "omura", date, race_no, morning, pre, raw, 120)
    final = race_row(actual, race_no).get("predictionFinal") or {}
    applied = final.get("phase") == "final" and final.get("finalPredictionStatus") == "complete"
    changed = prediction(actual, race_no) != prediction(morning, race_no)
    passed = bool(metrics) and all(m["exit_code"] == 0 for m in metrics) and applied and changed
    report = {"diagnostic_only": True, "publishable": False, "engine_commit": head,
              "morning_commit": morning_commit, "date": date, "race": race_no, "identity_verified": True,
              "cutoff_verified": True, "guard_negative_tests_passed": 3,
              "engine_applied": applied, "forecast_changed": changed, "passed": passed,
              "missing": [k for k in ("stabilizer", "shortened_laps") if type(evidence.get(k)) is not bool] + ["numeric_wind_direction_mapping", "odds"],
              "original_sum": "not present in existing VPS Omura raw schema; unchanged engine uses measured ranks",
              "metrics": [{k:v for k,v in m.items() if k not in ("stdout","stderr")} for m in metrics]}
    print(json.dumps(report, ensure_ascii=False), flush=True)
    if not passed:
        for m in metrics:
            if m["exit_code"] != 0:
                print(m["stderr"][-1200:])
        raise SystemExit("engine diagnostic not applied")
    if a.diagnostic_output:
        result = {**report, "evidence_key": evidence.get("evidence_key"),
                  "evidence_sha256": evidence.get("content_sha256"),
                  "source_fetched_at": evidence["fetched_at"], "deadline": evidence["deadline"],
                  "prediction": prediction(actual, race_no)}
        a.diagnostic_output.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2)+"\n", encoding="utf-8")

if __name__ == "__main__":
    main()
