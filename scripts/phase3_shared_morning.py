#!/usr/bin/env python3
"""Mirror existing morning forecasts from an immutable pre-race source commit.

The morning remains shared with production by design. This does not certify
independent LIVE acquisition, nor does it run or modify prediction engines.
"""
import argparse
import hashlib
import json
import re
import shutil
import copy
import subprocess
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

SCOPE={"karatsu","fukuoka","biwako","omura","shimonoseki"}
OPTIONAL_SCOPE={"ashiya","wakamatsu"}
PARTIAL_SCOPE={"ashiya","karatsu"}

def disable(entry,reason):
    entry.update(open=False,entryCount=0,firstDeadline="",dataPath="",latestPath="",predictionAvailable=False,prediction_available=False,raceDataAvailable=False,race_data_available=False,predictionStatus="not_running",prediction_status="not_running",predictionReason=reason,availabilityReason=reason)

def mirror_optional(entry,source_root,output,date,stamp):
    return mirror_venue(entry,source_root,output,date,stamp,optional=True)

JST=ZoneInfo("Asia/Tokyo")

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def write(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")

def identity(payload,slug,date):
    if payload.get("venueId")!=slug or payload.get("date")!=date:
        raise ValueError("identity_mismatch")
    races=payload.get("races") or []
    if sorted(int(r.get("race",0)) for r in races)!=list(range(1,13)):
        raise ValueError("invalid_race_count")
    for row in races:
        if sorted(int(r.get("lane",0)) for r in row.get("racers",[]))!=list(range(1,7)):
            raise ValueError("invalid_boat_count")
        datetime.strptime(date+" "+row["deadline"],"%Y-%m-%d %H:%M")
    return races

def guard_race(payload,row,date,commit_time):
    cutoff=datetime.strptime(date+" "+row["deadline"],"%Y-%m-%d %H:%M").replace(tzinfo=JST)
    if commit_time>=cutoff:
        raise ValueError("source_commit_after_deadline")
    pred=(payload.get("preds") or {}).get(str(row["race"])) or row.get("prediction") or {}
    if not pred:
        raise ValueError("missing_morning_prediction")
    if any(row.get(k) for k in ("result","live","predictionFinal","predictionPre","odds","entry_changes")):
        raise ValueError("unexpected_live_or_result")
    for q in (pred,row.get("prediction") or {}):
        if q.get("result") or q.get("liveInput") or (q.get("prediction_history") or {}).get("live") or q.get("active_prediction_stage")=="live":
            raise ValueError("unexpected_live_or_result")
        stage=q.get("predictionStage")
        if isinstance(stage,str) and stage.lower() in ("live","final"):
            raise ValueError("unexpected_live_stage")

def guard(payload,slug,date,commit_time):
    if payload.get("venueId")!=slug or payload.get("date")!=date:
        raise ValueError("identity_mismatch")
    races=payload.get("races") or []
    if sorted(int(r.get("race",0)) for r in races)!=list(range(1,13)):
        raise ValueError("invalid_race_count")
    preds=payload.get("preds") or {}
    for row in races:
        if sorted(int(r.get("lane",0)) for r in row.get("racers",[]))!=list(range(1,7)):
            raise ValueError("invalid_boat_count")
        cutoff=datetime.strptime(date+" "+row["deadline"],"%Y-%m-%d %H:%M").replace(tzinfo=JST)
        if commit_time>=cutoff:
            raise ValueError("source_commit_after_deadline")
        pred=preds.get(str(row["race"])) or row.get("prediction") or {}
        if not pred:
            raise ValueError("missing_morning_prediction")
        # The pinned morning source cannot contain LIVE or result domains.
        if row.get("result") or row.get("live") or row.get("predictionFinal"):
            raise ValueError("unexpected_live_or_result")
        if pred.get("result") or (pred.get("prediction_history") or {}).get("live") or pred.get("active_prediction_stage")=="live":
            raise ValueError("unexpected_live_or_result")
        stage=pred.get("predictionStage")
        if isinstance(stage,str) and stage.lower() in ("live","final"):
            raise ValueError("unexpected_live_stage")


STATIC_ROW=("race","deadline","title","type","entryFixed","officialFieldStatus","eventDay","eventDayLabel")
STATIC_RACER=("lane","player_id","name","class")
PARTIAL_TOP=("venueId","venue","date","eventDay","eventDayLabel","seriesDay","officialEventTitle","eventLabel","eventType","tide","engine","engineVersion")
def roster_only(row):
    result={k:copy.deepcopy(row[k]) for k in STATIC_ROW if k in row}
    result["racers"]=[{k:copy.deepcopy(x[k]) for k in STATIC_RACER if k in x} for x in row["racers"]]
    return result

def partial(payload,slug,date,stamp):
    rows=identity(payload,slug,date)
    ready=[];blocked={};out={k:copy.deepcopy(payload[k]) for k in PARTIAL_TOP if k in payload}
    out["races"]=[];out["preds"]={}
    for row in rows:
        n=int(row["race"])
        try:guard_race(payload,row,date,stamp)
        except ValueError as exc:
            blocked[str(n)]=str(exc)
            out["races"].append({**roster_only(row),"phase3MorningUnavailable":str(exc)})
        else:
            ready.append(n);out["races"].append(copy.deepcopy(row))
            pred=(payload.get("preds") or {}).get(str(n))
            if pred:out["preds"][str(n)]=copy.deepcopy(pred)
    return out,ready,blocked

def guard_partial(payload,slug,date,stamp,venue,race):
    rows=identity(payload,slug,date)
    if "ready_races" not in venue:
        guard(payload,slug,date,stamp);return
    ready=set(venue["ready_races"]);blocked=venue["blocked_races"]
    if set(blocked)!=set(str(n) for n in range(1,13) if n not in ready) or race not in ready:
        raise ValueError("race_not_admitted")
    if set(payload)-set(PARTIAL_TOP)-{"races","preds"} or set(payload.get("preds",{}))-set(map(str,ready)):
        raise ValueError("partial_payload_contains_unadmitted_content")
    for row in rows:
        n=int(row["race"])
        if n in ready:guard_race(payload,row,date,stamp)
        elif row!={**roster_only(row),"phase3MorningUnavailable":blocked[str(n)]}:
            raise ValueError("blocked_race_contains_non_roster_data")

def admitted(venue,race):
    return "ready_races" not in venue or race in venue["ready_races"]

def mirror_venue(entry,source_root,output,date,stamp,optional=False):
    slug=entry["slug"]
    relative=Path("venues")/slug/(date.replace("-","")+".json")
    if not entry.get("open"):return {"status":"not_held"}
    try:
        if entry.get("dataPath")!=str(relative):raise ValueError("invalid_morning_metadata")
        if entry.get("predictionAvailable") is not True and slug not in PARTIAL_SCOPE:raise ValueError("missing_morning_prediction")
        raw=(source_root/"data"/relative).read_bytes();payload=json.loads(raw)
        try:guard(payload,slug,date,stamp)
        except ValueError:
            if slug not in PARTIAL_SCOPE:raise
            rows=identity(payload,slug,date)
            if not any(stamp>=datetime.strptime(date+" "+r["deadline"],"%Y-%m-%d %H:%M").replace(tzinfo=JST) for r in rows):raise
            doc,ready,blocked=partial(payload,slug,date,stamp)
            report={"status":"shared_morning_ready","source_sha256":hashlib.sha256(raw).hexdigest(),"ready_races":ready,"blocked_races":blocked}
            raw=(json.dumps(doc,ensure_ascii=False,indent=2)+"\n").encode()
            entry.update(predictionAvailable=bool(ready),prediction_available=bool(ready),predictionStatus="ready" if ready else "unavailable",prediction_status="ready" if ready else "unavailable",availabilityReason="phase3_partial_morning")
        else:report={"status":"shared_morning_ready"}
    except (OSError,ValueError,KeyError,TypeError) as exc:
        if not optional and str(exc)!="source_commit_after_deadline":raise
        disable(entry,"phase3_morning_not_verified")
        return {"status":"not_ready","reason":str(exc)}
    target=output/relative;target.parent.mkdir(parents=True,exist_ok=True)
    target.write_bytes(raw);(target.parent/"latest.json").write_bytes(raw)
    report["sha256"]=hashlib.sha256(raw).hexdigest()
    return report

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--source",required=True,type=Path)
    p.add_argument("--commit",required=True)
    p.add_argument("--date",required=True)
    p.add_argument("--output",required=True,type=Path)
    a=p.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}",a.commit):
        raise SystemExit("exact source commit required")
    head=subprocess.check_output(["git","-C",str(a.source),"rev-parse","HEAD"],text=True).strip()
    if head!=a.commit:raise SystemExit("checkout mismatch")
    stamp=datetime.fromisoformat(subprocess.check_output(["git","-C",str(a.source),"show","-s","--format=%cI",head],text=True).strip())
    if stamp.astimezone(JST).date().isoformat()!=a.date:raise SystemExit("source commit not from target JST date")
    manifest=read(a.source/"data/manifest.json")
    if manifest.get("date")!=a.date:raise SystemExit("manifest date mismatch")
    compact=a.date.replace("-","")
    report={"origin":"shared_existing_morning","source_commit":head,"source_commit_time":stamp.isoformat(),"date":a.date,"venues":{}}
    for entry in manifest.get("venues",[]):
        slug=entry["slug"]
        if slug in OPTIONAL_SCOPE:
            report["venues"][slug]=mirror_optional(entry,a.source,a.output,a.date,stamp)
            continue
        if slug not in SCOPE:
            disable(entry,"outside_phase3_five_scope")
            continue
        report["venues"][slug]=mirror_venue(entry,a.source,a.output,a.date,stamp)
    manifest["phase3Origin"]="shared_existing_morning"
    manifest["phase3MorningCommit"]=head
    manifest["phase3MorningCommittedAt"]=stamp.isoformat()
    write(a.output/"manifest.json",manifest)
    write(a.output/"phase3-morning-provenance.json",report)
    print(json.dumps(report,ensure_ascii=False))
if __name__=="__main__":main()
