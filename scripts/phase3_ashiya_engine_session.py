#!/usr/bin/env python3
"""Watch today's independent Ashiya captures; publish only pre-cutoff shadow diagnostics."""
import hashlib, json, os, subprocess, sys, tempfile, time
from datetime import datetime, timedelta
from pathlib import Path
from phase3_ashiya_schedule import effective_deadline
from zoneinfo import ZoneInfo
from phase3_ashiya_engine_adapter import PIN, need

JST = ZoneInfo("Asia/Tokyo")
def now(): return datetime.now(JST)
def sha(b): return hashlib.sha256(b).hexdigest()
def decode(b): return json.loads(b)
def encode(d): return json.dumps(d, ensure_ascii=False, allow_nan=False).encode()
def request(url, headers, data=None, method=None, missing=False, timeout=15):
    # Use the same authenticated curl transport validated by the working gate/publisher.
    # Do not log credential-bearing command arguments or raw response bodies.
    kind = "official gate" if url == os.environ.get("GATE_URL") else "R2 " + (method or "GET")
    with tempfile.TemporaryDirectory() as tmp:
        response = Path(tmp)/"response"; body = Path(tmp)/"body"
        args = ["curl","--silent","--show-error","--max-time",str(timeout),"-o",str(response),"-w","%{http_code}","-X",method or "GET"]
        for k,v in headers.items(): args += ["-H",k+": "+v]
        if data is not None:
            body.write_bytes(data); args += ["--data-binary","@"+str(body)]
        args.append(url)
        proc = subprocess.run(args,check=False,capture_output=True,text=True)
        if proc.returncode: raise RuntimeError(f"{kind}: transport error {proc.returncode}")
        code = int(proc.stdout)
        if missing and code == 404: return None
        if not 200 <= code < 300:
            detail=""
            if kind=="official gate":
                try:
                    d=decode(response.read_bytes())
                    if d.get("state") in ("official_fetch_error","source_http","official_redirect_identity_unverified","too_large"):
                        detail=" "+d["state"]+(" upstream="+str(d["http"]) if isinstance(d.get("http"),int) else "")+(" page="+d["page"] if d.get("page") in ("racelist","beforeinfo") else "")
                except (ValueError,OSError,TypeError,AttributeError):pass
            raise RuntimeError(f"{kind}: HTTP {code}{detail}")
        return response.read_bytes()

def validate(p, date, race, e, allow_previous=False):
    need(p["date"] == date and p["venue"] == "ashiya" and p["race"] == race and (p["engine_commit"] == PIN or (allow_previous and p["engine_commit"] == "9e1629ff437d120aec7a691cad25fad3aa748948"))
         and p["diagnostic_only"] is True and p["publishable"] is False, "diagnostic identity")
    v = p["prediction"]["preds"]
    need(v["active_prediction_stage"] == "live" and len(v["tickets"]) == 10
         and len(v["flyPrediction"]["tickets"]) == 10 and v["sab"] in ("S", "A", "B", "見"), "prediction shape")
    need(all(set(v[f]) == set("123456") for f in ("win", "second", "third")), "probability shape")


def venue_admission(e,body,n,cutoff):
    """Use the same verified official response that supplied the LIVE observations."""
    import re
    v=e.get("venue_conditions")
    if not isinstance(v,dict): return None
    expected=f"https://www.boatrace-ashiya.com/sp/ajax/ajax_yosou.php?targetday={body['date'].replace('-','')}&race={body['race']}&req=cyokuzen&run=0"
    try:
        fetched=datetime.fromisoformat(e["fetched_at"].replace("Z","+00:00"))
        valid=(v.get("source_kind")=="official_venue_same_response" and v.get("source")==expected
          and v.get("date")==body["date"] and v.get("venue")=="ashiya" and v.get("race_no")==body["race"] and v.get("deadline")==body["deadline"]
          and type(v.get("stabilizer")) is bool and type(v.get("lap_shortened")) is bool
          and re.fullmatch(r"[a-f0-9]{64}",v.get("conditions_sha256","")) is not None
          and cutoff-timedelta(minutes=25)<=fetched<=n<cutoff and n-fetched<=timedelta(minutes=2))
    except (TypeError,ValueError,KeyError):return None
    if not valid:return None
    return {**v,"status":"verified_official_race_conditions","official_deadline_verified":True,
      "display_sha256":body["display_sha256"],"fetched_at":e["fetched_at"]}

def main():
    root = Path("cloudflare-data")
    date = now().date().isoformat()
    prov = decode((root / "phase3-morning-provenance.json").read_bytes())
    if prov["date"] != date or prov["venues"].get("ashiya", {}).get("status") != "shared_morning_ready":
        print("No verified current-day Ashiya morning data; exiting"); return
    raw = (root / "venues/ashiya" / (date.replace("-", "") + ".json")).read_bytes()
    need(sha(raw) == prov["venues"]["ashiya"]["sha256"], "morning hash mismatch")
    morning = decode(raw)
    need(morning["date"] == date and morning["venueId"] == "ashiya", "morning identity")
    races = {int(r["race"]): (d, datetime.fromisoformat(date+"T"+d+":00+09:00")) for r in morning["races"] for d in [effective_deadline(date,int(r["race"]),r["deadline"],prov,root)]}
    need(set(races) == set(range(1, 13)), "incomplete race schedule")
    first=int(os.environ.get("ASHIYA_FIRST","1"));last=int(os.environ.get("ASHIYA_LAST","12"))
    need(1<=first<=last<=12,"invalid race range")
    from phase3_shared_morning import admitted
    races={r:v for r,v in races.items() if first<=r<=last and admitted(prov["venues"]["ashiya"],r)}
    if not races:print("No admitted prediction races in segment");return
    base = "https://api.cloudflare.com/client/v4/accounts/"+os.environ["CF_ACCOUNT"]+"/r2/buckets/kyotei-cloudflare-shadow/objects/"
    auth = {"Authorization":"Bearer "+os.environ["CF_TOKEN"]}
    gate_headers = {"x-probe-key":os.environ["GATE_KEY"], "Content-Type":"application/json"}
    done=set(); attempts={}; last_status={}; failed=set()
    def report(race, message):
        if last_status.get(race) != message:
            print(f"{now().isoformat()} {race}R {message}", flush=True); last_status[race]=message
            # Isolated operational status only, never prediction input.
            try:
                key=f"phase3/ashiya/engine-status/{date}/{race:02d}.json"
                request(base+key,{**auth,"Content-Type":"application/json"},encode({"date":date,"venue":"ashiya","race":race,"status":message[:160],"updated_at":now().isoformat(),"diagnostic_only":True}),method="PUT",timeout=5)
            except Exception: pass
    def get(key): return request(base+key, auth, missing=True)
    def gate(body): return decode(request(os.environ["GATE_URL"],gate_headers,encode(body),method="POST",timeout=20))
    def process(race,deadline,cutoff):
        key=f"phase3/ashiya/display-only/{date}/{race:02d}.json"
        dest=f"phase3/ashiya/engine-diagnostic/{date}/{race:02d}.json"
        prior=get(dest)
        if prior is not None:
            p=decode(prior);validate(p,date,race,None,allow_previous=True)
            need(p["morning_commit"]==prov["source_commit"] and p["deadline"]==deadline and p["official_deadline_verified"] is True
                 and datetime.fromisoformat(p["source_fetched_at"])<=datetime.fromisoformat(p["published_at"])<cutoff,"existing diagnostic mismatch")
            report(race,"already verified; skip");done.add(race);return
        evidence=get(key)
        if evidence is None: report(race,"awaiting display capture");return
        e=decode(evidence)
        need(e["date"]==date and e["race_no"]==race and e["deadline"]==deadline and e["morning_commit"]==prov["source_commit"],"capture identity mismatch")
        if e.get("archive_only") is not False: report(race,"archive excluded");return
        body={"date":date,"race":race,"deadline":deadline,"display_sha256":sha(evidence),"admit":True,
              "starts":[[x["exhibition_course"],x["start_raw"]] for x in sorted(e["before"],key=lambda x:x["exhibition_course"])],
              "ids":[x["player_id"] for x in sorted(e["before"],key=lambda x:x["lane"])]}
        if (cutoff-now()).total_seconds()<45:
            previous=last_status.get(race,"")
            if not previous.startswith("insufficient safe time"):report(race,"insufficient safe time; prior: "+previous[:110])
            return
        admitted=venue_admission(e,body,now(),cutoff)
        if admitted is None:
            admitted=gate(dict(body,page="venue_conditions"))
        if admitted.get("status")!="verified_official_race_conditions":
            report(race,"official venue conditions not verified; "+str(admitted.get("state","unknown"))[:60]+"; retry");return
        if (cutoff-now()).total_seconds()<15: report(race,"insufficient safe execution time");return
        attempts[race]=attempts.get(race,0)+1
        with tempfile.TemporaryDirectory() as td:
            td=Path(td); ep=td/"evidence.json"; gp=td/"gate.json"; out=td/"preview.json"
            ep.write_bytes(evidence);gp.write_bytes(encode(admitted))
            subprocess.run([sys.executable,"scripts/phase3_ashiya_engine_adapter.py","--engine-root","current-engine","--evidence",str(ep),"--gate",str(gp),"--output",str(out)],check=True,timeout=min(70,max(1,(cutoff-now()).total_seconds()-8)))
            p=decode(out.read_bytes());validate(p,date,race,e)
            # Refuse changes during the calculation; existing output is never overwritten.
            need(get(key)==evidence,"capture changed during calculation")
            need(get(dest) is None,"prediction already exists")
            n=now()
            need(n.date().isoformat()==date and n<cutoff-timedelta(seconds=8),"publication window closed")
            p.update(deadline=deadline,morning_commit=e["morning_commit"],source_fetched_at=e["fetched_at"],official_deadline_verified=True,published_at=n.isoformat())
            payload=encode(p)
            result=decode(request(base+dest,{**auth,"Content-Type":"application/json"},payload,method="PUT",timeout=5))
            need(result.get("success") is True,"R2 write not confirmed")
            need(get(dest)==payload,"R2 readback mismatch")
            done.add(race)
            report(race,"verified engine + R2 readback; normal=10 fly=10 SAB; diagnostic only")
    print("Session schedule",date,[(r,d) for r,(d,_) in races.items()],flush=True)
    while now().date().isoformat()==date:
        n=now()
        pending=[r for r,(d,c) in races.items() if r not in done and n<c]
        if not pending: break
        for r in pending:
            d,c=races[r]
            if now()>=c or now()<c-timedelta(minutes=25): continue
            if attempts.get(r,0)>=3: report(r,"engine retries exhausted");failed.add(r);done.add(r);continue
            try: process(r,d,c)
            except Exception as exc: report(r,f"retryable failure: {type(exc).__name__}: {str(exc)[:180]}")
        if not any(r not in done and now()<c for r,(d,c) in races.items()): break
        time.sleep(15)
    missing=sorted(set(races)-done|failed)
    print("Session ended; no waiting after final cutoff; missing",missing,flush=True)
    if missing: raise SystemExit(1)
if __name__=="__main__": main()
