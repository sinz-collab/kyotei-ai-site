#!/usr/bin/env python3
"""Run adopted Python engines against validation R2 inputs without modifying them."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from pathlib import Path

import psutil


def request_json(url: str, key: str, method: str = "GET", body: dict | None = None) -> dict:
    separator = "&" if "?" in url else "?"
    url = f"{url}{separator}phase2_key={urllib.parse.quote(key)}"
    command = ["curl", "-fsS", "--max-time", "60", "-X", method, "-H", "content-type: application/json", url]
    if body is not None:
        command.extend(["--data-binary", "@-"])
    completed = subprocess.run(command, input=None if body is None else json.dumps(body, ensure_ascii=False), capture_output=True, text=True, timeout=70)
    if completed.returncode:
        raise RuntimeError(f"gateway_http_failed:{completed.returncode}:{completed.stderr[-500:]}")
    return json.loads(completed.stdout)


def run_measured(command: list[str], cwd: Path) -> dict:
    started = time.perf_counter()
    proc = subprocess.Popen(command, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    peak = 0
    cpu = {}
    while proc.poll() is None:
        try:
            members = [psutil.Process(proc.pid), *psutil.Process(proc.pid).children(recursive=True)]
        except psutil.Error:
            members = []
        rss = 0
        for member in members:
            try:
                rss += member.memory_info().rss
                current = member.cpu_times()
                cpu[member.pid] = max(cpu.get(member.pid, 0), current.user + current.system)
            except psutil.Error:
                pass
        peak = max(peak, rss)
        time.sleep(.005)
    stdout, stderr = proc.communicate()
    return {"exit_code": proc.returncode, "wall_ms": round((time.perf_counter() - started) * 1000, 1), "cpu_ms": round(sum(cpu.values()) * 1000, 1), "peak_rss_mib": round(peak / 1048576, 1), "stdout": stdout[-2000:], "stderr": stderr[-4000:]}


def command(venue: str, date: str, race: int, repo: Path, data: Path, live: Path) -> list[list[str]]:
    py, a = sys.executable, repo / "automation"
    common = ["--date", date, "--race", str(race), "--data-root", str(data)]
    table = {
        "karatsu": [[py, str(a / "run_karatsu_v1_live.py"), *common, "--live-root", str(live)]],
        "fukuoka": [[py, str(a / "run_fukuoka_v1.py"), "--date", date, "--stage", "final", "--race", str(race), "--data-root", str(data), "--live-root", str(live)]],
        "kiryu": [[py, str(a / "run_kiryu_v1.py"), "--date", date, "--stage", "live", "--race", str(race), "--data-root", str(data), "--live-root", str(live)]],
        "naruto": [[py, str(a / "run_naruto_v5.py"), "--date", date, "--stage", "live", "--race", str(race), "--data-root", str(data), "--live-root", str(live)]],
        "biwako": [[py, str(a / "run_biwako_v1_2.py"), "--date", date, "--stage", "final", "--race", str(race), "--data-root", str(data), "--live-root", str(live)]],
        "heiwajima": [[py, str(a / "apply_heiwajima_live_v1.py"), *common, "--live-root", str(live)]],
        "toda": [[py, str(a / "apply_toda_live_v5.py"), *common, "--live-root", str(live)]],
        "omura": [[py, str(a / "apply_omura_v1.py"), "--date", date, "--stage", "final", "--race", str(race), "--data-root", str(data), "--live-root", str(live)]],
        "shimonoseki": [[py, str(a / "apply_shimonoseki_live_v6_1.py"), *common, "--live-root", str(live)]],
        "ashiya": [
            [py, str(a / "apply_ashiya_live_v1.py"), *common, "--live-root", str(live)],
            [py, str(a / "run_ashiya_v16_live.py"), *common],
        ],
    }
    if venue in ("tokoname", "wakamatsu"):
        raise RuntimeError(f"{venue}_requires_vps_staging_adapter_not_in_extracted_active_source")
    return table[venue]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", required=True)
    parser.add_argument("--key", required=True)
    parser.add_argument("--date", required=True)
    parser.add_argument("--engine-root", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.engine_root = args.engine_root.resolve()
    jobs = request_json(f"{args.api}/jobs?date={args.date}", args.key)["jobs"]
    results = []
    batch_started = time.perf_counter()
    for job in jobs:
        identity = urllib.parse.urlencode({"date": args.date, "venue": job["venue"], "race": job["race"]})
        item = {"venue": job["venue"], "race": job["race"], "r2_ready_at": job.get("newest_uploaded"), "actions_started_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        try:
            fetched = request_json(f"{args.api}/input?{identity}", args.key)
            with tempfile.TemporaryDirectory(prefix="phase2-") as tmp:
                tmp = Path(tmp); data = tmp / "data"; live = tmp / "live"
                venue_dir = data / "venues" / job["venue"]; venue_dir.mkdir(parents=True)
                source_url = f"https://raw.githubusercontent.com/sinz-collab/kyotei-ai-data/main/data/venues/{job['venue']}/{args.date.replace('-', '')}.json"
                with urllib.request.urlopen(source_url, timeout=60) as response: payload = json.load(response)
                expected = next(r for r in payload["races"] if int(r["race"]) == job["race"]).get("prediction")
                for name in (f"{args.date.replace('-', '')}.json", "latest.json"):
                    (venue_dir / name).write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
                live.mkdir(parents=True)
                for kind, document in fetched["documents"].items():
                    (live / f"{kind}.json").write_text(json.dumps(document["value"], ensure_ascii=False), encoding="utf-8")
                metrics = []
                for invocation in command(job["venue"], args.date, job["race"], args.engine_root, data, live):
                    metric = run_measured(invocation, args.engine_root); metrics.append(metric)
                    if metric["exit_code"]: raise RuntimeError(metric["stderr"] or metric["stdout"])
                produced = json.loads((venue_dir / f"{args.date.replace('-', '')}.json").read_text(encoding="utf-8"))
                prediction = next(r for r in produced["races"] if int(r["race"]) == job["race"])["prediction"]
                item.update({"status": "complete", "json_exact": prediction == expected, "metrics": metrics, "published_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
                request_json(f"{args.api}/prediction", args.key, "PUT", {"venue": job["venue"], "date": args.date, "race": job["race"], "prediction": prediction, "timing": item})
        except Exception as exc:
            item.update({"status": "failed", "error": f"{type(exc).__name__}: {exc}"[:4000]})
        results.append(item)
    report = {"date": args.date, "jobs": len(jobs), "complete": sum(x["status"] == "complete" for x in results), "elapsed_ms": round((time.perf_counter() - batch_started) * 1000, 1), "results": results}
    args.output.parent.mkdir(parents=True, exist_ok=True); args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("date", "jobs", "complete", "elapsed_ms")}))
    return 0 if report["complete"] == report["jobs"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
