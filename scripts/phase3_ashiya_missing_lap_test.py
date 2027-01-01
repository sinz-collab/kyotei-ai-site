import copy
import unittest
from datetime import datetime
from phase3_ashiya_engine_adapter import documents

class AshiyaMissingLapTest(unittest.TestCase):
    def setUp(self):
        d="2027-01-01"; sha="a"*40
        self.now=datetime.fromisoformat(d+"T11:20:00+09:00")
        self.morning={"date":d,"venueId":"ashiya","races":[{"race":7,"deadline":"11:31","racers":[{"lane":i,"player_id":4000+i} for i in range(1,7)]}]}
        self.prov={"date":d,"origin":"shared_existing_morning","source_commit":sha,"source_commit_time":d+"T07:00:00+09:00","venues":{"ashiya":{"status":"shared_morning_ready"}}}
        self.e={"schema":1,"venue":"ashiya","date":d,"race_no":7,"deadline":"11:31","morning_commit":sha,"fetched_at":d+"T11:19:00+09:00","origin":"official_venue_display_exhibition","diagnostic_only":True,"prediction_input":False,"publishable":False,"archive_only":False,
                "before":[{"lane":i,"player_id":4000+i,"exhibition_course":i,"start_raw":".10","start_time":.10} for i in range(1,7)],
                "original":[{"lane":i,"tilt":0,"exhibition_time":6.7,"lap_time":None,"turn_time":5.5,"straight_time":7.05} for i in range(1,7)],
                "weather":{"weather":"晴","wind_direction_text":"北","wind_speed":2,"wave_height":3,"air_temperature":8,"water_temperature":12}}
        self.g={"status":"verified_official_race_conditions","venue":"ashiya","date":d,"race_no":7,"deadline":"11:31","official_deadline_verified":True,"display_sha256":"b"*64,"conditions_sha256":"c"*64,"stabilizer":True,"lap_shortened":False,"fetched_at":d+"T11:19:30+09:00"}
    def docs(self):
        return documents(self.e,self.g,self.morning,self.prov,self.now,"b"*64)
    def test_all_missing(self):
        raw=copy.deepcopy(self.e)
        d=self.docs()["original_exhibition.json"]["data"]
        self.assertTrue(d["lap_time_missing"])
        self.assertTrue(all(x["lap_time"] is None and x["straight_time"]==7.05 for x in d["entries"]))
        self.assertEqual(self.e,raw)
    def test_full_data(self):
        for x in self.e["original"]:x["lap_time"]=37.12
        d=self.docs()["original_exhibition.json"]["data"]
        self.assertNotIn("lap_time_missing",d)
        self.assertTrue(all(x["lap_time"]==37.12 for x in d["entries"]))
    def test_reject_other_missing(self):
        for k in ("exhibition_time","turn_time","straight_time"):
            before=self.e["original"][0][k]
            self.e["original"][0][k]=None
            with self.assertRaises(ValueError):self.docs()
            self.e["original"][0][k]=before
    def test_reject_after_cutoff(self):
        self.now=datetime.fromisoformat("2027-01-01T11:31:00+09:00")
        with self.assertRaises(ValueError):self.docs()
    def test_reject_wrong_identity(self):
        self.e["before"][0]["player_id"]=9999
        with self.assertRaises(ValueError):self.docs()
if __name__=="__main__":unittest.main()
