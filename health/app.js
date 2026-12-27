"use strict";
const LOCAL = location.hostname === "localhost";
const URL_ = LOCAL ? "/health.json" : "https://raw.githubusercontent.com/sramit/prideandproduct/health-data/health.json";
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const svg = (tag, attrs, text) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
const n0 = v => Math.round(v).toLocaleString("en-US"), n1 = v => v.toFixed(1);
const hm = v => { const m = Math.round(v * 60); return m < 60 ? m + "m" : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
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

function compare(key, o) {
  const week = values(key, 7, 1), before = values(key, 35, 8), last = [...data.days].reverse().find(d => d[key] != null);
  const enough = week.length >= 4 && !o.sparse, now = enough ? mean(week) : last[key], usual = enough && before.length >= 10 ? mean(before) : null;
  const d = usual == null ? 0 : now - usual, moved = usual != null && Math.abs(d) >= o.step;
  return { now, usual, last, enough, dir: moved ? Math.sign(d) : 0, cls: !moved || !o.good ? "flat" : d * o.good > 0 ? "better" : "worse" };
}

function spark(key, kind) {
  const s = svg("svg", { viewBox: "0 0 64 24", "aria-hidden": "true" }), pts = [];
  for (let i = 0; i < 14; i++) { const v = data.days.find(d => d.date === shift(data.today, i - 14))?.[key]; if (v != null) pts.push([i, v]); }
  if (pts.length < 2) return s;
  const vs = pts.map(p => p[1]), hi = Math.max(...vs), lo = kind === "bar" ? 0 : Math.min(...vs), x = i => 1 + i * 62 / 13, y = v => 22 - (v - lo) / (hi - lo || 1) * 20;
  s.append(svg("path", { d: pts.map((p, k) => (k ? "L" : "M") + x(p[0]).toFixed(1) + "," + y(p[1]).toFixed(1)).join(""), fill: "none", stroke: "var(--data)", "stroke-width": 1.8, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  return s;
}

const NOTES = {
  sleep_eff: "The share of time in bed that was spent asleep.", zone_min: "Minutes with a raised heart rate. Hard effort counts double.",
  hrv: "The variation in time between heartbeats. Compare it with your own usual, not with other people's.", vo2max: "An estimate of how well the body uses oxygen. Higher means fitter.",
  temp_delta: "How far skin temperature during sleep was from its own baseline.", spo2: "95% or more is typical near sea level.",
  resting_hr: "Lower usually means fitter or better rested.", steps: "The dashed line is 7,000, where most of the benefit shows up in studies.", sleep_h: "The dashed line is the 7 hours advised for adults.",
};
let picked = "sleep_h";
function detail() {
  const [key, name, fmt, kind, o] = GROUPS.flatMap(g => g[2]).find(m => m[0] === picked), color = GROUPS.find(g => g[2].some(m => m[0] === picked))[1];
  const c = compare(key, o), box = $("detail") || el("div"), sub = el("p", null, "sub"); box.id = "detail"; box.style.setProperty("--data", `var(--${color})`);
  if (!c.enough) sub.textContent = `Latest reading, ${day(c.last.date)}`;
  else if (c.usual == null) sub.textContent = "7-day average. Needs more days to compare.";
  else if (!c.dir) sub.textContent = `7-day average, the same as the usual ${fmt(c.usual)}`;
  else sub.append(el("b", c.dir > 0 ? "▲ Up" : "▼ Down", c.cls), ` from the usual ${fmt(c.usual)}`);
  box.replaceChildren(el("h3", name), el("p", fmt(c.now), "big-n"), sub, plot(key, name, fmt, kind, o));
  if (NOTES[key]) box.append(el("p", NOTES[key], "about-m"));
  const row = document.querySelector(`.row-m[data-k="${key}"]`);
  if (matchMedia("(max-width:940px)").matches) row.after(box); else $("side").append(box);
  document.querySelectorAll(".row-m").forEach(r => r.setAttribute("aria-expanded", r === row));
}

function plot(key, name, fmt, kind, o) {
  const W = 560, H = 270, L = 0, R = 560, T = 18, B = 244, box = el("div", null, "plot");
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
    const w = Math.min(slot - 2, 13);
    for (const p of pts) { const h = B - y(p.v), r = Math.min(5, h, w / 2); if (h <= 0) continue;
      s.append(svg("path", { d: `M${x(p.i) - w / 2},${B}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z`, fill: "var(--data)", opacity: p.d === data.today ? .5 : 1 })); }
  } else {
    let path = ""; // a missing day breaks the line instead of being drawn over
    pts.forEach((p, k) => { path += (k && pts[k - 1].i === p.i - 1 || o.sparse && k ? "L" : "M") + x(p.i) + "," + y(p.v); });
    s.append(svg("path", { d: path, fill: "none", stroke: "var(--data)", "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));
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
    const box = el("div", null, "group"); box.style.setProperty("--data", `var(--${color})`); box.append(el("h3", name));
    for (const [key, label, fmt, kind, o] of have) {
      const c = compare(key, o), b = el("button", null, "row-m"), arrow = el("em", c.dir > 0 ? "▲" : c.dir < 0 ? "▼" : "", c.cls); b.type = "button"; b.dataset.k = key;
      if (c.dir) arrow.setAttribute("aria-label", (c.dir > 0 ? "up" : "down") + (c.cls === "better" ? ", good" : c.cls === "worse" ? ", worth watching" : ""));
      b.append(el("span", label), spark(key, kind), el("b", fmt(c.now)), arrow); b.addEventListener("click", () => { picked = key; detail(); }); box.append(b);
    }
    $("groups").append(box);
  }
  if (!document.querySelector(`.row-m[data-k="${picked}"]`)) picked = document.querySelector(".row-m").dataset.k;
  detail();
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

function ring(share, color, value, small, width = 9) {
  const box = el("div", null, "ring"), r = 59 - width / 2, s = svg("svg", { viewBox: "0 0 120 120", "aria-hidden": "true" }), c = { cx: 60, cy: 60, r, fill: "none", "stroke-width": width }, len = 2 * Math.PI * r * Math.min(1, share || 0);
  s.append(svg("circle", { ...c, stroke: "var(--track)" }));
  if (len) { const arc = svg("circle", { ...c, stroke: `var(--${color})`, "stroke-linecap": "round", transform: "rotate(-90 60 60)", class: "arc" }); arc.style.setProperty("--len", len); s.append(arc); }
  const val = el("div", value, "val"); if (small) val.append(el("small", small)); box.append(s, val); return box;
}
const all = () => GROUPS.flatMap(g => g[2]);

function hero(now) {
  const r = recovery(data.today), z = r == null ? "body" : zone(r), short = now.sleep_h != null && now.sleep_h < 6, box = el("div"), list = el("dl", null, "drivers");
  $("hero").style.setProperty("--zone", `var(--${z})`);
  const [title, text] = r == null ? ["Waiting for last night", "Recovery needs a night's heart data."] :
    short && r >= 34 ? ["Go easy today", "Heart signs are fine, but sleep was short."] :
    { high: ["Ready for a hard day", "Heart signs are better than usual."], mid: ["Steady today", "Heart signs are close to normal."], low: ["Take it easy", "Heart signs are below the usual. Rest will help."] }[z];
  for (const k of ["hrv", "resting_hr", "breathing"]) if (now[k] != null) {
    const [, name, fmt, , o] = all().find(m => m[0] === k), past = values(k, 30, 1), d = past.length > 6 ? now[k] - mean(past) : 0, moved = Math.abs(d) >= o.step;
    const row = el("div"), dd = el("dd", fmt(now[k]) + " "); if (moved) dd.append(el("span", d > 0 ? "▲" : "▼", !o.good ? "flat" : d * o.good > 0 ? "better" : "worse")); row.append(el("dt", name), dd); list.append(row);
  }
  box.append(el("h2", title), el("p", text), list);
  $("hero").append(ring((r || 0) / 100, z, r ?? "–", "Recovery", 8), box);
}

function duo(title, fig, text, dial) { const box = el("div", null, "duo"), t = el("div"); t.append(el("h2", title), el("p", fig, "fig"), el("p", text)); box.append(t, dial); return box; }

function sleepTile(now) {
  const t = $("sleep"), h = now.sleep_h;
  if (h == null) return t.append(duo("Sleep", "–", "No sleep recorded last night", ring(0, "sleep", "–")));
  t.append(duo("Sleep", hm(h), h >= 7 ? "Reached the 7 hours advised" : `${hm(7 - h)} short of 7 hours`, ring(h / 7, "sleep", n0(h / 7 * 100) + "%")));
  const bar = el("div", null, "stages"), key = el("p", null, "legend"); bar.setAttribute("aria-hidden", "true");
  for (const [k, name, color] of [["deep_min", "Deep", "#6f7ff0"], ["rem_min", "REM", "#a5b4ff"], ["light_min", "Light", "#dfe4ff"]]) if (now[k]) {
    const i = el("i"); i.style.flex = now[k]; i.style.background = color; bar.append(i);
    const s = el("span"), dot = el("i"); dot.style.background = color; s.append(dot, name, el("b", mins(now[k]))); key.append(s); }
  if (key.children.length) t.append(bar, key);
}

function effortTile() {
  const days = Array.from({ length: 7 }, (_, i) => shift(data.today, i - 6)).map(d => ({ d, v: data.days.find(x => x.date === d)?.zone_min })), total = days.reduce((t, x) => t + (x.v || 0), 0), top = Math.max(...days.map(x => x.v || 0), 1), t = $("effort");
  t.append(duo("Effort, last 7 days", n0(total), total >= 150 ? "zone minutes, past the 150 target" : `zone minutes, ${150 - total} to go to 150`, ring(total / 150, "effort", n0(total / 150 * 100) + "%")));
  const w = el("div", null, "week");
  for (const { d, v } of days) { const c = el("div"), box = el("div", null, "t"), i = el("i"); i.style.height = (v || 0) / top * 46 + "px"; if (v == null) i.style.background = "var(--track)"; c.title = `${day(d)}: ${v ?? "no"} zone minutes`; box.append(i); c.append(box, new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })); w.append(c); }
  t.append(w);
}

function trend() {
  let any = false;
  for (let i = 13; i >= 0; i--) {
    const d = shift(data.today, -i), v = recovery(d), li = el("li"), col = el("div", null, "col"), bar = el("i");
    bar.style.height = (v || 0) + "%"; if (v != null) { bar.style.background = `var(--${zone(v)})`; any = true; }
    col.append(bar); li.append(el("b", v ?? "–"), col, el("span", i ? day(d) : "Today")); $("rec").append(li);
  }
  $("recovery").hidden = !any;
}

function render() {
  const hours = (Date.now() - Date.parse(data.updated)) / 36e5, st = $("status");
  const when = new Date(data.updated).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  st.replaceChildren();
  if (data.sample) st.append(el("span", "Sample data", "badge")); else if (LOCAL) st.append(el("span", "Private preview", "badge"));
  st.append(el("span", hours > 4 ? `The hourly update is late. Last one: ${when}` : `Updated ${when}`)); st.classList.toggle("old", hours > 4);
  if (!data.sample) $("source").textContent = "This is a private preview of your own Google Health data. It is only on this computer.";
  $("date").textContent = new Date(data.today + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const now = data.days.find(d => d.date === data.today) || {};
  hero(now); sleepTile(now); effortTile(); trend();
  for (const k of ["steps", "distance_km", "calories", "hr_avg"]) if (now[k] != null) { const m = all().find(a => a[0] === k), box = el("div"); box.append(el("dt", m[1]), el("dd", m[2](now[k]))); $("now").append(box); }
  $("now").hidden = !$("now").children.length;
  const spare = data.days.length < 8 ? "Needs at least 4 full days of data first." : "";
  advice("improve", data.improve, spare || "Nothing stands out this week. Keep going.");
  advice("good", data.good, spare || "Nothing has reached its target yet this week.");
  $("content").hidden = false; metrics();
  const have = all().filter(m => data.days.some(d => d[m[0]] != null)), hr = el("tr"); hr.append(el("th", "Date"), ...have.map(m => el("th", m[1]))); $("dhead").append(hr);
  for (const d of [...data.days].reverse()) { const tr = el("tr"); tr.append(el("td", day(d.date)), ...have.map(m => el("td", d[m[0]] == null ? "–" : m[2](d[m[0]])))); $("dbody").append(tr); }
  $("workouts").hidden = !data.workouts.length;
  for (const w of data.workouts.slice(0, 6)) {
    const li = el("li"), bits = [day(w.date), w.distance_km && n1(w.distance_km) + " km", w.avg_hr && w.avg_hr + " bpm"].filter(Boolean);
    li.append(el("b", w.name), el("span", w.minutes ? n0(w.minutes) + " min" : "–", "fig"), el("small", bits.join(", "))); $("wlist").append(li); }
}

matchMedia("(max-width:940px)").addEventListener("change", () => data && detail());
document.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => { span = +b.dataset.n; document.querySelectorAll(".seg button").forEach(o => o.setAttribute("aria-pressed", o === b)); detail(); }));
fetch(URL_, { cache: "no-cache" }).then(r => { if (r.status === 404) return null; if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => { if (!d) { $("status").textContent = "The first update hasn't run yet. Check back soon."; return; } data = d; render(); })
  .catch(e => { console.error(e); $("status").textContent = "The data didn't load. Refresh to try again."; });
