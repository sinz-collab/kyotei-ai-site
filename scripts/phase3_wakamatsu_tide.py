#!/usr/bin/env python3
"""Wakamatsu shadow-only day tide refresh. A verified morning remains immutable."""
import hashlib,json,os,re,subprocess,sys,time
from datetime import datetime,timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from urllib.request import Request,urlopen
from urllib.error import HTTPError
JST=ZoneInfo("Asia/Tokyo")
ROOT=Path(__file__).resolve().parent.parent
def now(): return datetime.now(JST)
def cutoff(day,deadline): return datetime.fromisoformat(f"{day}T{deadline}:00+09:00")
def load(path): return json.loads(path.read_bytes())
def morning(root,day):
    p=load(root/"phase3-morning-provenance.json")
    if p.get("date")!=day or p.get("origin")!="shared_existing_morning": raise ValueError("morning not current")
    v=p.get("venues",{}).get("wakamatsu",{})
    if v.get("status")=="not_held": return None
    if v.get("status")!="shared_morning_ready": raise ValueError("morning not verified")
    raw=(root/"venues"/"wakamatsu"/(day.replace("-","")+".json")).read_bytes()
    if hashlib.sha256(raw).hexdigest()!=v["sha256"]: raise ValueError("morning hash mismatch")
    card=json.loads(raw)
    if card.get("date")!=day or card.get("venueId")!="wakamatsu" or [r["race"] for r in card["races"]]!=list(range(1,13)): raise ValueError("morning identity")
    return p["source_commit"],card
def worker_json(url,header,value):
    """Use the same standard curl transport as the Ashiya shadow collector for our own Worker."""
    result=subprocess.run(["curl","-sS","--max-time","30","--proto","=https","-H",header+": "+value,"-w","\n%{http_code}",url],capture_output=True,text=True,timeout=35,check=True)
    body,sep,code=result.stdout.rpartition("\n")
    if not sep or not code.isdigit():raise RuntimeError("invalid shadow Worker HTTP response")
    if code!="200":
        message=body[:180]
        if code in ("403","429") or re.search(r"(?:upstream=|HTTP )(403|429)\b",message):
            raise PermissionError("source denied HTTP "+code+" "+message)
        raise RuntimeError("shadow Worker HTTP "+code+" "+message)
    return json.loads(body)
def schedule(day):
    if os.environ.get("SCHEDULE_URL"):
        s=worker_json(os.environ["SCHEDULE_URL"]+"/schedule?date="+day,"x-schedule-key",os.environ["SCHEDULE_KEY"])
    else:
        out=subprocess.check_output(["node","--input-type=module","-e",
            'import {collectNationalDeadlines} from "./cloudflare-collector/national-deadlines.mjs"; console.log(JSON.stringify(await collectNationalDeadlines("wakamatsu",process.argv[1])))',day],cwd=ROOT,text=True,timeout=35)
        s=json.loads(out)
    if s.get("verified") is not True or s.get("date")!=day or s.get("venue")!="wakamatsu" or [r["race"] for r in s["deadlines"]]!=list(range(1,13)): raise ValueError("schedule identity")
    times=[cutoff(day,r["deadline"]) for r in s["deadlines"]]
    if any(a>=b for a,b in zip(times,times[1:])): raise ValueError("schedule order")
    return s,times[0]
def valid(tide,day,first,stamp):
    from phase3_snapshot import validate_tide
    validate_tide(tide,day,first.strftime("%H:%M"))
    fetched=datetime.fromisoformat(tide["fetchedAt"])
    if not first-timedelta(minutes=25)<=fetched<=stamp<first: raise ValueError("outside first race acquisition window")
    events=[x for x in tide["events"] if x.get("date")==day]
    if len(events)<2 or {e.get("type") for e in events}!={"high","low"}: raise ValueError("missing extrema")
    minutes=[]
    for e in events:
        if not re.fullmatch(r"(?:[01]?\d|2[0-3]):[0-5]\d",e["time"]) or type(e["level"]) is not int: raise ValueError("invalid observed event")
        h,m=map(int,e["time"].split(":"));minutes.append(h*60+m)
    if len(set(minutes))!=len(minutes): raise ValueError("duplicate event")
    return events
def recovery_tide(record,day,commit,race,deadline):
    """Recovery has independent provenance; never represent it as the 1R refresh."""
    if (record.get("date"),record.get("venue"),record.get("morning_commit"),record.get("origin"))!=(day,"wakamatsu",commit,"verified_later_race_recovery"):
        raise ValueError("recovery tide identity mismatch")
    reference=record.get("reference_race")
    if type(reference) is not int or not 2<=reference<=race:raise ValueError("invalid recovery race")
    tide=record["tide"]
    valid(tide,day,cutoff(day,record["reference_deadline"]),datetime.fromisoformat(record["verified_at"]))
    from phase3_snapshot import validate_tide
    return validate_tide(tide,day,deadline)
def r2(key,body=None):
    account=os.environ["CF_ACCOUNT"]
    if not re.fullmatch(r"[a-f0-9]{32}",account): raise ValueError("invalid account")
    url=f"https://api.cloudflare.com/client/v4/accounts/{account}/r2/buckets/kyotei-cloudflare-shadow/objects/{key}"
    req=Request(url,data=body,method="PUT" if body is not None else "GET",headers={"Authorization":"Bearer "+os.environ["CF_TOKEN"],"Content-Type":"application/json"})
    try:
        with urlopen(req,timeout=20) as r: return r.read()
    except HTTPError as exc:
        if exc.code==404 and body is None:return None
        raise
def main():
    day=now().date().isoformat()
    m=morning(ROOT/"cloudflare-data",day)
    if m is None: print("Wakamatsu not held");return
    commit,card=m
    key=f"phase3/wakamatsu/tide/{day}.json"
    existing=r2(key)
    if existing:
        e=json.loads(existing)
        if e.get("morning_commit")==commit and e.get("date")==day and e.get("venue")=="wakamatsu":
            existing_first=cutoff(day,e["first_deadline"])
            valid(e["tide"],day,existing_first,datetime.fromisoformat(e["verified_at"]))
            print("Verified tide already exists; skip duplicate acquisition");return
        raise ValueError("existing tide identity mismatch")
    sys.path.insert(0,str(ROOT/"current-engine"/"automation"))
    from wakamatsu_v3_live import fetch_validated_tide,validate_tide_payload
    # Started by the morning wake-up; bounded checks avoid excessive polling.
    for _ in range(65):
        if now().date().isoformat()!=day:break
        try:
            s,first=schedule(day)
            remaining=(first-now()).total_seconds()
            if remaining<=0:raise SystemExit("First cutoff passed; retain existing morning tide, do not fetch late.")
            if remaining>25*60:
                time.sleep(min(60,max(1,remaining-25*60)));continue
            tide=fetch_validated_tide(day)
            completed=now()
            reason=validate_tide_payload(tide,day)
            if reason:raise ValueError(reason)
            s2,first2=schedule(day)
            events=valid(tide,day,first2,now())
            if completed>=first2:raise ValueError("tide response received after cutoff")
            record={"schema":1,"venue":"wakamatsu","date":day,"morning_commit":commit,"first_deadline":first2.strftime("%H:%M"),"schedule_source":s2["source"],"verified_at":now().isoformat(),"tide":tide}
            # Final cutoff check, then shadow bucket only; never edit the morning file.
            if now()>=first2:raise ValueError("cutoff during verification")
            data=json.dumps(record,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
            r2(key,data)
            if r2(key)!=data:raise RuntimeError("R2 readback mismatch")
            print(f"Verified Wakamatsu tide: {day}, {len(events)} extrema, R2 readback OK");return
        except PermissionError as exc:
            raise SystemExit(str(exc)) from None
        except (ValueError,OSError,subprocess.SubprocessError,RuntimeError) as exc:
            print("Retryable tide check:",type(exc).__name__,str(exc)[:160],flush=True)
            time.sleep(45)
    raise SystemExit("No verified pre-cutoff tide; morning unchanged")
if __name__=="__main__":main()
