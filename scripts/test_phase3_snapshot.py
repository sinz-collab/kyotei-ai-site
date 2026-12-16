import tempfile
import unittest
from pathlib import Path
from phase3_replay import PIN
from phase3_snapshot import stage,open_job,canonical

def fixtures():
    rows=[{"lane":i,"player_id":4000+i} for i in range(1,7)]
    base={"venueId":"omura","date":"2026-12-15","races":[{"race":12,"deadline":"20:40","racers":rows}]}
    meta={"schema":1,"engine_commit":PIN,"origin":"historical_fixture","venue":"omura","date":"2026-12-15","race":12,"deadline":"20:40",
          "morning_captured_at":"2026-12-15T08:00:00+09:00","pre_captured_at":"2026-12-15T20:35:00+09:00"}
    raw={"venue":"omura","date":meta["date"],"race_no":12,"deadline":meta["deadline"],"complete":True,"status":"complete","fetched_at":"2026-12-15T20:37:00+09:00"}
    docs={"morning.json":base,"pre.json":base,"direct.json":{**raw,"data":{"racers":rows}},"exhibition.json":{**raw,"data":{"entries":rows}},"original_exhibition.json":{**raw,"data":{"entries":rows}}}
    return meta,docs

class SnapshotTest(unittest.TestCase):
    def check(self,meta,docs):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);job=stage(root,meta,{k:canonical(v) for k,v in docs.items()})
            self.assertEqual(open_job(root,job)[1],docs)
            self.assertEqual(job,stage(root,meta,{k:canonical(v) for k,v in docs.items()}))
            return len(list((root/"phase3"/"objects").rglob("*.gz")))
    def test_round_trip_and_dedup(self):
        self.assertLess(self.check(*fixtures()),5)
    def test_late(self):
        m,d=fixtures();d["direct.json"]["fetched_at"]="2026-12-15T20:40:00+09:00"
        with self.assertRaisesRegex(ValueError,"late"):self.check(m,d)
    def test_result_rejected(self):
        m,d=fixtures();d["result.json"]={}
        with self.assertRaisesRegex(ValueError,"unknown"):self.check(m,d)
    def test_racer_mismatch(self):
        m,d=fixtures();d["exhibition.json"]["data"]={"entries":[{"lane":i,"player_id":5000+i} for i in range(1,7)]}
        with self.assertRaisesRegex(ValueError,"racer_mismatch"):self.check(m,d)
    def test_incomplete_collector_snapshot(self):
        m,d=fixtures();del d["direct.json"]["status"]
        with self.assertRaisesRegex(ValueError,"raw_incomplete"):self.check(m,d)
    def test_independent_unknown_weather_rejected(self):
        m,d=fixtures();m["origin"]="independent_cloudflare"
        with self.assertRaisesRegex(ValueError,"unverified_weather"):self.check(m,d)
    def test_wakamatsu_requires_captured_tide(self):
        m,d=fixtures()
        m["venue"]="wakamatsu"
        for name,doc in d.items():
            if name in ("morning.json","pre.json"):doc["venueId"]="wakamatsu"
            else:doc["venue"]="wakamatsu"
        with self.assertRaisesRegex(ValueError,"verified_tide_required"):self.check(m,d)
        d["tide.json"]={"status":"ok","fresh":True,"sourceDate":m["date"],"targetDate":m["date"],
                       "sourceUrl":"https://tide.chowari.jp/40/401005/20852/","fetchedAt":m["date"]+"T20:39:00+09:00",
                       "events":[{"date":m["date"],"time":"20:00","type":"満潮","level":100}]}
        self.check(m,d)
    def test_tampered_object_rejected(self):
        m,d=fixtures()
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);job=stage(root,m,{k:canonical(v) for k,v in d.items()})
            next((root/"phase3"/"objects").rglob("*.gz")).write_bytes(b"garbage")
            with self.assertRaises(OSError):open_job(root,job)

if __name__=="__main__":
    unittest.main()
