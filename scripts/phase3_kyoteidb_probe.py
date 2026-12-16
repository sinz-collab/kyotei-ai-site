#!/usr/bin/env python3
"""Bounded authorized integration probe; no forecast writes or access bypass."""
import json
import re
import time
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

BASE = "https://kyoteidb.com"
PAGES = {
    "racer_course": "/racer/3822/course",
    "racer_boat": "/racer/3822/boat",
    "racer_stadium": "/racer/3822/stadium/22",
    "motor_detail": "/stadium/22/motor/2026-02-18/64",
}

class Tables(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables=[]; self.depth=0; self.rows=None; self.row=None; self.cell=None
        self.text=[]
    def handle_starttag(self,tag,attrs):
        if tag=="table":
            self.depth+=1
            if self.depth==1:self.rows=[]
        elif self.depth==1 and tag=="tr":self.row=[]
        elif self.depth==1 and tag in ("th","td") and self.row is not None:self.cell=[]
    def handle_data(self,data):
        if self.cell is not None:self.cell.append(data)
        if len(self.text)<10000:self.text.append(data.strip())
    def handle_endtag(self,tag):
        if self.depth==1 and tag in ("th","td") and self.cell is not None:
            self.row.append(" ".join(" ".join(self.cell).split()));self.cell=None
        elif self.depth==1 and tag=="tr" and self.row is not None:
            if self.row:self.rows.append(self.row)
            self.row=None
        elif tag=="table" and self.depth:
            self.depth-=1
            if self.depth==0:self.tables.append(self.rows);self.rows=None

def describe(html):
    parser=Tables(); parser.feed(html)
    text=" ".join(parser.text)
    periods=sorted(set(re.findall(r"20\d{2}/\d{1,2}/\d{1,2}(?:\s*[〜～－-]\s*20\d{2}/\d{1,2}/\d{1,2})?",text)))
    return {"tables":[{"headers":t[0][:25],"row_count":len(t)-1,"sample":t[1:3]} for t in parser.tables if t],
            "date_mentions":periods[:12]}

def main():
    report={"mode":"read_only_authorized_source_probe","forecast_publication":False,"pages":{}}
    for name,path in PAGES.items():
        try:
            # No cookies, proxies, impersonation, retry, or anti-bot bypass.
            with urlopen(Request(BASE+path,headers={"User-Agent":"kyotei-ai-site/phase3-source-validation"}),timeout=15) as response:
                if urlparse(response.geturl()).hostname!="kyoteidb.com":
                    raise ValueError("unexpected_redirect")
                raw=response.read(2_000_001)
                if len(raw)>2_000_000:raise ValueError("response_too_large")
                report["pages"][name]={"status":response.status,**describe(raw.decode(response.headers.get_content_charset() or "utf-8",errors="replace"))}
        except HTTPError as exc:
            report["pages"][name]={"status":exc.code,"error":"http_error"}
            if exc.code in (401,403,429):break
        except (URLError,TimeoutError,ValueError) as exc:
            report["pages"][name]={"status":"unavailable","error":type(exc).__name__}
        time.sleep(2)
    data=json.dumps(report,ensure_ascii=False,indent=2)+"\n"
    Path("kyoteidb-probe.json").write_text(data,encoding="utf-8")
    print(data)
if __name__=="__main__":main()
