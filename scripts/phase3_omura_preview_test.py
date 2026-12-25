import copy,itertools,unittest
from datetime import datetime
from phase3_omura_preview import prepare,PIN

class PreviewTest(unittest.TestCase):
    def fixture(self):
        date="2026-12-17"; sha="a"*64
        combo=[{"combo":"-".join(x),"probability":100/120} for x in itertools.permutations("123456",3)]
        maps={k:{str(i):100/6 for i in range(1,7)} for k in ("win","second","third")}
        final={**maps,"phase":"final","finalPredictionStatus":"complete","sab":"A",
               "tickets":combo[:10],"flyPrediction":{"tickets":combo[20:30]},
               "omuraAttack":{"headFlyProbability":40,"completeFlyProbability":12},
               "trifectaProbabilities":{"ordered":combo}}
        d={"diagnostic_only":True,"publishable":False,"passed":True,"identity_verified":True,
           "cutoff_verified":True,"engine_applied":True,"date":date,"race":1,
           "evidence_sha256":sha,"evidence_key":f"phase3/source-captures/{date}/omura/01/{sha}.json",
           "engine_commit":PIN,"morning_commit":"b"*40,"deadline":"14:58",
           "source_fetched_at":date+"T14:40:00+09:00","missing":["odds"],
           "prediction":{"predictionFinal":final}}
        return d, datetime.fromisoformat(date+"T14:45:00+09:00")
    def test_ready_preview_not_publishable(self):
        d,t=self.fixture(); out=prepare(d,t)
        self.assertEqual(out["trifecta_count"],120)
        self.assertEqual(len(out["normal"]),10)
        self.assertEqual(len(out["fly"]),10)
        self.assertFalse(out["publishable"])
    def test_preserve_engine_pass_grade(self):
        d,t=self.fixture()
        d["prediction"]["predictionFinal"]["sab"]="見"
        self.assertEqual(prepare(d,t)["sab"],"見")
        d["prediction"]["predictionFinal"]["sab"]="unknown"
        with self.assertRaises(ValueError):prepare(d,t)
    def test_refuse(self):
        d,t=self.fixture()
        with self.assertRaises(ValueError):
            prepare(d,t.replace(minute=58))
        for mutate in (
            lambda x:x.update(publishable=True),
            lambda x:x.update(evidence_key="wrong"),
            lambda x:x.update(engine_commit="b"*40),
            lambda x:x.update(source_fetched_at="2026-12-17T14:59:00+09:00"),
            lambda x:x["prediction"]["predictionFinal"]["tickets"].pop(),
            lambda x:x["prediction"]["predictionFinal"]["trifectaProbabilities"]["ordered"].pop(),
            lambda x:x["prediction"]["predictionFinal"]["omuraAttack"].update(completeFlyProbability=90)
        ):
            b=copy.deepcopy(d);mutate(b)
            with self.assertRaises(ValueError):prepare(b,t)

if __name__=="__main__":unittest.main()
