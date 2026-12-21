"""Synthetic parser tests only; never publish these values."""
import unittest
from phase3_ashiya_odds_result_session import parse_venue_odds
DATE="2026-12-22"
NAMES={i:f"選手{i}" for i in range(1,7)}
def fixture():
    h=['<a href="?page=group-odds-result.php&amp;day=20261222&amp;race=1&amp;kind=Odds1">3連単</a>']
    for i in range(1,7):
        h.append(f'<table class="par-table01 odds3Tan"><tr><td colspan="4">{NAMES[i]}</td></tr>')
        for si,j in enumerate(x for x in range(1,7) if x!=i):
            for ti,k in enumerate(x for x in range(1,7) if x not in (i,j)):
                h.append('<tr>')
                if si==0 and ti==0:h.append(f'<td class="chaku_1" rowspan="20">{i}</td>')
                if ti==0:h.append(f'<td class="chaku_2" rowspan="4">{j}</td>')
                h.append(f'<td class="chaku_3">{k}</td><td class="odds">12.3</td></tr>')
        h.append('</table>')
    return ''.join(h)
class VenueOdds(unittest.TestCase):
    def test_complete(self):
        d=parse_venue_odds(fixture(),DATE,1,NAMES)
        self.assertEqual(len(d),120)
        self.assertEqual(d["1-2-3"],12.3)
    def test_wrong_race(self):
        with self.assertRaises(ValueError):parse_venue_odds(fixture(),DATE,2,NAMES)
    def test_wrong_name(self):
        with self.assertRaises(ValueError):parse_venue_odds(fixture().replace("選手1","別人"),DATE,1,NAMES)
    def test_bad_odds(self):
        with self.assertRaises(ValueError):parse_venue_odds(fixture().replace("12.3","--",1),DATE,1,NAMES)
    def test_duplicate(self):
        with self.assertRaises(ValueError):parse_venue_odds(fixture().replace('class="chaku_3">4','class="chaku_3">3',1),DATE,1,NAMES)
if __name__=="__main__":unittest.main()
