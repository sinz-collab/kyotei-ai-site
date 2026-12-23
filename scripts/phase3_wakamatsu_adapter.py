#!/usr/bin/env python3
"""Bind the existing Wakamatsu LIVE pipeline to a verified, immutable tide input.

No engine coefficients or prediction code are changed. The existing pipeline
owns its normal execution and publication-to-local-data-root logic.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from unittest.mock import patch

from phase3_snapshot import validate_tide

def run_existing(runner, publisher, tide_validator, data_root, date, race, deadline, tide):
    validate_tide(tide,date,deadline)
    reason=tide_validator(tide,date)
    if reason:
        raise ValueError("existing_tide_validation_failed:"+reason)
    def from_snapshot(target, root):
        if target!=date or root.resolve()!=data_root.resolve():
            raise ValueError("wakamatsu_adapter_scope_mismatch")
        return publisher(target, root, tide_provider=lambda requested: tide if requested==date else {})
    # Patch only the injected publisher in this disposable Python process.
    # Retain existing commands and validation order; no engine file edit.
    with patch.object(runner,"publish_v3",from_snapshot):
        report=runner.run_pipeline(date,data_root)
    if race not in report.get("completeLiveRaces",[]):
        raise RuntimeError("target_live_race_not_calculated")
    v3=report.get("wakamatsuV3") or {}
    target=[row for row in v3.get("races",[]) if row.get("race")==race and row.get("status")=="ok"]
    if len(target)!=1:
        raise RuntimeError("target_v3_tide_prediction_unavailable")
    return report

def rc1_tide_view(tide,date,deadline):
    """Pass only the true chronological bracket to the unchanged RC1 adapter."""
    from datetime import date as calendar_date
    target=calendar_date.fromisoformat(date)
    h,m=map(int,deadline.split(":")); minute=h*60+m
    events=[]
    for e in tide["events"]:
        d=calendar_date.fromisoformat(e["date"])
        offset=(d-target).days
        if offset not in (0,1):continue
        h,m=map(int,e["time"].split(":"))
        absolute=offset*1440+h*60+m
        events.append((absolute,e))
    events.sort(key=lambda row:row[0])
    previous=next((x for x in reversed(events) if x[0]<=minute),None)
    following=next((x for x in events if x[0]>minute),None)
    if not previous or not following or previous[1]["type"]==following[1]["type"]:
        raise ValueError("rc1 verified tide bracket unavailable")
    return {"date":date,"events":[{**e,"time":f"{absolute//60:02d}:{absolute%60:02d}"} for absolute,e in (previous,following)]}

def rc1_report(rc1,view,date,race):
    """An observed zero-wind vector has no directional component.
    Only accept the frozen model's result if every valid compass encoding
    gives the exact same entire report. No direction is assigned to the
    source data, no model is changed, and nonzero/unknown wind isn't imputed.
    """
    from copy import deepcopy
    from phase3_replay import race_row
    row=race_row(view,race)
    direct=row.get("direct") if isinstance(row.get("direct"),dict) else (row.get("live") or {}).get("direct")
    if not isinstance(direct,dict) or direct.get("wind_direction")!=17 or direct.get("wind_speed")!=0:
        return rc1.build_shadow_report(view,date)
    reports=[]
    for direction in range(1,17):
        candidate=deepcopy(view)
        r=race_row(candidate,race)
        d=r.get("direct") if isinstance(r.get("direct"),dict) else r["live"]["direct"]
        d["wind_direction"]=direction
        result=rc1.build_shadow_report(candidate,date)
        if not result.get("races") or result["races"][0].get("status")!="ok":
            return rc1.build_shadow_report(view,date)
        if reports and result!=reports[0]:
            return rc1.build_shadow_report(view,date)
        reports.append(result)
    report=reports[0]
    report["calmWindInvariant"]=True
    return report

def attack_complete(final):
    attack=final.get("wakamatsuAttack") or {}
    return attack.get("status")=="complete" and attack.get("scope")=="wakamatsu_rc1_internal" and len(attack.get("boats",[]))==6 and len(attack.get("pairComparisons",[]))==15

def publish_rc1_existing(rc1,data_root,date,race,deadline,tide):
    """Run the current production RC1 calculation and publisher only on the disposable snapshot."""
    from copy import deepcopy
    from phase3_replay import race_row,dump
    path=data_root/"venues"/"wakamatsu"/(date.replace("-","")+".json")
    payload=json.loads(path.read_text())
    view=deepcopy(payload)
    row=race_row(view,race)
    row["tide"]=rc1_tide_view(tide,date,deadline)
    view["races"]=[row]
    report=rc1_report(rc1,view,date,race)
    if len(report["races"])!=1 or report["races"][0]["race"]!=race:
        raise ValueError("rc1 report identity")
    before=deepcopy(race_row(payload,race)["predictionFinal"])
    rc1._apply_selected_probability(payload,report)
    final=race_row(payload,race)["predictionFinal"]
    for field in ("win","second","third","top3","tickets","flyPrediction","sab"):
        if final.get(field)!=before.get(field):raise ValueError("RC1 altered existing prediction "+field)
    if report["races"][0]["status"]=="ok":
        attack=final.get("wakamatsuAttack") or {}
        if attack.get("status")!="complete" or attack.get("scope")!="wakamatsu_rc1_internal" or len(attack.get("boats",[]))!=6 or len(attack.get("pairComparisons",[]))!=15:
            raise ValueError("RC1 attack map incomplete")
    dump(path,payload);dump(path.with_name("latest.json"),payload)
    return {"status":report["races"][0]["status"],"reason":report["races"][0].get("reason"),"calmWindInvariant":report.get("calmWindInvariant",False)}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--engine-root",required=True,type=Path)
    p.add_argument("--data-root",required=True,type=Path)
    p.add_argument("--date",required=True)
    p.add_argument("--race",required=True,type=int)
    p.add_argument("--tide",required=True,type=Path)
    a=p.parse_args()
    from phase3_replay import race_row
    data=a.data_root.resolve()
    payload=json.loads((data/"venues"/"wakamatsu"/(a.date.replace("-","")+".json")).read_text())
    deadline=race_row(payload,a.race)["deadline"]
    sys.path.insert(0,str(a.engine_root.resolve()/"automation"))
    sys.path.insert(0,str(a.engine_root.resolve()))
    import run_wakamatsu_v2_3_live as runner
    from automation import run_wakamatsu_fly_v1_shadow as rc1
    from publish_wakamatsu_v3 import publish_v3
    from wakamatsu_v3_live import validate_tide_payload
    tide=json.loads(a.tide.read_text())
    report=run_existing(runner,publish_v3,validate_tide_payload,data,a.date,a.race,deadline,tide)
    try:
        report["wakamatsuRC1"]=publish_rc1_existing(rc1,data,a.date,a.race,deadline,tide)
    except (ValueError,RuntimeError,KeyError,TypeError,OSError) as exc:
        # Keep the valid normal/v3 result if RC1 cannot legitimately calculate.
        report["wakamatsuRC1"]={"status":"unavailable","reason":str(exc)[:200]}
    print(json.dumps(report,ensure_ascii=False))

if __name__=="__main__":
    main()
