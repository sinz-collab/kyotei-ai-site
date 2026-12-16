import tempfile
import unittest
from pathlib import Path
from phase3_r2_transport import Transport
from phase3_snapshot import stage,canonical
from test_phase3_snapshot import fixtures

class FakeTransport(Transport):
 def __init__(self):
    self.data={}
    self.base="https://example.invalid"
 def request(self,path,method="GET",body=None,limit=8*1024*1024):
    if method=="PUT":
        if path in self.data:return 409,b""
        self.data[path]=body
        return 201,b""
    if path.startswith("jobs?"):
        return 200,canonical({"jobs":[k for k in self.data if k.startswith("phase3/jobs/")],"cursor":None})
    return (200,self.data[path]) if path in self.data else (404,b"")

class TransportTest(unittest.TestCase):
 def test_historical_never_uploads(self):
    m,d=fixtures()
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp);job=stage(root,m,{k:canonical(v) for k,v in d.items()})
        t=FakeTransport()
        with self.assertRaisesRegex(ValueError,"historical"):t.upload_job(root,job)
        self.assertFalse(t.data)
 def test_independent_roundtrip_and_duplicate(self):
    m,d=fixtures()
    m.update(origin="independent_cloudflare",weather_observed_for_race=12,weather_observed_at="2026-12-15T20:36:00+09:00")
    d["direct.json"]["data"].update(wind_speed=1,wind_direction=2,wave_height=1,air_temperature=10,water_temperature=12,stabilizer=False,lap_shortened=False)
    with tempfile.TemporaryDirectory() as t1,tempfile.TemporaryDirectory() as t2:
        root=Path(t1);dest=Path(t2)
        job=stage(root,m,{k:canonical(v) for k,v in d.items()})
        t=FakeTransport();t.upload_job(root,job);t.upload_job(root,job)
        paths=t.download_jobs(dest,m["date"])
        self.assertEqual(len(paths),1)
        self.assertEqual(paths[0].read_bytes(),job.read_bytes())
 def test_no_other_namespace(self):
    with self.assertRaisesRegex(ValueError,"forbidden"):FakeTransport().write("production/file",b"x")

if __name__=="__main__":
 unittest.main()
