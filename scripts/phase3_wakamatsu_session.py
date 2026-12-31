#!/usr/bin/env python3
"""Isolated Wakamatsu shadow race loops. No production writes or post-cutoff predictions."""
import copy,hashlib,json,os,time,sys,threading
from datetime import datetime,timedelta
from pathlib import Path
from phase3_wakamatsu_tide import ROOT,now,cutoff,morning,r2,valid,worker_json,recovery_tide
from phase3_wakamatsu_sources import direct,original,parse_odds,parse_result,need
from phase3_snapshot import validate_tide
from phase3_wakamatsu_native import venue_identity,venue_direct
from phase3_wakamatsu_adapter import attack_complete
from phase3_wakamatsu_result import run_results
from phase3_replay import execute_adopted,PIN
def encode(d):return json.dumps(d,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
def get(key):
    a=r2(key);return json.loads(a) if a else None
def put(key,d,limit=None):
    if limit is not None:need(now()<limit,"cutoff before write")
    b=encode(d);r2(key,b);need(r2(key)==b,"R2 readback mismatch")
def api(path):
    return worker_json(os.environ["LIVE_URL"]+path,"x-probe-key",os.environ["LIVE_KEY"])
def schedule(day):
    s=api("/schedule?date="+day)
    need(s.get("date")==day and s.get("venue")=="wakamatsu" and s.get("verified") is True and [x["race"] for x in s["deadlines"]]==list(range(1,13)),"unverified schedule")
    return {x["race"]:cutoff(day,x["deadline"]) for x in s["deadlines"]}
def source(day,r,page):
    x=api(f"/source?date={day}&race={r}&page={page}")
    need((x["date"],x["venue"],x["race"],x["page"])==(day,"wakamatsu",r,page),"source identity")
    fetched=datetime.fromisoformat(x["fetched_at"].replace("Z","+00:00"))
    need(fetched<=now(),"future source");return x["html"],fetched
def in_window(t,cut):return cut-timedelta(minutes=25)<=t<cut
def odds_slot(seconds):
    # Leave enough time for source verification and R2 readback before closing.
    if not 15 < seconds <= 1500:return None
    return min(x for x in (25,10,5,2,1) if seconds<=60*x)
def main():
    day=os.environ["TARGET_DATE"];need(now().date().isoformat()==day,"day mismatch")
    m=morning(ROOT/"cloudflare-data",day)
    if m is None:print("Wakamatsu not held");return
    commit,card=m;first=int(os.environ["FIRST"]);last=int(os.environ["LAST"]);need((first,last) in [(1,6),(7,12)],"segment")
    races={int(x["race"]):x for x in card["races"]}
    def key(r,k):return f"phase3/wakamatsu/live/{day}/{r:02d}/{k}.json"
    def envelope(r,c,data,t):return {"schema":1,"venue":"wakamatsu","date":day,"race_no":r,"deadline":c.strftime("%H:%M"),"morning_commit":commit,"source":"official_cloudflare","complete":True,"status":"complete","fetched_at":t.isoformat(),"data":data}
    def existing(r,k,c=None):
        d=get(key(r,k))
        if d is None:return None
        need((d.get("date"),d.get("venue"),d.get("race_no"),d.get("morning_commit"))==(day,"wakamatsu",r,commit),"stored identity mismatch")
        return d if c is None or d.get("deadline")==c.strftime("%H:%M") else None
    progress_cache={};progress_lock=threading.Lock()
    def report(r,k,msg):
        print(f"{now().isoformat()} {r}R {k}: {msg}",flush=True)
        doc={"schema":1,"date":day,"venue":"wakamatsu","race_no":r,"morning_commit":commit,"stage":k,"message":msg[:200],"at":now().isoformat()}
        with progress_lock:
            if progress_cache.get((r,k))==msg[:200]:return
            try:
                put(key(r,"status-"+k),doc)
                if k=="prediction":put(key(r,"status"),doc)
                progress_cache[(r,k)]=msg[:200]
            except Exception as e:print("progress write:",str(e)[:120],flush=True)
    def ids(r):return {int(x["lane"]):int(x["player_id"]) for x in races[r]["racers"]}
    # Morning is a wake-up candidate only. The venue's selected race is the live cutoff authority.
    candidates={r:cutoff(day,row["deadline"]) for r,row in races.items()}
    cache={};lock=threading.Lock()
    def venue_read(r,fresh=False):
        with lock:
            previous=cache.get(r)
            if not fresh and previous and (now()-previous[1]).total_seconds()<20:return previous
            h,stamp=source(day,r,"native")
            deadline,done=venue_identity(h,day,r)
            # Closed pages may replace the deadline header with race results. Never infer a cutoff from morning.
            c=cutoff(day,deadline) if deadline else (previous[2] if previous else None)
            result=(h,stamp,c,done);cache[r]=result
            return result
    def gate(r,c):
        _,_,official,done=venue_read(r,True)
        return official==c and not done and in_window(now(),c)
    def run_prediction(r,c,native_html,native_stamp):
        saved=existing(r,"prediction",c)
        if saved:
            prev=saved.get("data",{}).get("predictionFinal",{})
            if attack_complete(prev):
                report(r,"prediction","verified existing engine and RC1");return True
            comparison=prev.get("lane1FlyProbabilityComparison") or {}
            if comparison.get("status")=="fallback":
                prior_direct=existing(r,"direct",c)
                wx=prior_direct.get("data",{}) if prior_direct else {}
                if comparison.get("reason")!="wind_direction_code_unknown" or (wx.get("wind_direction"),wx.get("wind_speed"))!=(17,0):
                    report(r,"prediction","normal prediction retained; RC1 unavailable: "+str(comparison.get("reason")))
                    return True
            # A saved fallback comparison is not a complete attack map. Retry
            # only while the official cutoff is still in the future.
        deadline=c.strftime("%H:%M")
        # Capture is independent of the engine safety budget; even a late official
        # original exhibition is useful for display if observed before cutoff.
        if not in_window(now(),c):return False
        raw={}
        previous=[existing(r,k,c) for k in ("direct","exhibition","original_exhibition")]
        if all(previous) and all(in_window(datetime.fromisoformat(x["fetched_at"]),c) for x in previous) and all(any(y["lane"]==x["lane"] and y["player_id"]==x["player_id"] and y["exhibition_time"]==x["exhibition_time"] and y["tilt"]==x["tilt"] for y in previous[1]["data"]["entries"]) for x in previous[2]["data"]["entries"]):
            for k,x in zip(("direct","exhibition","original_exhibition"),previous):raw[k+".json"]=x
            stamp=max(datetime.fromisoformat(x["fetched_at"]) for x in previous)
        else:
            need(in_window(native_stamp,c),"native capture outside window")
            d,ex=venue_direct(native_html,day,r,deadline,ids(r),ROOT,native_stamp)
            need(in_window(now(),c),"native capture deadline elapsed")
            stamp=native_stamp
            for k,data in [("direct",d),("exhibition",{"entries":ex})]:
                prior=existing(r,k,c)
                if prior and prior.get("data")==data and in_window(datetime.fromisoformat(prior["fetched_at"]),c):
                    raw[k+".json"]=prior;continue
                doc=envelope(r,c,data,stamp);doc["source"]="official_wakamatsu_venue";raw[k+".json"]=doc;put(key(r,k),doc,c)
            # Original exhibition may arrive later; already verified LIVE remains visible.
            report(r,"direct","verified direct/exhibition R2 readback")
            try:
                o=original(native_html,ex,ROOT)
            except Exception as e:
                report(r,"original",str(e)[:200])
                # Keep explicitly unmeasured official values null, never pass partial rows to the engine.
                partial=original(native_html,ex,ROOT,allow_partial=True)
                need(any(x[k] is None for x in partial for k in ("lap_time","turn_time","straight_time")),"partial evidence required")
                doc=envelope(r,c,{"entries":partial},stamp)
                doc.update(source="official_wakamatsu_venue",complete=False,status="partial")
                prior=existing(r,"original_exhibition_partial",c)
                if not prior or prior.get("data")!=doc["data"]:put(key(r,"original_exhibition_partial"),doc,c)
                report(r,"original","verified partial original exhibition; engine waits for complete measurements")
                return False
            doc=envelope(r,c,{"entries":o},stamp);doc["source"]="official_wakamatsu_venue";raw["original_exhibition.json"]=doc;put(key(r,"original_exhibition"),doc,c)
        report(r,"live","verified direct/exhibition/original R2 readback")
        # Never spend the prediction reserve on late execution, but retain all actual LIVE captured above.
        if (c-now()).total_seconds()<=35:return False
        record=get(f"phase3/wakamatsu/tide/{day}.json")
        if record:
            need(record.get("morning_commit")==commit and record.get("date")==day and record.get("venue")=="wakamatsu","verified day tide identity mismatch")
            tide=record["tide"];valid(tide,day,cutoff(day,record["first_deadline"]),datetime.fromisoformat(record["verified_at"]));validate_tide(tide,day,deadline)
        else:
            need(r>1,"verified 1R tide not ready")
            recovery_key=f"phase3/wakamatsu/tide-recovery/{day}.json"
            record=get(recovery_key)
            if record is None:
                # First refresh failed: collect real source anew before a later race, never backdate it.
                need(gate(r,c),"recovery tide window")
                sys.path.insert(0,str(ROOT/"current-engine"/"automation"))
                from wakamatsu_v3_live import fetch_validated_tide,validate_tide_payload
                tide=fetch_validated_tide(day)
                reason=validate_tide_payload(tide,day);need(not reason,"recovery tide "+str(reason))
                need(gate(r,c),"recovery deadline changed")
                record={"schema":1,"date":day,"venue":"wakamatsu","morning_commit":commit,"origin":"verified_later_race_recovery","reference_race":r,"reference_deadline":deadline,"verified_at":now().isoformat(),"tide":tide}
                recovery_tide(record,day,commit,r,deadline)
                put(recovery_key,record,c)
                report(r,"tide","verified later-race recovery; not 1R refresh")
            tide=recovery_tide(record,day,commit,r,deadline)
        raw["tide.json"]=tide
        pre=copy.deepcopy(card)
        for row in pre["races"]:
            if int(row["race"])==r:row["deadline"]=deadline
        pre["tide"]={**(pre.get("tide") or {}),"date":day,"status":"ok","events":[{**e,"type":"満潮" if e["type"]=="high" else "干潮"} for e in tide["events"] if e["date"]==day]}
        timeout=min(120,max(15,int((c-now()).total_seconds())-20))
        need((c-now()).total_seconds()>35,"insufficient safe time")
        actual,metrics=execute_adopted(ROOT/"current-engine","wakamatsu",day,r,card,pre,raw,timeout)
        need(metrics and all(x["exit_code"]==0 for x in metrics),"adopted engine failed "+str(metrics)[:300])
        row=next(x for x in actual["races"] if int(x["race"])==r)
        final=row.get("predictionFinal") or {}
        need(final.get("finalPredictionStatus")=="complete" and len(final.get("tickets",[]))==10 and len((final.get("flyPrediction") or {}).get("tickets",[]))==10,"final prediction incomplete")
        need(gate(r,c),"deadline elapsed/changed after engine")
        published=envelope(r,c,{"predictionFinal":final,"predictionPre":row.get("predictionPre"),"prediction":row.get("prediction"),"preds":actual.get("preds",{}).get(str(r))},stamp)
        published["source"]="official_wakamatsu_venue" if raw["direct.json"].get("source")=="official_wakamatsu_venue" else published["source"]
        if saved:
            old=saved["data"]["predictionFinal"]
            for field in ("win","second","third","top3","tickets","flyPrediction","sab"):need(final.get(field)==old.get(field),"existing prediction changed "+field)
        published.update(engine_commit=PIN,completed_at=now().isoformat(),tide_sha256=hashlib.sha256(encode(tide)).hexdigest(),prediction_input_before_cutoff=True)
        put(key(r,"prediction"),published,c)
        if attack_complete(final):report(r,"prediction","verified engine, RC1 six boats/15 pairs and R2 readback")
        else:report(r,"prediction","verified normal engine and R2 readback; RC1 unavailable: "+str((final.get("lane1FlyProbabilityComparison") or {}).get("reason")))
        return True
    def engine_lane():
        # One engine at a time, but a failed or delayed race never owns the queue.
        pending=set(range(first,last+1));retry_at={}
        while pending and now().date().isoformat()==day:
            for r in sorted(pending.copy()):
                if time.monotonic()<retry_at.get(r,0):continue
                if now()<candidates[r]-timedelta(minutes=45):continue
                try:
                    h,stamp,c,done=venue_read(r)
                    if done:report(r,"prediction","official race closed");pending.remove(r);continue
                    need(c is not None,"open race cutoff unavailable")
                    remaining=(c-now()).total_seconds()
                    if remaining<=0:report(r,"prediction","cutoff passed; no late prediction");pending.remove(r);continue
                    if remaining>1500:
                        retry_at[r]=time.monotonic()+min(60,max(1,remaining-1500));continue
                    if run_prediction(r,c,h,stamp):pending.remove(r);continue
                    if (c-now()).total_seconds()<35:
                        report(r,"prediction","insufficient safe time; continuing pre-cutoff LIVE capture")
                        retry_at[r]=time.monotonic()+10;continue
                except PermissionError as e:report(r,"prediction",str(e));return
                except Exception as e:
                    report(r,"prediction",str(e)[:200])
                    latest=cache.get(r)
                    planned=latest[2] if latest and latest[2] else candidates[r]
                    if now()>=planned+timedelta(minutes=5):pending.remove(r);continue
                retry_at[r]=time.monotonic()+25
            if pending:time.sleep(5)
    def market_lane():
        finished=set();odds_slots=set();attempts={};next_market_request=0.0
        block_key=f"phase3/wakamatsu/live/{day}/market-source-blocked.json"
        # A previous explicit denial is shared across segments; do not repeatedly
        # access a denied source merely by restarting the session.
        try:
            blocked=get(block_key)
            if blocked:
                need((blocked.get("date"),blocked.get("venue"),blocked.get("morning_commit"))==(day,"wakamatsu",commit),"market block identity")
                for r in range(first,last+1):report(r,"market","source blocked earlier today; no new request")
                return
        except Exception as e:
            for r in range(first,last+1):report(r,"market","cannot verify source guard: "+str(e)[:140])
            return
        while len(finished)<last-first+1 and now().date().isoformat()==day:
            try:
                for r in range(first,last+1):
                    if r in finished:continue
                    planned=candidates[r];t=now()
                    known=cache.get(r)
                    if t<(known[2] if known and known[2] else planned)-timedelta(minutes=25):continue
                    if t>planned+timedelta(minutes=90):finished.add(r);continue
                    try:_,_,c,done=venue_read(r)
                    except PermissionError:raise
                    except Exception as e:report(r,"market",str(e)[:150]);continue
                    if c is None:report(r,"market","official race closed; no verified cutoff available");finished.add(r);continue
                    t=now();seconds=(c-t).total_seconds()
                    if done or seconds<=0:
                        if not existing(r,"odds"):report(r,"market","closed without captured odds")
                        finished.add(r);continue
                    slot=odds_slot(seconds)
                    if slot is not None:
                        token=(r,c,slot)
                        if token in odds_slots or attempts.get(token,0)>=2:continue
                        prior=existing(r,"odds",c)
                        if prior and odds_slot((c-datetime.fromisoformat(prior["fetched_at"])).total_seconds())==slot:
                            odds_slots.add(token);continue
                        if time.monotonic()<next_market_request:continue
                        # One national odds request at a time with a minimum spacing.
                        # Never hammer a failing slot or bypass an explicit upstream denial.
                        attempts[token]=attempts.get(token,0)+1
                        next_market_request=time.monotonic()+30
                        try:
                            h,stamp=source(day,r,"odds3t");names={int(x["lane"]):x["name"] for x in races[r]["racers"]}
                            updated,odds=parse_odds(h,day,r,c.strftime("%H:%M"),names)
                            need(in_window(stamp,c) and updated<=stamp and updated<c and gate(r,c),"odds cutoff mismatch")
                            put(key(r,"odds"),envelope(r,c,{"odds":odds,"source_updated_at":updated.isoformat(),"capture_slot":slot},stamp),c);odds_slots.add(token)
                            report(r,"odds","verified R2 odds slot "+str(slot))
                        except PermissionError:raise
                        except Exception as e:report(r,"odds",str(e)[:150])
            except PermissionError as e:
                # Explicit source denial is terminal, not a reason to bypass the source.
                # Persist the cause for all unresolved races while other lanes keep running.
                try:put(block_key,{"schema":1,"date":day,"venue":"wakamatsu","morning_commit":commit,"stage":"market","status":"source_blocked","reason":str(e)[:160],"at":now().isoformat()})
                except Exception as guard_error:print("market block record failed:",str(guard_error)[:150],flush=True)
                for affected in range(first,last+1):
                    if affected not in finished:report(affected,"market","blocked: "+str(e)[:160])
                return
            except Exception as e:
                print("market retry:",str(e)[:150],flush=True)
                report(r,"market","transient: "+str(e)[:150])
            time.sleep(30)
    # Recheck earlier races in the second segment; independently of national odds.
    def result_lane():run_results(day,commit,card,1,last)
    threads=[threading.Thread(target=engine_lane),threading.Thread(target=market_lane),threading.Thread(target=result_lane)]
    for t in threads:t.start()
    for t in threads:t.join()
    missing=[]
    for r in range(first,last+1):
        for k in ("direct","exhibition","original_exhibition","prediction","odds","result"):
            if not existing(r,k):missing.append(f"{r}R:{k}")
    if missing:raise SystemExit("Incomplete shadow lanes: "+", ".join(missing))
    print("All requested shadow lanes verified")
if __name__=="__main__":main()
