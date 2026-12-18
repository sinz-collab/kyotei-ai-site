import hashlib,json,tempfile,unittest
from datetime import datetime
from pathlib import Path
from phase3_shared_morning import mirror_optional

class AshiyaMorningTests(unittest.TestCase):
    def test_isolated(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); out=root/"output"; date="2026-12-19"
            stamp=datetime.fromisoformat(date+"T07:00:00+09:00")
            relative="venues/ashiya/20261219.json"
            entry=dict(slug="ashiya",open=True,predictionAvailable=True,dataPath=relative)
            source=root/"data"/relative
            source.parent.mkdir(parents=True)
            racers=[{"lane":i} for i in range(1,7)]
            doc=dict(venueId="ashiya",date=date,races=[dict(race=i,deadline="10:00",racers=racers,prediction={"valid":True}) for i in range(1,13)])
            r=mirror_optional(entry.copy(),root,out,date,stamp)
            self.assertEqual(r["status"],"not_ready")
            source.write_text(json.dumps(doc))
            r=mirror_optional(entry.copy(),root,out,date,stamp)
            self.assertEqual(r["sha256"],hashlib.sha256(source.read_bytes()).hexdigest())
            self.assertEqual((out/relative).read_bytes(),source.read_bytes())
            self.assertEqual((out/"venues/ashiya/latest.json").read_bytes(),source.read_bytes())
            doc["races"][0]["live"]={"bad":True}
            source.write_text(json.dumps(doc))
            e=entry.copy(); r=mirror_optional(e,root,out,date,stamp)
            self.assertEqual(r["status"],"not_ready");self.assertFalse(e["open"])
            self.assertEqual(mirror_optional(dict(slug="ashiya",open=False),root,out,date,stamp)["status"],"not_held")
            self.assertFalse((out/"venues/omura").exists())
if __name__=="__main__":unittest.main()
