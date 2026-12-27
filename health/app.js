"use strict";
const LOCAL = location.hostname === "localhost";
const URL_ = LOCAL ? "/health.json" : "https://raw.githubusercontent.com/sramit/prideandproduct/health-data/health.json";
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const svg = (tag, attrs, text) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
const n0 = v => Math.round(v).toLocaleString("en-US"), n1 = v => v.toFixed(1);
const hm = v => { const m = Math.round(v * 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
const mins = v => hm(v / 60);
const day = s => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const shift = (s, n) => new Date(Date.parse(s + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

// key, name, format, bar or line, optional: target level, smallest change worth naming,
// good: 1 if higher is better, -1 if lower is
const GROUPS = [
  ["Sleep", "sleep", [
    ["sleep_h", "Time asleep", hm, "bar", { target: 7, step: .17, good: 1 }],
    ["deep_min", "Deep sleep", mins, "bar", { step: 5, good: 1 }],
    ["rem_min", "REM sleep", mins, "bar", { step: 5, good: 1 }],
    ["light_min", "Light sleep", mins, "bar", { step: 10 }],
    ["sleep_eff", "Sleep efficiency", v => n0(v) + "%", "line", { step: 1, good: 1 }],
    ["nap_min", "Naps", mins, "bar", { step: 5, sparse: true }]]],
  ["Activity", "effort", [
    ["steps", "Steps", n0, "bar", { target: 7000, step: 200, good: 1 }],
    ["distance_km", "Distance", v => n1(v) + " km", "bar", { step: .2 }],
    ["zone_min", "Active zone minutes", v => n0(v) + " min", "bar", { step: 2, good: 1 }],
    ["floors", "Floors", n0, "bar", { step: 1 }],
    ["calories", "Calories burned", v => n0(v) + " kcal", "bar", { step: 40 }],
    ["sedentary_h", "Sedentary time", hm, "bar", { step: .25 }]]],
  ["Heart and recovery", "heart", [
    ["resting_hr", "Resting heart rate", v => n0(v) + " bpm", "line", { step: 1, good: -1 }],
    ["hrv", "Heart rate variability", v => n0(v) + " ms", "line", { step: 2, good: 1 }],
    ["vo2max", "Cardio fitness (VO2 max)", n1, "line", { step: .5, good: 1 }],
    ["hr_avg", "Average heart rate", v => n0(v) + " bpm", "line", { step: 1 }],
    ["hr_max", "Highest heart rate", v => n0(v) + " bpm", "line", { step: 3 }],
    ["spo2", "Blood oxygen", v => n1(v) + "%", "line", { step: .5, good: 1 }],
    ["breathing", "Breathing rate", v => n1(v) + " a min", "line", { step: .5 }],
    ["temp_delta", "Sleep temperature vs baseline", v => (v >= .05 ? "+" : v <= -.05 ? "−" : "") + Math.abs(v).toFixed(1) + " °C", "line", { step: .2, zero: true }]]],
  ["Body", "body", [
    ["weight_kg", "Weight", v => n1(v) + " kg", "line", { step: .3, sparse: true }],
    ["body_fat", "Body fat", v => n1(v) + "%", "line", { step: .5, sparse: true }]]],
];
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
let data, span = 30;

const values = (key, from, to) => data.days.filter(d => d.date >= shift(data.today, -from) && d.date <= shift(data.today, -to) && d[key] != null).map(d => d[key]);

function card([key, name, fmt, kind, o]) {
  const c = el("article", null, "card"), week = values(key, 7, 1), before = values(key, 35, 8);
  const last = [...data.days].reverse().find(d => d[key] != null);
  c.append(el("h4", name));
  const enough = week.length >= 4 && !o.sparse;
  const main = enough ? mean(week) : last[key];
  c.append(el("p", fmt(main), "big-n"));
  const sub = el("p", null, "sub");
  if (!enough) sub.textContent = `Latest reading, ${day(last.date)}`;
  else if (before.length < 10) sub.textContent = "7-day average. Needs more days to compare.";
  else {
    const d = main - mean(before);
    if (Math.abs(d) < o.step) sub.textContent = `Same as my usual ${fmt(mean(before))}`;
    else sub.append(el("b", d > 0 ? "▲ Up" : "▼ Down", o.good ? (d * o.good > 0 ? "better" : "worse") : ""), ` from my usual ${fmt(mean(before))}`);
  }
  c.append(sub, plot(key, name, fmt, kind, o));
  return c;
}

function plot(key, name, fmt, kind, o) {
  const W = 330, H = 130, L = 0, R = 330, T = 16, B = 108, box = el("div", null, "plot");
  const byDay = new Map(data.days.map(d => [d.date, d[key]])), pts = [];
  for (let i = 0; i < span; i++) { const d = shift(data.today, i - span + 1), v = byDay.get(d); if (v != null) pts.push({ i, d, v }); }
  if (!pts.length) { box.append(el("p", `No readings in the last ${span} days.`, "sub")); return box; }
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", role: "img", tabindex: 0, "aria-label": `${name}, last ${span} days. Lowest ${fmt(Math.min(...pts.map(p => p.v)))}, highest ${fmt(Math.max(...pts.map(p => p.v)))}. Use the arrow keys to read each day.` });
  let hi = Math.max(...pts.map(p => p.v), o.target ?? -Infinity), lo = kind === "bar" ? 0 : Math.min(...pts.map(p => p.v));
  if (kind === "line") { if (o.zero) { hi = Math.max(hi, 0); lo = Math.min(lo, 0); } const pad = Math.max((hi - lo) * .15, o.step); hi += pad; lo -= pad; }
  if (hi === lo) hi = lo + 1;
  const slot = (R - L) / span, x = i => L + slot * (i + .5), y = v => B - (v - lo) / (hi - lo) * (B - T);
  s.append(svg("line", { x1: L, x2: R, y1: B, y2: B, stroke: "var(--line)" }));
  if (kind === "bar") {
    const w = Math.min(slot - 2, 14);
    for (const p of pts) { const h = B - y(p.v), r = Math.min(3, h, w / 2); if (h <= 0) continue;
      s.append(svg("path", { d: `M${x(p.i) - w / 2},${B}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z`, fill: "var(--data)", opacity: p.d === data.today ? .5 : 1 })); }
  } else {
    let path = ""; // a missing day breaks the line instead of being drawn over
    pts.forEach((p, k) => { path += (k && pts[k - 1].i === p.i - 1 || o.sparse && k ? "L" : "M") + x(p.i) + "," + y(p.v); });
    s.append(svg("path", { d: path, fill: "none", stroke: "var(--data)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    pts.forEach((p, k) => { if (o.sparse || (pts[k - 1]?.i !== p.i - 1 && pts[k + 1]?.i !== p.i + 1)) s.append(svg("circle", { cx: x(p.i), cy: y(p.v), r: 3, fill: "var(--data)" })); });
  }
  const level = o.zero ? 0 : o.target;
  if (level != null) s.append(svg("line", { x1: L, x2: R, y1: y(level), y2: y(level), stroke: "var(--soft)", "stroke-width": 1.5, "stroke-dasharray": "5 4" }));
  s.append(svg("text", { x: L, y: H - 5 }, day(shift(data.today, 1 - span))), svg("text", { x: R, y: H - 5, "text-anchor": "end" }, "Today"));
  s.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const hair = svg("line", { y1: T, y2: B, stroke: "var(--ink)", opacity: 0 }), dot = svg("circle", { r: 4.5, fill: "var(--data)", stroke: "var(--card)", "stroke-width": 2, opacity: 0 });
  s.append(hair, dot);
  const tip = el("div", null, "tip"); tip.hidden = true;
  let at = pts.length - 1;
  const show = k => { at = k; const p = pts[k], px = x(p.i); hair.setAttribute("x1", px); hair.setAttribute("x2", px); hair.setAttribute("opacity", .35); dot.setAttribute("cx", px); dot.setAttribute("cy", y(p.v)); dot.setAttribute("opacity", 1);
    tip.textContent = `${day(p.d)}: ${fmt(p.v)}`; tip.hidden = false; const f = px / W * 100; tip.style.left = f < 50 ? f + "%" : ""; tip.style.right = f < 50 ? "" : 100 - f + "%"; };
  const hide = () => { tip.hidden = true; hair.setAttribute("opacity", 0); dot.setAttribute("opacity", 0); };
  s.addEventListener("pointermove", e => { const m = s.getScreenCTM(); if (!m) return; const i = (e.clientX - m.e) / m.a / slot - .5; let b = 0; pts.forEach((p, k) => { if (Math.abs(p.i - i) < Math.abs(pts[b].i - i)) b = k; }); show(b); });
  s.addEventListener("pointerleave", hide); s.addEventListener("blur", hide); s.addEventListener("focus", () => { if (s.matches(":focus-visible")) show(at); });
  s.addEventListener("keydown", e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(Math.max(0, Math.min(pts.length - 1, at + d))); } });
  box.append(s, tip); return box;
}

function metrics() {
  $("groups").replaceChildren();
  for (const [name, color, list] of GROUPS) {
    const have = list.filter(m => data.days.some(d => d[m[0]] != null)); if (!have.length) continue;
    const grid = el("div", null, "grid"); grid.append(...have.map(card)); const box = el("div"); box.style.setProperty("--data", `var(--${color})`); box.append(el("h3", name), grid); $("groups").append(box);
  }
}

function advice(id, items, empty) {
  if (!items.length) { const li = el("li", null, "none"); li.append(el("p", empty)); $(id).append(li); }
  for (const a of items) {
    const li = el("li"), body = el("div"), mark = el("span", a.action ? "↑" : "✓", "mark"); mark.setAttribute("aria-hidden", "true");
    li.append(mark, body); body.append(el("h3", a.title), el("p", a.why));
    if (a.action) body.append(el("p", a.action, "do"));
    if (a.source) { const s = el("small"), l = el("a", a.source.name); l.href = a.source.url; s.append(l); body.append(s); }
    $(id).append(li);
  }
}

// Where one day's value falls among the 30 days before it, 0 to 1. Ties count half.
function rank(key, date, higherIsBetter) {
  const v = data.days.find(d => d.date === date)?.[key];
  const past = data.days.filter(d => d.date < date && d.date >= shift(date, -30) && d[key] != null).map(d => d[key]);
  if (v == null || past.length < 7) return null;
  const share = mean(past.map(p => p === v ? .5 : +(p < v)));
  return higherIsBetter ? share : 1 - share;
}
function recovery(date) {
  const a = rank("hrv", date, true), b = rank("resting_hr", date, false);
  return a == null || b == null ? null : Math.min(99, Math.max(1, Math.round((a + b) * 50)));
}
const zone = r => r >= 67 ? "high" : r >= 34 ? "mid" : "low";

function dial(name, share, color, value, unit, text) {
  const box = el("div", null, "dial"), ring = el("div", null, "ring"), s = svg("svg", { viewBox: "0 0 120 120", "aria-hidden": "true" });
  const c = { cx: 60, cy: 60, r: 53, fill: "none", "stroke-width": 8 }, len = 2 * Math.PI * 53 * Math.min(1, share || 0);
  s.append(svg("circle", { ...c, stroke: "var(--track)" }));
  if (len) { const arc = svg("circle", { ...c, stroke: `var(--${color})`, "stroke-linecap": "round", transform: "rotate(-90 60 60)", class: "arc" }); arc.style.setProperty("--len", len); s.append(arc); }
  const val = el("div", null, "val"), n = el("span", value); if (unit) n.append(el("small", unit)); val.append(n);
  ring.append(s, val); box.append(ring, el("h2", name), el("p", text)); return box;
}

function dials(now) {
  const r = recovery(data.today), short = now.sleep_h != null && now.sleep_h < 6, week = data.days.filter(d => d.date > shift(data.today, -7) && d.zone_min != null), z = week.reduce((t, d) => t + d.zone_min, 0);
  $("dials").append(
    now.sleep_h == null ? dial("Sleep", 0, "sleep", "–", "", "No sleep recorded last night") : dial("Sleep", now.sleep_h / 7, "sleep", n0(now.sleep_h / 7 * 100), "%", `${hm(now.sleep_h)} of 7h`),
    r == null ? dial("Recovery", 0, "high", "–", "", "Waiting for last night's heart data") : dial("Recovery", r / 100, zone(r), r, "%", short && r >= 34 ? "Heart signs are fine, but sleep was short. Go easy." : { high: "Ready for a hard day", mid: "A normal day for me", low: "Take it easy today" }[zone(r)]),
    week.length ? dial("Effort", z / 150, "effort", n0(z), "", "of 150 zone minutes in 7 days") : dial("Effort", 0, "effort", "–", "", "No zone minutes yet"));
  let any = false;
  for (let i = 13; i >= 0; i--) {
    const d = shift(data.today, -i), v = recovery(d), li = el("li"), col = el("div", null, "col"), bar = el("i");
    bar.style.height = (v || 0) * 1.2 + "px"; bar.style.background = v == null ? "var(--track)" : `var(--${zone(v)})`; any ||= v != null;
    col.append(el("b", v ?? "–"), bar); li.append(col, el("span", i ? day(d) : "Today")); $("rec").append(li);
  }
  $("recovery").hidden = !any;
}

function render() {
  const hours = (Date.now() - Date.parse(data.updated)) / 36e5, st = $("status");
  const when = new Date(data.updated).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  st.textContent = hours > 4 ? `The hourly sync is late. This data is from ${when}.` : `Last synced ${when}`;
  st.classList.toggle("old", hours > 4);
  const now = data.days.find(d => d.date === data.today) || {}, all = GROUPS.flatMap(g => g[2]);
  dials(now);
  for (const k of ["steps", "distance_km", "calories", "resting_hr", "hrv"]) if (now[k] != null) {
    const m = all.find(a => a[0] === k), box = el("div"); box.append(el("dt", m[1]), el("dd", m[2](now[k]))); $("now").append(box); }
  $("today").hidden = !$("now").children.length;
  const spare = data.days.length < 8 ? "Needs at least 4 full days of data first." : "";
  advice("improve", data.improve, spare || "Nothing stands out this week. Keep going.");
  advice("good", data.good, spare || "Nothing has reached its target yet this week.");
  metrics();
  const have = all.filter(m => data.days.some(d => d[m[0]] != null)), hr = el("tr"); hr.append(el("th", "Date"), ...have.map(m => el("th", m[1]))); $("dhead").append(hr);
  for (const d of [...data.days].reverse()) { const tr = el("tr"); tr.append(el("td", day(d.date)), ...have.map(m => el("td", d[m[0]] == null ? "–" : m[2](d[m[0]])))); $("dbody").append(tr); }
  $("workouts").hidden = !data.workouts.length;
  for (const w of data.workouts) { const tr = el("tr"), c = (v, u) => el("td", v ? n0(v) + u : "–"); tr.append(el("td", day(w.date)), el("td", w.name), c(w.minutes, ""), el("td", w.distance_km ? n1(w.distance_km) + " km" : "–"), c(w.calories, " kcal"), c(w.avg_hr, " bpm")); $("wbody").append(tr); }
  $("content").hidden = false;
}

document.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => { span = +b.dataset.n; document.querySelectorAll(".seg button").forEach(o => o.setAttribute("aria-pressed", o === b)); metrics(); }));
fetch(URL_, { cache: "no-cache" }).then(r => { if (r.status === 404) return null; if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => { if (!d) { $("status").textContent = "The first sync hasn't run yet. Check back soon."; return; } data = d; render(); })
  .catch(e => { console.error(e); $("status").textContent = "The data didn't load. Refresh to try again."; });
