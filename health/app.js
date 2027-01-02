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
  const head = el("div", null, "dhead"), [p, drawPlot] = plot(key, name, fmt, kind, o); head.append(el("h3", name), el("p", fmt(c.now), "big-n"), sub);
  if (NOTES[key]) head.append(el("p", NOTES[key], "about-m"));
  box.replaceChildren(head, p);
  const row = document.querySelector(`.row-m[data-k="${key}"]`);
  if (matchMedia("(max-width:940px)").matches) row.after(box); else $("side").append(box);
  document.querySelectorAll(".row-m").forEach(r => r.setAttribute("aria-expanded", r === row));
  drawPlot();
}

// Every chart is drawn at its real pixel width, so text stays readable, and redrawn when that changes.
// draw(svg, width, height) returns the points a pointer or the arrow keys can land on.
function chart(box, h, label, draw, stride = 1) {
  let last = 0;
  const go = () => {
    const W = box.clientWidth; if (!W) return; last = W;
    const s = svg("svg", { width: W, height: h, viewBox: `0 0 ${W} ${h}`, role: "img", tabindex: 0, "aria-label": label + " Use the arrow keys to read values." });
    const pts = draw(s, W, h) || [], tip = el("div", null, "tip"), mark = svg("g", { "pointer-events": "none" }); tip.hidden = true; s.append(mark);
    let at = pts.length - 1;
    const show = k => { at = k; const p = pts[k]; mark.replaceChildren(p.w ? svg("rect", { x: p.x - p.w / 2 - 1, y: p.y - p.h / 2 - 1, width: p.w + 2, height: p.h + 2, rx: 4, fill: "none", stroke: "#fff", "stroke-width": 2 }) : svg("circle", { cx: p.x, cy: p.y, r: 4.5, fill: "#fff" }));
      tip.textContent = p.text; tip.hidden = false; const right = p.x > W / 2; tip.style.left = right ? "" : p.x + "px"; tip.style.right = right ? W - p.x + "px" : ""; tip.style.top = Math.max(-26, p.y - (p.h || 0) / 2 - 38) + "px"; };
    const hide = () => { tip.hidden = true; mark.replaceChildren(); };
    const aim = e => { if (!pts.length) return; const r = s.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * h / r.height; let b = 0, bd = Infinity; pts.forEach((p, k) => { const d = (p.x - x) ** 2 + (p.w ? (p.y - y) ** 2 : 0); if (d < bd) { bd = d; b = k; } }); show(b); };
    s.addEventListener("pointermove", aim); s.addEventListener("pointerdown", aim); s.addEventListener("pointerleave", hide); s.addEventListener("blur", hide);
    s.addEventListener("focus", () => { if (pts.length && s.matches(":focus-visible")) show(at); });
    s.addEventListener("keydown", e => { const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -stride, ArrowDown: stride }[e.key]; if (d && pts[at + d]) show(at + d); if (d) e.preventDefault(); });
    box.replaceChildren(s, tip);
  };
  go();
  box._watch?.disconnect(); box._watch = new ResizeObserver(() => { if (box.clientWidth && box.clientWidth !== last) go(); }); box._watch.observe(box);
  return go;
}
const hline = (s, x1, x2, y, color, dash) => s.append(svg("line", { x1, x2, y1: y, y2: y, stroke: color, ...(dash ? { "stroke-dasharray": dash } : {}) }));
const linePath = pts => pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("");
function bar(x, top, w, bottom, color, extra = {}) { const h = bottom - top, r = Math.min(4, h, w / 2); return svg("path", { d: `M${x - w / 2},${bottom}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z`, fill: color, ...extra }); }

function plot(key, name, fmt, kind, o) {
  const box = el("div", null, "plot"), byDay = new Map(data.days.map(d => [d.date, d[key]])), pts = [];
  for (let i = 0; i < span; i++) { const d = shift(data.today, i - span + 1), v = byDay.get(d); if (v != null) pts.push({ i, d, v }); }
  if (!pts.length) { box.append(el("p", `No readings in the last ${span} days.`, "sub")); return [box, () => {}]; }
  const vs = pts.map(p => p.v);
  return [box, () => chart(box, 190, `${name}, last ${span} days. Lowest ${fmt(Math.min(...vs))}, highest ${fmt(Math.max(...vs))}.`, (s, W, H) => {
    const T = 12, B = H - 22, slot = W / span, x = i => slot * (i + .5);
    let hi = Math.max(...vs, o.target ?? -Infinity), lo = kind === "bar" ? 0 : Math.min(...vs);
    if (kind === "line") { if (o.zero) { hi = Math.max(hi, 0); lo = Math.min(lo, 0); } const pad = Math.max((hi - lo) * .15, o.step); hi += pad; lo -= pad; }
    if (hi === lo) hi = lo + 1;
    const y = v => B - (v - lo) / (hi - lo) * (B - T);
    hline(s, 0, W, B, "var(--line)");
    if (kind === "bar") { for (const p of pts) if (p.v > lo) s.append(bar(x(p.i), y(p.v), Math.max(1.5, Math.min(slot - 2, 24)), B, "var(--data)", { opacity: p.d === data.today ? .5 : 1 })); }
    else { // a missing day breaks the line instead of being drawn over
      s.append(svg("path", { d: pts.map((p, k) => (k && (o.sparse || pts[k - 1].i === p.i - 1) ? "L" : "M") + x(p.i) + "," + y(p.v)).join(""), fill: "none", stroke: "var(--data)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      pts.forEach((p, k) => { if (o.sparse || (pts[k - 1]?.i !== p.i - 1 && pts[k + 1]?.i !== p.i + 1)) s.append(svg("circle", { cx: x(p.i), cy: y(p.v), r: 3, fill: "var(--data)" })); }); }
    const level = o.zero ? 0 : o.target; if (level != null) hline(s, 0, W, y(level), "var(--soft)", "5 4");
    s.append(svg("text", { x: 0, y: H - 5 }, day(shift(data.today, 1 - span))), svg("text", { x: W, y: H - 5, "text-anchor": "end" }, "Today"));
    return pts.map(p => ({ x: x(p.i), y: y(p.v), text: `${day(p.d)}: ${fmt(p.v)}` }));
  })];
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
    const li = el("li"), body = el("div"), good = a.good ?? !a.action, mark = el("span", good ? "✓" : "↑", good ? "mark ok" : "mark"); mark.setAttribute("aria-hidden", "true");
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
  const r = recovery(data.today), z = r == null ? "body" : zone(r), short = now.sleep_h != null && now.sleep_h < 6, box = el("div");
  $("hero").style.setProperty("--zone", `var(--${z})`);
  const [title, text] = r == null ? ["Waiting for last night", "Recovery needs a night's heart data."] :
    short && r >= 34 ? ["Go easy today", "Heart signs are fine, but sleep was short."] :
    { high: ["Ready for a hard day", "Heart signs beat the usual."], mid: ["Steady today", "Heart signs are close to normal."], low: ["Take it easy", "Heart signs are below the usual."] }[z];
  box.append(el("h2", title), el("p", text, "sub")); $("hero").append(ring((r || 0) / 100, z, r ?? "–", "Recovery", 10), box);
}

function donut(box, parts, big, small) {
  const total = parts.reduce((t, p) => t + p.v, 0), R = 50, C = 2 * Math.PI * R, wrap = el("div", null, "donut"), pic = el("div", null, "ring"), s = svg("svg", { viewBox: "0 0 120 120", "aria-hidden": "true" });
  s.append(svg("circle", { cx: 60, cy: 60, r: R, fill: "none", stroke: "var(--track)", "stroke-width": 16 }));
  let at = 0; const live = parts.filter(p => p.v > 0), gap = live.length > 1 ? 2.5 : 0;
  for (const p of live) { const len = p.v / total * C; s.append(svg("circle", { cx: 60, cy: 60, r: R, fill: "none", stroke: p.color, "stroke-width": 16, "stroke-dasharray": `${Math.max(.5, len - gap)} ${C}`, "stroke-dashoffset": -at, transform: "rotate(-90 60 60)" })); at += len; }
  const val = el("div", big, "val"); val.append(el("small", small)); pic.append(s, val);
  const key = el("dl", null, "dkey");
  for (const p of parts) { const row = el("div"), dt = el("dt"), dot = el("i"); dot.style.background = p.color; dt.append(dot, p.name); row.append(dt, el("dd", p.text), el("dd", total ? n0(p.v / total * 100) + "%" : "–", "pc")); key.append(row); }
  wrap.append(pic, key); box.append(wrap);
}

function donuts(now) {
  if (now.sleep_h == null) $("sleepdonut").append(el("p", "No sleep recorded last night.", "sub"));
  else {
    donut($("sleepdonut"), [["deep_min", "Deep", "#6f7ff0"], ["rem_min", "REM", "#a5b4ff"], ["light_min", "Light", "#dfe4ff"]].map(([k, name, color]) => ({ name, color, v: now[k] || 0, text: mins(now[k] || 0) })), hm(now.sleep_h), "asleep");
    $("sleepdonut").append(el("p", now.sleep_h >= 7 ? `${hm(now.sleep_h - 7)} past the 7 hours advised` : `${hm(7 - now.sleep_h)} short of the 7 hours advised`, "sub")); }
  const week = data.days.filter(d => d.date > shift(data.today, -7)), sum = k => week.reduce((t, d) => t + (d[k] || 0), 0), total = sum("zone_min");
  donut($("effortdonut"), [["zone_light", "Moderate", "#bfe2ff"], ["zone_cardio", "Hard", "#38a8ff"], ["zone_peak", "Peak", "#0f6fc4"]].map(([k, name, color]) => ({ name, color, v: sum(k), text: sum(k) + "m" })), n0(total), "zone min");
  $("effortdonut").append(el("p", total >= 150 ? `${total - 150} past the 150 target` : `${150 - total} to go to the 150 target`, "sub"));
}

function vitals(now) {
  for (const k of ["hrv", "resting_hr", "spo2", "breathing", "temp_delta"]) if (now[k] != null) {
    const [, name, fmt, kind, o] = all().find(m => m[0] === k), past = values(k, 30, 1), d = past.length > 6 && !o.zero ? now[k] - mean(past) : 0, up = Math.abs(d) >= o.step;
    const row = el("div"), dd = el("dd", fmt(now[k])), arrow = el("dd", up ? (d > 0 ? "▲" : "▼") : "", !o.good ? "flat" : d * o.good > 0 ? "better" : "worse"), pic = el("dd"); row.style.setProperty("--data", "var(--heart)");
    if (up) arrow.setAttribute("aria-label", d > 0 ? "above the usual" : "below the usual");
    pic.append(spark(k, kind)); row.append(el("dt", { temp_delta: "Skin temp", resting_hr: "Resting HR", hrv: "HR variability" }[k] || name), pic, dd, arrow); $("vlist").append(row);
  }
  if (!$("vlist").children.length) $("vlist").append(el("p", "No readings from last night.", "sub"));
}

// ---- Steps race: the day as a run chase ----
const DAWN = 5, clockName = h => { h = Math.round(h) % 24; return h === 0 ? "12 am" : h < 12 ? h + " am" : h === 12 ? "12 pm" : h - 12 + " pm"; };
// Steps counted by clock time t; the hour in progress counts its share of the elapsed part.
function upTo(hours, t, live) { let sum = 0; for (let h = 0; h < 24 && h < t; h++) { const v = hours[h] || 0, end = live && Math.floor(data.clock) === h ? data.clock : h + 1; sum += v * Math.min(1, (t - h) / Math.max(.01, end - h)); } return sum; }
let playing = null;

function race(t = data.clock) {
  const today = data.hours[data.today], past = Object.entries(data.hours).filter(([d, h]) => d < data.today && h.some(v => v)), y = data.hours[shift(data.today, -1)];
  const usual = Array.from({ length: 24 }, (_, h) => past.length ? mean(past.map(([, v]) => v[h] || 0)) : 0), goal = usual.reduce((a, b) => a + b, 0);
  const now = upTo(today, t, true), par = upTo(usual, t), first = Math.max(DAWN, today.findIndex(v => v > 0)), rate = t > first ? now / Math.max(.5, t - first) : 0, left = 22 - t, need = Math.max(0, goal - now);
  const lead = Math.round(now - par), stats = [["Steps", n0(now), ""], [lead >= 0 ? "Ahead of usual" : "Behind usual", n0(Math.abs(lead)), lead >= 0 ? "better" : "worse"], ["Current rate", n0(rate) + "/h", ""],
    ["Needed rate", need < 1 ? "Done" : left > .25 ? n0(need / left) + "/h" : "–", need < 1 ? "better" : ""], ["Target", n0(goal), ""]];
  $("score").replaceChildren(...stats.map(([k, v, c]) => { const d = el("div"); d.append(el("dt", k), el("dd", v, c)); return d; }));
  chart($("worm"), $("worm").clientWidth > 640 && innerWidth > 1180 ? 410 : 290, `Steps climbing through today: ${n0(now)} by ${clockName(t)}, against ${n0(par)} on a usual day.`, (s, W, H) => {
    const L = 34, R = W - 8, T = 14, B = H - 94, b0 = H - 20, bt = H - 72, top = Math.max(goal, y ? upTo(y, 24) : 0, upTo(today, 24, true)) * 1.06 || 1, x = h => L + (h - DAWN) / (24 - DAWN) * (R - L), yy = v => B - v / top * (B - T), slot = (R - L) / (24 - DAWN);
    const step = [500, 1000, 2000, 2500, 5000, 10000, 20000].find(k => top / k <= 4.5) || 50000;
    for (let v = 0; v < top; v += step) { hline(s, L, R, yy(v), "var(--line)"); s.append(svg("text", { x: L - 6, y: yy(v) + 4, "text-anchor": "end" }, v >= 1000 ? v / 1000 + "k" : v)); }
    const path = (hours, end, live) => { const p = []; for (let h = DAWN; h < end; h++) p.push([x(h), yy(upTo(hours, h, live))]); p.push([x(end), yy(upTo(hours, end, live))]); return p; };
    if (y) s.append(svg("path", { d: linePath(path(y, 24)), fill: "none", stroke: "#4f6472", "stroke-width": 1.5 }));
    s.append(svg("path", { d: linePath(path(usual, 24)), fill: "none", stroke: "#8a9ba6", "stroke-width": 2, "stroke-dasharray": "6 5" }));
    hline(s, L, R, yy(goal), "var(--mid)", "2 4"); s.append(svg("text", { x: L + 6, y: yy(goal) - 6 }, `Target ${n0(goal)}`));
    const end = Math.max(DAWN, t), mine = path(today, end, true), g = svg("linearGradient", { id: "wash", x1: 0, y1: 0, x2: 0, y2: 1 }); g.append(svg("stop", { offset: 0, "stop-color": "#38a8ff", "stop-opacity": .38 }), svg("stop", { offset: 1, "stop-color": "#38a8ff", "stop-opacity": 0 }));
    s.append(g, svg("path", { d: linePath(mine) + `L${x(end)},${B}L${x(DAWN)},${B}Z`, fill: "url(#wash)" }), svg("path", { d: linePath(mine), fill: "none", stroke: "var(--effort)", "stroke-width": 3, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    const [ex, ey] = mine[mine.length - 1]; s.append(svg("circle", { cx: ex, cy: ey, r: 6, fill: "var(--effort)", stroke: "var(--tile)", "stroke-width": 2 }));
    // Steps per hour underneath, like runs per over
    const big = Math.max(...today.map(v => v || 0), ...usual, 1); hline(s, L, R, b0, "var(--line)"); s.append(svg("text", { x: L - 6, y: bt + 6, "text-anchor": "end" }, "/h"));
    for (let h = DAWN; h < 24; h++) {
      const v = h < t ? upTo(today, Math.min(t, h + 1), true) - upTo(today, h, true) : 0, cx = x(h + .5), w = Math.max(3, slot - 3);
      if (v > 0) s.append(bar(cx, b0 - v / big * (b0 - bt), w, b0, v >= usual[h] * Math.min(1, t - h) ? "var(--effort)" : "#2b6594"));
      const u = b0 - usual[h] / big * (b0 - bt); s.append(svg("line", { x1: cx - w / 2, x2: cx + w / 2, y1: u, y2: u, stroke: "#8a9ba6", "stroke-width": 1.5 }));
    }
    for (let h = 6; h <= 22; h += W < 480 ? 4 : 2) s.append(svg("text", { x: x(h), y: H - 5, "text-anchor": "middle" }, clockName(h)));
    const pts = []; for (let h = DAWN + 1; h <= Math.floor(t); h++) pts.push({ x: x(h), y: yy(upTo(today, h, true)), text: `By ${clockName(h)}: ${n0(upTo(today, h, true))} steps, usual ${n0(upTo(usual, h))}. Last hour: ${n0(today[h - 1] || 0)}` });
    return pts;
  });
  const o = $("overs"); o.replaceChildren(el("span", "Last 6 hours"));
  for (let h = Math.max(0, Math.ceil(t) - 6); h < Math.ceil(t); h++) { const v = upTo(today, Math.min(t, h + 1), true) - upTo(today, h, true), ok = v >= usual[h] * Math.min(1, t - h), c = el("b", n0(v), ok ? "hit" : ""); c.append(el("small", clockName(h))); c.title = ok ? "At or above the usual for this hour" : "Below the usual for this hour"; o.append(c); }
}

function replay() {
  if (playing) { cancelAnimationFrame(playing); playing = null; $("replay").textContent = "Replay today"; return race(); }
  const start = performance.now(), ms = 6000, end = Math.max(DAWN + .1, data.clock); $("replay").textContent = "Stop";
  const tick = n => { const f = Math.min(1, (n - start) / ms); race(DAWN + (end - DAWN) * f); if (f < 1) playing = requestAnimationFrame(tick); else { playing = null; $("replay").textContent = "Replay today"; race(); } };
  playing = requestAnimationFrame(tick);
}

// ---- Heat maps ----
const heat = (f, color) => `color-mix(in srgb, var(--${color}) ${Math.round(10 + 90 * f)}%, #1f2c34)`;
function hourMap() {
  const days = Object.keys(data.hours).sort(), top = Math.max(...days.flatMap(d => data.hours[d].map(v => v || 0)), 1);
  $("hourmax").textContent = n0(top) + " steps";
  chart($("hourmap"), 14 * 15 + 20, "Heat map of steps in each hour of the last 14 days.", (s, W, H) => {
    const L = 48, cw = (W - L) / 24, ch = 15, pts = [];
    days.forEach((d, r) => { s.append(svg("text", { x: 0, y: r * ch + 11.5 }, d === data.today ? "Today" : day(d)));
      data.hours[d].forEach((v, h) => { const x = L + h * cw, y = r * ch; if (v == null) return;
        s.append(svg("rect", { x: x + 1, y: y + 1, width: cw - 2, height: ch - 2, rx: 3, fill: v ? heat((v / top) ** .7, "effort") : "#1f2c34" }));
        pts.push({ x: x + cw / 2, y: y + ch / 2, w: cw - 2, h: ch - 2, text: `${day(d)}, ${clockName(h)}: ${n0(v)} steps` }); }); });
    for (let h = 0; h < 24; h += W < 420 ? 6 : 3) s.append(svg("text", { x: L + h * cw, y: H - 4 }, clockName(h)));
    return pts;
  }, 24);
}

let calKey = "recovery";
function calMap() {
  const color = { sleep_h: "sleep", steps: "effort", zone_min: "effort" }[calKey], fmt = calKey === "recovery" ? v => v + " recovery" : calKey === "zone_min" ? v => v + " zone minutes" : calKey === "steps" ? v => n0(v) + " steps" : v => hm(v) + " asleep";
  const list = Array.from({ length: 90 }, (_, i) => shift(data.today, i - 89)).map(d => ({ d, v: calKey === "recovery" ? recovery(d) : data.days.find(x => x.date === d)?.[calKey] ?? null })), vs = list.map(p => p.v).filter(v => v != null), hi = Math.max(...vs), lo = calKey === "sleep_h" ? Math.min(...vs) : 0;
  const dow = d => (new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7, off = dow(list[0].d), cols = Math.ceil((off + 90) / 7), sc = $("calscale"); sc.replaceChildren();
  if (calKey === "recovery") for (const [c, t] of [["low", "1 to 33, rest"], ["mid", "34 to 66, steady"], ["high", "67 to 99, ready"]]) { const e = el("span"), i = el("i", null, "dot"); i.style.background = `var(--${c})`; e.append(i, t); sc.append(e); }
  else { const i = el("i"); i.style.background = `linear-gradient(90deg, ${heat(0, color)}, var(--${color}))`; const f = calKey === "sleep_h" ? hm : n0; sc.append(el("span", f(lo)), i, el("span", f(hi))); }
  chart($("calmap"), 7 * 30 + 20, `Heat map of ${calKey === "recovery" ? "recovery" : all().find(m => m[0] === calKey)[1].toLowerCase()} for the last 90 days.`, (s, W, H) => {
    const L = 34, T = 18, cw = (W - L) / cols, ch = 30, pts = [], months = {};
    ["Mon", "", "Wed", "", "Fri", "", "Sun"].forEach((t, r) => t && s.append(svg("text", { x: 0, y: T + r * ch + 19 }, t)));
    list.forEach(({ d, v }, i) => { const c = Math.floor((i + off) / 7), r = (i + off) % 7, x = L + c * cw, y = T + r * ch;
      if (i === 0 || d.endsWith("-01")) months[i && r ? c + 1 : c] = day(d).split(" ")[1];
      s.append(svg("rect", { x: x + 1.5, y: y + 1.5, width: cw - 3, height: ch - 3, rx: 5, fill: v == null ? "#1a252c" : calKey === "recovery" ? `var(--${zone(v)})` : heat((v - lo) / (hi - lo || 1), color) }));
      if (cw > 27 && v != null && calKey === "recovery") s.append(svg("text", { x: x + cw / 2, y: y + ch / 2 + 4, "text-anchor": "middle", class: "in" }, v));
      pts.push({ x: x + cw / 2, y: y + ch / 2, w: cw - 3, h: ch - 3, text: `${day(d)}: ${v == null ? "no reading" : fmt(v)}` }); });
    if (months[1]) delete months[0];
    for (const c in months) if (c < cols) s.append(svg("text", { x: L + c * cw + 1, y: 11 }, months[c]));
    return pts;
  });
}

function weekWorm() {
  const run = from => { let t = 0; return Array.from({ length: 7 }, (_, i) => t += data.days.find(d => d.date === shift(data.today, from + i))?.zone_min || 0); }, a = run(-6), b = run(-13), names = a.map((_, i) => new Date(shift(data.today, i - 6) + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }));
  $("chase").textContent = `${a[6]} of 150. The 7 days before reached ${b[6]}.`;
  chart($("weekworm"), 222, `Zone minutes adding up over 7 days: ${a[6]}, against ${b[6]} the week before and a target of 150.`, (s, W, H) => {
    const L = 28, R = W - 30, T = 12, B = H - 22, top = Math.max(165, a[6], b[6]) * 1.05, x = i => L + (i + 1) / 7 * (R - L), y = v => B - v / top * (B - T);
    for (const v of [0, 50, 100]) { hline(s, L, R, y(v), "var(--line)"); s.append(svg("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, v)); }
    hline(s, L, R, y(150), "var(--mid)", "2 4"); s.append(svg("text", { x: L + 4, y: y(150) - 5 }, "Target 150"));
    const path = v => linePath([[L, y(0)], ...v.map((k, i) => [x(i), y(k)])]);
    s.append(svg("path", { d: path(b), fill: "none", stroke: "#8a9ba6", "stroke-width": 2, "stroke-dasharray": "6 5" }), svg("path", { d: path(a), fill: "none", stroke: "var(--effort)", "stroke-width": 3, "stroke-linejoin": "round" }), svg("circle", { cx: x(6), cy: y(a[6]), r: 5, fill: "var(--effort)" }));
    if (Math.abs(y(a[6]) - y(b[6])) > 14) s.append(svg("text", { x: x(6) + 8, y: y(a[6]) + 4, class: "ink" }, a[6]), svg("text", { x: x(6) + 6, y: y(b[6]) + 4 }, b[6]));
    names.forEach((n, i) => s.append(svg("text", { x: x(i), y: H - 5, "text-anchor": "middle" }, n)));
    return a.map((v, i) => ({ x: x(i), y: y(v), text: `${names[i]}: ${v}, week before ${b[i]}` }));
  });
}

function trend() {
  const list = Array.from({ length: 14 }, (_, i) => shift(data.today, i - 13)).map(d => ({ d, v: recovery(d) })), vs = list.filter(p => p.v != null);
  if (!vs.length) { $("recsub").textContent = "Needs a week of heart readings first."; return; }
  const c = z => vs.filter(p => zone(p.v) === z).length; $("recsub").textContent = `${c("high")} ready, ${c("mid")} steady, ${c("low")} rest`;
  chart($("rec"), 222, "Recovery for the last 14 nights.", (s, W, H) => {
    const T = 20, B = H - 22, slot = W / 14, y = v => B - v / 100 * (B - T); hline(s, 0, W, B, "var(--line)");
    list.forEach((p, i) => { const x = slot * (i + .5); if (p.v == null) return; s.append(bar(x, y(p.v), Math.min(slot - 4, 26), B, `var(--${zone(p.v)})`)); s.append(svg("text", { x, y: y(p.v) - 5, "text-anchor": "middle", class: "ink" }, p.v)); });
    s.append(svg("text", { x: 0, y: H - 5 }, day(list[0].d)), svg("text", { x: W, y: H - 5, "text-anchor": "end" }, "Today"));
    return vs.map(p => ({ x: slot * (list.indexOf(p) + .5), y: y(p.v), text: `${day(p.d)}: ${p.v}` }));
  });
}

function render() {
  if (playing) { cancelAnimationFrame(playing); playing = null; $("replay").textContent = "Replay today"; }
  for (const id of ["hero", "sleepdonut", "effortdonut", "vlist", "today", "long", "improve", "good", "dhead", "dbody", "wlist", "side"]) $(id).replaceChildren();
  $("race").hidden = false; $("hourmap").closest(".tile").hidden = false;
  const hours = (Date.now() - Date.parse(data.updated)) / 36e5, st = $("status");
  const when = new Date(data.updated).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  st.replaceChildren();
  if (data.sample) st.append(el("span", "Sample data", "badge")); else if (LOCAL) st.append(el("span", "Private preview", "badge"));
  st.append(el("span", hours > 4 ? `${data.sample ? "The hourly update is late. Last one:" : "Last synced"} ${when}` : `Updated ${when}`)); st.classList.toggle("old", hours > 4);
  if (!data.sample) $("source").textContent = LOCAL ? "This is a private preview of your own Google Health data. It is only on this computer."
    : data.own ? "This is your own Google Health data. Only you can see it unless you turn sharing on." : "This person has chosen to share their Google Health data with invited family and friends.";
  $("date").textContent = new Date(data.today + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const now = data.days.find(d => d.date === data.today) || {};
  const spare = data.days.length < 8 ? "Needs at least 4 full days of data first." : "";
  advice("improve", data.improve, spare || "Nothing stands out this week. Keep going.");
  advice("good", data.good, spare || "Nothing has reached its target yet this week.");
  const plan = coach(data);
  $("todayhead").textContent = hours > 24 ? `Plan for ${day(data.today)}, your last sync` : "Do today";
  advice("today", plan.today, "Needs a few days of data first.");
  advice("long", plan.long, "Needs at least two weeks of data first.");
  $("content").hidden = false;
  hero(now); donuts(now); vitals(now);
  if (data.hours?.[data.today]) { race(); hourMap(); } else { $("race").hidden = true; $("hourmap").closest(".tile").hidden = true; }
  calMap(); weekWorm(); trend(); metrics();
  const have = all().filter(m => data.days.some(d => d[m[0]] != null)), hr = el("tr"); hr.append(el("th", "Date"), ...have.map(m => el("th", m[1]))); $("dhead").append(hr);
  for (const d of [...data.days].reverse()) { const tr = el("tr"); tr.append(el("td", day(d.date)), ...have.map(m => el("td", d[m[0]] == null ? "–" : m[2](d[m[0]])))); $("dbody").append(tr); }
  $("workouts").hidden = !data.workouts.length;
  for (const w of data.workouts.slice(0, 5)) {
    const li = el("li"), bits = [day(w.date), w.distance_km && n1(w.distance_km) + " km", w.avg_hr && w.avg_hr + " bpm"].filter(Boolean);
    li.append(el("b", w.name), el("span", w.minutes ? n0(w.minutes) + " min" : "–", "fig"), el("small", bits.join(", "))); $("wlist").append(li); }
}

matchMedia("(max-width:940px)").addEventListener("change", () => data && detail());
const press = (box, b) => box.querySelectorAll("button").forEach(o => o.setAttribute("aria-pressed", o === b));
$("spanpick").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { span = +b.dataset.n; press($("spanpick"), b); detail(); } });
$("calpick").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { calKey = b.dataset.k; press($("calpick"), b); calMap(); } });
$("replay").addEventListener("click", replay);
fetch(URL_, { cache: "no-cache" }).then(r => { if (r.status === 404) return null; if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => { if (window.signedIn) return; if (!d) { $("status").textContent = "The first update hasn't run yet. Check back soon."; return; } data = d; render(); })
  .catch(e => { console.error(e); if (!window.signedIn) $("status").textContent = "The data didn't load. Refresh to try again."; });
