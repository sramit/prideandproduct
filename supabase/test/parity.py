"""Checks the JavaScript port against the Python original. Run: python3 supabase/test/parity.py"""
import json, random, subprocess, sys, tempfile, urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "health-sync"))
import fetch_health as fh
import test_health as th
from advice import build_advice


def key(url, body):
    u = urllib.parse.urlparse(url)
    page = "pageToken" in urllib.parse.parse_qs(u.query) or bool(body and body.get("pageToken"))
    b = {k: v for k, v in (body or {}).items() if k != "pageToken"}
    return f"{u.path}|{page}|{json.dumps(b, sort_keys=True, separators=(',', ':'))}"


recorded = {}
def record(token, url, body=None, tries=4):
    try:
        res = th.fake_call(token, url, body)
    except fh.Unavailable:
        recorded[key(url, body)] = None
        raise
    recorded[key(url, body)] = res
    return res


with mock.patch.object(fh, "call", record):
    python = fh.collect("t", th.NOW, log=lambda *_: None)

# Random advice inputs reach the branches the fake API doesn't.
cases = []
for seed in range(1500):
    r = random.Random(seed)
    level = {k: r.uniform(*v) for k, v in {"sleep_h": (4, 9), "steps": (500, 12000), "zone_min": (0, 40),
             "resting_hr": (52, 70), "hrv": (25, 60), "spo2": (92, 99), "nap_min": (0, 90)}.items()}
    rows = []
    for i in range(r.choice([3, 8, 20, 40])):
        row = {"date": (th.TODAY - timedelta(days=i)).isoformat()}
        for k, v in level.items():
            if r.random() < .85:
                x = v * r.uniform(.85, 1.15)
                row[k] = round(x, 2) if k == "sleep_h" else round(x)
        if r.random() < .3:
            row["fitness_level"] = r.choice(["POOR", "FAIR", "AVERAGE", "GOOD", "VERY_GOOD", "EXCELLENT"])
        rows.append(row)
    rows.reverse()
    spread = r.uniform(5, 120)
    beds = {(th.TODAY - timedelta(days=i)).isoformat(): round(r.gauss(660, spread)) for i in range(r.choice([3, 10, 14]))}
    s, g, m = build_advice(rows, beds, th.TODAY)
    cases.append({"rows": rows, "beds": beds, "out": {"summary": s, "good": g, "improve": m}})

with tempfile.TemporaryDirectory() as d:
    f = Path(d) / "fixtures.json"
    f.write_text(json.dumps({"responses": recorded, "python": python, "now": th.NOW.isoformat(),
                             "today": th.TODAY.isoformat(), "cases": cases}))
    sys.exit(subprocess.call(["node", str(ROOT / "supabase/test/parity.mjs"), str(f)]))
