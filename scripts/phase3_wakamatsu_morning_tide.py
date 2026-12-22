#!/usr/bin/env python3
"""Publish a verified two-day tide supplement, separate from immutable morning and LIVE inputs."""
import json,sys,re
from datetime import timedelta, date
from phase3_wakamatsu_tide import ROOT,now,cutoff,morning

def two_days(tide,day):
    tomorrow=(date.fromisoformat(day)+timedelta(days=1)).isoformat()
    result=[]
    for d in (day,tomorrow):
        events=[e for e in tide.get("events",[]) if e.get("date")==d]
        if len(events)<2 or {e.get("type") for e in events}!={"high","low"}:raise ValueError("missing dated extrema: "+d)
        mins=[]
        for e in events:
            if not re.fullmatch(r"(?:[01]?\d|2[0-3]):[0-5]\d",e["time"]) or type(e["level"]) is not int:raise ValueError("invalid tide event")
            h,m=map(int,e["time"].split(":"));mins.append(h*60+m)
        if len(mins)!=len(set(mins)):raise ValueError("duplicate tide event")
        result.extend(e for _,e in sorted(zip(mins,events),key=lambda x:x[0]))
    return result

def main():
    day=now().date().isoformat()
    state=morning(ROOT/"cloudflare-data",day)
    if state is None:return
    commit,card=state
    first=cutoff(day,card["races"][0]["deadline"])
    if now()>=first:raise ValueError("morning display window passed")
    sys.path.insert(0,str(ROOT/"tide-engine"/"automation"))
    from wakamatsu_v3_live import fetch_validated_tide,validate_tide_payload,SOURCE_URL
    tide=fetch_validated_tide(day)
    reason=validate_tide_payload(tide,day)
    if reason:raise ValueError(reason)
    if not tide["sourceUrl"].startswith(SOURCE_URL) or now()>=first:raise ValueError("source or window mismatch")
    tide["events"]=two_days(tide,day)
    result={"schema":1,"venue":"wakamatsu","date":day,"morning_commit":commit,"origin":"validated_morning_tide_display_only","tide":tide}
    path=ROOT/"cloudflare-data"/"phase3-wakamatsu-tide-extension.json"
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("Verified two-day Wakamatsu tide display supplement:",day,len(tide["events"]),"extrema")

if __name__=="__main__":main()
