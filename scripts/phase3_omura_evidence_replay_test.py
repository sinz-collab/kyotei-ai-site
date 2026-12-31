import copy
import unittest
from datetime import datetime
from phase3_omura_evidence_replay import documents

class OmuraDateTests(unittest.TestCase):
    def fixture(self, date, race):
        rows = [{"lane": n, "player_id": 4000+n, "exhibition_course": 7-n,
                 "start_raw": ".12", "exhibition_time": 6.72, "lap_time": 36.1,
                 "turn_time": 5.7, "straight_time": 7.1, "tilt": 0}
                for n in range(1, 7)]
        morning = {"venueId": "omura", "date": date, "races": [
            {"race": race, "deadline": "14:58", "racers": rows}]}
        evidence = {"date": date, "venue": "omura", "race_no": race,
                    "source": "official_venue_source", "status": "verified_source_evidence",
                    "engine_ready": False, "deadline": "14:58",
                    "fetched_at": date+"T14:45:00+09:00", "source_updated_at": date+"T14:44:00+09:00",
                    "entries": copy.deepcopy(rows), "stabilizer": False, "shortened_laps": None,
                    "weather": {"condition": "晴", "wind_direction": "北", "relative_wind": "向風",
                                "air_c": 10, "water_c": 14, "wave_cm": 1, "wind_mps": 2}}
        return evidence, morning, datetime.fromisoformat(date+"T08:00:00+09:00")

    def test_all_races_dates(self):
        for date in ("2026-12-16", "2026-12-17", "2027-01-01"):
            for race in range(1, 13):
                with self.subTest(date=date, race=race):
                    e, m, stamp = self.fixture(date, race)
                    raw = documents(e, m, stamp, race, date)
                    self.assertTrue(all(x["date"] == date and x["race_no"] == race and
                                        x["diagnostic_only"] for x in raw.values()))
                    direct = raw["direct.json"]["data"]
                    self.assertEqual(direct["actual_entry"], [6,5,4,3,2,1])
                    self.assertIs(direct["stabilizer"], False)
                    self.assertNotIn("shortened_laps", direct)

    def test_stabilizer_missing_lap(self):
        date = "2026-12-17"
        e, m, stamp = self.fixture(date, 1)
        e["stabilizer"] = True
        for row in e["entries"]:
            row["lap_time"] = None
        raw = documents(e, m, stamp, 1, date)
        original = raw["original_exhibition.json"]
        self.assertIs(original["complete"], False)
        self.assertEqual(original["status"], "partial")
        self.assertTrue(all(r["lap_time"] is None and r["turn_time"] == 5.7 for r in original["data"]["entries"]))
        self.assertTrue(raw["exhibition.json"]["complete"])
        e["stabilizer"] = False
        with self.assertRaises(ValueError):
            documents(e, m, stamp, 1, date)

    def test_verified_deadline_revision(self):
        date = "2026-12-17"
        e,m,stamp = self.fixture(date, 1)
        sha = "a"*64
        e.update(deadline="15:10", fetched_at=date+"T15:00:00+09:00",
                 source_updated_at=date+"T14:59:00+09:00", content_sha256=sha,
                 evidence_key=f"phase3/source-captures/{date}/omura/01/{sha}.json")
        raw=documents(e,m,stamp,1,date,allow_revised_deadline=True)
        self.assertEqual(raw["direct.json"]["deadline"],"15:10")
        self.assertEqual(m["races"][0]["deadline"],"14:58")
        e["fetched_at"]=date+"T15:10:00+09:00"
        with self.assertRaises(ValueError):
            documents(e,m,stamp,1,date,allow_revised_deadline=True)

    def test_reject_mismatches(self):
        date = "2026-12-17"
        for mutate in (
            lambda e,m: e.update(date="2026-12-16"),
            lambda e,m: m.update(date="2026-12-16"),
            lambda e,m: e.update(deadline="14:59"),
            lambda e,m: e.update(race_no=2),
            lambda e,m: e.update(fetched_at=date+"T14:58:00+09:00"),
            lambda e,m: e.update(fetched_at=date+"T14:32:00+09:00"),
            lambda e,m: e["entries"][0].update(player_id=9999),
            lambda e,m: e["entries"][0].update(exhibition_course=1),
            lambda e,m: e.update(engine_ready=True),
        ):
            e,m,stamp = self.fixture(date, 1)
            mutate(e,m)
            with self.assertRaises(ValueError):
                documents(e,m,stamp,1,date)

if __name__ == "__main__":
    unittest.main()
