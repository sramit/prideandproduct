"""Turn daily rows into plain advice. Fixed rules, so every line can be traced.

Uses the last 7 full days (today is unfinished) and says nothing about a
metric with fewer than MIN_DAYS readings.
"""
from datetime import timedelta
from statistics import mean, pstdev

MIN_DAYS = 4
STEPS = ("Lancet Public Health review, 2025",
         "https://pubmed.ncbi.nlm.nih.gov/40713949/")
ACTIVITY = ("WHO activity guideline",
            "https://www.who.int/news-room/fact-sheets/detail/physical-activity")
SLEEP = ("AASM sleep recommendation", "https://pubmed.ncbi.nlm.nih.gov/26039963/")


def window(rows, key, today, first, last):
    """Values from `first` to `last` days ago, inclusive."""
    lo, hi = (today - timedelta(days=first)).isoformat(), (today - timedelta(days=last)).isoformat()
    return [r[key] for r in rows if lo <= r["date"] <= hi and r.get(key) is not None]


def hm(hours):
    m = round(hours * 60)
    return f"{m // 60}h {m % 60:02d}m"


def build_advice(rows, beds, today):
    good, improve = [], []

    def add(to, key, title, why, action=None, source=None):
        item = {"metric": key, "title": title, "why": why}
        if action:
            item["action"] = action
        if source:
            item["source"] = {"name": source[0], "url": source[1]}
        to.append(item)

    def week(key):
        v = window(rows, key, today, 7, 1)
        return mean(v) if len(v) >= MIN_DAYS else None

    def usual(key):
        v = window(rows, key, today, 35, 8)
        return mean(v) if len(v) >= 10 else None

    # Sleep first: it is the one that moves the others.
    s = week("sleep_h")
    if s is not None:
        nights = window(rows, "sleep_h", today, 7, 1)
        ok = sum(n >= 7 for n in nights)
        if s >= 7:
            add(good, "sleep_h", f"You sleep {hm(s)} a night",
                f"{ok} of {len(nights)} nights reached the 7 hours advised for adults.", None, SLEEP)
        else:
            naps = sum(window(rows, "nap_min", today, 7, 1)) / 60 / len(nights)
            with_naps = f", or {hm(s + naps)} a day with naps" if naps >= 1 / 12 else ""
            shift = min(30, max(10, round((7 - s) * 60 / 5) * 5))
            add(improve, "sleep_h", "Get closer to 7 hours of sleep" if s < 6 else f"Sleep {round((7 - s) * 60)} more minutes a night",
                f"You average {hm(s)} a night{with_naps}. Adults are advised to get at least 7 hours, and "
                f"{ok} of {len(nights)} nights got there.",
                f"Go to bed {shift} minutes earlier this week and keep your wake-up time the same."
                + (" Add another 30 each week after that. If you go to bed in time but can't sleep, talk to a doctor."
                   if s < 6 else ""), SLEEP)

    recent = [b for d, b in beds.items()
              if (today - timedelta(days=13)).isoformat() <= d <= today.isoformat()]
    spread = round(pstdev(recent)) if len(recent) >= 7 else None
    if spread is not None:
        if spread <= 30:
            add(good, "bedtime", "Your bedtime is steady",
                f"It varies by about {spread} minutes over the last two weeks.")
        elif spread > 60:
            add(improve, "bedtime", "Keep a steadier bedtime",
                f"It varies by about {spread} minutes over the last two weeks.",
                "Pick one bedtime and stay within 30 minutes of it, weekends included.")

    st = week("steps")
    if st is not None:
        if st >= 7000:
            add(good, "steps", f"You walk {st:,.0f} steps a day",
                "Around 7,000 a day is where most of the health benefit shows up in studies.", None, STEPS)
        else:
            extra = max(100, min(1500, round((7000 - st) / 100) * 100))
            goal = round((st + extra) / 100) * 100
            add(improve, "steps", f"Aim for {goal:,} steps a day this week",
                f"You average {st:,.0f}. Around 7,000 a day is where most of the health benefit "
                "shows up in studies.",
                f"Add one {max(5, round(extra / 100))}-minute walk a day, for example after lunch"
                " or dinner.", STEPS)

    z = window(rows, "zone_min", today, 7, 1)
    if len(z) >= MIN_DAYS:
        total = sum(z)
        if total >= 150:
            add(good, "zone_min", f"{total} zone minutes this week",
                "That passes the 150 a week recommended for heart health.", None, ACTIVITY)
        else:
            gap = 150 - total
            add(improve, "zone_min", f"Get {gap} more zone minutes a week",
                f"You had {total} in the last 7 days, and 150 is the recommended minimum. "
                "Hard effort counts double.",
                f"Add two brisk walks of about {max(10, round(min(gap, 60) / 2 / 5) * 5)} minutes this week. "
                "Walk fast enough that you can talk but not sing."
                + (" Build up from there over the next few weeks." if gap > 60 else ""), ACTIVITY)

    now, base = week("resting_hr"), usual("resting_hr")
    if now is not None and base is not None:
        d = now - base
        if d >= 4:
            add(improve, "resting_hr", "Take it easier for a few days",
                f"Your resting heart rate is {now:.0f} bpm, {d:.0f} above your usual {base:.0f}. "
                "Poor sleep, stress, alcohol, illness or hard training can all do this.",
                "Choose easy walks over hard workouts and sleep more until it settles. "
                "If it stays high or you feel unwell, see a doctor.")
        elif d <= -2:
            add(good, "resting_hr", f"Resting heart rate is down to {now:.0f} bpm",
                f"Your usual is {base:.0f}. A lower one often means better fitness or recovery.")
        else:
            add(good, "resting_hr", "Resting heart rate is steady",
                f"It averages {now:.0f} bpm, close to your usual {base:.0f}.")

    now, base = week("hrv"), usual("hrv")
    if now is not None and base:
        if now < base * 0.85:
            add(improve, "hrv", "Give your body more recovery",
                f"Heart rate variability averages {now:.0f} ms against your usual {base:.0f}. "
                "A drop often follows stress, short sleep or hard training.",
                "Take one full rest day, and avoid alcohol and late heavy meals for the next few nights.")
        elif now >= base * 0.95:
            add(good, "hrv", "Heart rate variability is steady" if now < base * 1.05 else "Heart rate variability is up",
                f"Heart rate variability averages {now:.0f} ms, close to or above your usual {base:.0f}.")

    level = next((r["fitness_level"] for r in reversed(rows) if r.get("fitness_level")), None)
    if level in ("GOOD", "VERY_GOOD", "EXCELLENT"):
        add(good, "vo2max", f"Cardio fitness is {level.replace('_', ' ').lower()}",
            "That is Google's rating, estimated from your heart rate and movement.")
    elif level in ("POOR", "FAIR", "AVERAGE"):
        add(improve, "vo2max", "Raise your cardio fitness",
            f"Google rates it {level.lower()}, estimated from your heart rate and movement.",
            "Once a week, add 4 rounds of 2 minutes fast and 2 minutes easy to a walk, ride or run. "
            "Check with a doctor first if you have a heart condition or are new to exercise.")

    o = week("spo2")
    if o is not None:
        if o >= 95:
            add(good, "spo2", f"Blood oxygen averages {o:.0f}% at night",
                "95% or more is typical for healthy adults near sea level.")
        else:
            add(improve, "spo2", "Check your night-time blood oxygen",
                f"It averages {o:.0f}%, and 95% or more is typical near sea level. "
                "Wrist readings can be off, so this may only be a loose band.",
                "Wear the band snugly above the wrist bone for a week. If it stays low, or you snore "
                "or wake up tired, ask a doctor about it.")

    summary = {"bedtime_spread_min": spread}
    return summary, good, improve[:5]
