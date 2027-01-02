// Port of health-sync/fetch_health.py. Change both together; test/parity.mjs checks they agree.
// Never log health values.
import { buildAdvice, round, shift } from "./advice.js";

const API = "https://health.googleapis.com/v4/users/me/dataTypes";
const OFFSET = 19800e3; // India, UTC+05:30
const DAYS = 90;

export class Unavailable extends Error {}
export class NoData extends Error {}

const sleepMs = ms => new Promise(r => setTimeout(r, ms));

async function call(fetcher, token, url, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetcher(url, {
      method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
      signal: AbortSignal.timeout(40000),
    });
    if (res.ok) return await res.json();
    if ([400, 403, 404].includes(res.status)) throw new Unavailable(`HTTP ${res.status}`);
    if (![429, 500, 502, 503, 504].includes(res.status) || attempt === 3) throw new Error(`Google Health API error: HTTP ${res.status}`);
    await sleepMs(2 ** (attempt + 1) * 500);
  }
}

function clean(x) {
  if (Array.isArray(x)) return x.map(clean);
  if (x && typeof x === "object")
    return Object.fromEntries(Object.entries(x).filter(([, v]) => !["NaN", "Infinity", "-Infinity"].includes(v)).map(([k, v]) => [k, clean(v)]));
  return x;
}

const pad = (n, w = 2) => String(n).padStart(w, "0");
const civil = day => { const [year, month, d] = day.split("-").map(Number); return { date: { year, month, day: d } }; };
const iso = d => `${pad(d.year, 4)}-${pad(d.month)}-${pad(d.day)}`;

function num(v, scale = 1, digits = 0) {
  if (v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new TypeError("not a number");
  return round(n * scale, digits);
}
const seconds = v => v == null ? null : parseFloat(String(v).replace(/s$/, ""));
const int = v => { const n = Number(v ?? 0); if (!Number.isFinite(n)) throw new TypeError("not a number"); return Math.trunc(n); };
const zoneMinutes = v => int(v.sumInFatBurnHeartZone) + int(v.sumInCardioHeartZone) + int(v.sumInPeakHeartZone);

const ROLLUPS = [
  ["steps", "steps", 90, { steps: v => num(v.countSum) }],
  ["distance", "distance", 90, { distance_km: v => num(v.millimetersSum, 1e-6, 2) }],
  ["floors", "floors", 90, { floors: v => num(v.countSum) }],
  ["active-zone-minutes", "activeZoneMinutes", 90, {
    zone_min: zoneMinutes, zone_light: v => int(v.sumInFatBurnHeartZone),
    zone_cardio: v => int(v.sumInCardioHeartZone), zone_peak: v => int(v.sumInPeakHeartZone) }],
  ["sedentary-period", "sedentaryPeriod", 90, { sedentary_h: v => num(seconds(v.durationSum), 1 / 3600, 1) }],
  ["total-calories", "totalCalories", 14, { calories: v => num(v.kcalSum) }],
  ["heart-rate", "heartRate", 14, { hr_avg: v => num(v.beatsPerMinuteAvg), hr_max: v => num(v.beatsPerMinuteMax) }],
  ["weight", "weight", 90, { weight_kg: v => num(v.weightGramsAvg, 1e-3, 1) }],
  ["body-fat", "bodyFat", 90, { body_fat: v => num(v.bodyFatPercentageAvg, 1, 1) }],
];

const DAILIES = [
  ["daily-resting-heart-rate", "dailyRestingHeartRate", { resting_hr: v => num(v.beatsPerMinute) }],
  ["daily-heart-rate-variability", "dailyHeartRateVariability", { hrv: v => num(v.averageHeartRateVariabilityMilliseconds, 1, 1) }],
  ["daily-oxygen-saturation", "dailyOxygenSaturation", { spo2: v => num(v.averagePercentage, 1, 1) }],
  ["daily-respiratory-rate", "dailyRespiratoryRate", { breathing: v => num(v.breathsPerMinute, 1, 1) }],
  ["daily-sleep-temperature-derivations", "dailySleepTemperatureDerivations", {
    temp_delta: v => v.nightlyTemperatureCelsius == null || v.baselineTemperatureCelsius == null ? null
      : round(Number(v.nightlyTemperatureCelsius) - Number(v.baselineTemperatureCelsius), 2) }],
  ["daily-vo2-max", "dailyVo2Max", {
    vo2max: v => num(v.vo2Max, 1, 1),
    fitness_level: v => v.cardioFitnessLevel !== "CARDIO_FITNESS_LEVEL_UNSPECIFIED" ? v.cardioFitnessLevel ?? null : null }],
];

// Local times are kept as Date objects whose UTC fields read as local wall time.
function local(interval, edge) {
  const c = interval[`civil${edge[0].toUpperCase()}${edge.slice(1)}Time`] ?? {};
  if (c.date) {
    const t = c.time ?? {};
    return new Date(Date.UTC(c.date.year, c.date.month - 1, c.date.day, t.hours ?? 0, t.minutes ?? 0));
  }
  if (!interval[`${edge}Time`]) return null;
  const offset = seconds(interval[`${edge}UtcOffset`]);
  return new Date(Date.parse(interval[`${edge}Time`]) + (offset == null ? OFFSET : offset * 1000));
}
const dayOf = d => d.toISOString().slice(0, 10);

function stageMinutes(s) {
  const out = {};
  for (const x of s.summary?.stagesSummary ?? []) out[x.type] = int(x.minutes);
  if (!Object.keys(out).length)
    for (const x of s.stages ?? []) {
      const a = local(x, "start"), b = local(x, "end");
      if (a && b) out[x.type] = (out[x.type] ?? 0) + (b - a) / 60000;
    }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, round(v)]));
}
function asleepMinutes(s) {
  const v = s.summary?.minutesAsleep;
  if (v != null) return int(v);
  const st = stageMinutes(s);
  return ["LIGHT", "REM", "DEEP", "ASLEEP"].reduce((t, k) => t + (st[k] ?? 0), 0) || null;
}

export function sleepDays(points) {
  const byDay = {};
  for (const p of points) {
    const s = p.sleep ?? {}, end = local(s.interval ?? {}, "end");
    if (end && asleepMinutes(s) !== null) (byDay[dayOf(end)] ??= []).push(s);
  }
  const days = {}, beds = {};
  for (const [day, sessions] of Object.entries(byDay)) {
    const nights = sessions.filter(s => !s.metadata?.nap);
    const naps = sessions.filter(s => s.metadata?.nap).reduce((t, s) => t + asleepMinutes(s), 0);
    const row = naps ? { nap_min: naps } : {};
    if (nights.length) {
      const rank = s => [s.metadata?.mainSleep ? 1 : 0, asleepMinutes(s)];
      const main = nights.reduce((a, b) => { const [x, y] = rank(a), [u, v] = rank(b); return u > x || (u === x && v > y) ? b : a; });
      row.sleep_h = round(asleepMinutes(main) / 60, 2);
      const st = stageMinutes(main);
      for (const name of ["DEEP", "REM", "LIGHT"]) if (name in st) row[name.toLowerCase() + "_min"] = st[name];
      const total = asleepMinutes(main) + int(main.summary?.minutesAwake ?? st.AWAKE ?? 0);
      if (total) row.sleep_eff = round(100 * asleepMinutes(main) / total);
      const t = local(main.interval, "start");
      if (t) beds[day] = (t.getUTCHours() * 60 + t.getUTCMinutes() - 720 + 1440) % 1440;
    }
    if (Object.keys(row).length) days[day] = row;
  }
  return { days, beds };
}

function exercises(points) {
  const out = [];
  for (const p of points) {
    const e = p.exercise ?? {}, start = local(e.interval ?? {}, "start");
    if (!start) continue;
    const m = e.metricsSummary ?? {};
    const type = (e.exerciseType ?? "Workout").replaceAll("_", " ");
    out.push({ date: dayOf(start), name: e.displayName || type[0].toUpperCase() + type.slice(1).toLowerCase(),
      minutes: num(seconds(e.activeDuration), 1 / 60), distance_km: num(m.distanceMillimeters, 1e-6, 2),
      calories: num(m.caloriesKcal), avg_hr: num(m.averageHeartRateBeatsPerMinute) });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export async function collect(token, now = new Date(), fetcher = fetch, log = () => {}) {
  const wall = new Date(now.getTime() + OFFSET), today = dayOf(wall);
  const start = shift(today, -(DAYS - 1)), end = shift(today, 1);

  async function pages(url, key, body) {
    const out = [];
    let page;
    do {
      const res = body
        ? await call(fetcher, token, url, { ...body, ...(page ? { pageToken: page } : {}) })
        : await call(fetcher, token, url + (page ? `&pageToken=${encodeURIComponent(page)}` : ""));
      out.push(...clean(res[key] ?? []));
      page = res.nextPageToken;
    } while (page);
    return out;
  }
  const reconcile = (kind, field) => pages(`${API}/${kind}/dataPoints:reconcile?${new URLSearchParams({ filter: `${field} >= "${start}"` })}`, "dataPoints");

  const days = {}, missing = [];
  let beds = {}, workouts = [], hours = {};
  const put = (day, getters, value) => {
    for (const [name, get] of Object.entries(getters)) { const v = get(value); if (v != null) (days[day] ??= {})[name] = v; }
  };
  // Fetch in parallel, then apply in a fixed order.
  const task = (kind, fetchIt, use) => ({ kind, use, got: fetchIt().then(v => ({ v }), e => ({ e })) });
  const tasks = [
    ...ROLLUPS.map(([kind, key, limit, getters]) => task(kind, async () => {
      const out = [];
      for (let a = start; a < end;) {
        const stop = [shift(a, limit), end].sort()[0];
        out.push(...await pages(`${API}/${kind}/dataPoints:dailyRollUp`, "rollupDataPoints",
          { range: { start: civil(a), end: civil(stop) }, windowSizeDays: 1 }));
        a = stop;
      }
      return out;
    }, points => { for (const p of points) if (key in p) put(iso(p.civilStartTime.date), getters, p[key]); })),
    ...DAILIES.map(([kind, key, getters]) => task(kind, () => reconcile(kind, kind.replaceAll("-", "_") + ".date"),
      points => { for (const p of points) if (p[key] && "date" in p[key]) put(iso(p[key].date), getters, p[key]); })),
    task("sleep", () => reconcile("sleep", "sleep.interval.civil_end_time"), points => {
      const found = sleepDays(points);
      beds = found.beds;
      for (const [d, row] of Object.entries(found.days)) Object.assign(days[d] ??= {}, row);
    }),
    task("exercise", () => reconcile("exercise", "exercise.interval.civil_start_time"), points => { workouts = exercises(points); }),
    task("hourly-steps", () => {
      const first = shift(today, -13);
      return pages(`${API}/steps/dataPoints:rollUp`, "rollupDataPoints", {
        range: { startTime: `${first}T00:00:00+05:30`, endTime: wall.toISOString().slice(0, 19) + "+05:30" }, windowSize: "3600s" });
    }, points => {
      const out = {};
      for (let i = 13; i >= 0; i--) out[shift(today, -i)] = Array(24).fill(0);
      for (const p of points) {
        const at = new Date(Date.parse(p.startTime) + OFFSET), d = dayOf(at);
        if (out[d]) out[d][at.getUTCHours()] += int(p.steps?.countSum);
      }
      for (let h = wall.getUTCHours() + 1; h < 24; h++) out[today][h] = null;
      hours = out;
    }),
  ];
  for (const t of tasks) {
    const { v, e } = await t.got;
    try {
      if (e) throw e;
      t.use(v);
    } catch (err) {
      if (!(err instanceof Unavailable || err instanceof TypeError)) throw err;
      missing.push(t.kind);
      log(`skipped ${t.kind}: ${err.constructor.name}`);
    }
  }

  // A day with no steps means the band wasn't worn, not a day of zero.
  for (const row of Object.values(days))
    if (row.steps === 0)
      for (const k of ["steps", "distance_km", "floors", "zone_min", "zone_light", "zone_cardio", "zone_peak", "sedentary_h", "calories"]) delete row[k];
  const rows = Object.keys(days).sort().filter(d => Object.keys(days[d]).length).map(d => ({ date: d, ...days[d] }));
  if (!rows.length) throw new NoData("Google returned no health data");
  const { summary, good, improve } = buildAdvice(rows, beds, today);
  return { updated: now.toISOString(), today, clock: round(wall.getUTCHours() + wall.getUTCMinutes() / 60, 2),
    hours, days: rows, workouts: workouts.slice(0, 12), summary, good, improve, missing };
}
