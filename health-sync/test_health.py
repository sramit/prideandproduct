"""Runs the whole sync against a fake Google Health API."""
import json, random, unittest, urllib.parse
from datetime import date, datetime, timedelta
from unittest import mock

import fetch_health as fh
from advice import build_advice
from sample_data import TZ, sample

TODAY = date(2026, 12, 27)
NOW = datetime(2026, 12, 27, 15, 30, tzinfo=TZ)


def parts(d):
    return {"year": d.year, "month": d.month, "day": d.day}


def fake_call(token, url, body=None, tries=4, rng=random.Random(4)):
    kind = url.split("/dataTypes/")[1].split("/")[0]
    if kind == "body-fat":
        raise fh.Unavailable("HTTP 403")
    if body and "windowSize" in body:
        assert body["range"]["startTime"] == "2026-12-14T00:00:00+05:30"
        return {"rollupDataPoints": [  # 03:30 UTC is 9 am in India
            {"startTime": "2026-12-27T03:30:00Z", "steps": {"countSum": "812"}},
            {"startTime": "2026-12-26T18:30:00Z", "steps": {"countSum": "5"}}]}
    if body:
        a, b = (date(**body["range"][k]["date"]) for k in ("start", "end"))
        limit = 14 if kind in ("heart-rate", "total-calories") else 90
        assert (b - a).days <= limit, kind
        make = {"steps": lambda: {"countSum": str(rng.randint(3000, 8000))},
                "distance": lambda: {"millimetersSum": str(rng.randint(2, 6) * 10**6)},
                "floors": lambda: {"countSum": str(rng.randint(0, 14))},
                "active-zone-minutes": lambda: {"sumInFatBurnHeartZone": str(rng.randint(0, 20)), "sumInCardioHeartZone": "4"},
                "sedentary-period": lambda: {"durationSum": f"{rng.randint(30000, 40000)}s"},
                "total-calories": lambda: {"kcalSum": rng.uniform(1900, 2600)},
                "heart-rate": lambda: {"beatsPerMinuteAvg": rng.uniform(70, 80), "beatsPerMinuteMax": rng.uniform(120, 160)}}.get(kind)
        key = next(k for t, k, *_ in fh.ROLLUPS if t == kind)
        days = [a + timedelta(days=i) for i in range((b - a).days)]
        return {"rollupDataPoints": [{"civilStartTime": {"date": parts(d)}, key: make()} for d in days] if make else []}
    q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
    assert "-" not in q["filter"][0].split(" ")[0]
    first = "pageToken" not in q
    days = [TODAY - timedelta(days=i) for i in (range(0, 45) if first else range(45, 90))]
    out = []
    for d in days:
        if kind == "sleep":
            asleep = rng.randint(330, 440)
            out.append({"sleep": {"interval": {"civilStartTime": {"date": parts(d), "time": {"hours": rng.choice([23, 0, 1])}},
                "civilEndTime": {"date": parts(d)}}, "metadata": {"mainSleep": True},
                "summary": {"minutesAsleep": str(asleep), "minutesAwake": "35", "stagesSummary": [
                    {"type": "DEEP", "minutes": "70"}, {"type": "REM", "minutes": "85"}, {"type": "LIGHT", "minutes": str(asleep - 155)}]}}})
        elif kind == "exercise":
            if d.day % 6 == 0:
                out.append({"exercise": {"interval": {"civilStartTime": {"date": parts(d)}}, "exerciseType": "WALKING",
                    "activeDuration": "1805.5s", "metricsSummary": {"caloriesKcal": 140.2, "averageHeartRateBeatsPerMinute": "104"}}})
        else:
            key = next(k for t, k, _ in fh.DAILIES if t == kind)
            v = {"dailyRestingHeartRate": {"beatsPerMinute": str(rng.randint(60, 65))},
                 "dailyHeartRateVariability": {"averageHeartRateVariabilityMilliseconds": rng.uniform(35, 48)},
                 "dailyOxygenSaturation": {"averagePercentage": rng.uniform(95, 98)},
                 "dailyRespiratoryRate": {"breathsPerMinute": rng.uniform(14, 16)},
                 "dailySleepTemperatureDerivations": {"nightlyTemperatureCelsius": rng.uniform(33.5, 34.5), "baselineTemperatureCelsius": 34.0},
                 "dailyVo2Max": {"vo2Max": 41.5, "cardioFitnessLevel": "GOOD"}}[key]
            out.append({key: {"date": parts(d), **v}})
    return {"dataPoints": out, "nextPageToken": "next page/+" if first else ""}


class Sync(unittest.TestCase):
    def test_full_sync(self):
        with mock.patch.object(fh, "call", fake_call):
            data = fh.collect("t", NOW, log=lambda *_: None)
        self.assertEqual(len(data["days"]), 90)
        self.assertEqual(data["missing"], ["body-fat"])
        last = data["days"][-1]
        for k in ("steps", "distance_km", "zone_min", "sedentary_h", "calories", "sleep_h", "deep_min",
                  "resting_hr", "hrv", "spo2", "breathing", "temp_delta", "vo2max"):
            self.assertIn(k, last)
        self.assertEqual(data["workouts"][0]["name"], "Walking")
        h = data["hours"]["2026-12-27"]
        self.assertEqual((h[0], h[9], h[15], h[16], len(h), len(data["hours"])), (5, 812, 0, None, 24, 14))
        self.assertEqual(data["workouts"][0]["minutes"], 30)
        self.assertNotIn("civil", json.dumps(data["days"]))  # no clock times published

    def test_nap_is_not_the_night(self):
        d = {"date": parts(TODAY)}
        s = lambda m, nap: {"sleep": {"interval": {"civilEndTime": d, "civilStartTime": {**d, "time": {"hours": 23}}},
                                      "metadata": {"nap": nap}, "summary": {"minutesAsleep": str(m)}}}
        days, beds = fh.sleep_days([s(400, False), s(500, True)])
        self.assertEqual(days["2026-12-27"]["nap_min"], 500)
        self.assertAlmostEqual(days["2026-12-27"]["sleep_h"], 6.67)
        self.assertEqual(beds["2026-12-27"], 660)

    def test_sessions_without_civil_times(self):
        # 20:00 UTC on the 26th is 01:30 on the 27th in India
        iv = {"startTime": "2026-12-26T20:00:00Z", "startUtcOffset": "19800s",
              "endTime": "2026-12-27T02:00:00.5Z", "endUtcOffset": "19800s"}
        st = lambda k, a, b: {"type": k, "startTime": f"2026-12-26T{a}:00Z", "endTime": f"2026-12-26T{b}:00Z"}
        days, beds = fh.sleep_days([{"sleep": {"interval": iv, "stages": [
            st("LIGHT", "20:00", "22:00"), st("AWAKE", "22:00", "22:30"), st("DEEP", "22:30", "23:30")]}}])
        self.assertEqual(days, {"2026-12-27": {"sleep_h": 3.0, "deep_min": 60, "light_min": 120, "sleep_eff": 86}})
        self.assertEqual(beds, {"2026-12-27": 810})
        self.assertEqual(fh.exercises([{"exercise": {"interval": iv, "exerciseType": "WALKING"}}])[0]["date"], "2026-12-27")

    def test_missing_baseline_and_odd_values(self):
        def odd(token, url, body=None):
            res = fake_call(token, url, body)
            for p in res.get("dataPoints", []):
                if "dailySleepTemperatureDerivations" in p:
                    p["dailySleepTemperatureDerivations"]["baselineTemperatureCelsius"] = "NaN"
                if "dailyRespiratoryRate" in p:
                    p["dailyRespiratoryRate"]["breathsPerMinute"] = "secret 15"
            return res
        lines = []
        with mock.patch.object(fh, "call", odd):
            data = fh.collect("t", NOW, log=lines.append)
        self.assertEqual(data["missing"], ["body-fat", "daily-respiratory-rate"])
        self.assertNotIn("temp_delta", data["days"][-1])
        self.assertIn("hrv", data["days"][-1])
        self.assertNotIn("secret", " ".join(lines))

    def test_other_errors_stop_the_run(self):
        with mock.patch.object(fh, "call", side_effect=SystemExit("500")):
            with self.assertRaises(SystemExit):
                fh.collect("t", NOW, log=lambda *_: None)


class Sample(unittest.TestCase):
    def test_stable_and_complete(self):
        a, b = (sample(datetime(2026, 12, 27, h, tzinfo=TZ)) for h in (9, 20))
        self.assertTrue(a["sample"])
        self.assertEqual(a["days"][:-1], b["days"][:-1])  # only today moves
        self.assertLess(a["days"][-1]["steps"], b["days"][-1]["steps"])
        self.assertEqual(len(a["days"]), 90)
        self.assertTrue(a["good"] and a["workouts"])
        for data in (a, b):
            for r in data["days"][-14:]:
                self.assertEqual(sum(h or 0 for h in data["hours"][r["date"]]), r["steps"])
        for r in a["days"]:
            self.assertEqual(r["zone_light"] + r["zone_cardio"] + r["zone_peak"], r["zone_min"])
            self.assertEqual(r["deep_min"] + r["rem_min"] + r["light_min"], round(r["sleep_h"] * 60))

    def test_works_on_any_date(self):
        for i in range(0, 400, 7):
            sample(datetime(2027, 1, 1, 0, 5, tzinfo=TZ) + timedelta(days=i))


class Advice(unittest.TestCase):
    def run_with(self, week, before=None, n=36):
        rows = [{"date": (TODAY - timedelta(days=i)).isoformat(), **(week if i <= 7 else before or week)} for i in range(n)]
        return build_advice(rows, {}, TODAY)[1:]

    def test_doing_well(self):
        good, improve = self.run_with({"sleep_h": 7.5, "steps": 9000, "zone_min": 30, "resting_hr": 58, "hrv": 50, "spo2": 97})
        self.assertEqual(improve, [])
        self.assertEqual(len(good), 6)

    def test_needs_work(self):
        good, improve = self.run_with({"sleep_h": 5.5, "steps": 3000, "zone_min": 2, "resting_hr": 68, "hrv": 30},
                                      {"resting_hr": 60, "hrv": 45})
        self.assertEqual([a["metric"] for a in improve], ["sleep_h", "steps", "zone_min", "resting_hr", "hrv"])
        self.assertTrue(all(a["action"] for a in improve))
        self.assertIn("4,500", improve[1]["title"])

    def test_short_sleep_counts_naps(self):
        improve = self.run_with({"sleep_h": 4.8, "nap_min": 60})[1]
        self.assertIn("4h 48m a night, or 5h 48m a day with naps", improve[0]["why"])
        self.assertIn("doctor", improve[0]["action"])

    def test_silent_without_enough_days(self):
        self.assertEqual(self.run_with({"sleep_h": 5, "steps": 100, "zone_min": 0}, n=3), ([], []))

    def test_today_is_ignored(self):
        rows = [{"date": (TODAY - timedelta(days=i)).isoformat(), "steps": 0 if i == 0 else 8000} for i in range(8)]
        self.assertEqual(build_advice(rows, {}, TODAY)[1][0]["metric"], "steps")


if __name__ == "__main__":
    unittest.main()
