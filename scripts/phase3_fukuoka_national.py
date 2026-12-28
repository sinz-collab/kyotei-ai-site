#!/usr/bin/env python3
"""Fukuoka national direct/exhibition and market: strict official race/date identity."""
import json,re,subprocess
from urllib.parse import urlparse,parse_qs
from bs4 import BeautifulSoup
from phase3_ashiya_odds_result_session import txt,rows,table,norm,need
import phase3_ashiya_odds_result_session as common
def identity(s,r,deadline,page):
    a=table(s,["レース"]+[str(i)+"R" for i in range(1,13)])
    need(len(a)==2 and len(a[1])==13 and txt(a[1][0])=="締切予定時刻" and txt(a[1][r])==deadline,"official schedule mismatch")
    active=[txt(x) for x in s.select("li.is-active")]
    need({"beforeinfo":"直前情報","odds3t":"3連単","raceresult":"結果"}[page] in active,"page type mismatch")
    links=[]
    for i,c in enumerate(a[0][1:],1):
        for l in c.select("a[href]"):
            q=parse_qs(urlparse(l["href"]).query)
            if q.get("jcd")==["22"] and q.get("rno")==[str(i)] and q.get("hd"):links.append((i,q["hd"][0]))
    need(len(links)>=11 and len({v for _,v in links})==1,"national venue/race links")
    return links[0][1]
def verified_identity(s,date,r,deadline,page):
    need(identity(s,r,deadline,page)==date.replace("-",""),"national date mismatch")
def parse_odds(html,date,r,deadline,names):
    verified_identity(BeautifulSoup(html,"html.parser"),date,r,deadline,"odds3t")
    return common.parse_odds(html,date,r,deadline,names)
def parse_result(html,date,r,deadline,ids):
    s=BeautifulSoup(html,"html.parser");verified_identity(s,date,r,deadline,"raceresult")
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
        finish_status=txt(row[0]);exceptional=finish_status in ("転","落","沈","失","妨","エ","不","F","L","欠")
        need(len(row)==4 and (finish_status==str(place) or (place>3 and exceptional)),"nonstandard finish")
        need(not any(x["place"] is None for x in entries) or exceptional,"rank after nonfinish")
        lane=int(txt(row[1]));match=re.match(r"(\d{4})(\D.+)",txt(row[2]));need(match is not None,"racer registration")
        player=int(match[1]);need(ids.get(lane)==player and lane in starts and lane not in [x["lane"] for x in entries],"racer mismatch")
        entries.append({"place":None if exceptional else place,"lane":lane,"player_id":player,**starts[lane],"race_time":txt(row[3]) or None,**({"finish_status":finish_status} if exceptional else {})})
    order=[x["lane"] for x in entries[:3]]
    payout=table(s,["勝式","組番","払戻金","人気"])
    need(len(payout)>=3 and len(payout[1])==4 and txt(payout[1][0])=="3連単" and len(payout[2])==3 and all(not txt(x) for x in payout[2]),"ambiguous trifecta payout")
    need(txt(payout[1][1])=="-".join(map(str,order)),"payout/order mismatch")
    money=re.fullmatch(r"[¥￥]([\d,]+)",txt(payout[1][2]));need(money is not None,"payout")
    amount=int(money[1].replace(",",""));pop=int(txt(payout[1][3]));need(amount>0 and 1<=pop<=120,"payout/popularity")
    k=table(s,["決まり手"]);need(len(k)==2 and len(k[1])==1,"kimarite table")
    kimarite=txt(k[1][0]);need(kimarite in ("逃げ","差し","まくり","まくり差し","抜き","恵まれ"),"kimarite")
    return {"entries":entries,"order":order,"payout3t":amount,"popularity3t":pop,"kimarite":kimarite}
common.identity=identity
def number(s,pattern):
    need(re.fullmatch(pattern,s) is not None,"invalid number "+s)
    return float(re.match(r"[+-]?(?:\d+(?:\.\d+)?|\.\d+)",s)[0])
def direct(html,date,r,deadline,ids):
    s=BeautifulSoup(html,"html.parser");verified_identity(s,date,r,deadline,"beforeinfo")
    ts=[t for t in s.find_all("table") if "調整重量" in txt(t) and "展示タイム" in txt(t)]
    need(len(ts)==1,"direct table");boats={}
    for b in ts[0].find_all("tbody",recursive=False):
        rr=rows(b)
        if not rr or not rr[0]:continue
        a=rr[0]
        if not re.fullmatch("[1-6]",txt(a[0])):continue
        lane=int(txt(a[0]));need(len(a)>=8 and lane not in boats,"direct row")
        ids2={int(q["toban"][0]) for l in a[2].select("a[href]") if (q:=parse_qs(urlparse(l["href"]).query)).get("toban")}
        need(ids2=={ids[lane]},"registration mismatch")
        boats[lane]={"lane":lane,"player_id":ids[lane],"name":a[2].get_text(" ",strip=True),"weight":number(txt(a[3]),r"\d+(?:\.\d+)?kg"),"exhibition_time":number(txt(a[4]),r"[5-8]\.\d{2}"),"tilt":number(txt(a[5]),r"-?\d+(?:\.\d+)?"),"parts_exchange":[x.get_text(strip=True) for x in a[7].select("li")],"withdrawn":False}
        if len(rr)>=3 and rr[2] and re.fullmatch(r"\d+(?:\.\d+)?",txt(rr[2][0])):boats[lane]["weight_adjustment"]=float(txt(rr[2][0]))
    need(set(boats)==set(ids)==set(range(1,7)),"six direct boats")
    st=table(s,["スタート展示"]);need(len(st)==8,"start rows")
    ex=[]
    for course,row in enumerate(st[2:],1):
        m=re.fullmatch(r"([1-6])((?:F)?0?\.\d{2})",txt(row[0]));need(m is not None,"ST unverified")
        lane=int(m[1]);v=float(m[2].replace("F","-"))
        ex.append({"lane":lane,"player_id":ids[lane],"name":boats[lane]["name"],"exhibition_course":course,"start_raw":m[2],"start_time":v,"exhibition_time":boats[lane]["exhibition_time"],"tilt":boats[lane]["tilt"]})
    need({x["lane"] for x in ex}==set(ids),"start identity")
    rank=lambda key,v:1+sum(x[key]<v for x in ex)
    for x in ex:x.update(start_rank=rank("start_time",x["start_time"]),exhibition_rank=rank("exhibition_time",x["exhibition_time"]),exhibition_gap=round(x["exhibition_time"]-min(y["exhibition_time"] for y in ex),2))
    def weather(cls,pat):
        a=s.select(".weather1 ."+cls+" .weather1_bodyUnitLabelData")
        need(len(a)==1,"weather "+cls);return number(txt(a[0]),pat)
    w=s.select(".weather1 .is-windDirection .weather1_bodyUnitImage");need(len(w)==1,"wind direction")
    d=[int(m[1]) for c in w[0].get("class",[]) if (m:=re.fullmatch(r"is-wind(\d+)",c))];need(len(d)==1,"wind code")
    wx=s.select(".weather1 .is-weather .weather1_bodyUnitLabelTitle");need(len(wx)==1 and txt(wx[0]),"weather condition")
    heads=[txt(x) for x in s.select("h2,h3,h4") if re.search(r"(?:1800|1200)m",txt(x))];need(len(heads)==1,"distance unknown")
    flags=" ".join([txt(s)]+[str(x.get("alt",""))+" "+str(x.get("title","")) for x in s.select("[alt],[title]")])
    stabilizer="安定板" in flags
    if stabilizer:need(re.search(r"安定板\s*(?:を\s*)?(?:使用|装着)",flags) is not None and not re.search(r"安定板\s*(?:非使用|不使用|使用なし|なし|使用しない)",flags),"stabilizer ambiguous")
    short="1200m" in heads[0];need(short or not re.search(r"周回短縮|2周レース",flags),"distance ambiguous")
    order=[x["lane"] for x in ex]
    return {"racers":[{k:v for k,v in boats[i].items() if k!="exhibition_time"} for i in range(1,7)],"actual_entry":order,"entry_changed":order!=list(range(1,7)),"weather":txt(wx[0]),"wind_direction":d[0],"wind_speed":weather("is-wind",r"\d+(?:\.\d+)?m"),"wave_height":weather("is-wave",r"\d+(?:\.\d+)?cm"),"air_temperature":weather("is-direction",r"-?\d+(?:\.\d+)?(?:℃|°C)"),"water_temperature":weather("is-waterTemperature",r"-?\d+(?:\.\d+)?(?:℃|°C)"),"stabilizer":stabilizer,"lap_shortened":short},ex
