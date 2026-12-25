#!/usr/bin/env python3
"""Prepare the compact, non-publishable Omura preview from an actual engine artifact."""
import argparse
import json
import math
import re
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

PIN = "9e1629ff437d120aec7a691cad25fad3aa748948"
JST = ZoneInfo("Asia/Tokyo")
HEX = re.compile(r"[a-f0-9]{64}")

def need(ok, message):
    if not ok:
        raise ValueError(message)

def timestamp(value):
    t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    need(t.tzinfo is not None, "timezone required")
    return t

def probability(v):
    return type(v) in (float, int) and math.isfinite(v) and 0 <= v <= 100

def ticket_rows(rows):
    need(isinstance(rows,list) and len(rows)==10, "exactly ten tickets required")
    result=[]
    for r in rows:
        combo=r.get("combo")
        need(isinstance(combo,str) and re.fullmatch(r"[1-6]-[1-6]-[1-6]",combo) and len(set(combo.split("-")))==3, "invalid ticket")
        need(probability(r.get("probability")), "ticket probability invalid")
        result.append({"combo":combo,"probability":r["probability"]})
    need(len({x["combo"] for x in result})==10, "duplicate tickets")
    return result

def attack_display(a):
    """Pass through the original engine values; no replacement or interpolation."""
    if not isinstance(a, dict) or (a.get("scope"), a.get("status"), a.get("stage")) != ("omura_only_independent", "complete", "final"):
        return None
    order, boats = a.get("entryOrder"), a.get("boats")
    if not isinstance(order,list) or len(order)!=6 or any(type(n) is not int for n in order) or set(order)!=set(range(1,7)) or not isinstance(boats,list) or len(boats)!=6:
        return None
    if not all(isinstance(b,dict) and type(b.get("lane")) is int and b["lane"] in order and b.get("entryCourse")==order.index(b["lane"])+1 for b in boats):
        return None
    if {b["lane"] for b in boats}!=set(order):
        return None
    for b in boats:
        fusion=b.get("stFusion")
        st=fusion.get("fusedSt") if isinstance(fusion,dict) else None
        if type(st) not in (int,float) or not math.isfinite(st):
            return None
    return a

def prepare(d, now):
    need(d.get("diagnostic_only") is True and d.get("publishable") is False and
         all(d.get(k) is True for k in ("passed","identity_verified","cutoff_verified","engine_applied")), "diagnostic admission")
    date,race,sha=d["date"],d["race"],d["evidence_sha256"]
    need(now.tzinfo is not None and now.astimezone(JST).date().isoformat()==date and type(race) is int and 1<=race<=12, "target identity")
    need(isinstance(sha,str) and HEX.fullmatch(sha) and d.get("evidence_key")==f"phase3/source-captures/{date}/omura/{race:02d}/{sha}.json", "evidence key")
    need(d.get("engine_commit")==PIN and re.fullmatch(r"[a-f0-9]{40}",d.get("morning_commit","")), "provenance")
    need(re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",d.get("deadline","")), "deadline")
    cutoff=timestamp(date+"T"+d["deadline"]+":00+09:00")
    fetched=timestamp(d["source_fetched_at"])
    need(cutoff-timedelta(minutes=25)<=fetched<=now<cutoff, "preview must complete before cutoff")
    f=d["prediction"]["predictionFinal"]
    need(f.get("phase")=="final" and f.get("finalPredictionStatus")=="complete", "engine output status")
    maps={}
    for field in ("win","second","third"):
        p=f[field]
        need(set(p)==set("123456") and all(probability(v) for v in p.values()) and 99<=sum(p.values())<=101, "incomplete probability map")
        maps[field]=p
    sab=f["sab"]
    need(sab in ("S","A","B","見"), "SAB invalid")
    normal=ticket_rows(f["tickets"])
    fly=ticket_rows(f["flyPrediction"]["tickets"])
    attack=f["omuraAttack"]
    head,complete=attack["headFlyProbability"],attack["completeFlyProbability"]
    need(probability(head) and probability(complete) and complete<=head, "fly probability invalid")
    all_combos=f["trifectaProbabilities"]["ordered"]
    need(len(all_combos)==120 and len({x["combo"] for x in all_combos})==120 and all(probability(x.get("probability")) and re.fullmatch(r"[1-6]-[1-6]-[1-6]",x["combo"]) and len(set(x["combo"].split("-")))==3 for x in all_combos) and 99<=sum(x["probability"] for x in all_combos)<=101, "invalid 120 probabilities")
    missing=d.get("missing")
    need(isinstance(missing,list) and all(isinstance(x,str) for x in missing), "missing input metadata")
    return {"schema":1,"venue":"omura","date":date,"race":race,"evidence_sha256":sha,
            "engine_commit":PIN,"morning_commit":d["morning_commit"],"diagnostic_only":True,
            "publishable":False,"status":"verified_engine_diagnostic","deadline":d["deadline"],
            "source_fetched_at":d["source_fetched_at"],"prepared_at":now.isoformat(),"missing":missing,
            **maps,"sab":sab,"head_fly":head,"complete_fly":complete,"normal":normal,"fly":fly,
            "trifecta_count":len(all_combos),**({"omuraAttack":attack_display(attack)} if attack_display(attack) is not None else {})}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("artifact",type=Path)
    p.add_argument("output",type=Path)
    a=p.parse_args()
    d=json.loads(a.artifact.read_text())
    v=prepare(d,datetime.now(JST))
    a.output.write_text(json.dumps(v,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")

if __name__=="__main__":
    main()
