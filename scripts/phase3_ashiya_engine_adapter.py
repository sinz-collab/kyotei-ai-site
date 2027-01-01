#!/usr/bin/env python3
"""Ashiya unchanged engine adapter. Refuses display-only records without separate verified official admission.
No public output; diagnostic artifact only. The gate producer must certify the official race page.
"""
import argparse, hashlib, json, math, re, subprocess
from datetime import datetime, timedelta
from pathlib import Path
from phase3_ashiya_schedule import effective_deadline
from zoneinfo import ZoneInfo

JST=ZoneInfo("Asia/Tokyo")
PIN="a53de8817a886852e1c5d94248c4169328303d7a"
def need(ok,message):
    if not ok: raise ValueError(message)
def stamp(s):
    t=datetime.fromisoformat(s.replace("Z","+00:00"))
    need(t.tzinfo is not None,"timezone missing")
    return t
def numeric(x):
    need(type(x) in (int,float) and math.isfinite(x),"measurement missing")
    return x
def lane_map(rows):
    need(isinstance(rows,list) and len(rows)==6,"six rows required")
    result={x["lane"]:x for x in rows}
    need(set(result)==set(range(1,7)),"lane identity")
    return result
def digest(raw):
    return hashlib.sha256(raw).hexdigest()
def documents(e,gate,morning,prov,now,source_sha):
    date,race=e["date"],e["race_no"]
    need(now.astimezone(JST).date().isoformat()==date and type(race) is int and 1<=race<=12,"not today's race")
    need(e.get("schema")==1 and e.get("venue")=="ashiya" and e.get("origin")=="official_venue_display_exhibition" and e.get("diagnostic_only") is True and e.get("prediction_input") is False and e.get("publishable") is False and e.get("archive_only") is False,"display source not eligible")
    need(morning.get("date")==date and morning.get("venueId")=="ashiya" and prov.get("date")==date and prov.get("origin")=="shared_existing_morning" and prov["venues"]["ashiya"]["status"]=="shared_morning_ready" and e["morning_commit"]==prov["source_commit"],"morning identity")
    row=next(x for x in morning["races"] if int(x["race"])==race)
    need(effective_deadline(date,race,row["deadline"],prov)==e["deadline"],"verified schedule correction mismatch")
    cutoff=stamp(date+"T"+e["deadline"]+":00+09:00")
    fetched=stamp(e["fetched_at"])
    need(stamp(prov["source_commit_time"])<=fetched<=now<cutoff and fetched>=cutoff-timedelta(minutes=25),"cutoff or provenance")
    # An independent, race-specific gate is required; a display-only record is not certification.
    need(gate.get("status")=="verified_official_race_conditions" and gate.get("venue")=="ashiya" and gate.get("date")==date and gate.get("race_no")==race and gate.get("deadline")==e["deadline"] and gate.get("official_deadline_verified") is True and gate.get("display_sha256")==source_sha,"official deadline/conditions not certified")
    need(type(gate.get("stabilizer")) is bool and type(gate.get("lap_shortened")) is bool,"safety state unknown")
    checked=stamp(gate["fetched_at"])
    need(fetched<=checked<=now<cutoff and now-checked<=timedelta(minutes=2),"official verification stale or after cutoff")
    need(re.fullmatch(r"[a-f0-9]{64}",gate.get("conditions_sha256","")) is not None,"official conditions hash required")
    b,o,m=map(lane_map,(e["before"],e["original"],row["racers"]))
    need(all(int(b[n]["player_id"])==int(m[n]["player_id"]) for n in b),"racer mismatch")
    need(sorted(x["exhibition_course"] for x in b.values())==list(range(1,7)),"exhibition course mismatch")
    need(all(re.fullmatch(r"F?0?\.\d{2}",x["start_raw"]) for x in b.values()),"ST invalid")
    st={n:numeric(x["start_time"]) for n,x in b.items()}
    need(all(st[n]==float(b[n]["start_raw"].replace("F","-")) for n in b),"ST numeric mismatch")
    times={n:numeric(x["exhibition_time"]) for n,x in o.items()}
    need(all(v>0 for v in times.values()),"invalid exhibition time")
    rank=lambda vals,v:1+sum(x<v for x in vals)
    racers=[];ex=[];original=[]
    for n in range(1,7):
        ident={"lane":n,"player_id":b[n]["player_id"],"exhibition_course":b[n]["exhibition_course"]}
        tilt=numeric(o[n]["tilt"])
        racers.append({**ident,"tilt":tilt})
        ex.append({**ident,"start_raw":b[n]["start_raw"],"start_time":st[n],"start_rank":rank(st.values(),st[n]),"exhibition_time":times[n],"exhibition_rank":rank(times.values(),times[n]),"exhibition_gap":round(times[n]-min(times.values()),2),"tilt":tilt})
        measured={k:numeric(o[n][k]) for k in ("turn_time","straight_time","exhibition_time")}
        need(all(x>0 for x in measured.values()),"invalid original time")
        lap=o[n].get("lap_time")
        if lap is not None:
            lap=numeric(lap)
            need(lap>0,"invalid lap time")
        original.append({**ident,**measured,"lap_time":lap})
    w=e["weather"]
    for k in ("weather","wind_direction_text"):need(isinstance(w[k],str) and w[k].strip(),"weather text missing")
    order=sorted(b,key=lambda n:b[n]["exhibition_course"])
    direct={"actual_entry":order,"entry_changed":order!=list(range(1,7)),"racers":racers,"weather":w["weather"],"wind_direction":w["wind_direction_text"],**{k:numeric(w[k]) for k in ("wind_speed","wave_height","air_temperature","water_temperature")},"stabilizer":gate["stabilizer"],"lap_shortened":gate["lap_shortened"]}
    envelope={"venue":"ashiya","date":date,"race_no":race,"deadline":e["deadline"],"source":"official_venue_source","fetched_at":fetched.astimezone(JST).isoformat(),"status":"complete","complete":True,"diagnostic_only":True}
    original_data={"entries":original}
    if any(x["lap_time"] is None for x in original):
        original_data["lap_time_missing"]=True
    return {name:{**envelope,"data":data} for name,data in (("direct.json",direct),("exhibition.json",{"entries":ex}),("original_exhibition.json",original_data))}

def main():
    p=argparse.ArgumentParser();p.add_argument("--engine-root",type=Path,required=True);p.add_argument("--evidence",type=Path,required=True);p.add_argument("--gate",type=Path,required=True);p.add_argument("--output",type=Path,required=True);a=p.parse_args()
    from phase3_replay import execute_adopted,prediction
    from phase3_shared_morning import guard_partial
    root=Path(__file__).resolve().parents[1]/"cloudflare-data"
    raw=a.evidence.read_bytes();e=json.loads(raw);gate=json.loads(a.gate.read_bytes());prov=json.loads((root/"phase3-morning-provenance.json").read_bytes())
    mraw=(root/"venues/ashiya"/(e["date"].replace("-","")+".json")).read_bytes()
    need(digest(mraw)==prov["venues"]["ashiya"]["sha256"],"morning hash mismatch")
    m=json.loads(mraw);guard_partial(m,"ashiya",e["date"],stamp(prov["source_commit_time"]),prov["venues"]["ashiya"],e["race_no"])
    head=subprocess.check_output(["git","-C",str(a.engine_root),"rev-parse","HEAD"],text=True).strip()
    need(head==PIN,"engine pin mismatch")
    raw_docs=documents(e,gate,m,prov,datetime.now(JST),digest(raw))
    cutoff=stamp(e["date"]+"T"+e["deadline"]+":00+09:00")
    budget=min(30,int((cutoff-datetime.now(JST)).total_seconds()/2))
    need(budget>=2,"not enough time before cutoff")
    # Adjust only the isolated runtime copy after immutable morning validation and official gate.
    next(r for r in m["races"] if int(r["race"])==e["race_no"])["deadline"]=e["deadline"]
    actual,metrics=execute_adopted(a.engine_root.resolve(),"ashiya",e["date"],e["race_no"],m,m,raw_docs,budget)
    need(datetime.now(JST)<cutoff,"engine finished after cutoff")
    need(len(metrics)==2 and all(x["exit_code"]==0 for x in metrics),"unchanged engine failed")
    out=prediction(actual,e["race_no"]);legacy=out.get("preds",{})
    need(legacy.get("active_prediction_stage")=="live" and legacy!=prediction(m,e["race_no"]).get("preds"),"LIVE output not applied")
    need(len(legacy.get("tickets") or [])==10,"normal ticket count mismatch")
    a.output.write_text(json.dumps({"date":e["date"],"venue":"ashiya","race":e["race_no"],"engine_commit":PIN,"diagnostic_only":True,"publishable":False,"prediction":out},ensure_ascii=False,allow_nan=False))
if __name__=="__main__":main()
