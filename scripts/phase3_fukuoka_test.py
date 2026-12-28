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
    def test_verified_exceptional_result(self):
        # Synthetic parser fixture only; never uploaded to R2.
        from phase3_fukuoka_national import parse_result
        def tr(c):return "<tr>"+"".join("<td>"+str(x)+"</td>" for x in c)+"</tr>"
        def table(rs):return "<table>"+"".join(tr(r) for r in rs)+"</table>"
        header=["レース","1R"]+[f'<a href="/owpc/pc/race/raceresult?jcd=22&amp;hd=20261228&amp;rno={i}">{i}R</a>' for i in range(2,13)]
        finish=[["着","枠","ボートレーサー","レースタイム"]]+[[str(i) if i!=6 else "転",str(i),f"{4000+i} 選手{i}",""] for i in range(1,7)]
        html='<li class="is-active">結果</li>'+table([header,["締切予定時刻"]+["15:00"]*12])+table(finish)+table([["スタート情報"]]+[[f"{i}.10"] for i in range(1,7)])+table([["勝式","組番","払戻金","人気"],["3連単","1-2-3","¥1,000","1"],["","",""]])+table([["決まり手"],["逃げ"]])
        ids={i:4000+i for i in range(1,7)}
        d=parse_result(html,"2026-12-28",1,"15:00",ids)
        self.assertEqual(d["order"],[1,2,3]);self.assertIsNone(d["entries"][-1]["place"]);self.assertEqual(d["entries"][-1]["finish_status"],"転")
        with self.assertRaises(ValueError):parse_result(html,"2026-12-29",1,"15:00",ids)
if __name__=="__main__":unittest.main()
