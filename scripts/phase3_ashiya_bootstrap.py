"""Select a bounded Ashiya session from verified morning data; no source calls."""
import hashlib,json,sys
from pathlib import Path
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
JST=ZoneInfo("Asia/Tokyo")
def plan(root,now,retry=()):
    date=now.astimezone(JST).date().isoformat()
    p=json.loads((root/"phase3-morning-provenance.json").read_text())
    if p.get("date")!=date or p.get("origin")!="shared_existing_morning":return 0
    v=p.get("venues",{}).get("ashiya",{})
    if v.get("status")!="shared_morning_ready":return 0
    raw=(root/"venues/ashiya"/(date.replace("-","")+".json")).read_bytes()
    if hashlib.sha256(raw).hexdigest()!=v["sha256"]:raise ValueError("Ashiya morning hash")
    doc=json.loads(raw)
    if doc["date"]!=date or doc["venueId"]!="ashiya":raise ValueError("Ashiya identity")
    rows=doc["races"]
    if [int(r["race"]) for r in rows]!=list(range(1,13)):raise ValueError("Ashiya race identity")
    times=[datetime.fromisoformat(date+"T"+r["deadline"]+":00+09:00") for r in rows]
    if not all(a<b for a,b in zip(times,times[1:])):raise ValueError("Ashiya deadlines")
    for first in (1,7):
        c=times[first-1]
        if c-timedelta(minutes=45)<=now<times[first+5]+(timedelta(minutes=30) if 'ready_races' in v else timedelta(0)):
            marker=root/f"phase3-ashiya-auto-{first}-request.json"
            if marker.exists() and json.loads(marker.read_text()).get("date")==date and first not in retry:continue
            return first
    return 0
if __name__=="__main__":print(plan(Path("cloudflare-data"),datetime.now(JST),{int(x) for x in sys.argv[1:]}))
