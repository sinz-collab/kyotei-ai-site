#!/usr/bin/env python3
"""Decide the shadow-only Omura daily launch from verified morning data."""
import hashlib
import json
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

JST = ZoneInfo("Asia/Tokyo")

def plan(root, now):
    date = now.astimezone(JST).date().isoformat()
    provenance = json.loads((root / "phase3-morning-provenance.json").read_text())
    if provenance.get("date") != date or provenance.get("origin") != "shared_existing_morning":
        return "morning_pending"
    venue = provenance["venues"]["omura"]
    if venue["status"] == "not_held":
        return "not_held"
    if venue["status"] != "shared_morning_ready":
        raise ValueError("morning venue not verified")
    raw = (root / "venues" / "omura" / (date.replace("-", "") + ".json")).read_bytes()
    if hashlib.sha256(raw).hexdigest() != venue["sha256"]:
        raise ValueError("morning hash mismatch")
    rows = json.loads(raw)["races"]
    if [int(r["race"]) for r in rows] != list(range(1,13)):
        raise ValueError("race identity")
    cutoffs = [datetime.fromisoformat(date+"T"+r["deadline"]+":00+09:00") for r in rows]
    if not all(a < b for a,b in zip(cutoffs,cutoffs[1:])):
        raise ValueError("unordered deadlines")
    if now >= cutoffs[0]:
        return "start_window_closed"
    if now < cutoffs[0]-timedelta(minutes=45):
        return "waiting_for_start_window"
    if now >= cutoffs[0]-timedelta(minutes=5):
        return "start_window_too_late"
    req = json.loads((root / "phase3-omura-day-live-request.json").read_text())
    if req.get("date")==date and req.get("engine_session") is True and req.get("scope")=="shadow_first_verified_live_only":
        return "already_armed"
    return "arm"

if __name__ == "__main__":
    print(plan(Path("cloudflare-data"), datetime.now(JST)))
