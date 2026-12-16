import unittest
from pathlib import Path
from types import SimpleNamespace

from phase3_snapshot import validate_tide
from phase3_wakamatsu_adapter import run_existing

DATE="2026-12-16"
DEADLINE="20:30"
ROOT=Path("/tmp/phase3-validation")
def fixture():
    return {"status":"ok","fresh":True,"sourceDate":DATE,"targetDate":DATE,
            "sourceUrl":"https://tide.chowari.jp/40/401005/20852/",
            "fetchedAt":DATE+"T19:00:00+09:00","events":[{"date":DATE,"type":"満潮","time":"20:00","level":100}]}

class WakamatsuTest(unittest.TestCase):
    def test_rejects_unverified_and_late_tide(self):
        tide=fixture();tide["fresh"]=False
        with self.assertRaisesRegex(ValueError,"unverified"):validate_tide(tide,DATE,DEADLINE)
        tide=fixture();tide["fetchedAt"]=DATE+"T20:30:00+09:00"
        with self.assertRaisesRegex(ValueError,"cutoff"):validate_tide(tide,DATE,DEADLINE)
    def test_injects_tide_into_existing_pipeline(self):
        tide=fixture(); original=lambda *_:self.fail("network publisher called")
        runner=SimpleNamespace(publish_v3=original)
        def pipeline(date,root):
            return {"completeLiveRaces":[12],"wakamatsuV3":runner.publish_v3(date,root)}
        runner.run_pipeline=pipeline
        def publisher(date,root,tide_provider):
            self.assertEqual(tide_provider(date),tide)
            return {"races":[{"race":12,"status":"ok"}]}
        self.assertEqual(run_existing(runner,publisher,lambda *_:None,ROOT,DATE,12,DEADLINE,tide)["completeLiveRaces"],[12])
        self.assertIs(runner.publish_v3,original)
    def test_rejects_unavailable_v3(self):
        runner=SimpleNamespace(publish_v3=lambda *_:None)
        runner.run_pipeline=lambda date,root:{"completeLiveRaces":[12],"wakamatsuV3":{"races":[{"race":12,"status":"unavailable"}]}}
        with self.assertRaisesRegex(RuntimeError,"unavailable"):
            run_existing(runner,lambda *_:None,lambda *_:None,ROOT,DATE,12,DEADLINE,fixture())

if __name__=="__main__":
    unittest.main()
