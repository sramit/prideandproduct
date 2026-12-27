"""Read daily health metrics from the Google Health API, for the private local preview.

Standard library only. Prints no health values.
"""
import json, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

from advice import build_advice

API = "https://health.googleapis.com/v4/users/me/dataTypes"
TOKEN_URL = "https://oauth2.googleapis.com/token"
SCOPES = [
    "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
    "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
    "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
]
TZ = timezone(timedelta(hours=5, minutes=30))  # India; no daylight saving, and Windows lacks zone names
DAYS = 90


class Unavailable(Exception):
    """This one data type can't be read; the others may still work."""


def post_form(url, fields):
    req = urllib.request.Request(url, urllib.parse.urlencode(fields).encode())
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            code = json.load(e).get("error", "")
        except ValueError:
            code = ""
        raise SystemExit(f"Google sign-in failed: HTTP {e.code} {code}. If this says "
                         "invalid_grant, run preview_health.py again.") from None


def call(token, url, body=None, tries=4):
    for attempt in range(tries):
        req = urllib.request.Request(
            url, None if body is None else json.dumps(body).encode(),
            {"Authorization": f"Bearer {token}", "Accept": "application/json",
             "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (400, 403, 404):
                try:
                    err = json.load(e).get("error", {})
                    reasons = [d.get("reason") for d in err.get("details", []) if d.get("reason")]
                    why = " ".join([err.get("status", "")] + reasons)
                except (ValueError, AttributeError):
                    why = ""
                raise Unavailable(f"HTTP {e.code} {why}".strip()) from None
            if e.code not in (429, 500, 502, 503, 504) or attempt == tries - 1:
                raise SystemExit(f"Google Health API error: HTTP {e.code}") from None
        except urllib.error.URLError:
            if attempt == tries - 1:
                raise
        time.sleep(2 ** (attempt + 1))


def clean(x):
    """Drop fields Google sends as "NaN" or "Infinity": it has no value for them yet."""
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items() if v not in ("NaN", "Infinity", "-Infinity")}
    return [clean(v) for v in x] if isinstance(x, list) else x


def pages(token, url, key, body=None):
    page = None
    while True:
        if body is None:
            u = url + (f"&pageToken={urllib.parse.quote(page)}" if page else "")
            res = call(token, u)
        else:
            res = call(token, url, {**body, **({"pageToken": page} if page else {})})
        yield from clean(res.get(key, []))
        page = res.get("nextPageToken")
        if not page:
            return


def civil(d):
    return {"date": {"year": d.year, "month": d.month, "day": d.day}}


def iso(d):
    return f"{d['year']:04d}-{d['month']:02d}-{d['day']:02d}"


def daily_rollup(token, kind, start, end, max_days=90):
    """[start, end) in local days, split to respect the API's range limit."""
    while start < end:
        stop = min(start + timedelta(days=max_days), end)
        yield from pages(token, f"{API}/{kind}/dataPoints:dailyRollUp", "rollupDataPoints",
                         {"range": {"start": civil(start), "end": civil(stop)},
                          "windowSizeDays": 1})
        start = stop


def reconcile(token, kind, field, start):
    q = urllib.parse.urlencode({"filter": f'{field} >= "{start.isoformat()}"'})
    return pages(token, f"{API}/{kind}/dataPoints:reconcile?{q}", "dataPoints")


def hourly_steps(token, now):
    """Steps per local hour for the last 14 days; hours still to come are None."""
    start = datetime(now.year, now.month, now.day, tzinfo=TZ) - timedelta(days=13)
    out = {(start + timedelta(days=i)).date().isoformat(): [0] * 24 for i in range(14)}
    body = {"range": {"startTime": start.isoformat(), "endTime": now.isoformat(timespec="seconds")},
            "windowSize": "3600s"}
    for p in pages(token, f"{API}/steps/dataPoints:rollUp", "rollupDataPoints", body):
        at = datetime.fromisoformat(p["startTime"].replace("Z", "+00:00")).astimezone(TZ)
        if at.date().isoformat() in out:
            out[at.date().isoformat()][at.hour] += int(p.get("steps", {}).get("countSum", 0))
    today = out[now.date().isoformat()]
    today[now.hour + 1:] = [None] * (23 - now.hour)
    return out


def num(v, scale=1, digits=0):
    if v is None:
        return None
    v = round(float(v) * scale, digits)
    return int(v) if digits == 0 else v


def seconds(v):
    return None if v is None else float(str(v).rstrip("s"))


def zone_minutes(v):
    return sum(int(v.get(k, 0)) for k in
               ("sumInFatBurnHeartZone", "sumInCardioHeartZone", "sumInPeakHeartZone"))


# kind, JSON key, API range limit, {our name: value getter}
ROLLUPS = [
    ("steps", "steps", 90, {"steps": lambda v: num(v.get("countSum"))}),
    ("distance", "distance", 90, {"distance_km": lambda v: num(v.get("millimetersSum"), 1e-6, 2)}),
    ("floors", "floors", 90, {"floors": lambda v: num(v.get("countSum"))}),
    ("active-zone-minutes", "activeZoneMinutes", 90, {
        "zone_min": zone_minutes,
        "zone_light": lambda v: int(v.get("sumInFatBurnHeartZone", 0)),
        "zone_cardio": lambda v: int(v.get("sumInCardioHeartZone", 0)),
        "zone_peak": lambda v: int(v.get("sumInPeakHeartZone", 0))}),
    ("sedentary-period", "sedentaryPeriod", 90,
     {"sedentary_h": lambda v: num(seconds(v.get("durationSum")), 1 / 3600, 1)}),
    ("total-calories", "totalCalories", 14, {"calories": lambda v: num(v.get("kcalSum"))}),
    ("heart-rate", "heartRate", 14, {
        "hr_avg": lambda v: num(v.get("beatsPerMinuteAvg")),
        "hr_max": lambda v: num(v.get("beatsPerMinuteMax"))}),
    ("weight", "weight", 90, {"weight_kg": lambda v: num(v.get("weightGramsAvg"), 1e-3, 1)}),
    ("body-fat", "bodyFat", 90, {"body_fat": lambda v: num(v.get("bodyFatPercentageAvg"), 1, 1)}),
]


def temp_delta(v):
    a, b = v.get("nightlyTemperatureCelsius"), v.get("baselineTemperatureCelsius")
    return None if a is None or b is None else round(float(a) - float(b), 2)


DAILIES = [
    ("daily-resting-heart-rate", "dailyRestingHeartRate",
     {"resting_hr": lambda v: num(v.get("beatsPerMinute"))}),
    ("daily-heart-rate-variability", "dailyHeartRateVariability",
     {"hrv": lambda v: num(v.get("averageHeartRateVariabilityMilliseconds"), 1, 1)}),
    ("daily-oxygen-saturation", "dailyOxygenSaturation",
     {"spo2": lambda v: num(v.get("averagePercentage"), 1, 1)}),
    ("daily-respiratory-rate", "dailyRespiratoryRate",
     {"breathing": lambda v: num(v.get("breathsPerMinute"), 1, 1)}),
    ("daily-sleep-temperature-derivations", "dailySleepTemperatureDerivations",
     {"temp_delta": temp_delta}),
    ("daily-vo2-max", "dailyVo2Max", {
        "vo2max": lambda v: num(v.get("vo2Max"), 1, 1),
        "fitness_level": lambda v: v.get("cardioFitnessLevel")
        if v.get("cardioFitnessLevel") != "CARDIO_FITNESS_LEVEL_UNSPECIFIED" else None}),
]


def local(interval, edge):
    """Local start or end of a session. Google may leave out its civil times, so
    work them out from the required time and offset."""
    c = interval.get(f"civil{edge.capitalize()}Time", {})
    if c.get("date"):
        t = c.get("time", {})
        return datetime(c["date"]["year"], c["date"]["month"], c["date"]["day"],
                        t.get("hours", 0), t.get("minutes", 0))
    if not interval.get(f"{edge}Time"):
        return None
    at = datetime.fromisoformat(interval[f"{edge}Time"].replace("Z", "+00:00"))
    offset = seconds(interval.get(f"{edge}UtcOffset"))
    zone = TZ if offset is None else timezone(timedelta(seconds=offset))
    return at.astimezone(zone).replace(tzinfo=None)


def stage_minutes(s):
    """Minutes per stage from Google's summary, or added up from the stages."""
    out = {x.get("type"): int(x.get("minutes", 0))
           for x in s.get("summary", {}).get("stagesSummary", [])}
    if not out:
        for x in s.get("stages", []):
            a, b = local(x, "start"), local(x, "end")
            if a and b:
                out[x.get("type")] = out.get(x.get("type"), 0) + (b - a).total_seconds() / 60
    return {k: round(v) for k, v in out.items()}


def asleep_minutes(s):
    v = s.get("summary", {}).get("minutesAsleep")
    if v is not None:
        return int(v)
    stage = stage_minutes(s)
    return sum(stage.get(k, 0) for k in ("LIGHT", "REM", "DEEP", "ASLEEP")) or None


def sleep_days(points):
    """One main sleep per wake-up day, plus nap minutes. Returns (days, bedtimes).

    Bedtimes stay in memory: only how much they vary is published.
    """
    by_day = {}
    for p in points:
        s = p.get("sleep", {})
        end = local(s.get("interval", {}), "end")
        if end and asleep_minutes(s) is not None:
            by_day.setdefault(end.date().isoformat(), []).append(s)
    days, beds = {}, {}
    for day, sessions in by_day.items():
        size = asleep_minutes
        meta = lambda s: s.get("metadata", {})
        nights = [s for s in sessions if not meta(s).get("nap")]
        naps = sum(size(s) for s in sessions if meta(s).get("nap"))
        row = {"nap_min": naps} if naps else {}
        if nights:
            main = max(nights, key=lambda s: (bool(meta(s).get("mainSleep")), size(s)))
            row["sleep_h"] = round(size(main) / 60, 2)
            stage = stage_minutes(main)
            for name in ("DEEP", "REM", "LIGHT"):
                if name in stage:
                    row[name.lower() + "_min"] = stage[name]
            total = size(main) + int(main.get("summary", {}).get("minutesAwake", stage.get("AWAKE", 0)))
            if total:
                row["sleep_eff"] = round(100 * size(main) / total)
            t = local(main["interval"], "start")
            if t is not None:  # minutes after noon, so midnight isn't a jump
                beds[day] = (t.hour * 60 + t.minute - 720) % 1440
        if row:
            days[day] = row
    return days, beds


def exercises(points):
    out = []
    for p in points:
        e = p.get("exercise", {})
        day = local(e.get("interval", {}), "start")
        if not day:
            continue
        m = e.get("metricsSummary", {})
        out.append({"date": day.date().isoformat(),
                    "name": e.get("displayName") or
                    e.get("exerciseType", "Workout").replace("_", " ").capitalize(),
                    "minutes": num(seconds(e.get("activeDuration")), 1 / 60),
                    "distance_km": num(m.get("distanceMillimeters"), 1e-6, 2),
                    "calories": num(m.get("caloriesKcal")),
                    "avg_hr": num(m.get("averageHeartRateBeatsPerMinute"))})
    return sorted(out, key=lambda x: x["date"], reverse=True)


def collect(token, now, log=print):
    today = now.date()
    start, end = today - timedelta(days=DAYS - 1), today + timedelta(days=1)
    days, missing, beds, workouts, hours = {}, [], {}, [], {}

    def put(day, getters, value):
        for name, get in getters.items():
            v = get(value)
            if v is not None:
                days.setdefault(day, {})[name] = v

    def attempt(kind, fn):
        try:
            fn()
        except Unavailable as e:
            missing.append(kind)
            log(f"skipped {kind}: {e}")
        except (TypeError, ValueError, KeyError, AttributeError) as e:
            missing.append(kind)  # no message: it could contain a health value
            log(f"skipped {kind}: unexpected format ({type(e).__name__})")

    for kind, key, limit, getters in ROLLUPS:
        def run():
            for p in daily_rollup(token, kind, start, end, limit):
                if key in p:
                    put(iso(p["civilStartTime"]["date"]), getters, p[key])
        attempt(kind, run)
    for kind, key, getters in DAILIES:
        def run():
            for p in reconcile(token, kind, kind.replace("-", "_") + ".date", start):
                if "date" in p.get(key, {}):
                    put(iso(p[key]["date"]), getters, p[key])
        attempt(kind, run)

    def run_sleep():
        points = list(reconcile(token, "sleep", "sleep.interval.civil_end_time", start))
        found, b = sleep_days(points)
        log(f"sleep: {len(points)} sessions received, {len(found)} days used")
        beds.update(b)
        for d, row in found.items():
            days.setdefault(d, {}).update(row)
    attempt("sleep", run_sleep)

    def run_exercise():
        points = list(reconcile(token, "exercise", "exercise.interval.civil_start_time", start))
        workouts.extend(exercises(points))
        log(f"exercise: {len(points)} sessions received, {len(workouts)} used")
    attempt("exercise", run_exercise)

    attempt("hourly-steps", lambda: hours.update(hourly_steps(token, now)))

    # A day with no steps means the band wasn't worn, not a day of zero.
    for row in days.values():
        if row.get("steps") == 0:
            for k in ("steps", "distance_km", "floors", "zone_min", "zone_light", "zone_cardio", "zone_peak",
                      "sedentary_h", "calories"):
                row.pop(k, None)
    rows = [{"date": d, **days[d]} for d in sorted(days) if days[d]]
    if not rows:
        raise SystemExit("Google returned no health data. Check that the Fitbit Air syncs to the "
                         "Google Health app with the same Google account.")
    summary, good, improve = build_advice(rows, beds, today)
    return {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "today": today.isoformat(), "clock": round(now.hour + now.minute / 60, 2),
            "hours": hours, "days": rows, "workouts": workouts[:12],
            "summary": summary, "good": good, "improve": improve, "missing": missing}
