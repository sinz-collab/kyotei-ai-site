import hashlib,json,tempfile,unittest
from datetime import datetime
from pathlib import Path
from phase3_ashiya_bootstrap import plan
class Tests(unittest.TestCase):
    def test_windows_and_idempotency(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);(root/"venues/ashiya").mkdir(parents=True)
            date="2026-12-20"
            raw=json.dumps({"date":date,"venueId":"ashiya","races":[{"race":i,"deadline":f"{8+(i-1)//2:02d}:{30 if i%2 else 59:02d}"} for i in range(1,13)]}).encode()
            (root/"venues/ashiya/20261220.json").write_bytes(raw)
            p={"date":date,"origin":"shared_existing_morning","venues":{"ashiya":{"status":"shared_morning_ready","sha256":hashlib.sha256(raw).hexdigest()}}}
            (root/"phase3-morning-provenance.json").write_text(json.dumps(p))
            t=lambda s:plan(root,datetime.fromisoformat(date+"T"+s+":00+09:00"))
            self.assertEqual(t("07:30"),0);self.assertEqual(t("07:50"),1);self.assertEqual(t("08:26"),1);self.assertEqual(t("09:10"),1)
            (root/"phase3-ashiya-auto-1-request.json").write_text(json.dumps({"date":date}))
            self.assertEqual(t("08:00"),0);self.assertEqual(plan(root,datetime.fromisoformat(date+"T09:00:00+09:00"),{1}),1);self.assertEqual(t("10:50"),7);self.assertEqual(t("11:40"),7);self.assertEqual(t("14:30"),0)
            p["venues"]["ashiya"]["status"]="not_held";(root/"phase3-morning-provenance.json").write_text(json.dumps(p))
            self.assertEqual(t("10:50"),0)
if __name__=="__main__":unittest.main()
