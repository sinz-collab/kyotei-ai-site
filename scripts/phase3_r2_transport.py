#!/usr/bin/env python3
"""Send/fetch independently captured Phase 3 jobs through an isolated gateway.

No production endpoints, no query-string secrets. Not enabled by a workflow
until validation deployment and the morning producer are explicitly connected.
"""
from __future__ import annotations

import argparse
import gzip
import io
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from datetime import datetime

from phase3_snapshot import open_job, immutable_write, sha, validate_identity

OBJECT=re.compile(r"phase3/objects/\d{4}-\d{2}-\d{2}/[a-f0-9]{64}\.json\.gz")
JOB=re.compile(r"phase3/jobs/\d{4}-\d{2}-\d{2}/[a-z]+/\d{2}/[a-f0-9]{64}\.json")

class Transport:
    def __init__(self,base,key):
        u=urllib.parse.urlsplit(base)
        if u.scheme!="https" or not u.hostname or u.username or u.password or u.query or u.fragment:
            raise ValueError("HTTPS gateway URL required")
        if len(key)<32:
            raise ValueError("gateway key missing")
        self.base=base.rstrip("/")
        self.key=key

    def request(self,path,method="GET",body=None,limit=8*1024*1024):
        req=urllib.request.Request(self.base+"/"+path,method=method,data=body,
                                   headers={"x-phase3-key":self.key})
        # Never follow redirects with the authorization header.
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*args,**kwargs):
                return None
        opener=urllib.request.build_opener(NoRedirect)
        try:
            with opener.open(req,timeout=60) as resp:
                data=resp.read(limit+1)
                if len(data)>limit: raise ValueError("response too large")
                return resp.status,data
        except urllib.error.HTTPError as exc:
            return exc.code,b""

    def write(self,key,body):
        if not (OBJECT.fullmatch(key) or JOB.fullmatch(key)):
            raise ValueError("forbidden object key")
        status,_=self.request(key,"PUT",body)
        if status==201:return
        if status==409:
            status,existing=self.request(key)
            if status==200 and existing==body:return
        raise RuntimeError(f"immutable write failed: {status} {key}")

    def upload_job(self,root,path):
        manifest,_=open_job(root,path)
        if manifest["origin"]!="independent_cloudflare":
            raise ValueError("historical fixtures must not be uploaded")
        for key in sorted({d["key"] for d in manifest["objects"].values()}):
            self.write(key,(root/key).read_bytes())
        self.write(path.relative_to(root).as_posix(),path.read_bytes())

    def download_jobs(self,root,date):
        datetime.strptime(date,"%Y-%m-%d")
        cursor=None; seen=set(); paths=[]
        while True:
            query={"date":date}
            if cursor:query["cursor"]=cursor
            status,body=self.request("jobs?"+urllib.parse.urlencode(query),limit=256*1024)
            if status!=200:raise RuntimeError(f"job discovery failed: {status}")
            page=json.loads(body)
            for key in page["jobs"]:
                if not JOB.fullmatch(key) or not key.startswith(f"phase3/jobs/{date}/"):
                    raise ValueError("foreign job key")
                status,raw=self.request(key,limit=32768)
                if status!=200 or sha(raw)!=Path(key).stem:
                    raise ValueError("job download hash mismatch")
                m=json.loads(raw)
                validate_identity(m["venue"],m["date"],m["race"],m["deadline"])
                if m["origin"]!="independent_cloudflare":
                    raise ValueError("foreign job origin")
                for obj in m["objects"].values():
                    k=obj["key"]
                    if not OBJECT.fullmatch(k) or not k.startswith(f"phase3/objects/{date}/"):
                        raise ValueError("foreign object key")
                    if not (root/k).is_file():
                        status,raw_obj=self.request(k)
                        if status!=200:raise RuntimeError(f"input fetch failed: {status}")
                        size=obj["bytes"]
                        if type(size) is not int or not 1<=size<=64*1024*1024:
                            raise ValueError("invalid input size")
                        with gzip.GzipFile(fileobj=io.BytesIO(raw_obj)) as stream:
                            decoded=stream.read(size+1)
                        if len(decoded)!=size or sha(decoded)!=obj["sha256"] or not k.endswith("/"+obj["sha256"]+".json.gz"):
                            raise ValueError("downloaded input hash mismatch")
                        immutable_write(root,k,raw_obj)
                path=immutable_write(root,key,raw)
                open_job(root,path)
                paths.append(path)
            cursor=page.get("cursor")
            if cursor is None:break
            if cursor in seen:raise ValueError("pagination loop")
            seen.add(cursor)
        return paths

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--root",required=True,type=Path)
    p.add_argument("--gateway",required=True)
    sub=p.add_subparsers(dest="action",required=True)
    up=sub.add_parser("upload");up.add_argument("--job",required=True,type=Path)
    dn=sub.add_parser("download");dn.add_argument("--date",required=True)
    a=p.parse_args()
    t=Transport(a.gateway,os.environ.get("PHASE3_KEY",""))
    root=a.root.resolve()
    if a.action=="upload":
        t.upload_job(root,a.job.resolve())
    else:
        print(f"verified_jobs={len(t.download_jobs(root,a.date))}")

if __name__=="__main__":
    main()
