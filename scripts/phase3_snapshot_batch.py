#!/usr/bin/env python3
"""Execute immutable Phase 3 job manifests without fetching mutable main data.

Local staging mirrors R2 keys. This command intentionally does not publish a
public site or call Cloudflare; the input producer/gateway is a later step.
"""
from __future__ import annotations

import argparse
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from phase3_replay import PIN, execute_adopted, prediction, race_row
from phase3_snapshot import open_job, immutable_write, canonical, validate_identity

def run_job(root,path,repo,timeout,diagnostic=False):
    manifest,docs=open_job(root,path)
    venue,date,race,deadline=(manifest[k] for k in ("venue","date","race","deadline"))
    cutoff=validate_identity(venue,date,race,deadline)
    origin=manifest["origin"]
    if diagnostic and origin!="historical_fixture":
        raise ValueError("diagnostic_origin_required")
    if not diagnostic and origin!="independent_cloudflare":
        raise ValueError("independent_input_required")
    if not diagnostic and datetime.now(timezone.utc)>=cutoff:
        raise ValueError("job_deadline_passed")
    # For Wakamatsu fixed v3, the historical tide provider requires a valid
    # fetched-at timestamp. Existing pipeline attempts a network fetch; do not
    # pretend this offline adapter has a verified R2 tide source.
    if venue=="wakamatsu":
        raise ValueError("wakamatsu_tide_provider_not_connected")
    raw={n:v for n,v in docs.items() if n not in ("morning.json","pre.json","status.json")}
    actual,metrics=execute_adopted(repo,venue,date,race,docs["morning.json"],docs["pre.json"],raw,timeout)
    before=prediction(docs["pre.json"],race)
    after=prediction(actual,race)
    if any(m["exit_code"]!=0 for m in metrics):
        status="engine_failed"
    elif not after or before==after:
        status="unchanged_not_published"
    elif not diagnostic and datetime.now(timezone.utc)>=cutoff:
        status="late_not_published"
    else:
        status="diagnostic_updated" if diagnostic else "validation_candidate"
    report={"venue":venue,"date":date,"race":race,"job":path.stem,"origin":origin,"status":status,
            "metrics":metrics,"publish_allowed":False}
    if status in ("diagnostic_updated","validation_candidate"):
        candidate={"schema":1,"engine_commit":PIN,"input_manifest":path.stem,
                   "venue":venue,"date":date,"race":race,"prediction":after,
                   "race_data":race_row(actual,race),"diagnostic_only":diagnostic}
        # Store only per-race output, never a full daily overwrite.
        namespace="diagnostic" if diagnostic else "candidates"
        key=f"phase3/{namespace}/{date}/{venue}/{race:02d}/{path.stem}.json"
        # A repeated execution can include non-deterministic time metadata.
        # Never replace an existing candidate or claim it is identical.
        try:
            immutable_write(root,key,canonical(candidate))
            report["candidate_key"]=key
        except ValueError:
            report["status"]="candidate_conflict"
    return report

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--root",required=True,type=Path)
    p.add_argument("--date",required=True)
    p.add_argument("--engine-root",required=True,type=Path)
    p.add_argument("--output",required=True,type=Path)
    p.add_argument("--timeout",type=int,default=180)
    p.add_argument("--diagnostic-partial-checkout",action="store_true")
    a=p.parse_args()
    root=a.root.resolve(); repo=a.engine_root.resolve()
    # Do not use a shell or arbitrary path from the job input.
    datetime.strptime(a.date,"%Y-%m-%d")
    if not a.diagnostic_partial_checkout:
        head=subprocess.check_output(["git","-C",str(repo),"rev-parse","HEAD"],text=True).strip()
        dirty=subprocess.check_output(["git","-C",str(repo),"status","--porcelain"],text=True).strip()
        if head!=PIN or dirty:
            raise SystemExit("clean pinned checkout required")
    results=[]
    for path in sorted((root/"phase3"/"jobs"/a.date).glob("*/*/*.json")):
        try:
            result=run_job(root,path,repo,a.timeout,a.diagnostic_partial_checkout)
        except Exception as exc:
            result={"job":path.stem,"status":"rejected","error":str(exc),"publish_allowed":False}
        results.append(result)
        print(json.dumps({k:v for k,v in result.items() if k!="metrics"},ensure_ascii=False),flush=True)
    a.output.parent.mkdir(parents=True,exist_ok=True)
    a.output.write_text(json.dumps({"date":a.date,"results":results},ensure_ascii=False,indent=2)+"\n")
    return 0 if results and all(x["status"] in ("diagnostic_updated","validation_candidate") for x in results) else 1

if __name__=="__main__":
    raise SystemExit(main())
