import json,unittest
from phase3_wakamatsu_native import venue_identity
def fixture(day="20261223",r=4,deadline="19:03",state="not-yet"):
    tabs="".join(f"<a class='tab_race {state if n==r else 'not-yet'}{' selected' if n==r else ''}' data-day='{day}' data-race='{n}' data-req='cyokuzen' data-run='0'>{n}R</a>" for n in range(1,13))
    fields={"tab_race_list":tabs,"raceinfo_race":f"{r}R","raceinfo_dento":f'<dt class="raceinfo_dento_title">締切時刻</dt><dd class="raceinfo_dento_time">{deadline}</dd>'}
    return "\n".join(f'$(".{key}", parent.document).html({json.dumps(value,ensure_ascii=False)});' for key,value in fields.items())
class VenueIdentityTest(unittest.TestCase):
    def test_deadline(self):self.assertEqual(venue_identity(fixture(),"2026-12-23",4),("19:03",False))
    def test_delayed(self):self.assertEqual(venue_identity(fixture(deadline="19:13"),"2026-12-23",4),("19:13",False))
    def test_closed(self):self.assertEqual(venue_identity(fixture(state="done"),"2026-12-23",4),("19:03",True))
    def test_closed_missing_deadline(self):self.assertEqual(venue_identity(fixture(state="done").replace("締切時刻","確定"),"2026-12-23",4),(None,True))
    def test_open_missing_deadline(self):
        with self.assertRaises(ValueError):venue_identity(fixture().replace("締切時刻","確定"),"2026-12-23",4)
    def test_wrong_day(self):
        with self.assertRaises(ValueError):venue_identity(fixture(),"2026-12-24",4)
    def test_wrong_race(self):
        with self.assertRaises(ValueError):venue_identity(fixture(),"2026-12-23",5)
if __name__=="__main__":unittest.main()
