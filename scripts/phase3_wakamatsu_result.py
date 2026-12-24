#!/usr/bin/env python3
"""Shadow-only Wakamatsu results from its official venue pages, independent of LIVE/odds."""
import json,re,time,os
from datetime import timedelta
from urllib.parse import urlencode,urlparse,parse_qs
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from bs4 import BeautifulSoup
from phase3_wakamatsu_native import js_field
from phase3_ashiya_odds_result_session import txt,rows,norm,need
from phase3_wakamatsu_tide import ROOT,now,cutoff,morning,r2

BASE="https://www.wmb.jp/sp/ajax/ajax_yosou.php"
SOURCE="official_wakamatsu_result"
def read(day,r,kind):
    need(kind in ("result","resultlist") and 1<=r<=12,"result request")
    url=BASE+"?"+urlencode({"targetday":day.replace("-",""),"race":r,"req":kind,"run":0})
    req=Request(url,headers={"X-Requested-With":"XMLHttpRequest","Referer":"https://www.wmb.jp/sp/","Accept":"text/html, */*; q=0.01"})
    try:
        with urlopen(req,timeout=15) as res:
            need(res.geturl()==url,"result redirect identity")
            raw=res.read(700001);need(0<len(raw)<=700000,"result body size")
            h=raw.decode(res.headers.get_content_charset() or "utf-8")
        return h,now()
    except HTTPError as e:
        if e.code in (403,429):raise PermissionError("official result access denied HTTP "+str(e.code)) from e
        raise

def identity(h,day,r,kind):
    s=BeautifulSoup(js_field(h,"tab_race_list"),"html.parser")
    a=s.select("a.tab_race")
    need(len(a)==12 and [x.get("data-race") for x in a]==[str(i) for i in range(1,13)],"result race list")
    need(all(x.get("data-day")==day.replace("-","") and x.get("data-req")==kind and x.get("data-run")=="0" for x in a),"result date/page identity")
    selected=s.select("a.tab_race.selected")
    need(len(selected)==1 and selected[0].get("data-race")==str(r) and js_field(h,"raceinfo_race")==f"{r}R","result selected race identity")
    return {int(x["data-race"]) for x in a if "done" in x.get("class",[]) and "not-yet" not in x.get("class",[])}

def payout(combo,money,pop):
    need(re.fullmatch(r"[1-6]-[1-6]-[1-6]",combo) and len(set(combo.split("-")))==3,"result combo")
    need(re.fullmatch(r"[0-9,]+円",money) and re.fullmatch(r"[0-9]{1,3}",pop),"result payout/pop format")
    amount=int(money[:-1].replace(",",""));n=int(pop)
    need(amount>0 and 1<=n<=120,"result payout/pop invalid")
    return ([int(x) for x in combo.split("-")],amount,n)

def ready_results(h,day,r=1):
    done=identity(h,day,r,"resultlist");s=BeautifulSoup(h,"html.parser")
    ts=[rows(t) for t in s.find_all("table") if rows(t) and [txt(x) for x in rows(t)[0]]==["レース","3連単","払戻金","人気","備考"]]
    need(len(ts)==1,"official results list table")
    out={}
    for row in ts[0]:
        if len(row)!=5 or not re.fullmatch(r"(?:[1-9]|1[0-2])R",txt(row[0])):continue
        n=int(txt(row[0])[:-1])
        if n in done and all(txt(x) for x in row[1:4]):
            need(n not in out,"duplicate list race")
            try:out[n]=payout(*(txt(x) for x in row[1:4]))
            except ValueError as e:print(f"{n}R list payout not verified: {e}",flush=True)
    return out

def parse_result(h,day,r,racers,expected):
    need(r in identity(h,day,r,"result"),"official result not closed")
    s=BeautifulSoup(h,"html.parser")
    ts=s.select("table.table_seiseki");need(len(ts)==1,"official finish table")
    table=ts[0];rr=rows(table)
    need(len(rr)==7 and [txt(x) for x in rr[0]]==["着","枠","選手名タイム",""],"finish table shape")
    roster={int(x["lane"]):(int(x["player_id"]),norm(x["name"])) for x in racers}
    need(set(roster)==set(range(1,7)) and len({x[0] for x in roster.values()})==6,"morning roster")
    groups=table.select(".suimen_div");need(len(groups)==6,"six actual start rows")
    starts={};winner=None;kimarite=None
    for course,g in enumerate(groups,1):
        im=g.select("img.boat");st=g.select(".item_st");k=g.select(".item_kimari")
        need(len(im)==len(st)==len(k)==1,"start structure")
        match=re.fullmatch(r"/cdn/sp/images/yosou/img_boat_([1-6])\.png(?:\?[^#]*)?",im[0].get("src",""))
        raw=txt(st[0]);need(match is not None and re.fullmatch(r"(?:F|L)?0?\.\d{2}",raw),"actual start identity")
        lane=int(match[1]);need(lane not in starts,"duplicate actual start")
        starts[lane]={"course":course,"start_raw":raw}
        kind=txt(k[0])
        if kind:
            need(winner is None and kind in ("逃げ","差し","まくり","まくり差し","抜き","恵まれ"),"ambiguous kimarite")
            winner=lane;kimarite=kind
    entries=[]
    for place,row in enumerate(rr[1:],1):
        finish=txt(row[0])
        exceptional=finish in ("転","落","沈","失","妨","エ","不")
        need(len(row)==(4 if place==1 else 3) and (finish==str(place) or (place>3 and exceptional)),"nonstandard finish")
        need(not any(x["place"] is None for x in entries) or exceptional,"rank after nonfinish")
        lane=int(txt(row[1]));need(lane in roster and lane in starts and lane not in [x["lane"] for x in entries],"finish lane identity")
        a=row[2].select("a.racer-namelink");t=row[2].select(".item_time")
        need(len(a)==1 and len(t)<=1,"racer/time structure")
        q=parse_qs(urlparse(a[0]["href"]).query);player,name=roster[lane]
        need(q.get("toban")==[str(player)] and txt(a[0])==name,"racer registration/name mismatch")
        rt=txt(t[0]) if t else ""
        if rt:need(re.fullmatch(r"\d+'\d{2}\"\d",rt),"race time format")
        entries.append({"place":None if exceptional else place,"lane":lane,"player_id":player,**starts[lane],"race_time":rt or None,**({"finish_status":finish} if exceptional else {})})
    order=[x["lane"] for x in entries[:3]]
    need(winner==order[0] and kimarite is not None,"winner/kimarite mismatch")
    pay=[row for t in s.find_all("table") for row in rows(t) if len(row)==4 and txt(row[0])=="3連単"]
    need(len(pay)==1,"official trifecta payout")
    actual=payout(*(txt(x) for x in pay[0][1:]))
    need(actual==expected and actual[0]==order,"list/detail/finish mismatch")
    return {"entries":entries,"order":order,"payout3t":actual[1],"popularity3t":actual[2],"kimarite":kimarite}

def key(day,r):return f"phase3/wakamatsu/live/{day}/{r:02d}/result.json"
def saved(day,r,commit):
    raw=r2(key(day,r))
    if raw is None:return False
    d=json.loads(raw)
    need((d.get("date"),d.get("venue"),d.get("race_no"),d.get("morning_commit"))==(day,"wakamatsu",r,commit),"stored result identity mismatch")
    need(d.get("complete") is True and d.get("status")=="complete" and len(d.get("data",{}).get("entries",[]))==6,"stored result incomplete")
    return True

def run_results(day,commit,card,first,last,continuous=True):
    races={int(x["race"]):x for x in card["races"]}
    pending=set(range(first,last+1));retry_at={};failures={}
    for r in sorted(pending.copy()):
        try:
            if saved(day,r,commit):pending.remove(r)
        except Exception as e:print(f"{r}R stored result check: {str(e)[:180]}",flush=True)
    block_key=f"phase3/wakamatsu/live/{day}/result-source-blocked.json"
    if pending:
        blocked=r2(block_key)
        if blocked:
            info=json.loads(blocked)
            need((info.get("date"),info.get("venue"),info.get("morning_commit"))==(day,"wakamatsu",commit),"result block identity")
            print("Result source explicitly denied earlier today; no new request.",flush=True)
            return pending
    stop=cutoff(day,races[last]["deadline"])+timedelta(minutes=80)
    while pending and now().date().isoformat()==day and now()<stop:
        # Morning is only a polling wake-up hint; official result publication is the authority.
        wake=min(cutoff(day,races[r]["deadline"]) for r in pending)+timedelta(minutes=4)
        if now()<wake:
            if not continuous:break
            time.sleep(min(60,max(1,(wake-now()).total_seconds())));continue
        try:
            h,_=read(day,1,"resultlist");ready=ready_results(h,day)
            for r in sorted(pending & ready.keys()):
                if time.monotonic()<retry_at.get(r,0):continue
                try:
                    if saved(day,r,commit):pending.remove(r);continue
                    h,stamp=read(day,r,"result")
                    d=parse_result(h,day,r,races[r]["racers"],ready[r])
                    doc={"schema":1,"venue":"wakamatsu","date":day,"race_no":r,"deadline":None,"morning_commit":commit,"source":SOURCE,"official_result_final":True,"complete":True,"status":"complete","fetched_at":stamp.isoformat(),"data":d}
                    # No fabricated cutoff and no changes to prediction inputs or existing files.
                    b=json.dumps(doc,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
                    if not saved(day,r,commit):
                        r2(key(day,r),b);need(r2(key(day,r))==b,"result R2 readback mismatch")
                    pending.remove(r)
                    print(f"{r}R official result verified; R2 readback OK",flush=True)
                except PermissionError:raise
                except Exception as e:
                    failures[r]=failures.get(r,0)+1
                    retry_at[r]=time.monotonic()+min(300,45*2**min(failures[r]-1,3))
                    print(f"{r}R result retry: {str(e)[:180]}",flush=True)
        except PermissionError as e:
            print(str(e),flush=True)
            block={"schema":1,"date":day,"venue":"wakamatsu","morning_commit":commit,"stage":"result","status":"source_blocked","reason":str(e)[:160],"at":now().isoformat()}
            try:r2(block_key,json.dumps(block,ensure_ascii=False,separators=(",",":")).encode())
            except Exception as guard_error:print("result block record failed:",str(guard_error)[:150],flush=True)
            break
        except Exception as e:print("result list retry:",str(e)[:180],flush=True)
        if not continuous or not pending:break
        time.sleep(45)
    if pending:print("unresolved results:",sorted(pending),flush=True)
    return pending

def main():
    day=now().date().isoformat()
    m=morning(ROOT/"cloudflare-data",day)
    if m is None:print("Wakamatsu not held");return
    commit,card=m;first=int(os.environ.get("FIRST","1"));last=int(os.environ.get("LAST","12"))
    need(1<=first<=last<=12,"result range")
    pending=run_results(day,commit,card,first,last,continuous=os.environ.get("RESULT_SWEEP")!="1")
    if pending and os.environ.get("RESULT_SWEEP")!="1":raise SystemExit("unresolved Wakamatsu results")
if __name__=="__main__":main()
