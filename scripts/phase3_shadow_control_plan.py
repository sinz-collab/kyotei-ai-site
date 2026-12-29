#!/usr/bin/env python3
"""Publish a verified, forecast-free shadow control plan. Morning deadlines are candidates only."""
import hashlib,json,os,re,sys
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
from phase3_wakamatsu_tide import r2

VENUES=("ashiya","omura","wakamatsu")
ROOT=Path(__file__).resolve().parent.parent/"cloudflare-data"

def make_plan(root,day):
    p=json.loads((root/"phase3-morning-provenance.json").read_bytes())
    m=json.loads((root/"manifest.json").read_bytes())
    if p.get("date")!=day or p.get("origin")!="shared_existing_morning" or m.get("date")!=day or m.get("phase3MorningCommit")!=p.get("source_commit"):
        return None
    commit=p["source_commit"]
    if not re.fullmatch(r"[a-f0-9]{40}",commit):raise ValueError("invalid source commit")
    venues={}
    for venue in VENUES:
        v=p.get("venues",{}).get(venue,{})
        if v.get("status")=="not_held":
            venues[venue]={"held":False,"races":[]};continue
        if v.get("status")=="not_ready":
            venues[venue]={"held":False,"races":[],"morning_status":"not_ready"};continue
        if v.get("status")!="shared_morning_ready":raise ValueError("unverified venue "+venue)
        raw=(root/"venues"/venue/(day.replace("-","")+".json")).read_bytes()
        if hashlib.sha256(raw).hexdigest()!=v["sha256"]:raise ValueError("morning hash mismatch "+venue)
        card=json.loads(raw)
        if card.get("date")!=day or card.get("venueId")!=venue:raise ValueError("card identity "+venue)
        races=[{"race":int(x["race"]),"candidate_deadline":x["deadline"]} for x in card["races"]]
        if [x["race"] for x in races]!=list(range(1,13)) or not all(re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",x["candidate_deadline"]) for x in races):raise ValueError("race identity "+venue)
        if "ready_races" in v:
            for row in races:
                if row["race"] not in v["ready_races"]:row["prediction_admitted"]=False
        venues[venue]={"held":True,"races":races}
    return {"schema":1,"scope":"shadow_control_observe_only","date":day,"morning_commit":commit,"venues":venues}

def main():
    day=datetime.now(ZoneInfo("Asia/Tokyo")).date().isoformat()
    plan=make_plan(ROOT,day)
    if plan is None:print("No verified same-day morning yet; control plan unchanged.");return
    body=json.dumps(plan,sort_keys=True,separators=(",",":")).encode()
    key=f"phase3/control/v1/plans/{day}.json"
    old=r2(key)
    if old==body:print("Control plan already current");return
    if old is not None:
        previous=json.loads(old)
        # Only admit a previously blocked venue from the same pinned source.
        if any(previous.get(k)!=plan.get(k) for k in ("schema","scope","date","morning_commit")) or set(previous["venues"])!=set(plan["venues"]):
            raise ValueError("immutable control morning changed")
        for venue, before in previous["venues"].items():
            after=plan["venues"][venue]
            if before!=after and not (before.get("morning_status")=="not_ready" and after.get("held") is True and venue=="ashiya"):
                raise ValueError("unsafe control plan change")

    r2(key,body)
    if r2(key)!=body:raise ValueError("control plan readback mismatch")
    print("Verified shadow control plan published",day,[(v,x["held"]) for v,x in plan["venues"].items()])
if __name__=="__main__":main()
