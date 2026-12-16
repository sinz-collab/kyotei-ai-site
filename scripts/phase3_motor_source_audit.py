#!/usr/bin/env python3
"""Read-only comparison, never a replacement source for production forecasts."""
import argparse
import hashlib
import json
import sqlite3
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

NAMES={"karatsu":"唐津","fukuoka":"福岡","biwako":"びわこ","omura":"大村","shimonoseki":"下関"}

def digest(rows):
    return hashlib.sha256(json.dumps(rows,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()

def contiguous(days,start,end):
    return all((start+timedelta(days=i)).isoformat() in days for i in range((end-start).days+1))

def audit(db, reference):
    results={}
    with sqlite3.connect(db.resolve().as_uri()+"?mode=ro",uri=True) as conn:
        conn.row_factory=sqlite3.Row
        days={r[0] for r in conn.execute("SELECT race_date FROM source_days WHERE status='ok'")}
        venues={r[0] for r in conn.execute("SELECT DISTINCT venue FROM race_results")}
        for slug,spec in reference["venues"].items():
            day=date.fromisoformat(spec["date"])
            end=day-timedelta(days=1)
            # K archive venue labels are Japanese names. Fail closed on unknown labels.
            name=NAMES[slug]
            aliases=[v for v in venues if str(v).strip().replace(" ","").replace("　","")==name]
            summary=Counter()
            for motor,expected in spec["motors"].items():
                if len(aliases)!=1:
                    summary["venue_label_unavailable"]+=1; continue
                rows=conn.execute("""
                    SELECT race_date,finish_code,actual_course FROM race_results
                    WHERE venue=? AND motor_no=? AND race_date<? AND race_formed=1
                    ORDER BY race_date DESC,race_no DESC LIMIT 10
                """,(aliases[0],int(motor),day.isoformat())).fetchall()
                if len(rows)!=10:
                    summary["less_than_ten_official_rows"]+=1; continue
                start=date.fromisoformat(rows[-1]["race_date"])
                if not contiguous(days,start,end):
                    summary["source_days_incomplete"]+=1; continue
                finish=[str(r["finish_code"]) for r in rows]
                courses=[[str(r["finish_code"]),r["actual_course"]] for r in rows]
                summary["finish_exact" if digest(finish)==expected["finish_sha256"] else "finish_different"]+=1
                summary["finish_course_exact" if digest(courses)==expected["finish_course_sha256"] else "finish_course_different"]+=1
            results[slug]={"date":spec["date"],"motors_tested":len(spec["motors"]),
                "ambiguous_reference_motors":spec["ambiguous_reference_motors"],"counts":dict(summary)}
        return {"mode":"diagnostic_only","forecast_publication":False,
                "official_source_days":len(days),"last_official_source_date":max(days,default=None),
                "official_db_has_exhibition_time": "exhibition_time" in {r[1] for r in conn.execute("PRAGMA table_info(race_results)")},
                "official_db_has_exhibition_rank": "exhibition_rank" in {r[1] for r in conn.execute("PRAGMA table_info(race_results)")},
                "venues":results}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--db",type=Path,required=True)
    p.add_argument("--reference",type=Path,required=True)
    p.add_argument("--output",type=Path,required=True)
    a=p.parse_args()
    report=audit(a.db,json.loads(a.reference.read_text()))
    data=json.dumps(report,ensure_ascii=False,indent=2)+"\n"
    a.output.write_text(data); print(data)

if __name__=="__main__":main()
