"""Read a date-, source- and morning-commit-bound shadow schedule correction."""
import json,re
from pathlib import Path
def effective_deadline(date,race,original,prov,root=Path("cloudflare-data")):
    path=root/"phase3-ashiya-deadline-overrides.json"
    if not path.exists():return original
    d=json.loads(path.read_text())
    if d.get("date")!=date:return original
    if d.get("schema")!=1 or d.get("venue")!="ashiya" or d.get("source")!="https://www.boatrace-ashiya.com/" or d.get("morning_commit")!=prov["source_commit"]:
        raise ValueError("schedule correction identity mismatch")
    found=[r for r in d["races"] if r["race"]==race]
    if not found:return original
    if len(found)!=1 or found[0]["morning_deadline"]!=original or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",found[0]["deadline"]):
        raise ValueError("schedule correction inconsistent")
    return found[0]["deadline"]
