#!/usr/bin/env python3
import hashlib, json, tempfile, unittest
from datetime import datetime
from pathlib import Path
from phase3_shadow_bootstrap import plan
class TestBootstrap(unittest.TestCase):
    def test_gate(self):
        with tempfile.TemporaryDirectory() as f:
            p=Path(f); (p/"venues/omura").mkdir(parents=True)
            date="2026-12-18"; raw=json.dumps({"races":[{"race":i,"deadline":f"{14+(i-1)//2:02d}:{30 if i%2==0 else 0:02d}"} for i in range(1,13)]}).encode()
            (p/"venues/omura/20261218.json").write_bytes(raw)
            def put(path,data): (p/path).write_text(json.dumps(data))
            prov={"date":date,"origin":"shared_existing_morning","venues":{"omura":{"status":"shared_morning_ready","sha256":hashlib.sha256(raw).hexdigest()}}}
            put("phase3-morning-provenance.json",prov); put("phase3-omura-day-live-request.json",{"date":"2026-12-17"})
            def run(t): return plan(p,datetime.fromisoformat(date+"T"+t+":00+09:00"))
            self.assertEqual(run("06:30"),"waiting_for_start_window")
            self.assertEqual(run("13:20"),"arm")
            self.assertEqual(run("13:56"),"arm")
            self.assertEqual(run("14:00"),"arm")
            self.assertEqual(run("17:00"),"arm")
            self.assertEqual(run("19:30"),"start_window_closed")
            put("phase3-omura-day-live-request.json",{"date":date,"engine_session":True,"scope":"shadow_first_verified_live_only"})
            self.assertEqual(run("13:20"),"already_armed")
            prov["venues"]["omura"]["sha256"]="bad";put("phase3-morning-provenance.json",prov)
            with self.assertRaises(ValueError):run("13:20")
            prov["venues"]["omura"]["status"]="not_held";put("phase3-morning-provenance.json",prov)
            self.assertEqual(run("13:20"),"not_held")
            prov["date"]="2026-12-17";put("phase3-morning-provenance.json",prov)
            self.assertEqual(run("13:20"),"morning_pending")
if __name__=="__main__": unittest.main()
