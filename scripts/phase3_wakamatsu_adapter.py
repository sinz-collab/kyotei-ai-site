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
    import run_wakamatsu_v2_3_live as runner
    from publish_wakamatsu_v3 import publish_v3
    from wakamatsu_v3_live import validate_tide_payload
    tide=json.loads(a.tide.read_text())
    report=run_existing(runner,publish_v3,validate_tide_payload,data,a.date,a.race,deadline,tide)
    print(json.dumps(report,ensure_ascii=False))

if __name__=="__main__":
    main()
