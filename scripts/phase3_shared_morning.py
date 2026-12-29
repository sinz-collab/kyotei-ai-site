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
import subprocess
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

SCOPE={"karatsu","fukuoka","biwako","omura","shimonoseki"}
OPTIONAL_SCOPE={"ashiya","wakamatsu"}

def disable(entry,reason):
    entry.update(open=False,entryCount=0,firstDeadline="",dataPath="",latestPath="",predictionAvailable=False,prediction_available=False,raceDataAvailable=False,race_data_available=False,predictionStatus="not_running",prediction_status="not_running",predictionReason=reason,availabilityReason=reason)

def mirror_optional(entry,source_root,output,date,stamp):
    slug=entry["slug"]
    relative=Path("venues")/slug/(date.replace("-","")+".json")
    if not entry.get("open"):
        return {"status":"not_held"}
    try:
        if entry.get("predictionAvailable") is not True or entry.get("dataPath")!=str(relative):
            raise ValueError("invalid_morning_metadata")
        raw=(source_root/"data"/relative).read_bytes()
        guard(json.loads(raw),slug,date,stamp)
    except (OSError,ValueError,KeyError,TypeError) as exc:
        reason=str(exc) if isinstance(exc,ValueError) and str(exc) in ("source_commit_after_deadline","unexpected_live_or_result","unexpected_live_stage","missing_morning_prediction") else type(exc).__name__
        disable(entry,"phase3_morning_not_verified")
        return {"status":"not_ready","reason":reason}
    target=output/relative;target.parent.mkdir(parents=True,exist_ok=True)
    target.write_bytes(raw)
    (target.parent/"latest.json").write_bytes(raw)
    return {"status":"shared_morning_ready","sha256":hashlib.sha256(raw).hexdigest()}

JST=ZoneInfo("Asia/Tokyo")

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def write(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")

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
        if not entry.get("open"):
            report["venues"][slug]={"status":"not_held"}
            continue
        # A late first race must not block unrelated venues. Keep the original
        # cutoff guard: never copy or use a meeting that began before this source.
        first=entry.get("firstDeadline")
        if isinstance(first,str) and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",first):
            first_cut=datetime.fromisoformat(a.date+"T"+first+":00+09:00")
            if stamp>=first_cut:
                disable(entry,"phase3_morning_not_verified")
                report["venues"][slug]={"status":"not_ready","reason":"source_commit_after_deadline"}
                continue
        if entry.get("predictionAvailable") is not True:raise ValueError(f"{slug}: missing morning forecast")
        relative=Path("venues")/slug/(compact+".json")
        if entry.get("dataPath")!=str(relative):raise ValueError("unexpected path")
        source=a.source/"data"/relative
        try:
            guard(read(source),slug,a.date,stamp)
        except ValueError as exc:
            if str(exc)!="source_commit_after_deadline":raise
            disable(entry,"phase3_morning_not_verified")
            report["venues"][slug]={"status":"not_ready","reason":str(exc)}
            continue
        target=a.output/relative;target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(source,target)
        shutil.copyfile(source,target.parent/"latest.json")
        report["venues"][slug]={"status":"shared_morning_ready","sha256":hashlib.sha256(source.read_bytes()).hexdigest()}
    manifest["phase3Origin"]="shared_existing_morning"
    manifest["phase3MorningCommit"]=head
    manifest["phase3MorningCommittedAt"]=stamp.isoformat()
    write(a.output/"manifest.json",manifest)
    write(a.output/"phase3-morning-provenance.json",report)
    print(json.dumps(report,ensure_ascii=False))
if __name__=="__main__":main()
