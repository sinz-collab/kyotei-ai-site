#!/usr/bin/env python3
"""Five-venue independent morning pilot. Never use today's VPS JSON.

The pinned checkout is disposable. The only publishable files come from
fresh official cards + fresh BOATERS supplements + unchanged engines.
"""
import argparse
import json
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

PIN = "9e1629ff437d120aec7a691cad25fad3aa748948"
JST = ZoneInfo("Asia/Tokyo")
COMMANDS = {
    "karatsu": ["apply_karatsu_v1.py"],
    "fukuoka": ["run_fukuoka_v1.py", "--stage", "preliminary"],
    "biwako": ["run_biwako_v1_2.py", "--stage", "preliminary"],
    "omura": ["apply_omura_v1.py"],
    "shimonoseki": ["run_shimonoseki_v6_1.py", "--stage", "preliminary"],
}

def load(path):
    return json.loads(path.read_text(encoding="utf-8"))

def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"))+"\n", encoding="utf-8")

def before_first(payload, now):
    if payload.get("date") != now.astimezone(JST).date().isoformat():
        return False
    try:
        rows = payload["races"]
        if sorted(int(r["race"]) for r in rows) != list(range(1,13)):
            return False
        return all(now < datetime.strptime(payload["date"]+" "+r["deadline"], "%Y-%m-%d %H:%M").replace(tzinfo=JST) for r in rows)
    except (ValueError, KeyError, TypeError):
        return False

def command(engine, *args, timeout=1800):
    return subprocess.run([sys.executable, *map(str,args)], cwd=engine, timeout=timeout, check=False).returncode

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--engine-root", type=Path, required=True)
    p.add_argument("--work", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    a=p.parse_args()
    root,work,out=(x.resolve() for x in (a.engine_root,a.work,a.output))
    if work.exists() or out.exists():
        raise SystemExit("fresh work and output directories required")
    if subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()!=PIN:
        raise SystemExit("wrong engine revision")
    if subprocess.check_output(["git","-C",str(root),"status","--porcelain"],text=True).strip():
        raise SystemExit("dirty engine checkout")
    sys.path.insert(0,str(root/"automation"))
    from build_site_data import ALL_VENUES, race_data_gate, prediction_payload_gate
    from publish_official_stages import update_manifest_entry, reset_manifest_entry
    from official_morning import VENUES
    from restore_morning_tides import has_tide
    config={v["slug"]:v for v in load(root/"automation"/"venues.json")["venues"]}
    date=datetime.now(JST).date().isoformat()
    compact=date.replace("-","")
    work.mkdir(); out.mkdir()
    empty=work/"empty-history"; empty.mkdir()
    cards=work/"cards"; cache=work/"official-cache"
    raw=work/"raw"
    report={"date":date,"engine_commit":PIN,"origin":"independent_official_and_boaters","venues":{}}
    # Read-only official card acquisition first, then only fetch supplements for
    # venues whose first race has not yet closed. Never read today from main.
    common=["automation/official_morning.py","--date",date,"--venues",",".join(COMMANDS),
            "--baseline-root",empty,"--cache-root",cache,"--min-interval","1.0"]
    command(root,*common,"--output-root",cards,"--allow-partial-supplements",timeout=900)
    manifest={"version":1,"date":date,"dateDir":compact,"venues":[]}
    for slug,name in ALL_VENUES:
        entry={"slug":slug,"venue":slug,"name":name}
        reset_manifest_entry(entry,date)
        entry["availabilityReason"]="outside_phase3_five_scope" if slug not in COMMANDS else "awaiting_independent_input"
        manifest["venues"].append(entry)
    for slug,flags in COMMANDS.items():
        state=report["venues"][slug]={"status":"missing_official_card"}
        initial=cards/"candidates"/slug/(compact+".json")
        if not initial.is_file():
            continue
        if not before_first(load(initial),datetime.now(JST)):
            state["status"]="first_deadline_passed"
            continue
        try:
            rc=command(root,"automation/fetch_one.py","--venue",slug,"--date",date,"--root",raw,timeout=1900)
            if rc:
                state.update(status="fresh_boaters_fetch_failed",exit_code=rc); continue
            stage=work/("strict-"+slug)
            rc=command(root,"automation/official_morning.py","--date",date,"--venues",slug,
                       "--baseline-root",empty,"--cache-root",cache,"--output-root",stage,
                       "--boaters-root",raw,"--cache-only",timeout=300)
            candidate=stage/"candidates"/slug/(compact+".json")
            if rc or not candidate.is_file():
                state.update(status="strict_supplement_gate_failed",exit_code=rc); continue
            payload=load(candidate)
            if config[slug].get("tide_url"):
                tide_path=raw/config[slug]["name"]/compact/"tide_today.json"
                if tide_path.is_file():
                    payload["tide"]=load(tide_path)
                if not has_tide(payload,date):
                    state["status"]="fresh_tide_missing"; continue
            # Strict validation and complete six-boat cards precede the engine.
            ok,reason=race_data_gate(payload,date,slug,VENUES[slug][1])
            if not ok or not before_first(payload,datetime.now(JST)):
                state.update(status="input_rejected",reason=reason); continue
            target=root/"data"/"venues"/slug/(compact+".json")
            latest=target.parent/"latest.json"
            # Sparse checkout may bring tracked historical/latest files along
            # with the Biwako DB. Never use them as fresh inputs.
            target.unlink(missing_ok=True)
            latest.unlink(missing_ok=True)
            write(target,payload); write(latest,payload)
            # Save exact pre-engine input separately for the future R2 staging.
            shutil.copyfile(target,work/(slug+"-morning-input.json"))
            rc=command(root,"automation/"+flags[0],"--date",date,*flags[1:],timeout=300)
            if rc:
                state.update(status="engine_failed",exit_code=rc); continue
            predicted=load(target)
            ok,reason=prediction_payload_gate(predicted,date)
            if not ok or not before_first(predicted,datetime.now(JST)):
                state.update(status="prediction_rejected_or_late",reason=reason); continue
            predicted["sourceStatus"]=predicted.get("sourceStatus",{})
            predicted["sourceStatus"]["phase3"]={"origin":report["origin"],"engineCommit":PIN,"generatedAt":datetime.now(JST).isoformat()}
            predicted["predictionStatus"]="ready"
            predicted["predictionReason"]=""
            relative=Path("venues")/slug/(compact+".json")
            entry=next(x for x in manifest["venues"] if x["slug"]==slug)
            update_manifest_entry(entry,predicted,date)
            if not entry["predictionAvailable"]:
                raise ValueError("manifest_prediction_not_ready")
            write(out/relative,predicted)
            write(out/relative.parent/"latest.json",predicted)
            state["status"]="morning_candidate_ready"
        except subprocess.TimeoutExpired:
            state["status"]="timeout"
        except Exception as exc:
            state.update(status="error",error=type(exc).__name__+":"+str(exc)[:300])
    manifest["updatedAt"]=datetime.now(JST).isoformat()
    write(out/"manifest.json",manifest)
    write(work/"report.json",report)
    print(json.dumps(report,ensure_ascii=False))
    return 0

if __name__=="__main__":
    raise SystemExit(main())
