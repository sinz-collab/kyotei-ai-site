#!/usr/bin/env python3
"""Select only an immutable same-day commit from the existing morning publisher.
Full payload, deadlines and LIVE/result guards are applied by phase3_shared_morning.
A failed later workflow is not evidence that data already published is invalid.
"""
import json
import re
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

JST=ZoneInfo("Asia/Tokyo")
MESSAGES=(
    "data: publish validated official cards for ",
    "data: restore morning tides for ",
    "data: fill missing official predictions for ",
    "data: publish native Tokoname morning predictions for ",
    "data: add validated BOATERS fields for ",
    "data: fill predictions after supplement for ",
)

def select(commits, date):
    if not isinstance(commits,list):
        raise ValueError("invalid commit API response")
    candidates=[]
    for row in commits:
        sha=row.get("sha","")
        c=row.get("commit") or {}
        message=(c.get("message") or "").splitlines()
        if not message or message[0] not in {p+date for p in MESSAGES}:
            continue
        if not re.fullmatch(r"[0-9a-f]{40}",sha):
            continue
        if (row.get("committer") or {}).get("login")!="github-actions[bot]":
            continue
        try:
            stamp=datetime.fromisoformat(c["committer"]["date"].replace("Z","+00:00"))
        except (KeyError,ValueError,TypeError):
            continue
        if stamp.tzinfo is None or stamp.astimezone(JST).date().isoformat()!=date:
            continue
        candidates.append((stamp,sha))
    return max(candidates)[1] if candidates else ""

if __name__=="__main__":
    print(select(json.load(open(sys.argv[2],encoding="utf-8")),sys.argv[1]))
