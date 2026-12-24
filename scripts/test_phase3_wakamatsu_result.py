import unittest,json
from phase3_wakamatsu_result import identity,parse_result,ready_results,payout,run_results
from unittest.mock import patch
def tabs(kind,r=5,day="20261223"):
    h="".join(f"<a class='tab_race {'done' if n<=6 else 'not-yet'}{' selected' if n==r else ''}' data-day='{day}' data-race='{n}' data-req='{kind}' data-run='0'>{n}R</a>" for n in range(1,13))
    return "\n".join(f'$(".{k}", parent.document).html({json.dumps(v)});' for k,v in {"tab_race_list":h,"raceinfo_race":f"{r}R"}.items())
def detail():
    start="".join(f'<div class="suimen_div"><img class="boat" src="/cdn/sp/images/yosou/img_boat_{n}.png?ver=1.0.3"/><span class="item_st">.12</span><span class="item_kimari">{"逃げ" if n==1 else ""}</span></div>' for n in range(1,7))
    fin="".join(f'<tr><td>{i}</td><td>{n}</td><td><a class="racer-namelink" href="https://www.boatrace.jp/owpc/pc/data/racersearch/profile?toban={4000+n}">選手{n}</a><span class="item_time">1\'50"1</span></td>'+ (f'<td>{start}</td>' if i==1 else "")+"</tr>" for i,n in enumerate([1,2,4,5,3,6],1))
    return tabs("result")+"<table class='table_seiseki'><tr><th>着</th><th>枠</th><th>選手名タイム</th><th></th></tr>"+fin+"</table><table><tr><td>3連単</td><td>1-2-4</td><td>380円</td><td>1</td></tr></table>"
class ResultsTest(unittest.TestCase):
    def test_verified(self):
        racers=[{"lane":n,"player_id":4000+n,"name":f"選手{n}"} for n in range(1,7)]
        d=parse_result(detail(),"2026-12-23",5,racers,([1,2,4],380,1))
        self.assertEqual(d["order"],[1,2,4]);self.assertEqual(len(d["entries"]),6)
        with self.assertRaises(ValueError):parse_result(detail(),"2026-12-23",5,racers,([1,2,4],381,1))
        with self.assertRaises(ValueError):parse_result(detail(),"2026-12-24",5,racers,([1,2,4],380,1))
    def test_official_capsize(self):
        racers=[{"lane":n,"player_id":4000+n,"name":f"選手{n}"} for n in range(1,7)]
        h=detail().replace("<td>6</td><td>6</td>","<td>転</td><td>6</td>")
        d=parse_result(h,"2026-12-23",5,racers,([1,2,4],380,1))
        self.assertIsNone(d["entries"][-1]["place"])
        self.assertEqual(d["entries"][-1]["finish_status"],"転")
        with self.assertRaises(ValueError):parse_result(h.replace("<td>転</td>","<td>?</td>"),"2026-12-23",5,racers,([1,2,4],380,1))
        with self.assertRaises(ValueError):parse_result(h.replace("<td>3</td><td>4</td>","<td>転</td><td>4</td>"),"2026-12-23",5,racers,([1,2,4],380,1))
    def test_shared_source_denial_prevents_new_requests(self):
        day="2026-12-25";commit="a"*40
        card={"races":[{"race":1,"deadline":"15:00","racers":[]}]}
        guard=json.dumps({"date":day,"venue":"wakamatsu","morning_commit":commit,"status":"source_blocked"}).encode()
        with patch("phase3_wakamatsu_result.saved",return_value=False),patch("phase3_wakamatsu_result.r2",return_value=guard),patch("phase3_wakamatsu_result.read") as read:
            self.assertEqual(run_results(day,commit,card,1,1,continuous=False),{1})
            read.assert_not_called()
        with patch("phase3_wakamatsu_result.saved",return_value=True),patch("phase3_wakamatsu_result.r2") as r2,patch("phase3_wakamatsu_result.read") as read:
            self.assertEqual(run_results(day,commit,card,1,1,continuous=False),set())
            r2.assert_not_called();read.assert_not_called()
    def test_list_only_final(self):
        h=tabs("resultlist",1)+"<table><tr><th>レース</th><th>3連単</th><th>払戻金</th><th>人気</th><th>備考</th></tr><tr><td>5R</td><td>1-2-4</td><td>380円</td><td>1</td><td></td></tr><tr><td>7R</td><td>1-2-4</td><td>380円</td><td>1</td><td></td></tr></table>"
        self.assertEqual(ready_results(h,"2026-12-23"),{5:([1,2,4],380,1)})
if __name__=="__main__":unittest.main()
