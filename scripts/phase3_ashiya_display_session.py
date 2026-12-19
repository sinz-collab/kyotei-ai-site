#!/usr/bin/env python3
"""One day, independent Ashiya display-only capture session. No prediction calls."""
import hashlib,json,os,time,urllib.request,urllib.error
from datetime import datetime,timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
JST=ZoneInfo("Asia/Tokyo")
now=lambda:datetime.now(JST)
date=now().date().isoformat()
root=Path("cloudflare-data")
prov=json.loads((root/"phase3-morning-provenance.json").read_text())
assert prov["date"]==date and prov["venues"]["ashiya"]["status"]=="shared_morning_ready"
raw=(root/"venues/ashiya"/(date.replace("-","")+".json")).read_bytes()
assert hashlib.sha256(raw).hexdigest()==prov["venues"]["ashiya"]["sha256"]
doc=json.loads(raw);assert doc["date"]==date and doc["venueId"]=="ashiya"
races=[]
for r in doc["races"]:
    race=int(r["race"]);deadline=r["deadline"]
    ids=[int(x["player_id"]) for x in sorted(r["racers"],key=lambda x:int(x["lane"]))]
    assert len(ids)==6 and len(set(ids))==6
    races.append((datetime.fromisoformat(date+"T"+deadline+":00+09:00"),{"date":date,"race":race,"deadline":deadline,"ids":ids,"morning_commit":prov["source_commit"]}))
assert [x[1]["race"] for x in races]==list(range(1,13))
assert all(a[0]<b[0] for a,b in zip(races,races[1:]))
done=set();post_attempts={}
if now()>=races[-1][0]+timedelta(minutes=2):
    raise SystemExit("開催終了後は起動しない")
api=os.environ["ASHIYA_API"].rstrip("/")
key=os.environ["ASHIYA_KEY"]
while now().date().isoformat()==date and now()<races[-1][0]+timedelta(minutes=2) and len(done)<12:
    for cutoff,b in races:
        race=b["race"]; t=now()
        if race in done or t<cutoff-timedelta(minutes=25):continue
        if t>=cutoff:
            post_attempts[race]=post_attempts.get(race,0)+1
            if post_attempts[race]>3:
                done.add(race);continue
        req=urllib.request.Request(api+"/capture",data=json.dumps(b).encode(),headers={"Content-Type":"application/json","x-probe-key":key},method="POST")
        try:
            try: response=urllib.request.urlopen(req,timeout=20)
            except urllib.error.HTTPError as exc: response=exc
            with response: result=json.loads(response.read())
            print(json.dumps(result,ensure_ascii=False),flush=True)
            if result.get("state") in {"stored","already_stored","conflict"}:done.add(race)
            if result.get("state")=="source_error" and any(x in result.get("error","") for x in ("HTTP 403","HTTP 429")):
                raise SystemExit("Official source denied access; stop collection.")
        except (OSError,ValueError) as exc: print(f"race={race} temporary request error {type(exc).__name__}",flush=True)
    if len(done)<12 and now()<races[-1][0]+timedelta(minutes=2):time.sleep(30)
print("Ashiya session finished; processed",sorted(done),flush=True)
