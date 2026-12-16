#!/usr/bin/env python3
"""Offline, cutoff-aware replay of the official Phase 3 migration bundle.

Run with a disposable checkout of the data repository. No deployment, API
credentials, or expected output is passed to engines. A partial checkout is
diagnostic only; acceptance requires the exact clean pinned Git checkout.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
import zipfile
from datetime import datetime
from pathlib import Path

import psutil

PIN = "9e1629ff437d120aec7a691cad25fad3aa748948"
BUNDLE_SHA = "8716ff24d6f2856dd315e57ec740132ac3c128f8047e983a10ecec95ed74f291"
VENUES = frozenset("ashiya biwako fukuoka heiwajima karatsu kiryu naruto omura shimonoseki toda tokoname wakamatsu".split())
REQUIRED = {"direct.json", "exhibition.json", "original_exhibition.json"}
ALLOWED = REQUIRED | {"odds.json", "status.json"}

def load(path):
    return json.loads(path.read_text(encoding="utf-8"))

def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")

def verify_archive(archive, root):
    if hashlib.sha256(archive.read_bytes()).hexdigest() != BUNDLE_SHA:
        raise ValueError("Official archive SHA-256 mismatch")
    with zipfile.ZipFile(archive) as z:
        entries = [n for n in z.namelist() if n.endswith("/SHA256SUMS.txt")]
        if len(entries)!=1 or z.read(entries[0])!=(root/"SHA256SUMS.txt").read_bytes():
            raise ValueError("Extracted hash manifest differs from official archive")

def verify_bundle(root):
    lines = (root / "SHA256SUMS.txt").read_text().splitlines()
    seen = set()
    for line in lines:
        sha, name = line.split(maxsplit=1)
        name = name.lstrip("*").replace(chr(92), "/")
        path = (root / name).resolve()
        if not path.is_relative_to(root) or name in seen or hashlib.sha256(path.read_bytes()).hexdigest() != sha:
            raise ValueError(f"Invalid bundle member: {name}")
        seen.add(name)
    if len(seen) != 134:
        raise ValueError("Expected 134 hashed members")
    manifest = load(root / "VPS_EXTRACTION_MANIFEST.json")
    if manifest["repo_head"] != PIN or {x["venue"] for x in manifest["sets"]} != VENUES or len(manifest["sets"]) != 12:
        raise ValueError("Unexpected manifest identity")
    return manifest

def verify_git_history(root, repo, manifest):
    for item in manifest["sets"]:
        base=root/"sets"/item["venue"]/item["date"]/f"race_{int(item['race']):02d}"
        for name, key in (("morning_input.json","morning_commit"),("predictionPre.json","prediction_pre_commit"),("expected_output.json","expected_commit")):
            blob=subprocess.check_output(["git","-C",str(repo),"show",f"{item[key]}:{item['dated_path']}"])
            if blob!=(base/name).read_bytes():
                raise ValueError(f"Historical blob mismatch: {item['venue']}/{name}")
    for path in (root/"dependencies"/"github-tracked").rglob("*"):
        if path.is_file():
            rel=path.relative_to(root/"dependencies"/"github-tracked").as_posix()
            blob=subprocess.check_output(["git","-C",str(repo),"show",f"{PIN}:{rel}"])
            if blob!=path.read_bytes() or blob!=(repo/rel).read_bytes():
                raise ValueError(f"Pinned dependency mismatch: {rel}")

def race_row(payload, race):
    rows = [x for x in payload["races"] if int(x["race"]) == race]
    if len(rows) != 1:
        raise ValueError("Race missing or duplicated")
    return rows[0]

def prediction(payload, race):
    row = race_row(payload, race)
    fields = {k: v for k,v in row.items() if k.lower().startswith("prediction")}
    if str(race) in (payload.get("preds") or {}):
        fields["preds"] = payload["preds"][str(race)]
    return fields

def eligible_raw(base, item, pre):
    deadline = race_row(pre, int(item["race"]))["deadline"]
    cutoff = min(datetime.fromisoformat(item["expected_committed_at"]),
                 datetime.fromisoformat(f"{item['date']}T{deadline}:00+09:00"))
    selected, excluded = {}, {}
    for path in sorted((base / "live_raw").glob("*.json")):
        doc = load(path)
        if path.name not in ALLOWED:
            excluded[path.name] = "not_prediction_input"
            continue
        if (doc["date"], doc["venue"], int(doc["race_no"])) != (item["date"], item["venue"], int(item["race"])):
            raise ValueError(f"raw identity mismatch: {path.name}")
        captured = datetime.fromisoformat(doc["fetched_at"])
        if captured >= cutoff:
            excluded[path.name] = "at_or_after_cutoff"
        else:
            selected[path.name] = path
    return cutoff.isoformat(), selected, excluded

def measured(command, cwd, timeout, env, temp):
    start = time.monotonic()
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        proc = subprocess.Popen(command, cwd=cwd, env=env, stdout=out, stderr=err, start_new_session=True)
        timed_out = False
        peak = 0
        cpu = {}
        while proc.poll() is None:
            if time.monotonic()-start >= timeout:
                timed_out = True
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()
                break
            try:
                parent=psutil.Process(proc.pid)
                members=[parent,*parent.children(recursive=True)]
            except psutil.Error:
                members=[]
            rss=0
            for member in members:
                try:
                    rss+=member.memory_info().rss
                    times=member.cpu_times()
                    cpu[member.pid]=max(cpu.get(member.pid,0),times.user+times.system)
                except psutil.Error:
                    pass
            peak=max(peak,rss)
            time.sleep(.02)
        def tail(f):
            f.seek(max(0, f.seek(0, 2)-6000))
            return f.read().decode("utf-8", errors="replace")
        return {"exit_code": proc.returncode, "timed_out": timed_out, "wall_seconds": round(time.monotonic()-start,3),
                "cpu_seconds_sampled":round(sum(cpu.values()),3),"peak_rss_mib_sampled":round(peak/1048576,2),
                "stdout": tail(out), "stderr": tail(err)}

def diff(a, b, path=()):
    if type(a) is not type(b):
        yield path
    elif isinstance(a, dict):
        for key in sorted(a.keys() | b.keys()):
            if key not in a or key not in b:
                yield path + (key,)
            else:
                yield from diff(a[key], b[key], path+(key,))
    elif isinstance(a, list):
        if len(a)!=len(b):
            yield path+("length",)
        for n,(x,y) in enumerate(zip(a,b)):
            yield from diff(x,y,path+(str(n),))
    elif a != b:
        yield path

# Only explicit timestamp keys are separated; all other differences are retained.
METADATA = {"generatedAt", "generated_at", "updatedAt", "updated_at", "computedAt", "computed_at"}
def category(path):
    # Historical records and post-race evaluations are audited separately,
    # never used to claim target prediction equality.
    if any(k in ("result_evaluation", "resultEvaluation") for k in path):
        return "result_evaluation"
    if "prediction_history" in path:
        return "prediction_history"
    if path and path[-1] in METADATA:
        return "timestamp_metadata"
    if "odds" in path:
        return "odds"
    if any(k.lower() in ("win","second","third","probabilities","probabilityreview","probabilityflow") for k in path):
        return "probability"
    if any("ticket" in k.lower() or k in ("ai","aiUpset","balance") for k in path):
        return "tickets"
    if any(k.lower().startswith("sab") for k in path):
        return "sab"
    return "other_including_diagnostics"

def commands(venue, date, race, data_root, race_live, temp, REPO):
    py = sys.executable
    automation = REPO / "automation"
    common = ["--date", date, "--race", str(race), "--data-root", str(data_root)]
    mapping = {
        "ashiya": [[py, str(automation / "apply_ashiya_live_v1.py"), *common, "--live-root", str(race_live)], [py, str(automation / "run_ashiya_v16_live.py"), *common]],
        "biwako": [[py, str(automation / "run_biwako_v1_2.py"), "--date", date, "--stage", "final", "--race", str(race), "--data-root", str(data_root), "--live-root", str(race_live)]],
        "fukuoka": [[py, str(automation / "run_fukuoka_v1.py"), "--date", date, "--stage", "final", "--race", str(race), "--data-root", str(data_root), "--live-root", str(race_live)]],
        "heiwajima": [[py, str(automation / "apply_heiwajima_live_v1.py"), *common, "--live-root", str(race_live)]],
        "karatsu": [[py, str(automation / "run_karatsu_v1_live.py"), *common, "--live-root", str(race_live)]],
        "kiryu": [[py, str(automation / "run_kiryu_v1.py"), "--date", date, "--stage", "live", "--race", str(race), "--data-root", str(data_root), "--live-root", str(race_live)]],
        "naruto": [[py, str(automation / "run_naruto_v5.py"), "--date", date, "--stage", "live", "--race", str(race), "--data-root", str(data_root), "--live-root", str(race_live)]],
        "omura": [[py, str(automation / "apply_omura_v1.py"), "--date", date, "--stage", "final", "--race", str(race), "--data-root", str(data_root), "--live-root", str(race_live)], [py, str(automation / "apply_omura_odds.py"), *common, "--live-root", str(race_live)]],
        "shimonoseki": [[py, str(automation / "apply_shimonoseki_live_v6_1.py"), *common, "--live-root", str(race_live)]],
        "toda": [[py, str(automation / "apply_toda_live_v5.py"), *common, "--live-root", str(race_live)]],
        "wakamatsu": [[py, str(automation / "run_wakamatsu_v2_3_live.py"), "--date", date, "--data-root", str(data_root)]],
        "tokoname": [[py, str(REPO / "scripts" / "stage_tokoname_predictions.py"), "--date", date, "--morning-root", str(temp / "morning"), "--live-root", str(temp / "live"), "--output-root", str(temp / "predictions"), "--races", str(race)]],
    }
    return mapping[venue]


def execute_adopted(repo,venue,date,race,morning,pre,raw,timeout):
    metrics=[]
    with tempfile.TemporaryDirectory(prefix=f"phase3-{venue}-") as tmp:
        temp = Path(tmp); data = temp / "data"; live = temp / "race_live" / f"{race:02d}"
        dated = data / "venues" / venue / f"{date.replace('-', '')}.json"
        dump(dated,pre); dump(dated.parent / "latest.json",pre)
        for dest in (live,temp/"live"/date/venue/f"{race:02d}",data/"live"/date/venue/f"{race:02d}"):
            dest.mkdir(parents=True)
            for n,value in raw.items():
                dump(dest/n,value)
        output_path = dated
        if venue == "tokoname":
            dump(temp/"morning"/"venues"/venue/dated.name,morning)
            output_path=temp/"predictions"/"venues"/venue/dated.name
            dump(output_path,pre); dump(output_path.parent/"latest.json",pre)
        # Block Python outbound network for historical runs, including child engines.
        # OS-level network isolation is additionally recommended for the full checkout.
        guard=temp/"offline"; guard.mkdir()
        (guard/"sitecustomize.py").write_text("import sys\ndef guard(event,args):\n if event in ('socket.connect','socket.getaddrinfo','socket.sendto'):\n  raise RuntimeError('phase3_offline_network_blocked')\nsys.addaudithook(guard)\n")
        env=os.environ.copy(); env["PYTHONPATH"]=str(guard); env["PYTHONDONTWRITEBYTECODE"]="1"
        invocations=commands(venue,date,race,data,live,temp,repo)
        if venue=="wakamatsu" and "tide.json" in raw:
            invocations=[[sys.executable,str(Path(__file__).with_name("phase3_wakamatsu_adapter.py")),
                          "--engine-root",str(repo),"--data-root",str(data),"--date",date,
                          "--race",str(race),"--tide",str(live/"tide.json")]]
        for invocation in invocations:
            metric=measured(invocation,repo,timeout,env,temp); metrics.append(metric)
            if metric["exit_code"] != 0:
                break
        actual=load(output_path)
    return actual,metrics


def replay(root, repo, item, timeout):
    venue, date, race = item["venue"], item["date"], int(item["race"])
    base = root / "sets" / venue / date / f"race_{race:02d}"
    pre = load(base / "predictionPre.json")
    expected = load(base / "expected_output.json")
    cutoff, raw, excluded = eligible_raw(base, item, pre)
    report = {"venue":venue,"date":date,"race":race,"cutoff":cutoff,"included":sorted(raw),"excluded":excluded,
              "missing_primary_raw":sorted(REQUIRED-raw.keys()),"metrics":[]}
    actual,metrics=execute_adopted(repo,venue,date,race,load(base/"morning_input.json"),pre,{n:load(p) for n,p in raw.items()},timeout)
    report["metrics"]=metrics
    a,b,c=prediction(actual,race),prediction(expected,race),prediction(pre,race)
    changes=list(diff(a,b)); buckets={}
    for path in changes:
        buckets.setdefault(category(path),[]).append("/".join(path))
    failed=any(m["exit_code"] != 0 for m in report["metrics"])
    forecast_categories=set(buckets)-{"timestamp_metadata","prediction_history","result_evaluation"}
    report.update(status="failed" if failed else "unchanged" if a==c else "updated",
                  forecast_payload_exact=(not failed and bool(a) and a!=c and not forecast_categories),
                  prediction_exact=bool(a) and not changes, daily_exact=actual==expected,
                  differs_from_pre=a!=c, diff_counts={k:len(v) for k,v in buckets.items()},
                  diff_paths={k:v[:80] for k,v in buckets.items()})
    if venue=="wakamatsu":
        # The official bundle does not contain a validated fresh tide payload.
        # A matching unavailable display is not proof of complete v3 replay.
        report["wakamatsu_v3_tide_verified"]="tide.json" in raw
    report["acceptance_candidate"]=(not failed and a!=c and bool(a) and not changes and not report["missing_primary_raw"]
                                    and (venue!="wakamatsu" or report["wakamatsu_v3_tide_verified"]))
    return report

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--bundle",type=Path,required=True,help="Extracted official bundle directory")
    ap.add_argument("--archive",type=Path,help="Original official ZIP, required for acceptance")
    ap.add_argument("--engine-root",type=Path,required=True)
    ap.add_argument("--output",type=Path,required=True)
    ap.add_argument("--timeout",type=int,default=180)
    ap.add_argument("--venues",nargs="+",choices=sorted(VENUES))
    ap.add_argument("--diagnostic-partial-checkout",action="store_true")
    args=ap.parse_args()
    root=args.bundle.resolve(); repo=args.engine_root.resolve(); manifest=verify_bundle(root)
    if args.archive:
        verify_archive(args.archive,root)
    if not args.diagnostic_partial_checkout:
        if args.archive is None:
            raise SystemExit("Original official archive required for acceptance")
        head=subprocess.check_output(["git","-C",str(repo),"rev-parse","HEAD"],text=True).strip()
        dirty=subprocess.check_output(["git","-C",str(repo),"status","--porcelain"],text=True).strip()
        if head!=PIN or dirty:
            raise SystemExit("A clean checkout at the pinned commit is required")
        verify_git_history(root,repo,manifest)
    results=[]
    for item in manifest["sets"]:
        if args.venues and item["venue"] not in args.venues:
            continue
        try:
            result=replay(root,repo,item,args.timeout)
        except Exception as exc:
            result={"venue":item["venue"],"status":"failed","error":f"{type(exc).__name__}: {exc}"}
        if args.diagnostic_partial_checkout:
            result["acceptance_candidate"]=False
        results.append(result)
        print(result["venue"],result["status"],result.get("prediction_exact"),flush=True)
        dump(args.output,{"pin":PIN,"diagnostic_only":args.diagnostic_partial_checkout,"results":results})
    return 0 if not args.diagnostic_partial_checkout and len(results)==12 and all(x.get("acceptance_candidate") for x in results) else 1

if __name__=="__main__":
    raise SystemExit(main())
