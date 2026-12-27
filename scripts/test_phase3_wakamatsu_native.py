import json,unittest,subprocess
from pathlib import Path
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
    def test_actual_st_without_style(self):
        ids="<table><tr><th>級別/登録番号</th></tr>"+''.join(f"<tr><td>{n}</td><td>A1 {4000+n}</td></tr>" for n in range(1,7))+"</table>"
        header="<table><tr><th>今節平均 ST</th><th>スタート展示</th></tr>"
        raw=ids+header+''.join(f"<tr><td>{n}</td><td>{n}</td><td>選手{n}</td><td>.12</td><td>2.5</td>"+("<td>F.09 F.04 .07 .06 .23 .18</td>" if n==1 else "")+"</tr>" for n in range(1,7))+"</table>"
        code='import fs from "node:fs";import {parseBeforeRows} from "./cloudflare-collector/kyushu.mjs";console.log(JSON.stringify(parseBeforeRows(fs.readFileSync(0,"utf8"),"wakamatsu")));'
        root=Path(__file__).resolve().parent.parent
        parse=lambda h:json.loads(subprocess.check_output(["node","--input-type=module","-e",code],input=h,text=True,cwd=root))
        entries=parse(raw)
        self.assertEqual([e["start_time"] for e in entries],[-.09,-.04,.07,.06,.23,.18])
        self.assertTrue(all("start_style" not in e for e in entries))
        self.assertTrue(all("start_time" not in e for e in parse(raw.replace(" .18",""))))
    def test_original_explicit_unmeasured(self):
        head="<table><tr><th>枠</th><th>選手名</th><th>体重</th><th>チルト</th><th>展示タイム</th><th>一周</th><th>まわり足</th><th>直線</th></tr>"
        html=head+''.join(f"<tr><td>{n}</td><td>選手{n}</td><td>52.0</td><td>-0.5</td><td>6.85</td><td>--.--</td><td>5.42</td><td>-.--</td></tr>" for n in range(1,7))+"</table>"
        code='import fs from "node:fs";import {parseOriginalRows} from "./cloudflare-collector/kyushu.mjs";const h=fs.readFileSync(0,"utf8");console.log(JSON.stringify(parseOriginalRows(h,"wakamatsu",{allowPartial:process.argv[1]==="partial"})));'
        root=Path(__file__).resolve().parent.parent
        parse=lambda h,mode:json.loads(subprocess.check_output(["node","--input-type=module","-e",code,mode],input=h,text=True,cwd=root))
        self.assertEqual(parse(html,"complete"),[])
        entries=parse(html,"partial")
        self.assertEqual(len(entries),6)
        self.assertTrue(all(x["lap_time"] is None and x["straight_time"] is None and x["turn_time"]==5.42 for x in entries))
        self.assertEqual(parse(html.replace("--.--","unknown"),"partial"),[])
        self.assertEqual(parse(html.replace("5.42","-.--"),"partial"),[])
        complete=html.replace("--.--","36.9").replace("-.--","5.9")
        self.assertEqual(parse(complete,"complete"),parse(complete,"partial"))
if __name__=="__main__":unittest.main()
