// Port of health-sync/advice.py. Change both together; test/parity.mjs checks they agree.

// Match Python's round(): decide on the exact binary value, and send true ties to even.
export function round(v, digits = 0) {
  const [whole, frac] = Math.abs(v).toFixed(digits + 40).split(".");
  const all = whole + frac, cut = whole.length + digits, rest = all.slice(cut);
  let n = BigInt(all.slice(0, cut));
  const half = "5".padEnd(rest.length, "0");
  if (rest > half || (rest === half && n % 2n === 1n)) n += 1n;
  return Math.sign(v) * Number(n) / 10 ** digits || 0;
}
export const shift = (day, n) => new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

const MIN_DAYS = 4;
const STEPS = ["Lancet Public Health review, 2025", "https://pubmed.ncbi.nlm.nih.gov/40713949/"];
const ACTIVITY = ["WHO activity guideline", "https://www.who.int/news-room/fact-sheets/detail/physical-activity"];
const SLEEP = ["AASM sleep recommendation", "https://pubmed.ncbi.nlm.nih.gov/26039963/"];

const sum = a => a.reduce((x, y) => x + y, 0);
// Like Python's statistics.mean: add exactly, round once. Scaling by 2^60 is exact for readings this size.
function mean(a) {
  const total = a.reduce((t, x) => t + BigInt(x * 2 ** 60), 0n), n = BigInt(a.length);
  let q = total / n;
  if (total % n !== 0n) q |= 1n;
  return Number(q) / 2 ** 60;
}
const n0 = v => round(v).toLocaleString("en-US");
const pad = n => String(n).padStart(2, "0");
const hm = hours => { const m = round(hours * 60); return `${Math.floor(m / 60)}h ${pad(m % 60)}m`; };

function window_(rows, key, today, first, last) {
  const lo = shift(today, -first), hi = shift(today, -last);
  return rows.filter(r => r.date >= lo && r.date <= hi && r[key] != null).map(r => r[key]);
}

export function buildAdvice(rows, beds, today) {
  const good = [], improve = [];
  const add = (to, metric, title, why, action, source) => {
    const item = { metric, title, why };
    if (action) item.action = action;
    if (source) item.source = { name: source[0], url: source[1] };
    to.push(item);
  };
  const week = key => { const v = window_(rows, key, today, 7, 1); return v.length >= MIN_DAYS ? mean(v) : null; };
  const usual = key => { const v = window_(rows, key, today, 35, 8); return v.length >= 10 ? mean(v) : null; };

  const s = week("sleep_h");
  if (s !== null) {
    const nights = window_(rows, "sleep_h", today, 7, 1), ok = nights.filter(n => n >= 7).length;
    if (s >= 7) add(good, "sleep_h", `You sleep ${hm(s)} a night`,
      `${ok} of ${nights.length} nights reached the 7 hours advised for adults.`, null, SLEEP);
    else {
      const naps = sum(window_(rows, "nap_min", today, 7, 1)) / 60 / nights.length;
      const withNaps = naps >= 1 / 12 ? `, or ${hm(s + naps)} a day with naps` : "";
      const later = Math.min(30, Math.max(10, round((7 - s) * 60 / 5) * 5));
      add(improve, "sleep_h", s < 6 ? "Get closer to 7 hours of sleep" : `Sleep ${round((7 - s) * 60)} more minutes a night`,
        `You average ${hm(s)} a night${withNaps}. Adults are advised to get at least 7 hours, and ${ok} of ${nights.length} nights got there.`,
        `Go to bed ${later} minutes earlier this week and keep your wake-up time the same.`
        + (s < 6 ? " Add another 30 each week after that. If you go to bed in time but can't sleep, talk to a doctor." : ""), SLEEP);
    }
  }

  const from = shift(today, -13);
  const recent = Object.entries(beds).filter(([d]) => d >= from && d <= today).map(([, b]) => b);
  let spread = null;
  if (recent.length >= 7) { const m = mean(recent); spread = round(Math.sqrt(mean(recent.map(b => (b - m) ** 2)))); }
  if (spread !== null) {
    if (spread <= 30) add(good, "bedtime", "Your bedtime is steady", `It varies by about ${spread} minutes over the last two weeks.`);
    else if (spread > 60) add(improve, "bedtime", "Keep a steadier bedtime", `It varies by about ${spread} minutes over the last two weeks.`,
      "Pick one bedtime and stay within 30 minutes of it, weekends included.");
  }

  const st = week("steps");
  if (st !== null) {
    if (st >= 7000) add(good, "steps", `You walk ${n0(st)} steps a day`,
      "Around 7,000 a day is where most of the health benefit shows up in studies.", null, STEPS);
    else {
      const extra = Math.max(100, Math.min(1500, round((7000 - st) / 100) * 100));
      const goal = round((st + extra) / 100) * 100;
      add(improve, "steps", `Aim for ${n0(goal)} steps a day this week`,
        `You average ${n0(st)}. Around 7,000 a day is where most of the health benefit shows up in studies.`,
        `Add one ${Math.max(5, round(extra / 100))}-minute walk a day, for example after lunch or dinner.`, STEPS);
    }
  }

  const z = window_(rows, "zone_min", today, 7, 1);
  if (z.length >= MIN_DAYS) {
    const total = sum(z);
    if (total >= 150) add(good, "zone_min", `${total} zone minutes this week`, "That passes the 150 a week recommended for heart health.", null, ACTIVITY);
    else {
      const gap = 150 - total;
      add(improve, "zone_min", `Get ${gap} more zone minutes a week`,
        `You had ${total} in the last 7 days, and 150 is the recommended minimum. Hard effort counts double.`,
        `Add two brisk walks of about ${Math.max(10, round(Math.min(gap, 60) / 2 / 5) * 5)} minutes this week. Walk fast enough that you can talk but not sing.`
        + (gap > 60 ? " Build up from there over the next few weeks." : ""), ACTIVITY);
    }
  }

  let now = week("resting_hr"), base = usual("resting_hr");
  if (now !== null && base !== null) {
    const d = now - base;
    if (d >= 4) add(improve, "resting_hr", "Take it easier for a few days",
      `Your resting heart rate is ${n0(now)} bpm, ${n0(d)} above your usual ${n0(base)}. Poor sleep, stress, alcohol, illness or hard training can all do this.`,
      "Choose easy walks over hard workouts and sleep more until it settles. If it stays high or you feel unwell, see a doctor.");
    else if (d <= -2) add(good, "resting_hr", `Resting heart rate is down to ${n0(now)} bpm`,
      `Your usual is ${n0(base)}. A lower one often means better fitness or recovery.`);
    else add(good, "resting_hr", "Resting heart rate is steady", `It averages ${n0(now)} bpm, close to your usual ${n0(base)}.`);
  }

  now = week("hrv"); base = usual("hrv");
  if (now !== null && base) {
    if (now < base * 0.85) add(improve, "hrv", "Give your body more recovery",
      `Heart rate variability averages ${n0(now)} ms against your usual ${n0(base)}. A drop often follows stress, short sleep or hard training.`,
      "Take one full rest day, and avoid alcohol and late heavy meals for the next few nights.");
    else if (now >= base * 0.95) add(good, "hrv", now < base * 1.05 ? "Heart rate variability is steady" : "Heart rate variability is up",
      `Heart rate variability averages ${n0(now)} ms, close to or above your usual ${n0(base)}.`);
  }

  const level = [...rows].reverse().find(r => r.fitness_level)?.fitness_level;
  if (["GOOD", "VERY_GOOD", "EXCELLENT"].includes(level))
    add(good, "vo2max", `Cardio fitness is ${level.replaceAll("_", " ").toLowerCase()}`, "That is Google's rating, estimated from your heart rate and movement.");
  else if (["POOR", "FAIR", "AVERAGE"].includes(level))
    add(improve, "vo2max", "Raise your cardio fitness", `Google rates it ${level.toLowerCase()}, estimated from your heart rate and movement.`,
      "Once a week, add 4 rounds of 2 minutes fast and 2 minutes easy to a walk, ride or run. Check with a doctor first if you have a heart condition or are new to exercise.");

  const o = week("spo2");
  if (o !== null) {
    if (o >= 95) add(good, "spo2", `Blood oxygen averages ${n0(o)}% at night`, "95% or more is typical for healthy adults near sea level.");
    else add(improve, "spo2", "Check your night-time blood oxygen",
      `It averages ${n0(o)}%, and 95% or more is typical near sea level. Wrist readings can be off, so this may only be a loose band.`,
      "Wear the band snugly above the wrist bone for a week. If it stays low, or you snore or wake up tired, ask a doctor about it.");
  }

  return { summary: { bedtime_spread_min: spread }, good, improve: improve.slice(0, 5) };
}
