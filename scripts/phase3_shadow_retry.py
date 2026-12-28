"""Shadow-only retry decisions: never infer a venue's status from unrelated jobs."""
import json
import os
import sys
from urllib.request import Request, urlopen

FAILED = {"failure", "cancelled", "timed_out", "startup_failure", "action_required", "stale"}
REPO = "sinz-collab/kyotei-ai-site"

def expected_names(venue, first=1):
    if venue == "wakamatsu" and first in (1, 7):
        return {f"wakamatsu_live{first} / session", f"wakamatsu_live{first} / test"}
    if venue == "fukuoka" and first in (1, 7):
        return {f"fukuoka_live{first} / session", f"fukuoka_live{first} / test"}
    if venue == "ashiya" and first in (1, 7):
        return {"ashiya / capture", "ashiya / engine", "ashiya / odds_results"}
    if venue == "omura":
        return {"live_and_engine / deploy", "live_and_engine / engine_first / shadow",
                "live_and_engine / engine_second / shadow", "results / deploy"}
    raise ValueError("invalid shadow lane")

def decide(jobs, parent, venue, first=1):
    names = expected_names(venue, first)
    selected = [j for j in jobs if j.get("name") in names]
    present = {j["name"] for j in selected}
    if len(present) != len(selected):
        return "unknown"
    if any(j.get("status") != "completed" for j in selected):
        return "active"
    terminal = parent.get("status") == "completed"
    if present != names and not terminal:
        return "active"
    conclusions = {j.get("conclusion") for j in selected}
    if conclusions & FAILED:
        return "failed"
    if present == names and conclusions == {"success"}:
        return "success"
    if terminal and not selected:
        # The dated marker proves this lane was armed; it never launched.
        return "failed"
    return "unknown"

def state(run_id, venue, first=1):
    if not str(run_id).isdigit():
        return "unknown"
    base = f"https://api.github.com/repos/{REPO}/actions/runs/{run_id}"
    headers = {"Authorization": "Bearer "+os.environ["GH_TOKEN"],
               "Accept": "application/vnd.github+json"}
    def get(url):
        with urlopen(Request(url, headers=headers), timeout=15) as res:
            return json.load(res)
    try:
        payload = get(base+"/jobs?filter=latest&per_page=100")
        jobs = payload["jobs"]
        if payload["total_count"] != len(jobs):
            return "unknown"
        names = expected_names(venue, first)
        # Only consult parent if expected jobs have not been created yet.
        parent = {} if names <= {j.get("name") for j in jobs} else get(base)
        return decide(jobs, parent, venue, first)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print(f"Shadow retry state unavailable: {type(exc).__name__}", file=sys.stderr)
        return "unknown"

if __name__ == "__main__":
    print(state(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv)>3 else 1))
