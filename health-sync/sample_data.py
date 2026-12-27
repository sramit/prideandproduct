"""Make the invented data the public page shows. No real person's readings are used.

Each day is seeded by its date, so past days stay the same from hour to hour
while today fills up.
"""
import json, random, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from advice import build_advice

TZ = timezone(timedelta(hours=5, minutes=30))
DAYS = 90


def sample_day(d):
    r = random.Random(f"sample-{d.isoformat()}")
    week = random.Random(f"sample-week-{d.isocalendar()[:2]}").uniform(-1, 1)  # good and bad weeks
    weekend = d.weekday() >= 5
    # Body signals share one "how recovered" factor, so the charts agree with each other.
    form = max(-2, min(2, r.gauss(week * .6, .9)))
    sleep = max(4.8, min(8.6, 6.75 + .45 * form + (.5 if weekend else 0) + r.gauss(0, .35)))
    sleep = round(sleep * 60) / 60
    deep, rem = round(sleep * 60 * r.uniform(.16, .22)), round(sleep * 60 * r.uniform(.19, .25))
    walk = r.random() < (.75 if weekend else .5)
    hard = d.weekday() in (1, 3, 5) and r.random() < .75
    steps = round(r.gauss(7200, 1300) + (3200 if walk else 0) + (2400 if hard else 0))
    row = {"date": d.isoformat(), "steps": max(2600, steps)}
    row.update(distance_km=round(row["steps"] * .00072, 2), floors=r.randint(2, 14),
               zone_min=r.randint(38, 72) if hard else r.randint(2, 16),
               sedentary_h=round(r.uniform(8.2, 11.4), 1),
               calories=round(1720 + row["steps"] * .052 + (180 if hard else 0)),
               hr_avg=round(r.gauss(73, 2)), hr_max=r.randint(152, 174) if hard else r.randint(112, 138),
               sleep_h=round(sleep, 2), deep_min=deep, rem_min=rem,
               light_min=round(sleep * 60) - deep - rem, sleep_eff=r.randint(88, 96),
               resting_hr=round(61 - 1.6 * form + r.gauss(0, .6)),
               hrv=round(46 + 7 * form + r.gauss(0, 2), 1),
               spo2=round(r.uniform(95.6, 97.8), 1), breathing=round(r.gauss(14.6, .35), 1),
               temp_delta=round(r.gauss(-.08 * form, .22), 2), vo2max=42.4, fitness_level="GOOD")
    if weekend and r.random() < .35:
        row["nap_min"] = r.randint(20, 55)
    workouts = []
    if hard:
        name, pace = r.choice([("Run", 6.2), ("Bike ride", 2.9), ("Strength training", None)])
        m = r.randint(32, 55)
        workouts.append({"date": d.isoformat(), "name": name, "minutes": m,
                         "distance_km": round(m / pace, 2) if pace else None,
                         "calories": round(m * 8.4), "avg_hr": r.randint(132, 148)})
    if walk:
        m = r.randint(25, 50)
        workouts.append({"date": d.isoformat(), "name": "Walk", "minutes": m, "distance_km": round(m / 11.5, 2),
                         "calories": round(m * 4.6), "avg_hr": r.randint(96, 110)})
    bedtime = 11.4 * 60 + r.gauss(0, 24)  # minutes after noon
    return row, workouts, bedtime


def sample(now):
    today, rows, workouts, beds = now.date(), [], [], {}
    for i in range(DAYS - 1, -1, -1):
        d = today - timedelta(days=i)
        row, w, beds[d.isoformat()] = sample_day(d)
        if i == 0:  # today builds up between 6 am and 10 pm
            done = min(1, max(.02, (now.hour + now.minute / 60 - 6) / 16))
            for k in ("steps", "distance_km", "floors", "zone_min"):
                row[k] = round(row[k] * done, 2 if k == "distance_km" else None)
            row["calories"] = round(row["calories"] * (now.hour * 60 + now.minute) / 1440)
            row["sedentary_h"] = round(row["sedentary_h"] * done, 1)
            w = w if done > .9 else []
        rows.append(row)
        workouts = w + workouts
    summary, good, improve = build_advice(rows, beds, today)
    return {"sample": True, "updated": now.astimezone(timezone.utc).isoformat(timespec="seconds"),
            "today": today.isoformat(), "days": rows, "workouts": workouts[:12],
            "summary": summary, "good": good, "improve": improve, "missing": []}


if __name__ == "__main__":
    out = Path(sys.argv[1])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(sample(datetime.now(TZ)), separators=(",", ":")), encoding="utf-8")
