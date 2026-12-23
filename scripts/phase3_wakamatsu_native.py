"""Validate Wakamatsu venue source independently of the nationwide endpoint."""
import json,re,subprocess
from bs4 import BeautifulSoup
from phase3_wakamatsu_sources import need,number,original
from phase3_ashiya_odds_result_session import norm,txt,rows
DIRECTIONS="北 北北東 北東 東北東 東 東南東 南東 南南東 南 南南西 南西 西南西 西 西北西 北西 北北西 無風".split()
def js_field(html,name):
    p=r'\$\("\.'+re.escape(name)+r'",\s*parent\.document\)\.html\(("(?:\\.|[^"\\])*")\);'
    v=re.findall(p,html);need(len(v)==1,"native "+name+" identity")
    return json.loads(v[0])
def venue_identity(html,day,r):
    s=BeautifulSoup(js_field(html,"tab_race_list"),"html.parser");a=s.select("a.tab_race")
    need(len(a)==12 and [x.get("data-race") for x in a]==[str(n) for n in range(1,13)],"native race list")
    need(all(x.get("data-day")==day.replace("-","") and x.get("data-req")=="cyokuzen" and x.get("data-run")=="0" for x in a),"native race day mismatch")
    selected=s.select("a.tab_race.selected");need(len(selected)==1 and selected[0].get("data-race")==str(r) and js_field(html,"raceinfo_race")==f"{r}R","native selected race mismatch")
    state=selected[0].get("class",[]);need(sum(x in state for x in ("done","not-yet"))==1,"native terminal state unknown")
    d=BeautifulSoup(js_field(html,"raceinfo_dento"),"html.parser");title=d.select(".raceinfo_dento_title");times=d.select(".raceinfo_dento_time")
    verified=len(title)==1 and txt(title[0])=="締切時刻" and len(times)==1 and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",txt(times[0]))
    if "done" in state and not verified:return None,True
    need(verified,"native deadline invalid")
    return txt(times[0]),"done" in state
def venue_direct(html,day,r,deadline,ids,root,stamp):
    from phase3_wakamatsu_tide import cutoff
    verified,done=venue_identity(html,day,r);need(verified==deadline and not done and stamp<cutoff(day,deadline),"native race closed or deadline changed")
    s=BeautifulSoup(html,"html.parser")
    code='import fs from "node:fs";import {parseBeforeRows} from "./cloudflare-collector/kyushu.mjs";console.log(JSON.stringify(parseBeforeRows(fs.readFileSync(0,"utf8"),"wakamatsu")));'
    before=json.loads(subprocess.check_output(["node","--input-type=module","-e",code],input=html,text=True,cwd=root,timeout=10))
    need(len(before)==6 and {x["lane"]:x.get("player_id") for x in before}==ids,"native registration mismatch")
    need(sorted(x.get("exhibition_course",0) for x in before)==list(range(1,7)) and all(type(x.get("start_time")) in (float,int) for x in before),"native start exhibition incomplete")
    tables=[t for t in s.find_all("table") if all(k in txt(t) for k in ("展示タイム","体重","チルト","前走成績"))];need(len(tables)==1,"native direct table")
    part_tables=[t for t in s.find_all("table") if "部品交換" in txt(t)];need(len(part_tables)==1,"native parts table")
    parts={}
    for row in rows(part_tables[0]):
        if len(row)>=3 and re.fullmatch("[1-6]",txt(row[0])):
            lane=int(txt(row[0]));need(lane not in parts,"duplicate parts lane")
            parts[lane]=(txt(row[1]),[x.strip() for x in row[2].stripped_strings if x.strip()])
    need(set(parts)==set(ids),"native parts coverage")
    boats={};ex=[]
    for body in tables[0].find_all("tbody",recursive=False):
        rr=rows(body)
        if not rr or not rr[0] or not re.fullmatch("[1-6]",txt(rr[0][0])):continue
        a=rr[0];lane=int(txt(a[0]));need(len(a)>=5 and lane not in boats,"native direct row")
        name=a[1].get_text(" ",strip=True);n=next(x for x in before if x["lane"]==lane)
        need(norm(name)==norm(n["name"])==parts[lane][0],"native racer name mismatch")
        b={"lane":lane,"player_id":ids[lane],"name":name,"weight":number(txt(a[3]),r"[0-9]+(?:\.\d+)?"),"tilt":number(txt(a[4]),r"-?\d+(?:\.\d+)?"),"parts_exchange":parts[lane][1],"withdrawn":False}
        et=number(txt(a[2]),r"[5-8]\.\d{2}")
        if len(rr)>1 and rr[1] and re.fullmatch(r"\d+(?:\.\d+)?",txt(rr[1][0])):b["weight_adjustment"]=float(txt(rr[1][0]))
        boats[lane]=b;ex.append({"lane":lane,"player_id":ids[lane],"name":name,"exhibition_course":n["exhibition_course"],"start_raw":n["start_raw"],"start_time":n["start_time"],"exhibition_time":et,"tilt":b["tilt"]})
    need(set(boats)==set(ids),"six native direct boats required")
    ex.sort(key=lambda x:x["exhibition_course"])
    rank=lambda key,v:1+sum(x[key]<v for x in ex)
    for x in ex:x.update(start_rank=rank("start_time",x["start_time"]),exhibition_rank=rank("exhibition_time",x["exhibition_time"]),exhibition_gap=round(x["exhibition_time"]-min(y["exhibition_time"] for y in ex),2))
    wx=s.select("table.tbl_suimen");obs=s.select("h2.suimen_ttl");need(len(wx)==len(obs)==1,"native weather absent")
    label=txt(obs[0]);m=re.fullmatch(r"水面気象状況[:：](\d{1,2})R終了時点",label)
    if m:need(1<=int(m[1])<r,"weather after target race")
    else:
        m=re.fullmatch(r"水面気象状況[:：](\d{1,2}):(\d{2})現在",label)
        need(m is not None and int(m[1])<24 and int(m[2])<60,"native weather timestamp unknown")
        need(stamp.astimezone(cutoff(day,deadline).tzinfo).strftime("%H:%M")>=f"{int(m[1]):02d}:{int(m[2]):02d}","future weather")
    def cell(n):
        a=wx[0].select("td.col"+str(n));need(len(a)==1,"native weather column");return txt(a[0])
    direction=re.match(r"^([^()（）]+)(?:[（(].*[）)])?$",cell(2));need(direction is not None and direction[1] in DIRECTIONS,"native wind direction unknown")
    condition=cell(1);need(condition not in ("","-","—"),"native weather condition missing")
    flags=BeautifulSoup(js_field(html,"raceinfo_subBlock"),"html.parser").get_text(" ",strip=True)
    need(not re.search(r"安定板\s*(?:非使用|不使用|使用なし|なし)",flags),"ambiguous stabilizer")
    order=[x["lane"] for x in ex]
    d={"racers":[boats[i] for i in range(1,7)],"actual_entry":order,"entry_changed":order!=list(range(1,7)),"weather":"曇り" if condition=="くもり" else condition,"wind_direction":DIRECTIONS.index(direction[1])+1,"wind_speed":number(cell(3),r"\d+(?:\.\d+)?m"),"wave_height":number(cell(4),r"\d+(?:\.\d+)?cm"),"air_temperature":number(cell(5),r"-?\d+(?:\.\d+)?(?:℃|°C)"),"water_temperature":number(cell(6),r"-?\d+(?:\.\d+)?(?:℃|°C)"),"stabilizer":"安定板" in flags,"lap_shortened":bool(re.search(r"周回短縮|2周|1200m",flags))}
    return d,ex
