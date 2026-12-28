#!/usr/bin/env python3
"""Fukuoka isolated session: separate LIVE/engine, odds, results; no production writes."""
import copy,hashlib,json,os,re,subprocess,sys,tempfile,time,threading
from datetime import datetime,timedelta
from pathlib import Path
from phase3_wakamatsu_tide import ROOT,now,cutoff,r2,worker_json
def need(ok,msg):
    if not ok:raise ValueError(msg)
PIN="08c69cf039a56d159eeec48e4f684a1f5896ff21"
SLOTS=(25,10,5,2,1)
def encode(d):return json.dumps(d,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
def morning(day):
    root=ROOT/"cloudflare-data";p=json.loads((root/"phase3-morning-provenance.json").read_bytes())
    need(p.get("date")==day and p.get("origin")=="shared_existing_morning","morning not current")
    v=p["venues"]["fukuoka"]
    if v["status"]=="not_held":return None
    need(v["status"]=="shared_morning_ready","morning not verified")
    raw=(root/"venues"/"fukuoka"/(day.replace("-","")+".json")).read_bytes()
    need(hashlib.sha256(raw).hexdigest()==v["sha256"],"morning hash")
    card=json.loads(raw);need(card["date"]==day and card["venueId"]=="fukuoka" and [r["race"] for r in card["races"]]==list(range(1,13)),"morning identity")
    return p["source_commit"],card
def in_window(t,c):return c-timedelta(minutes=25)<=t<c
def slot_at(t,c):
    remain=(c-t).total_seconds()
    if not 0<remain<=1500:return None
    return min(s for s in SLOTS if remain<=s*60)
def match_original(native,entries):
    b={x["lane"]:x for x in native["before"]};e={x["lane"]:x for x in entries};o=native["original"]
    need(len(b)==len(e)==len(o)==6 and {x["lane"] for x in o}==set(e)==set(b),"original missing")
    out=[]
    for x in o:
        n=b[x["lane"]];v=e[x["lane"]]
        need(x.get("player_id")==n.get("player_id")==v["player_id"] and n.get("exhibition_course")==v["exhibition_course"] and n.get("start_time")==v["start_time"] and x.get("exhibition_time")==v["exhibition_time"] and x.get("tilt")==v["tilt"],"original identity/time mismatch")
        need(all(isinstance(x.get(k),(int,float)) and x[k]>0 for k in ("lap_time","turn_time","straight_time")),"original measurements missing")
        out.append(x)
    return out
def api(path):return worker_json(os.environ["LIVE_URL"]+path,"x-probe-key",os.environ["LIVE_KEY"])
def main():
    from phase3_fukuoka_national import direct,parse_odds,parse_result
    day=os.environ["TARGET_DATE"];need(now().date().isoformat()==day,"day mismatch")
    m=morning(day)
    if m is None:print("Fukuoka not held");return
    commit,card=m;first=int(os.environ["FIRST"]);need(first in (1,7),"segment")
    racers={r["race"]:r for r in card["races"]};rs=list(range(first,first+6))
    base=f"phase3/fukuoka/live/{day}/";lock=threading.Lock();stamps={};deadlines={r:cutoff(day,racers[r]["deadline"]) for r in racers};last_schedule=0
    denied=set();stop=threading.Event()
    def key(r,k):return base+f"{r:02d}/{k}.json"
    def read(r,k):
        raw=r2(key(r,k))
        if not raw:return None
        d=json.loads(raw);need((d.get("date"),d.get("venue"),d.get("race_no"),d.get("morning_commit"))==(day,"fukuoka",r,commit),"stored identity mismatch")
        return d
    def existing(r,k,c=None):
        d=read(r,k);return d if d and (c is None or d["deadline"]==c.strftime("%H:%M")) else None
    def envelope(r,c,t,data):
        return dict(schema=1,venue="fukuoka",date=day,race_no=r,deadline=c.strftime("%H:%M"),morning_commit=commit,source="official_cloudflare",status="complete",complete=True,fetched_at=t.isoformat(),data=data)
    def put(r,k,d,limit=None):
        if limit:need(now()<limit,"cutoff before write")
        raw=encode(d);r2(key(r,k),raw);need(r2(key(r,k))==raw,"R2 readback mismatch")
    def report(r,k,msg):
        v=str(msg)[:180]
        if stamps.get((r,k))!=v:
            print(f"{now().isoformat()} {r}R {k}: {v}",flush=True);stamps[(r,k)]=v
    def guard(host):
        if host in denied:raise PermissionError("source blocked")
        if r2(base+"blocked-"+host+".json"):
            denied.add(host);raise PermissionError("source blocked earlier today")
    def block(host):
        denied.add(host);r2(base+"blocked-"+host+".json",encode({"date":day,"venue":"fukuoka","source":host,"at":now().isoformat()}))
    def schedule(force=False):
        nonlocal last_schedule
        with lock:
            if not force and time.monotonic()-last_schedule<30:return dict(deadlines)
            guard("national")
            try:s=api("/schedule?date="+day)
            except PermissionError:block("national");raise
            need(s.get("verified") is True and s.get("date")==day and s.get("venue")=="fukuoka" and [x["race"] for x in s["deadlines"]]==list(range(1,13)),"schedule identity")
            deadlines.update({x["race"]:cutoff(day,x["deadline"]) for x in s["deadlines"]});last_schedule=time.monotonic()
            return dict(deadlines)
    def source(r,page):
        host="venue" if page=="native" else "national";guard(host)
        try:d=api(f"/source?date={day}&race={r}&page={page}")
        except PermissionError:block(host);raise
        need((d["date"],d["venue"],d["race"],d["page"])==(day,"fukuoka",r,page),"source identity")
        t=datetime.fromisoformat(d["fetched_at"].replace("Z","+00:00"));need(t<=now(),"future source")
        return d,t
    def ids(r):return {int(x["lane"]):int(x["player_id"]) for x in racers[r]["racers"]}
    def names(r):return {int(x["lane"]):x["name"] for x in racers[r]["racers"]}
    def engine(r,c,docs):
        left=(c-now()).total_seconds();need(left>20,"insufficient safe time")
        with tempfile.TemporaryDirectory(prefix="fukuoka-shadow-") as td:
            td=Path(td);dst=td/"data"/"venues"/"fukuoka";dst.mkdir(parents=True)
            payload=copy.deepcopy(card);row=payload["races"][r-1];row["deadline"]=c.strftime("%H:%M")
            (dst/(day.replace("-","")+".json")).write_bytes(encode(payload))
            live=td/"live"/f"{r:02d}";live.mkdir(parents=True)
            for k,d in docs.items():(live/(k+".json")).write_bytes(encode(d))
            p=subprocess.run([sys.executable,str(ROOT/"current-engine/automation/run_fukuoka_v1.py"),"--date",day,"--stage","final","--race",str(r),"--data-root",str(td/"data"),"--live-root",str(live)],cwd=ROOT/"current-engine",capture_output=True,text=True,timeout=max(1,min(90,left-10)))
            need(p.returncode==0,"engine failed: "+p.stderr[-350:])
            output=json.loads((dst/(day.replace("-","")+".json")).read_bytes());need(output["predictionEngine"]["updatedRaces"]==[r],"engine skipped")
            row=output["races"][r-1];v=row["predictionFinal"]
            need(v.get("phase")=="final" and v.get("finalPredictionStatus")=="complete" and len(v["tickets"])==10,"engine output incomplete")
            return {k:row[k] for k in ("predictionFinal","predictionPre","prediction")}|{"preds":output["preds"][str(r)]}
    def live(r,c):
        if existing(r,"prediction",c):return True
        d,t=source(r,"beforeinfo");need(in_window(t,c),"outside capture window")
        wx,ex=direct(d["html"],day,r,c.strftime("%H:%M"),ids(r))
        docs={"direct":envelope(r,c,t,wx),"exhibition":envelope(r,c,t,{"entries":ex})}
        for k,v in docs.items():
            if not existing(r,k,c):put(r,k,v,c)
        n,nt=source(r,"native");need(in_window(nt,c),"native outside window")
        o=match_original(n["native"],ex);docs["original_exhibition"]=envelope(r,c,nt,{"entries":o})
        if not existing(r,"original_exhibition",c):put(r,"original_exhibition",docs["original_exhibition"],c)
        result=engine(r,c,docs);end=now()
        need(end<c and schedule(True)[r]==c and now()<c,"cutoff changed or passed")
        doc=envelope(r,c,min(t,nt),result)|{"completed_at":end.isoformat(),"engine_commit":PIN,"prediction_input_before_cutoff":True}
        put(r,"prediction",doc,c);report(r,"prediction","verified");return True
    def odds(r,c):
        slot=slot_at(now(),c)
        if slot is None or existing(r,"odds-"+str(slot),c):return
        d,t=source(r,"odds3t");need(slot_at(t,c)==slot,"odds slot elapsed")
        updated,o=parse_odds(d["html"],day,r,c.strftime("%H:%M"),names(r))
        need(c-timedelta(minutes=25)<=t<c and t-timedelta(minutes=10)<=updated<=t,"odds update time")
        doc=envelope(r,c,t,{"odds":o})|{"source_updated_at":updated.isoformat(),"slot":slot}
        put(r,"odds-"+str(slot),doc,c);put(r,"odds",doc,c);report(r,"odds",f"slot {slot} verified")
    def result(r,c):
        if existing(r,"result",c):return True
        d,t=source(r,"raceresult");need(t>=c+timedelta(minutes=9),"result not due")
        data=parse_result(d["html"],day,r,c.strftime("%H:%M"),ids(r))
        put(r,"result",envelope(r,c,t,data));report(r,"result","verified");return True
    def lane(kind):
        pending=set(rs);schedule_failures=0;late_rounds=0
        while pending and not stop.is_set() and now().date().isoformat()==day and (now().hour,now().minute)<(23,50):
            try:cs=schedule();schedule_failures=0
            except PermissionError as e:report(first,kind,e);return
            except Exception as e:
                report(first,kind,e)
                schedule_failures+=1
                if schedule_failures>=4 and all(now()>deadlines[r]+timedelta(minutes=60) for r in pending):break
                stop.wait(30);continue
            for r in sorted(pending.copy()):
                c=cs[r];t=now()
                if kind=="result":
                    if t<c+timedelta(minutes=9):continue
                    # Results may be recovered after the meeting. No late prediction/odds.
                    if t.hour>=23 and t.minute>=50:pending.remove(r);continue
                elif t>=c:pending.remove(r);continue
                elif not in_window(t,c):continue
                try:
                    if kind=="live" and live(r,c):pending.remove(r)
                    elif kind=="odds":odds(r,c)
                    elif kind=="result" and result(r,c):pending.remove(r)
                except PermissionError as e:
                    report(r,kind,e)
                    if "national" in denied:return
                    # Venue original denied: still capture independent national LIVE.
                    if kind=="live" and existing(r,"exhibition",c):pending.remove(r)
                except Exception as e:report(r,kind,e)
            if kind=="result" and pending and all(now()>cs[r]+timedelta(minutes=45) for r in pending):
                late_rounds+=1
                if late_rounds>=3:break
            stop.wait(12 if kind=="odds" else 24)
    result_only=os.environ.get("RESULT_ONLY")=="1"
    threads=[threading.Thread(target=lane,args=(k,),daemon=True) for k in (("result",) if result_only else ("live","odds","result"))]
    for t in threads:t.start()
    for t in threads:t.join()
    missing=[]
    for r in rs:
        for k in (("result",) if result_only else ("direct","exhibition","original_exhibition","prediction","odds","result")):
            if not read(r,k):missing.append(f"{r}R:{k}")
    print("Incomplete shadow lanes: "+", ".join(missing) if missing else "All requested shadow lanes verified")
    if missing:raise SystemExit(1)
if __name__=="__main__":main()
