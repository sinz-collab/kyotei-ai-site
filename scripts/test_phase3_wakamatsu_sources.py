import unittest
from datetime import datetime,timedelta
from phase3_wakamatsu_sources import direct,identity,original
from phase3_wakamatsu_session import in_window, odds_slot
from bs4 import BeautifulSoup
from pathlib import Path
DAY="2026-12-23";IDS={i:4000+i for i in range(1,7)}
def fixture():
    schedule='<table><tr><th>レース</th>'+''.join(f'<td><a href="/owpc/pc/race/beforeinfo?rno={i}&jcd=20&hd=20261223">{i}R</a></td>' for i in range(1,13))+'</tr><tr><td>締切予定時刻</td>'+'<td>17:41</td>'*12+'</tr></table>'
    boats='<table><thead><tr><th>展示タイム</th><th>調整重量</th></tr></thead>'+''.join(f'<tbody><tr><td>{i}</td><td></td><td><a href="/owpc/pc/data/racersearch/profile?toban={4000+i}">選手{i}</a></td><td>52.0kg</td><td>6.7{i}</td><td>0.0</td><td></td><td></td><td>R</td></tr><tr><td>進入</td></tr><tr><td>0.0</td></tr><tr><td>着順</td></tr></tbody>' for i in range(1,7))+'</table>'
    sts='<table><tr><th>スタート展示</th></tr><tr><th>コース</th><th>並び</th><th>ST</th></tr>'+''.join(f'<tr><td>{i} .0{i}</td></tr>' for i in range(1,7))+'</table>'
    weather='<div class="weather1"><div class="is-windDirection"><div class="weather1_bodyUnitImage is-wind2"></div></div><div class="is-weather"><span class="weather1_bodyUnitLabelTitle">雨</span></div>'+''.join(f'<div class="{k}"><span class="weather1_bodyUnitLabelData">{v}</span></div>' for k,v in [('is-wind','1m'),('is-wave','1cm'),('is-direction','9.0℃'),('is-waterTemperature','12.0℃')])+'</div>'
    return '<li class="is-active">直前情報</li><h3>一般 1800m</h3>'+schedule+boats+sts+weather
class Tests(unittest.TestCase):
 def test_odds_slot_boundaries(self):
    self.assertEqual([odds_slot(x) for x in (1500,600,300,120,60)], [25,10,5,2,1])
    self.assertIsNone(odds_slot(15))
    self.assertIsNone(odds_slot(1501))
 def test_direct(self):
    d,e=direct(fixture(),DAY,1,"17:41",IDS);self.assertEqual(d["wind_direction"],2);self.assertEqual(len(e),6);self.assertEqual(e[0]["start_time"],.01);self.assertFalse(d["stabilizer"])
 def test_wrong_id(self):
    with self.assertRaises(ValueError):direct(fixture().replace("toban=4001","toban=4321"),DAY,1,"17:41",IDS)
 def test_wrong_date(self):
    with self.assertRaises(ValueError):direct(fixture().replace("20261223","20261222"),DAY,1,"17:41",IDS)
 def test_deadline_changed(self):
    with self.assertRaises(ValueError):direct(fixture(),DAY,1,"17:42",IDS)
 def test_wrong_venue(self):
    with self.assertRaises(ValueError):direct(fixture().replace("jcd=20","jcd=21"),DAY,1,"17:41",IDS)
 def test_late_cutoff(self):
    c=datetime.fromisoformat(DAY+"T17:41:00+09:00");self.assertTrue(in_window(c-timedelta(minutes=25),c));self.assertFalse(in_window(c,c));self.assertFalse(in_window(c-timedelta(minutes=26),c))
if __name__=="__main__":unittest.main()
