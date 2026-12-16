#!/usr/bin/env python3
"""Immutable, content-addressed Phase 3 input staging (local/R2 object layout).

No network or production writes. A producer must supply independently captured
morning and pre documents. No use of the mutable data repository main branch.
The object layout can be copied to a validation R2 bucket by a separate uploader.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import os
import tempfile
import re
from datetime import datetime
from pathlib import Path

from phase3_replay import PIN, VENUES, REQUIRED, race_row

ALLOWED = REQUIRED | {"odds.json", "status.json", "tide.json"}
SHA = re.compile(r"^[a-f0-9]{64}$")
HEX_COMMIT = re.compile(r"^[a-f0-9]{40}$")
MAX_UNCOMPRESSED = 64 * 1024 * 1024

def sha(data):
    return hashlib.sha256(data).hexdigest()

def canonical(value):
    return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False).encode()

def parse_time(value):
    t = datetime.fromisoformat(value)
    if t.tzinfo is None:
        raise ValueError("timezone_required")
    return t

def validate_identity(venue,date,race,deadline):
    if venue not in VENUES or type(race) is not int or not 1 <= race <= 12:
        raise ValueError("invalid_race_identity")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}",date) or not re.fullmatch(r"\d{2}:\d{2}",deadline):
        raise ValueError("invalid_date_or_deadline")
    return parse_time(f"{date}T{deadline}:00+09:00")

def boxer_rows(rows):
    if not isinstance(rows,list) or len(rows)!=6:
        raise ValueError("six_racers_required")
    result={}
    for row in rows:
        lane, player=row.get("lane"),row.get("player_id")
        if type(lane) is not int or lane not in range(1,7) or lane in result or type(player) is not int or not 1000<=player<=9999:
            raise ValueError("invalid_racer_identity")
        result[lane]=player
    if len(set(result.values()))!=6:
        raise ValueError("duplicate_player_id")
    return result

def validate_payload(payload,venue,date,race):
    if payload.get("venueId")!=venue or payload.get("date")!=date:
        raise ValueError("daily_payload_identity_mismatch")
    row=race_row(payload,race)
    return row,boxer_rows(row.get("racers") or row.get("entries"))

def validate_tide(tide,date,deadline):
    cutoff=parse_time(f"{date}T{deadline}:00+09:00")
    if (tide.get("status")!="ok" or tide.get("fresh") is not True
        or tide.get("sourceDate")!=date or tide.get("targetDate")!=date
        or not isinstance(tide.get("events"),list) or not tide["events"]
        or not isinstance(tide.get("sourceUrl"),str) or not tide["sourceUrl"].startswith("https://tide.chowari.jp/40/401005/20852/")):
        raise ValueError("unverified_tide_payload")
    captured=parse_time(tide["fetchedAt"])
    if captured>=cutoff or captured.astimezone(cutoff.tzinfo).date()!=cutoff.date():
        raise ValueError("tide_at_or_after_cutoff_or_stale")
    return tide

def validate_docs(manifest, docs):
    venue,date,race,deadline=(manifest[k] for k in ("venue","date","race","deadline"))
    cutoff=validate_identity(venue,date,race,deadline)
    if manifest.get("engine_commit")!=PIN or manifest.get("schema")!=1:
        raise ValueError("invalid_schema_or_engine_pin")
    if manifest.get("origin") not in ("historical_fixture","independent_cloudflare"):
        raise ValueError("invalid_input_origin")
    if not REQUIRED <= set(docs) or set(docs)-ALLOWED-{"morning.json","pre.json"}:
        raise ValueError("raw_documents_incomplete_or_unknown")
    morning, _=validate_payload(docs["morning.json"],venue,date,race)
    pre, p_ids=validate_payload(docs["pre.json"],venue,date,race)
    if pre.get("deadline")!=deadline:
        raise ValueError("pre_deadline_mismatch")
    # Changes in the field must be reflected in the independent pre snapshot;
    # never force an old morning registration number into current LIVE data.
    for key in ("morning","pre"):
        captured=parse_time(manifest[f"{key}_captured_at"])
        if captured>=cutoff:
            raise ValueError(f"{key}_at_or_after_deadline")
    if parse_time(manifest["morning_captured_at"])>parse_time(manifest["pre_captured_at"]):
        raise ValueError("morning_after_pre")
    if pre.get("result") or pre.get("raceResult"):
        raise ValueError("target_result_in_pre")
    if venue=="wakamatsu":
        if "tide.json" not in docs:
            raise ValueError("verified_tide_required")
        validate_tide(docs["tide.json"],date,deadline)
    elif "tide.json" in docs:
        raise ValueError("unexpected_tide_document")
    for name,doc in docs.items():
        if name in ("morning.json","pre.json","tide.json"):
            continue
        if (doc.get("venue"),doc.get("date"),doc.get("race_no"))!=(venue,date,race):
            raise ValueError("raw_identity_mismatch:"+name)
        if doc.get("deadline")!=deadline or parse_time(doc["fetched_at"])>=cutoff:
            raise ValueError("raw_deadline_mismatch_or_late:"+name)
        if doc.get("complete") is not True or doc.get("status")!="complete":
            raise ValueError("raw_incomplete:"+name)
        if name in REQUIRED:
            rows=doc["data"]["racers" if name=="direct.json" else "entries"]
            if boxer_rows(rows)!=p_ids:
                raise ValueError("raw_racer_mismatch:"+name)
        if name=="status.json":
            # Status documents are not passed into the prediction engine.
            continue
    # Independent acquisition must not silently turn unknown wind into calm.
    # Existing engines may handle optional weather; this gate intentionally
    # requires verifiable observed weather for an independent publication candidate.
    if manifest["origin"]=="independent_cloudflare":
        d=docs["direct.json"]["data"]
        for key in ("wind_speed","wind_direction","wave_height","air_temperature","water_temperature"):
            v=d.get(key)
            if type(v) not in (int,float) or not math.isfinite(v):
                raise ValueError("unverified_weather:"+key)
        for key in ("stabilizer","lap_shortened"):
            if key not in d or d[key] is None:
                raise ValueError("unverified_race_condition:"+key)
        if manifest.get("weather_observed_for_race")!=race:
            raise ValueError("weather_race_unverified")
        observed=parse_time(manifest["weather_observed_at"])
        if observed>=cutoff or observed>parse_time(docs["direct.json"]["fetched_at"]) or observed.date()!=cutoff.date():
            raise ValueError("weather_observation_time_invalid")
    return cutoff

def immutable_write(root,key,body):
    path=root/key
    path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent,prefix=".phase3-",delete=False) as f:
        temp=Path(f.name)
        f.write(body)
        f.flush()
        os.fsync(f.fileno())
    try:
        try:
            os.link(temp,path)
        except FileExistsError:
            if path.read_bytes()!=body:
                raise ValueError("immutable_object_collision")
    finally:
        temp.unlink(missing_ok=True)
    return path

def stage(root, manifest, docs):
    """Return an immutable job manifest path. Documents are raw JSON bytes."""
    if "objects" in manifest:
        raise ValueError("manifest_objects_reserved")
    values={name:json.loads(body) for name,body in docs.items()}
    validate_docs(manifest,values)
    descriptors={}
    for name,body in docs.items():
        if len(body)>MAX_UNCOMPRESSED:
            raise ValueError("oversized_input")
        digest=sha(body)
        key=f"phase3/objects/{manifest['date']}/{digest}.json.gz"
        compressed=gzip.compress(body,compresslevel=6,mtime=0)
        immutable_write(root,key,compressed)
        descriptors[name]={"key":key,"sha256":digest,"bytes":len(body)}
    final={**manifest,"objects":descriptors}
    body=canonical(final)
    key=f"phase3/jobs/{manifest['date']}/{manifest['venue']}/{manifest['race']:02d}/{sha(body)}.json"
    return immutable_write(root,key,body)

def open_job(root, path):
    body=path.read_bytes()
    if path.stem!=sha(body):
        raise ValueError("manifest_hash_mismatch")
    manifest=json.loads(body)
    validate_identity(manifest["venue"],manifest["date"],manifest["race"],manifest["deadline"])
    expected=Path(f"phase3/jobs/{manifest['date']}/{manifest['venue']}/{manifest['race']:02d}/{sha(body)}.json")
    if path.resolve()!=(root/expected).resolve():
        raise ValueError("manifest_path_mismatch")
    docs={}
    for name,desc in manifest["objects"].items():
        digest=desc["sha256"]
        if not SHA.fullmatch(digest) or desc["key"]!=f"phase3/objects/{manifest['date']}/{digest}.json.gz" or not 0<=desc["bytes"]<=MAX_UNCOMPRESSED:
            raise ValueError("invalid_object_reference")
        with gzip.open(root/desc["key"],"rb") as stream:
            data=stream.read(desc["bytes"]+1)
        if len(data)!=desc["bytes"] or sha(data)!=digest:
            raise ValueError("object_hash_or_size_mismatch")
        docs[name]=json.loads(data)
    validate_docs(manifest,docs)
    return manifest,docs

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--root",required=True,type=Path)
    p.add_argument("--manifest",required=True,type=Path,help="Capture metadata without objects member")
    p.add_argument("--morning",required=True,type=Path)
    p.add_argument("--pre",required=True,type=Path)
    p.add_argument("--raw",required=True,type=Path)
    a=p.parse_args()
    meta=json.loads(a.manifest.read_text())
    cutoff=validate_identity(meta["venue"],meta["date"],meta["race"],meta["deadline"])
    docs={"morning.json":a.morning.read_bytes(),"pre.json":a.pre.read_bytes()}
    for path in sorted(a.raw.glob("*.json")):
        if path.name not in ALLOWED:
            continue
        body=path.read_bytes()
        if parse_time(json.loads(body)["fetchedAt" if path.name=="tide.json" else "fetched_at"])<cutoff:
            docs[path.name]=body
    job=stage(a.root,meta,docs)
    print(job)

if __name__=="__main__":
    main()
