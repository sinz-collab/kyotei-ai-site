import unittest
from datetime import datetime
from phase3_wakamatsu_tide import valid,worker_json
from unittest.mock import patch
from types import SimpleNamespace
DAY="2026-12-23"
def at(t):return datetime.fromisoformat(DAY+"T"+t+":00+09:00")
def fixture():return {"status":"ok","fresh":True,"targetDate":DAY,"sourceDate":DAY,"sourceUrl":"https://tide.chowari.jp/40/401005/20852/","fetchedAt":at("14:40").isoformat(),"events":[{"date":DAY,"type":"high","time":"12:40","level":100},{"date":DAY,"type":"low","time":"18:30","level":10}]}
class TideTest(unittest.TestCase):
 def test_valid(self):self.assertEqual(len(valid(fixture(),DAY,at("15:00"),at("14:41"))),2)
 def test_early(self):
  with self.assertRaises(ValueError):valid(fixture(),DAY,at("15:10"),at("14:41"))
 def test_late(self):
  with self.assertRaises(ValueError):valid(fixture(),DAY,at("15:00"),at("15:00"))
 def test_date(self):
  a=fixture();a["sourceDate"]="2026-12-22"
  with self.assertRaises(ValueError):valid(a,DAY,at("15:00"),at("14:41"))
 def test_missing_extrema(self):
  a=fixture();a["events"]=a["events"][:1]
  with self.assertRaises(ValueError):valid(a,DAY,at("15:00"),at("14:41"))
class WorkerTransportTest(unittest.TestCase):
 @patch("phase3_wakamatsu_tide.subprocess.run")
 def test_valid_json(self,run):
  run.return_value=SimpleNamespace(stdout='{"verified":true}\n200')
  self.assertTrue(worker_json("https://example.invalid/schedule","x-probe-key","test")["verified"])
 @patch("phase3_wakamatsu_tide.subprocess.run")
 def test_denials(self,run):
  for response in ("error code: 1010\n403","upstream=403\n502","upstream=429\n502"):
   run.return_value=SimpleNamespace(stdout=response)
   with self.assertRaises(PermissionError):worker_json("https://example.invalid/schedule","x-probe-key","test")
if __name__=="__main__":unittest.main()
