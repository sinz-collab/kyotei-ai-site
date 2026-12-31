#!/usr/bin/env python3
"""Independent Ashiya odds/result shadow session. No forecast input."""
import hashlib,json,os,re,subprocess,tempfile,time,unicodedata
from datetime import datetime,timedelta
from pathlib import Path
from phase3_ashiya_schedule import effective_deadline
from threading import Thread, Event, Lock
from zoneinfo import ZoneInfo
from bs4 import BeautifulSoup
from urllib.parse import urlparse, parse_qs
JST=ZoneInfo("Asia/Tokyo")
SLOTS=(25,10,5,2,1)
class SourceDenied(RuntimeError):pass
def access_denied(exc):
    return re.search(r"(?:upstream=|HTTP )(403|429)\b",str(exc)) is not None
def now():return datetime.now(JST)
def need(ok,msg):
    if not ok:raise ValueError(msg)
def norm(s):return re.sub(r"\s+","",unicodedata.normalize("NFKC",s))
def txt(c):return norm(c.get_text(" ",strip=True))
def rows(t):return [r.find_all(["td","th"],recursive=False) for r in t.find_all("tr")]
def table(s,heading):
    matches=[r for t in s.find_all("table") if (r:=rows(t)) and [txt(c) for c in r[0]]==heading]
    need(len(matches)==1,"table identity "+str(heading));return matches[0]
def identity(s,r,deadline,page):
    a=table(s,["レース"]+[str(i)+"R" for i in range(1,13)])
    need(len(a)==2 and len(a[1])==13 and txt(a[1][0])=="締切予定時刻" and txt(a[1][r])==deadline,"official schedule mismatch")
    need(not a[0][r].get("class") and all(a[0][i].get("class") for i in range(1,13) if i!=r),"selected race mismatch")
    active=[txt(x) for x in s.select("li.is-active")]
    need(("3連単" if page=="odds3t" else "結果") in active,"page type mismatch")
def parse_odds(html,date,r,deadline,names):
    s=BeautifulSoup(html,"html.parser");identity(s,r,deadline,"odds3t")
    times=s.select("p.tab4_refreshText");need(len(times)==1,"source update missing")
    m=re.fullmatch(r"オッズ更新時間(\d{1,2}):([0-5]\d)",txt(times[0]));need(m is not None and int(m[1])<=23,"source update format")
    updated=datetime.fromisoformat(f"{date}T{int(m[1]):02d}:{m[2]}:00+09:00")
    candidates=[rows(t) for t in s.find_all("table") if len(t.select("td.oddsPoint"))==120]
    need(len(candidates)==1,"odds table count")
    t=candidates[0];need(len(t)==21 and len(t[0])==12,"odds table dimensions")
    for i in range(6):
        need(txt(t[0][i*2])==str(i+1) and txt(t[0][i*2+1])==norm(names[i+1]),"racer name mismatch")
    out={};second=[]
    for n,row in enumerate(t[1:]):
        group=n%4==0;stride=3 if group else 2
        need(len(row)==6*stride,"odds row shape")
        if group:
            second=[int(txt(row[i*stride])) for i in range(6)]
            need(all(row[i*stride].get("rowspan")=="4" for i in range(6)),"odds rowspan")
        for i in range(6):
            third=int(txt(row[i*stride+stride-2]));cell=row[i*stride+stride-1]
            combo=(i+1,second[i],third);v=txt(cell)
            need(len(set(combo))==3 and all(1<=x<=6 for x in combo) and "oddsPoint" in cell.get("class",[]) and (re.fullmatch(r"\d{1,5}\.\d",v) or re.fullmatch(r"[1-9]\d{3,5}",v)) and float(v)>=1,"invalid odds")
            k="-".join(map(str,combo));need(k not in out,"duplicate odds");out[k]=float(v)
    need(len(out)==120,"odds incomplete")
    return updated,out
def parse_venue_odds(html,date,r,names):
    """Venue's public odds table; no source publication time is provided."""
    s=BeautifulSoup(html,"html.parser")
    links=[a for a in s.find_all("a",href=True) if txt(a)=="3連単"]
    need(len(links)==1,"venue trifecta identity")
    q=parse_qs(urlparse(links[0]["href"]).query)
    need(q.get("day")==[date.replace("-","")] and q.get("race")==[str(r)] and q.get("kind")==["Odds1"],"venue date/race identity")
    tables=s.select("table.odds3Tan")
    need(len(tables)==6,"six venue odds tables required")
    out={}
    for i,t in enumerate(tables,1):
        data=rows(t);need(len(data)==21 and len(data[0])==1 and txt(data[0][0])==norm(names[i]),"venue racer/table identity")
        second=None
        for n,row in enumerate(data[1:]):
            group=n%4==0
            need(len(row)==(4 if n==0 else 3 if group else 2),"venue odds row shape")
            if n==0:need(txt(row[0])==str(i) and row[0].get("rowspan")=="20" and "chaku_1" in row[0].get("class",[]),"venue first identity")
            if group:
                cell=row[-3];second=int(txt(cell))
                need(cell.get("rowspan")=="4" and "chaku_2" in cell.get("class",[]),"venue second identity")
            third=int(txt(row[-2]));v=txt(row[-1])
            need("chaku_3" in row[-2].get("class",[]) and "odds" in row[-1].get("class",[]) and len({i,second,third})==3 and 1<=second<=6 and 1<=third<=6,"venue combination")
            need((re.fullmatch(r"\d{1,5}\.\d",v) or re.fullmatch(r"[1-9]\d{3,5}",v)) and float(v)>=1,"venue odds value")
            k=f"{i}-{second}-{third}";need(k not in out,"venue odds duplicate");out[k]=float(v)
    need(len(out)==120,"venue odds incomplete")
    return out
def parse_result(html,r,deadline,ids):
    s=BeautifulSoup(html,"html.parser");identity(s,r,deadline,"raceresult")
    finish=table(s,["着","枠","ボートレーサー","レースタイム"])
    start=table(s,["スタート情報"])
    need(len(finish)==len(start)==7,"six finish and start rows required")
    starts={}
    for course,row in enumerate(start[1:],1):
        need(len(row)==1,"start row")
        m=re.fullmatch(r"([1-6])((?:F|L)?0?\.\d{2})(逃げ|差し|まくり|まくり差し|抜き|恵まれ)?",txt(row[0]))
        need(m is not None,"start format");lane=int(m[1]);need(lane not in starts,"start duplicate")
        starts[lane]={"course":course,"start_raw":m[2]}
    entries=[]
    for place,row in enumerate(finish[1:],1):
        need(len(row)==4 and txt(row[0])==str(place),"nonstandard finish")
        lane=int(txt(row[1]));match=re.match(r"(\d{4})(\D.+)",txt(row[2]));need(match is not None,"racer registration")
        player=int(match[1]);need(ids.get(lane)==player and lane in starts and lane not in [x["lane"] for x in entries],"racer mismatch")
        entries.append({"place":place,"lane":lane,"player_id":player,**starts[lane],"race_time":txt(row[3]) or None})
    order=[x["lane"] for x in entries[:3]]
    payout=table(s,["勝式","組番","払戻金","人気"])
    need(len(payout)>=3 and len(payout[1])==4 and txt(payout[1][0])=="3連単" and len(payout[2])==3 and all(not txt(x) for x in payout[2]),"ambiguous trifecta payout")
    need(txt(payout[1][1])=="-".join(map(str,order)),"payout/order mismatch")
    money=re.fullmatch(r"[¥￥]([\d,]+)",txt(payout[1][2]));need(money is not None,"payout")
    amount=int(money[1].replace(",",""));pop=int(txt(payout[1][3]));need(amount>0 and 1<=pop<=120,"payout/popularity")
    k=table(s,["決まり手"]);need(len(k)==2 and len(k[1])==1,"kimarite table")
    kimarite=txt(k[1][0]);need(kimarite in ("逃げ","差し","まくり","まくり差し","抜き","恵まれ"),"kimarite")
    return {"entries":entries,"order":order,"payout3t":amount,"popularity3t":pop,"kimarite":kimarite}
FINISH_STATUS={"F","L","F艇","L艇","失","失格","転","転覆","落","落水","妨","妨害失格","不","不完走","欠","欠場","エ","エンスト","沈","沈没"}
def parse_venue_result(html,racers):
    """Venue result: six verified names/lanes, start-course graphic, official payout.
    Popularity is not published on this venue page; retain null, never estimate it.
    """
    s=BeautifulSoup(html,"html.parser")
    ts=s.select("table.table_seiseki");ps=s.select("table.table_harai1")
    need(len(ts)==len(ps)==1,"venue result table not published")
    rr=rows(ts[0]);need(len(rr)==7 and [txt(x) for x in rr[0]]==["着","枠","選手名","タイム",""],"venue finish shape")
    roster={int(x["lane"]):(int(x["player_id"]),norm(x["name"])) for x in racers}
    need(set(roster)==set(range(1,7)) and len({x[0] for x in roster.values()})==6,"morning roster identity")
    starts={};kimarite=None;winner_lane=None
    grp=ts[0].select(".suimen_div")
    need(len(grp)==6,"six venue actual start rows")
    for course,g in enumerate(grp,1):
        im=g.select("img.boat");st=g.select(".item_st");k=g.select(".item_kimari")
        need(len(im)==len(st)==len(k)==1,"venue start structure")
        m=re.fullmatch(r"/cdn/pc/images/yosou/icon_boat_([1-6])\.png(?:\?[^#]*)?",im[0].get("src",""))
        raw=txt(st[0]);need(m is not None and re.fullmatch(r"(?:F|L)?0?\.\d{2}",raw),"venue start identity")
        lane=int(m[1]);need(lane not in starts,"duplicate start lane")
        starts[lane]={"course":course,"start_raw":raw}
        kind=txt(k[0])
        if kind:
            need(kimarite is None and kind in ("逃げ","差し","まくり","まくり差し","抜き","恵まれ"),"ambiguous kimarite")
            kimarite=kind;winner_lane=lane
    entries=[]
    nonfinish=False
    for position,row in enumerate(rr[1:],1):
        need(len(row)==(5 if position==1 else 4),"venue finish row shape")
        label=txt(row[0])
        if label==str(position) and not nonfinish:
            place=position;finish_status=None
        else:
            need(position>3 and label in FINISH_STATUS,"nonstandard venue finish")
            nonfinish=True;place=None;finish_status=label
        lane=int(txt(row[1]));need(lane in roster and lane in starts and lane not in [x["lane"] for x in entries],"venue finish lane mismatch")
        player,name=roster[lane];need(txt(row[2])==name,"venue racer name mismatch")
        entries.append({"place":place,"lane":lane,"player_id":player,**starts[lane],"race_time":txt(row[3]) or None,**({"finish_status":finish_status} if finish_status else {})})
    order=[x["lane"] for x in entries[:3]]
    need(kimarite is not None and winner_lane==order[0],"winning lane/kimarite mismatch")
    pay=[row for row in rows(ps[0]) if len(row)==3 and txt(row[0])=="3連勝単式"]
    need(len(pay)==1 and txt(pay[0][1])=="-".join(map(str,order)),"venue payout/order mismatch")
    money=re.fullmatch(r"([\d,]+)円",txt(pay[0][2]));need(money is not None,"venue payout format")
    amount=int(money[1].replace(",",""));need(amount>0,"venue invalid payout")
    return {"entries":entries,"order":order,"payout3t":amount,"popularity3t":None,"kimarite":kimarite}

def encode(d):return json.dumps(d,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
def call(url,headers,data=None,method="GET",missing=False,timeout=15):
    with tempfile.TemporaryDirectory() as tmp:
        response=Path(tmp)/"response";body=Path(tmp)/"body"
        args=["curl","-sS","--max-time",str(timeout),"-o",str(response),"-w","%{http_code}","-X",method]
        for k,v in headers.items():args+=["-H",k+": "+v]
        if data is not None:body.write_bytes(data);args+=["--data-binary","@"+str(body)]
        p=subprocess.run(args+[url],capture_output=True,text=True)
        if p.returncode:raise RuntimeError(f"transport error {p.returncode}")
        code=int(p.stdout)
        if missing and code==404:return None
        if not 200<=code<300:
            detail=""
            if method=="POST":
                try:
                    d=json.loads(response.read_bytes())
                    if d.get("state") in ("official_fetch_error","source_http","official_redirect_identity_unverified"):
                        detail=" "+d["state"]+(" upstream="+str(d["http"]) if isinstance(d.get("http"),int) else "")
                except (ValueError,OSError,TypeError,AttributeError):pass
            raise RuntimeError(f"HTTP {code}{detail}")
        return response.read_bytes()
def choose_result(cutoffs,saved,retry,t,last):
    """Round robin over eligible unresolved races, independently of odds timing."""
    eligible=sorted(r for r,c in cutoffs.items() if r not in saved and t>=c+timedelta(minutes=9) and t>=retry.get(r,c))
    return next((r for r in eligible if r>last),eligible[0] if eligible else None)
def odds_window(cutoff,t):
    """Most recent due slot; late retries get their actual timestamp."""
    if not cutoff-timedelta(minutes=25)<=t<cutoff-timedelta(seconds=15):return None
    return min(slot for slot in SLOTS if t>=cutoff-timedelta(minutes=slot))
def main():
    date=now().date().isoformat();root=Path("cloudflare-data")
    prov=json.loads((root/"phase3-morning-provenance.json").read_bytes())
    need(prov["date"]==date and prov["origin"]=="shared_existing_morning" and prov["venues"]["ashiya"]["status"]=="shared_morning_ready","morning not verified")
    raw=(root/"venues/ashiya"/(date.replace("-","")+".json")).read_bytes()
    need(hashlib.sha256(raw).hexdigest()==prov["venues"]["ashiya"]["sha256"],"morning hash")
    m=json.loads(raw);need(m["date"]==date and m["venueId"]=="ashiya","morning identity")
    races={int(x["race"]):x for x in m["races"]};need(set(races)==set(range(1,13)),"schedule incomplete")
    for r,x in races.items():
        x["morning_deadline"]=x["deadline"];x["deadline"]=effective_deadline(date,r,x["deadline"],prov,root)
    cutoffs={r:datetime.fromisoformat(date+"T"+x["deadline"]+":00+09:00") for r,x in races.items()}
    first=int(os.environ.get("ASHIYA_FIRST","1"));last=int(os.environ.get("ASHIYA_LAST","12"))
    need(1<=first<=last<=12,"invalid race range")
    races={r:x for r,x in races.items() if first<=r<=last}
    cutoffs={r:c for r,c in cutoffs.items() if first<=r<=last}
    base="https://api.cloudflare.com/client/v4/accounts/"+os.environ["CF_ACCOUNT"]+"/r2/buckets/kyotei-cloudflare-shadow/objects/"
    auth={"Authorization":"Bearer "+os.environ["CF_TOKEN"]}
    headers={"x-probe-key":os.environ["SOURCE_KEY"],"Content-Type":"application/json"}
    def get(key):return call(base+key,auth,missing=True)
    def put(key,d,cutoff=None):
        payload=encode(d);envelope=encode({"payload":payload.decode(),"sha256":hashlib.sha256(payload).hexdigest()})
        if cutoff:need(now()<cutoff-timedelta(seconds=6),"save window closed")
        response=json.loads(call(base+key,{**auth,"Content-Type":"application/json"},envelope,"PUT",timeout=5))
        need(response["success"] is True,"R2 save")
        need(get(key)==envelope,"R2 readback")
    # One daily circuit breaker for this upstream, shared by both threads
    # and subsequent shadow sessions. No changes to LIVE or engine jobs.
    odds_stop=Event()
    result_stop=Event()
    source_lock=Lock()
    def source(page,r):
        venue=page in ("odds3t","raceresult")
        source_stop=odds_stop if page=="odds3t" else result_stop
        source_name="ashiya-venue" if venue else "national"
        guard_key=f"phase3/ashiya/odds-result/{date}/{source_name}-source-denied.json"
        with source_lock:
            if source_stop.is_set():raise SourceDenied("source stopped")
            # Fail closed if the persisted guard cannot be read.
            if get(guard_key) is not None:
                source_stop.set();raise SourceDenied("source denied earlier today")
            try:
                b=call(os.environ["SOURCE_URL"],headers,encode({"date":date,"race":r,"page":page,"deadline":races[r]["deadline"],"morning_deadline":races[r]["morning_deadline"]}),"POST",timeout=20)
            except RuntimeError as e:
                if access_denied(e):
                    source_stop.set()
                    try:
                        put(guard_key,{"schema":1,"date":date,"venue":"ashiya","source":"boatrace-ashiya.com" if venue else "boatrace.jp","reason":str(e)[:120],"at":now().isoformat()})
                    except Exception as guard_error:
                        print("source guard persistence failed:",str(guard_error)[:160],flush=True)
                    raise SourceDenied(str(e)) from e
                raise
            need(len(b)<700000,"source too large");return b
    def report_odds(r,message):
        print(f"{r}R odds {message}",flush=True)
        try:put(f"phase3/ashiya/odds-result/{date}/{r:02d}/status.json",{"schema":1,"venue":"ashiya","date":date,"race":r,"status":message[:160],"updated_at":now().isoformat(),"diagnostic_only":True})
        except Exception:pass
    attempts={};odds_retry={};odds_saved=set();results=set();result_retry={}
    # Track actual readback-verified latest values, not merely attempted slots.
    verified_races=set()
    recovery=os.environ.get("ASHIYA_RECOVERY_LATEST_ONLY")=="1"
    result_only=os.environ.get("ASHIYA_RESULT_ONLY")=="1"
    need(not (recovery and result_only),"conflicting session mode")
    end=max(cutoffs.values())+(timedelta(0) if recovery else timedelta(minutes=30))
    results_done=Event()
    def result_loop():
        # Own execution lane: never waits for odds, rotate pending races like Omura.
        last_race=0
        while not result_stop.is_set() and now()<end and now().date().isoformat()==date and len(results)<len(cutoffs):
            next_race=choose_result(cutoffs,results,result_retry,now(),last_race)
            if next_race is None:
                time.sleep(5);continue
            r=next_race;c=cutoffs[r];last_race=r
            result_retry[r]=now()+timedelta(minutes=1)
            prefix=f"phase3/ashiya/odds-result/{date}/{r:02d}/"
            try:
                existing=get(prefix+"result.json")
                if existing is not None:
                    env=json.loads(existing);payload=env["payload"];d=json.loads(payload)
                    need(hashlib.sha256(payload.encode()).hexdigest()==env["sha256"],"existing result hash")
                    need(d["date"]==date and d["race"]==r and d["venue"]=="ashiya" and d["morning_commit"]==prov["source_commit"] and d["prediction_input"] is False,"existing result identity")
                    if d["deadline"]==races[r]["deadline"]:results.add(r);continue
                    previous=json.loads((root/"phase3-ashiya-deadline-overrides.json").read_text())
                    prior=next((x.get("superseded_deadline") for x in previous["races"] if x["race"]==r),None)
                    need(d["deadline"] in (races[r]["morning_deadline"],prior),"unexpected previous result deadline")
                html=source("raceresult",r);fetched=now()
                data=parse_venue_result(html,races[r]["racers"])
                need(fetched>=c+timedelta(minutes=9),"result too early")
                d={"schema":1,"venue":"ashiya","date":date,"race":r,"deadline":races[r]["deadline"],"morning_commit":prov["source_commit"],"origin":"ashiya_official_display_result","source":"https://www.boatrace-ashiya.com/modules/yosou/group-odds-result.php?day="+date.replace("-","")+"&race="+str(r)+"&if=1","prediction_input":False,"fetched_at":fetched.isoformat(),**data}
                put(prefix+"result.json",d);results.add(r);print(f"{r}R result verified",flush=True)
            except SourceDenied as e:
                print(f"{r}R result stopped: {e}",flush=True);break
            except Exception as e:print(f"{r}R result unverified: {type(e).__name__}: {str(e)[:160]}",flush=True)
        results_done.set()
    if result_only:
        result_loop()
        print("result-only session; verified",sorted(results),"missing",sorted(set(cutoffs)-results),flush=True)
        if len(results)!=len(cutoffs):raise SystemExit(1)
        return
    result_thread=Thread(target=result_loop,name="ashiya-results")
    if recovery:results_done.set()
    else:result_thread.start()
    print("session",date,"end",end.isoformat(),flush=True)
    while not odds_stop.is_set() and now()<end and now().date().isoformat()==date:
        # Each race runs only in its pre-cutoff window; retry failures with bounded backoff.
        for r,c in cutoffs.items():
            if odds_stop.is_set():break
            t=now();slot=odds_window(c,t)
            if slot is None:continue
            k=(r,slot);due=c-timedelta(minutes=slot)
            if k in odds_saved or attempts.get(k,0)>=4 or t<odds_retry.get(k,due):continue
            attempts[k]=attempts.get(k,0)+1
            odds_retry[k]=t+timedelta(seconds=12)
            prefix=f"phase3/ashiya/odds-result/{date}/{r:02d}/"
            try:
                # Recovery re-reads real odds; historical slot presence does not prove the revised window.
                html=source("odds3t",r);fetched=now()
                odds=parse_venue_odds(html,date,r,{int(x["lane"]):x["name"] for x in races[r]["racers"]})
                need(due<=fetched<c,"odds time mismatch")
                d={"schema":1,"venue":"ashiya","date":date,"race":r,"deadline":races[r]["deadline"],"morning_commit":prov["source_commit"],"origin":"ashiya_official_display_odds","prediction_input":False,"slot":slot,"source_updated_at":None,"fetched_at":fetched.isoformat(),"odds":odds}
                # A late capture is published as latest, never as a missed historical snapshot.
                if not recovery and due<=fetched<min(due+timedelta(minutes=1),c):
                    if get(prefix+f"odds-{slot}.json") is None:put(prefix+f"odds-{slot}.json",d,c)
                latest={**d,"slot":None}
                put(prefix+"latest.json",latest,c)
                odds_saved.add(k);verified_races.add(r)
                report_odds(r,f"{slot}min latest verified; attempt {attempts[k]}")
            except Exception as e:
                report_odds(r,f"{slot}min attempt {attempts[k]} unverified: {type(e).__name__}: {str(e)[:120]}")
                if isinstance(e,SourceDenied):break
        if results_done.is_set() and now()>=max(cutoffs.values()):break
        time.sleep(5)
    if not recovery:result_thread.join()
    print("session ended",len(results),"verified results; odds attempted",len(attempts),flush=True)
    if odds_stop.is_set():
        for r,c in cutoffs.items():
            if now()<c and r not in verified_races:
                report_odds(r,"source denied; no further requests today")
        raise SystemExit("venue odds source denied; odds stopped, LIVE/engine unaffected")
    # An odds job must never report success when a race has no verified odds.
    # A previous valid snapshot may already exist (e.g. isolated recovery).
    def valid_latest(raw,r):
        if raw is None:return False
        try:
            envelope=json.loads(raw);payload=envelope["payload"]
            if hashlib.sha256(payload.encode()).hexdigest()!=envelope["sha256"]:return False
            d=json.loads(payload);c=cutoffs[r]
            f=datetime.fromisoformat(d["fetched_at"]);u=d["source_updated_at"]
            time_ok=(d["origin"]=="ashiya_official_display_odds" and u is None) or (d["origin"]=="official_venue_odds" and isinstance(u,str) and f-timedelta(minutes=60)<=datetime.fromisoformat(u)<=f)
            expected={f"{a}-{b}-{k}" for a in range(1,7) for b in range(1,7) for k in range(1,7) if len({a,b,k})==3}
            return (d["schema"]==1 and d["venue"]=="ashiya" and d["date"]==date and d["race"]==r and d["deadline"]==races[r]["deadline"] and d["morning_commit"]==prov["source_commit"] and time_ok and d["prediction_input"] is False and d["slot"] is None and c-timedelta(minutes=25)<=f<c and set(d["odds"])==expected and all(type(v) in (int,float) and 1<=v<=1000000 for v in d["odds"].values()))
        except (ValueError,KeyError,TypeError,AttributeError):return False
    missing=[]
    for r in cutoffs:
        prefix=f"phase3/ashiya/odds-result/{date}/{r:02d}/"
        if r not in verified_races:
            try:
                if valid_latest(get(prefix+"latest.json"),r):continue
            except Exception:pass
            missing.append(r)
    if missing:
        print("races without verified latest odds:",missing,flush=True)
        raise SystemExit(1)
    if not recovery and len(results)!=len(cutoffs): raise SystemExit(1)
if __name__=="__main__":main()
