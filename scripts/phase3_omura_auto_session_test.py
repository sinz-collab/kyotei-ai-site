import unittest
from datetime import datetime, timedelta
from phase3_omura_auto_session import JST, run_race, source_identity, OtherGrade

DATE="2026-12-17"
SHA="a"*64
CUTOFF=datetime(2026,12,17,15,0,tzinfo=JST)


class SessionTests(unittest.TestCase):
    def setUp(self):
        self.now=CUTOFF-timedelta(seconds=75)
        self.generated=0
        self.calls=0
        self.e=dict(date=DATE,venue="omura",race_no=1,source="official_venue_source",
                    status="verified_source_evidence",engine_ready=False,content_sha256=SHA,
                    evidence_key=f"phase3/source-captures/{DATE}/omura/01/{SHA}.json",
                    deadline="15:00",fetched_at=self.now.isoformat())
        self.p=dict(date=DATE,venue="omura",race=1,evidence_sha256=SHA,
                    diagnostic_only=True,publishable=False,status="verified_engine_diagnostic")

    def clock(self):
        return self.now

    def sleep(self,s):
        self.now+=timedelta(seconds=s)

    def generate(self,r,e,c):
        self.generated+=1
        return self.p

    def run_one(self,source,preview=lambda *_:None,generate=None):
        return run_race(DATE,1,CUTOFF,clock=self.clock,sleep=self.sleep,source=source,
                        preview=preview,generate=generate or self.generate,interval=15)

    def test_delayed_data_and_no_duplicate(self):
        def source(r):
            self.calls+=1
            return None if self.calls<3 else self.e
        self.assertTrue(self.run_one(source))
        self.assertEqual(self.generated,1)
        self.assertTrue(self.run_one(lambda _:self.e,preview=lambda *_:self.p))
        self.assertEqual(self.generated,1)

    def test_cutoff_refuses(self):
        self.now=CUTOFF
        self.assertFalse(self.run_one(lambda _:self.e))
        self.assertEqual(self.generated,0)
        with self.assertRaises(ValueError):
            source_identity(self.e,DATE,1,self.now)

    def test_retry_transient(self):
        def broken(*_):
            self.generated+=1
            if self.generated==1:
                raise RuntimeError("transient")
            return self.p
        self.assertTrue(self.run_one(lambda _:self.e,generate=broken))
        self.assertEqual(self.generated,2)

    def test_mismatch_and_missing(self):
        for source in [lambda _: {**self.e,"race_no":2}, lambda _: None]:
            self.now=CUTOFF-timedelta(seconds=45)
            self.assertFalse(self.run_one(source))
        self.assertEqual(self.generated,0)

    def test_repair_other_grade_not_retried(self):
        def skip(*_):
            self.generated+=1
            raise OtherGrade()
        self.assertTrue(self.run_one(lambda _:self.e,generate=skip))
        self.assertEqual(self.generated,1)

    def test_revised_deadline_after_original(self):
        self.now=CUTOFF+timedelta(minutes=2)
        self.e.update(deadline="15:10",fetched_at=self.now.isoformat())
        self.assertTrue(run_race(DATE,1,CUTOFF,clock=self.clock,sleep=self.sleep,
            source=lambda _:self.e,preview=lambda *_:None,generate=self.generate,allow_revised_deadline=True))
        self.assertEqual(self.generated,1)

    def test_revised_deadline_closed(self):
        self.now=CUTOFF+timedelta(minutes=10)
        self.e.update(deadline="15:10",fetched_at=(self.now-timedelta(minutes=1)).isoformat())
        self.assertFalse(run_race(DATE,1,CUTOFF,clock=self.clock,sleep=self.sleep,
            source=lambda _:self.e,preview=lambda *_:None,generate=self.generate,allow_revised_deadline=True))
        self.assertEqual(self.generated,0)

    def test_exhausted_retries(self):
        def fail(*_):
            self.generated+=1
            raise RuntimeError("failure")
        self.assertFalse(self.run_one(lambda _:self.e,generate=fail))
        self.assertEqual(self.generated,3)


if __name__=="__main__":
    unittest.main()
