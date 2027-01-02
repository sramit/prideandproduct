"use strict";
// Recovery, 1 to 99. Heart part: how far last night's heart rate variability and resting heart rate sit from
// the previous 30 days, measured in that person's own normal swing (with a floor, so a 1 bpm change in a very
// steady person stays small). 50 is a normal night. Sleep then moves it 10 points for each hour above or below
// 7 (at most +10 or -30), and a short night caps the score, so good heart numbers can't call it a ready day.
function sleptHours(data, date) {
  const night = data.days.find(d => d.date === date)?.sleep_h;
  if (night == null) return null;
  const before = new Date(Date.parse(date + "T00:00:00Z") - 864e5).toISOString().slice(0, 10);
  return night + (data.days.find(d => d.date === before)?.nap_min || 0) / 60; // naps the day before count
}
function recovery(data, date) {
  const from = new Date(Date.parse(date + "T00:00:00Z") - 30 * 864e5).toISOString().slice(0, 10);
  const row = data.days.find(d => d.date === date) || {};
  const score = (key, sign, floor) => {
    const past = data.days.filter(d => d.date < date && d.date >= from && d[key] != null).map(d => d[key]);
    if (row[key] == null || past.length < 7) return null;
    const m = past.reduce((a, b) => a + b, 0) / past.length;
    const sd = Math.sqrt(past.reduce((a, v) => a + (v - m) ** 2, 0) / past.length);
    return sign * (row[key] - m) / Math.max(sd, floor(m));
  };
  const h = score("hrv", 1, m => Math.max(3, m * .08)), r = score("resting_hr", -1, () => 2);
  if (h == null || r == null) return null;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let total = clamp(50 + 20 * (h + r) / 2, 1, 99);
  const slept = sleptHours(data, date);
  if (slept != null) {
    total += clamp((slept - 7) * 10, -30, 10);
    if (slept < 4) total = Math.min(total, 33); else if (slept < 6) total = Math.min(total, 66);
  }
  return clamp(Math.round(total), 1, 99);
}

// What to do today and what to build over the coming weeks, worked out in the browser from the stored days.
// Fixed rules and general wellness guidance only; nothing here is a diagnosis.
function coach(data) {
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const at = (s, n) => new Date(Date.parse(s + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const num = v => Math.round(v).toLocaleString("en-US");
  const dur = h => { const m = Math.round(h * 60); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
  const T = data.today, row = data.days.find(d => d.date === T) || {};
  // Rows from `first` to `last` days ago that have `key`.
  const rows = (key, first, last) => data.days.filter(d => d.date >= at(T, -first) && d.date <= at(T, -last) && d[key] != null);
  const vals = (key, first, last) => rows(key, first, last).map(d => d[key]);
  const today = [], long = [];
  const add = (list, title, why, action, good) => list.push({ title, why, action, good: !!good });

  // ---- Today ----
  const rhrUsual = vals("resting_hr", 30, 1), hrvUsual = vals("hrv", 30, 1), strain = [];
  if (row.resting_hr != null && rhrUsual.length >= 10 && row.resting_hr - avg(rhrUsual) >= 5)
    strain.push(`resting heart rate is ${num(row.resting_hr)} bpm against a usual ${num(avg(rhrUsual))}`);
  if (row.temp_delta >= .8) strain.push(`skin temperature was ${row.temp_delta.toFixed(1)} °C above its baseline`);
  if (row.spo2 != null && row.spo2 < 92) strain.push(`blood oxygen read ${row.spo2.toFixed(1)}%`);
  const slept = sleptHours(data, T), score = recovery(data, T);
  const short = slept != null && slept < 6;
  const low = (score != null && score < 34) || (row.hrv != null && hrvUsual.length >= 10 && row.hrv < avg(hrvUsual) * .8);

  const zone = vals("zone_min", 6, 0).reduce((a, b) => a + b, 0), left = Math.max(0, 150 - zone);
  const week = vals("zone_min", 6, 0).length >= 3 ? `You have ${zone} of 150 zone minutes over 7 days.` : "";
  if (strain.length)
    add(today, "Rest today", `Last night your ${strain.join(", and your ")}. Wrist readings can be off, but don't push through it.`,
      "Skip hard exercise, drink water and get to bed early. If you feel unwell or it carries on, see a doctor.");
  else if (short || low)
    add(today, "Keep it easy today", `${short ? `You slept ${dur(slept)}.` : "Your heart signs are below your usual."} ${week}`.trim(),
      "Take a relaxed 20 to 30 minute walk and leave hard training for a better day.");
  else if (left > 0 && week)
    add(today, `Get ${Math.min(30, left)} zone minutes`, `${week} ${score >= 67 ? "Recovery is high, so this is a good day for a harder session." : ""}`.trim(),
      `Walk briskly for ${Math.max(10, Math.min(30, left))} minutes, fast enough that you can talk but not sing. Check with a doctor first if you have a heart condition.`);
  else if (week)
    add(today, "Weekly effort is done", week, "A walk or light stretching is plenty today.", true);

  const past = vals("steps", 14, 1), hours = data.hours?.[T];
  if (past.length >= 4) {
    const usual = avg(past), goal = Math.round((usual >= 7000 ? Math.min(usual, 10000) : Math.min(7000, usual + 1000)) / 100) * 100;
    const done = Math.max(hours ? hours.reduce((t, v) => t + (v || 0), 0) : 0, row.steps || 0), gap = goal - done;
    const minutes = Math.max(5, Math.round(gap / 100 / 5) * 5);
    if (gap <= 0) add(today, "Step goal reached", `${num(done)} steps, past today's ${num(goal)}.`, "Nothing more needed.", true);
    else if (data.clock >= 21) add(today, "Leave the steps for tomorrow", `${num(done)} of ${num(goal)} steps, and it's late.`,
      "Don't chase them tonight. Plan a walk for tomorrow morning.");
    else add(today, `${num(gap)} steps to go`, `${num(done)} so far. Today's goal is ${num(goal)}.${goal > 7500 ? " Past 7,000 is a bonus." : ""}`,
      minutes <= 20 ? `One ${minutes}-minute walk covers it.` : `About ${minutes} minutes of walking, split into two or three walks.`);
  }

  const nights = vals("sleep_h", 6, 0);
  if (nights.length >= 4) {
    const s = avg(nights), owed = s < 7 || (slept != null && slept < 7);
    if (owed) add(today, "Go to bed 30 minutes earlier", `${slept != null ? `Last night, with any nap before it, was ${dur(slept)}` : "No sleep was recorded last night"}. Night sleep alone has averaged ${dur(s)} over 7 days.`,
      "Put the phone away 30 minutes before bed and keep your usual wake-up time.");
    else add(today, "Keep tonight's bedtime", `Your 7-night average is ${dur(s)}.`, "Go to bed at your usual time.", true);
  }

  // ---- Over the coming weeks: the last 4 full weeks, against the 4 before ----
  const pair = key => { const now = vals(key, 28, 1), before = vals(key, 56, 29); return { now, a: now.length >= 14 ? avg(now) : null, b: before.length >= 14 ? avg(before) : null }; };
  const since = (p, step, text) => p.a == null || p.b == null || Math.abs(p.a - p.b) < step ? "" : ` That is ${p.a > p.b ? "up" : "down"} ${text(Math.abs(p.a - p.b))} on the 4 weeks before.`;

  const sleep = pair("sleep_h");
  if (sleep.a != null) {
    const ok = sleep.now.filter(v => v >= 7).length;
    const weekend = d => [0, 6].includes(new Date(d.date + "T00:00:00Z").getUTCDay()); // woke on Saturday or Sunday
    const we = rows("sleep_h", 28, 1).filter(weekend).map(d => d.sleep_h), wd = rows("sleep_h", 28, 1).filter(d => !weekend(d)).map(d => d.sleep_h);
    const why = `${dur(sleep.a)} a night on average, with ${ok} of ${sleep.now.length} nights at 7 hours or more.${since(sleep, .25, d => `${Math.round(d * 60)} minutes`)}`;
    if (sleep.a < 7) add(long, "Make 7 hours the normal night", why,
      "Set a fixed bedtime with a phone reminder. Move it 15 minutes earlier each week until most nights reach 7 hours.");
    else add(long, "Sleep length is on track", why, "Keep the same bedtime, including weekends.", true);
    if (we.length >= 4 && wd.length >= 10 && Math.abs(avg(we) - avg(wd)) >= .75)
      add(long, "Even out weekends and weekdays", `Weekend nights average ${dur(avg(we))}, weekdays ${dur(avg(wd))}.`,
        `Add sleep on ${avg(we) > avg(wd) ? "weeknights" : "weekends"} by going to bed earlier, and keep wake-up times within an hour of each other.`);
  }

  const steps = pair("steps");
  if (steps.a != null) {
    const hit = steps.now.filter(v => v >= 7000).length, share = hit / steps.now.length;
    const why = `${num(steps.a)} a day, reaching 7,000 on ${hit} of ${steps.now.length} days.${since(steps, 500, num)}`;
    const byDay = Array.from({ length: 7 }, (_, i) => ({ i, v: rows("steps", 56, 1).filter(d => new Date(d.date + "T00:00:00Z").getUTCDay() === i).map(d => d.steps) })).filter(x => x.v.length >= 3);
    const worst = byDay.sort((a, b) => avg(a.v) - avg(b.v))[0];
    const name = worst && ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][worst.i];
    const tip = worst && avg(worst.v) < steps.a * .8 ? `${name}s are your quietest at ${num(avg(worst.v))}. Book a walk on ${name}s first.` : "";
    if (share < .6) add(long, "Make walking a daily habit", why, tip || "Fix one 15-minute walk to something you already do every day, such as lunch or dinner.");
    else if (tip) add(long, `Fill the ${name} gap`, why, tip);
    else add(long, "Walking is a steady habit", why, "Keep the routine you have.", true);
  }

  const weeks = [0, 1, 2, 3].map(w => vals("zone_min", 7 * w + 7, 7 * w + 1)).filter(v => v.length >= 4).map(v => v.reduce((a, b) => a + b, 0));
  if (weeks.length >= 3) {
    const hit = weeks.filter(v => v >= 150).length, why = `${hit} of the last ${weeks.length} weeks reached 150 zone minutes, averaging ${num(avg(weeks))}.`;
    if (hit < weeks.length - 1) add(long, "Build up to 150 zone minutes a week", why,
      "Book three fixed brisk sessions a week. Start at 20 minutes and add 5 each week until you get there.");
    else add(long, "Cardio effort is consistent", why, "Add two short strength sessions a week, which zone minutes don't measure.", true);
  }

  const rhr = pair("resting_hr"), hrv = pair("hrv");
  if (rhr.a != null && rhr.b != null) {
    const d = rhr.a - rhr.b, why = `It averaged ${num(rhr.a)} bpm over 4 weeks against ${num(rhr.b)} before.`;
    if (d >= 2) add(long, "Resting heart rate is creeping up", why,
      "Look at sleep, stress, alcohol and training load over the next two weeks. If it keeps rising, see a doctor.");
    else if (d <= -2) add(long, "Resting heart rate is improving", why, "What you're doing is working. Keep it up.", true);
  }
  if (hrv.a != null && hrv.b) {
    const why = `It averaged ${num(hrv.a)} ms over 4 weeks against ${num(hrv.b)} before.`;
    if (hrv.a < hrv.b * .9) add(long, "Plan more recovery", why, "Keep one or two full rest days a week and protect your sleep for the next fortnight.");
    else if (hrv.a > hrv.b * 1.1) add(long, "Recovery is improving", why, "Keep the current balance of effort and rest.", true);
  }

  // Things to change come first.
  long.sort((a, b) => a.good - b.good);
  return { today: today.slice(0, 3), long: long.slice(0, 5) };
}
if (typeof module !== "undefined") module.exports = Object.assign(coach, { recovery });
