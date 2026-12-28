import unittest
from datetime import timedelta
from phase3_fukuoka_session import cutoff,in_window,slot_at,match_original
class TestFukuoka(unittest.TestCase):
    def test_slots(self):
        c=cutoff("2026-12-28","15:00")
        for s in (25,10,5,2,1):
            self.assertEqual(slot_at(c-timedelta(minutes=s),c),s)
        self.assertIsNone(slot_at(c,c));self.assertIsNone(slot_at(c-timedelta(minutes=26),c))
        self.assertFalse(in_window(c,c))
    def test_original_gate(self):
        ex=[dict(lane=x,player_id=4000+x,exhibition_course=x,start_time=.1,exhibition_time=6.8,tilt=0) for x in range(1,7)]
        o=[dict(x,lap_time=37,turn_time=5.5,straight_time=7) for x in ex]
        n=dict(before=ex,original=o)
        self.assertEqual(match_original(n,ex),o)
        for k,v in (("player_id",9999),("lap_time",None),("exhibition_time",6.9)):
            bad=[dict(x) for x in o];bad[0][k]=v
            with self.assertRaises(ValueError):match_original(dict(before=ex,original=bad),ex)
        with self.assertRaises(ValueError):match_original(dict(before=ex,original=o[:5]),ex)
if __name__=="__main__":unittest.main()
