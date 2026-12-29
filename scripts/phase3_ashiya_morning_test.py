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
    def test_late_required_venue_does_not_block_other_venues(self):
        from unittest.mock import patch
        from phase3_shared_morning import main
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); out=root/"out"; date="2026-12-29"; sha="a"*40
            venues=[]
            for slug,deadline in (("karatsu","08:47"),("fukuoka","10:48")):
                rel=f"venues/{slug}/20261229.json"
                venues.append(dict(slug=slug,open=True,predictionAvailable=True,dataPath=rel,firstDeadline=deadline))
                src=root/"data"/rel;src.parent.mkdir(parents=True)
                doc=dict(venueId=slug,date=date,races=[dict(race=i,deadline=("10:20" if slug=="karatsu" and i>=3 else deadline),racers=[dict(lane=n,player_id=n,name=str(n)) for n in range(1,7)],prediction={"valid":True},**({"live":{"bad":True},"result":{"bad":True}} if slug=="karatsu" and i<=2 else {"live":{"bad":True}} if slug=="karatsu" and i==3 else {})) for i in range(1,13)])
                src.write_text(json.dumps(doc))
            (root/"data/manifest.json").write_text(json.dumps(dict(date=date,venues=venues)))
            with patch("sys.argv",["mirror","--source",str(root),"--commit",sha,"--date",date,"--output",str(out)]),patch("subprocess.check_output",side_effect=[sha,date+"T09:40:00+09:00"]):
                main()
            p=json.loads((out/"phase3-morning-provenance.json").read_text())
            v=p["venues"]["karatsu"]
            self.assertEqual(v["ready_races"],list(range(4,13)))
            self.assertEqual(v["blocked_races"],{"1":"source_commit_after_deadline","2":"source_commit_after_deadline","3":"unexpected_live_or_result"})
            self.assertEqual(p["venues"]["fukuoka"]["status"],"shared_morning_ready")
            from phase3_shared_morning import guard_partial
            card=json.loads((out/"venues/karatsu/20261229.json").read_text())
            for row in card["races"][:3]:
                self.assertNotIn("prediction",row);self.assertNotIn("live",row);self.assertNotIn("result",row)
            stamp=datetime.fromisoformat(date+"T09:40:00+09:00")
            guard_partial(card,"karatsu",date,stamp,v,4)
            with self.assertRaisesRegex(ValueError,"race_not_admitted"):
                guard_partial(card,"karatsu",date,stamp,v,1)
            card["races"][0]["live"]={"bad":True}
            with self.assertRaisesRegex(ValueError,"blocked_race_contains"):
                guard_partial(card,"karatsu",date,stamp,v,4)
            self.assertEqual((out/"venues/fukuoka/20261229.json").read_bytes(),(root/"data/venues/fukuoka/20261229.json").read_bytes())
if __name__=="__main__":unittest.main()
