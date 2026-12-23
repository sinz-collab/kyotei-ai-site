import unittest
from pathlib import Path
from types import SimpleNamespace

from phase3_snapshot import validate_tide
from phase3_wakamatsu_adapter import run_existing,rc1_tide_view,rc1_report,attack_complete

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

class RC1TideTest(unittest.TestCase):
    def test_next_day_bracket(self):
        tide={"events":[{"date":DATE,"type":"high","time":"21:10","level":145},{"date":"2026-12-17","type":"low","time":"04:19","level":-12}]}
        result=rc1_tide_view(tide,DATE,"22:50")
        self.assertEqual([e["time"] for e in result["events"]],["21:10","28:19"])
        self.assertEqual([e["level"] for e in result["events"]],[145,-12])
    def test_reject_missing_bracket(self):
        with self.assertRaises(ValueError):rc1_tide_view(fixture(),DATE,DEADLINE)

class RC1CalmTest(unittest.TestCase):
    def test_consensus_uses_every_direction_and_retains_observation(self):
        view={"date":DATE,"races":[{"race":7,"direct":{"wind_direction":17,"wind_speed":0}}]}
        observed=[]
        def frozen(v,date):
            d=v["races"][0]["direct"];observed.append(d["wind_direction"])
            return {"races":[{"race":7,"status":"ok","rcHeadFlyProbabilityPct":31}]}
        out=rc1_report(SimpleNamespace(build_shadow_report=frozen),view,DATE,7)
        self.assertEqual(observed,list(range(1,17)))
        self.assertTrue(out["calmWindInvariant"])
        self.assertEqual(view["races"][0]["direct"],{"wind_direction":17,"wind_speed":0})
    def test_noninvariant_and_nonzero_refused(self):
        view={"date":DATE,"races":[{"race":7,"direct":{"wind_direction":17,"wind_speed":0}}]}
        def frozen(v,date):
            d=v["races"][0]["direct"]
            return {"races":[{"race":7,"status":"fallback" if d["wind_direction"]==17 else "ok","value":d["wind_direction"]}]}
        self.assertEqual(rc1_report(SimpleNamespace(build_shadow_report=frozen),view,DATE,7)["races"][0]["status"],"fallback")
        view["races"][0]["direct"]["wind_speed"]=1
        self.assertEqual(rc1_report(SimpleNamespace(build_shadow_report=frozen),view,DATE,7)["races"][0]["status"],"fallback")
    def test_fallback_is_not_complete(self):
        self.assertFalse(attack_complete({"lane1FlyProbabilityComparison":{"status":"fallback"}}))
if __name__=="__main__":
    unittest.main()
