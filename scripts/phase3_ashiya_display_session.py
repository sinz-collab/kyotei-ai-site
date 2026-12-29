#!/usr/bin/env python3
"""One day, independent Ashiya display-only capture session. No prediction calls."""
import hashlib,json,os,time,subprocess,tempfile
from datetime import datetime,timedelta
from pathlib import Path
from phase3_ashiya_schedule import effective_deadline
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
    race=int(r["race"]);deadline=effective_deadline(date,race,r["deadline"],prov,root)
    ids=[int(x["player_id"]) for x in sorted(r["racers"],key=lambda x:int(x["lane"]))]
    assert len(ids)==6 and len(set(ids))==6
    races.append((datetime.fromisoformat(date+"T"+deadline+":00+09:00"),{"date":date,"race":race,"deadline":deadline,"morning_deadline":r["deadline"],"ids":ids,"morning_commit":prov["source_commit"]}))
assert [x[1]["race"] for x in races]==list(range(1,13))
first=int(os.environ.get("ASHIYA_FIRST","1"));last=int(os.environ.get("ASHIYA_LAST","12"))
assert 1<=first<=last<=12
from phase3_shared_morning import admitted
races=[x for x in races if first<=x[1]["race"]<=last and admitted(prov["venues"]["ashiya"],x[1]["race"])]
if not races:raise SystemExit(0)
assert all(a[0]<b[0] for a,b in zip(races,races[1:]))
strict=os.environ.get("ASHIYA_PRE_CUTOFF_ONLY")=="1"
done=set();failed=set();post_attempts={}
if now()>=races[-1][0]+timedelta(minutes=2):
    raise SystemExit("開催終了後は起動しない")
api=os.environ["ASHIYA_API"].rstrip("/")
key=os.environ["ASHIYA_KEY"]
cf_token=os.environ["CF_TOKEN"]
cf_account=os.environ["CF_ACCOUNT"]
once=os.environ.get("ASHIYA_ONCE")=="1"
def request(url,method="GET",data=None,headers=()):
    with tempfile.TemporaryDirectory() as td:
        p=Path(td)/"response"
        cmd=["curl","-sS","--max-time","20","-o",str(p),"-w","%{http_code}","-X",method]
        for h in headers:cmd+=["-H",h]
        cmd+=["--data-binary","@-"] if data is not None else []
        result=subprocess.run(cmd+[url],input=json.dumps(data,ensure_ascii=False).encode() if data is not None else None,capture_output=True)
        if result.returncode: raise OSError(f"curl exit {result.returncode}")
        status=int(result.stdout)
        body=p.read_bytes()
        try: value=json.loads(body)
        except ValueError:
            print(f"HTTP {status}: non-JSON ({len(body)} bytes)",flush=True)
            if status in (403,429):raise SystemExit("Access denied; stop")
            raise ValueError(f"HTTP {status} non-JSON")
        return status,value
def validate(b,record):
    assert record["schema"]==1 and record["date"]==b["date"] and record["race_no"]==b["race"] and record["venue"]=="ashiya"
    assert record["morning_commit"]==b["morning_commit"] and record["deadline"]==b["deadline"]
    assert record["diagnostic_only"] is True and record["prediction_input"] is False and record["publishable"] is False
    assert sorted((x["lane"],x["player_id"]) for x in record["before"])==list(enumerate(b["ids"],1))
    assert sorted(x["exhibition_course"] for x in record["before"])==list(range(1,7))
    assert sorted(x["lane"] for x in record["original"])==list(range(1,7))
def url_for(b):
    object_key=f'phase3/ashiya/display-only/{b["date"]}/{b["race"]:02d}.json'
    return f"https://api.cloudflare.com/client/v4/accounts/{cf_account}/r2/buckets/kyotei-cloudflare-shadow/objects/{object_key}"
auth=("Authorization: Bearer "+cf_token,"Content-Type: application/json")
def put_record(b,record):
    validate(b,record)
    if strict and now()>=datetime.fromisoformat(b['date']+'T'+b['deadline']+':00+09:00'): raise ValueError('cutoff passed before save')
    print("VERIFIED_RECORD "+json.dumps(record,ensure_ascii=False),flush=True)
    status,response=request(url_for(b),"PUT",record,auth)
    if status not in (200,201) or response.get("success") is not True:raise ValueError(f"R2 PUT HTTP {status}")
    status,actual=request(url_for(b),headers=auth)
    if status!=200 or actual!=record:raise ValueError(f"R2 readback HTTP {status}")
    print("stored and readback verified",b["race"],record["fetched_at"],flush=True)
while now().date().isoformat()==date and now()<races[-1][0]+timedelta(minutes=2) and len(done|failed)<len(races):
    for cutoff,b in races:
        race=b["race"]; t=now()
        if race in done|failed or t<cutoff-timedelta(minutes=25):continue
        if strict and t>=cutoff:
            failed.add(race);continue
        archive=root/"archived-evidence"/date/"ashiya"/f"{race:02d}.json"
        if not strict and archive.exists():
            validate(b,json.loads(archive.read_text()));done.add(race);continue
        if t>=cutoff:
            post_attempts[race]=post_attempts.get(race,0)+1
            if post_attempts[race]>3:
                failed.add(race);continue
        try:
            status,existing=request(url_for(b),headers=auth)
            if status==200:
                if existing.get("deadline")==b["deadline"]:
                    validate(b,existing)
                    captured=datetime.fromisoformat(existing["fetched_at"].replace("Z","+00:00"))
                    if strict and (existing.get("archive_only") is not False or not cutoff-timedelta(minutes=25)<=captured<cutoff): raise ValueError("archive or wrong window excluded")
                    done.add(race);continue
                # Replace only same-race evidence tied to the superseded morning deadline.
                old=json.loads((root/"phase3-ashiya-deadline-overrides.json").read_text())
                prior=next((x.get("superseded_deadline") for x in old["races"] if x["race"]==race),None)
                assert existing.get("deadline") in (b["morning_deadline"],prior),"unknown previous deadline"
                validate({**b,"deadline":existing["deadline"]},existing)
                print("superseded morning deadline; fresh collection required",race,flush=True)
            if status in (403,429):raise SystemExit("R2 access denied")
            if status not in (200,404):raise ValueError(f"R2 GET HTTP {status}")
            mode="archived_first_race_diagnostic" if t>=cutoff else "pre_cutoff_diagnostic"
            status,result=request(api+"/","POST",{**b,"mode":mode},("Content-Type: application/json","x-probe-key: "+key))
            print("race",race,"HTTP",status,"state",result.get("state"),flush=True)
            if status in (403,429) or (result.get("state")=="source_error" and any(x in result.get("error","") for x in ("HTTP 403","HTTP 429"))):raise SystemExit("source denied access")
            if result.get("state")=="exhibition_identity_verified":
                captured=datetime.fromisoformat(result["fetched_at"].replace("Z","+00:00"))
                assert result["date"]==date and result["race"]==race and result["registration_match"] and result["weather_present"]
                record={"schema":1,"venue":"ashiya","date":date,"race_no":race,"deadline":b["deadline"],"morning_commit":b["morning_commit"],"fetched_at":result["fetched_at"],"origin":"official_venue_display_exhibition","prediction_input":False,"publishable":False,"diagnostic_only":True,"archive_only":captured>=cutoff,"official_deadline_verified":False,**result["verified_observation"]}
                if strict and captured>=cutoff: raise ValueError("cutoff passed")
                put_record(b,record);done.add(race)
        except (OSError,ValueError,AssertionError,KeyError) as exc: print(f"race={race} error: {type(exc).__name__}: {exc}",flush=True)
    if once:break
    if len(done|failed)<len(races) and now()<races[-1][0]+timedelta(minutes=2):time.sleep(15 if strict else 30)
print("Ashiya session finished; saved/available",sorted(done),"failed",sorted(failed),flush=True)
if strict and len(done)!=len(races): raise SystemExit(1)
