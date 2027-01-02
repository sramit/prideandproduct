// Run: node supabase/test/coach.test.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const coach = createRequire(import.meta.url)("../../health/coach.js");
const at = n => new Date(Date.UTC(2027, 0, 2) - n * 864e5).toISOString().slice(0, 10);
const make = (n, f) => ({ today: at(0), clock: 10, hours: {}, days: Array.from({ length: n }, (_, i) => ({ date: at(n - 1 - i), ...f(n - 1 - i) })) });
const base = { sleep_h: 7.5, steps: 8000, zone_min: 25, resting_hr: 60, hrv: 45, spo2: 97 };
const titles = l => l.map(x => x.title);

assert.deepEqual(coach(make(1, () => ({}))), { today: [], long: [] });
let p = coach(make(90, () => base));
assert.ok(titles(p.today).includes("Weekly effort is done"));
assert.ok(p.long.every(x => x.good), titles(p.long).join());
p = coach(make(90, ago => ({ ...base, resting_hr: ago ? 60 : 70 })));
assert.equal(p.today[0].title, "Rest today");
p = coach(make(90, () => ({ ...base, sleep_h: 5.5, steps: 3000, zone_min: 5 })));
assert.equal(p.today[0].title, "Keep it easy today");
assert.ok(titles(p.today).includes("Go to bed 30 minutes earlier"));
assert.ok(titles(p.long).includes("Make 7 hours the normal night"));
assert.ok(titles(p.long).includes("Make walking a daily habit"));
assert.ok(titles(p.long).includes("Build up to 150 zone minutes a week"));
p = coach(make(90, ago => ({ ...base, resting_hr: ago <= 28 ? 66 : 60 })));
assert.equal(p.long[0].title, "Resting heart rate is creeping up");
for (const x of [...p.today, ...p.long]) assert.ok(x.title && x.why && x.action && !/NaN|undefined|null/.test(x.title + x.why + x.action));
// Recovery: short sleep can't read as ready, and a 1 bpm wobble stays small.
const { recovery } = coach;
const steady = (ago, today) => ({ ...base, resting_hr: 60 + ago % 2, hrv: 45 + ago % 3, ...(ago ? {} : today) });
const score = today => recovery(make(60, ago => steady(ago, today)), at(0));
assert.ok(score({ resting_hr: 56, hrv: 58, sleep_h: 7.6 }) >= 90);
assert.equal(score({ resting_hr: 56, hrv: 58, sleep_h: 2.7 }), 33);
assert.ok(score({ resting_hr: 56, hrv: 58, sleep_h: 5 }) <= 66);
assert.ok(Math.abs(score({ resting_hr: 61, hrv: 46, sleep_h: 7 }) - 50) <= 12);
assert.ok(score({ resting_hr: 68, hrv: 30, sleep_h: 7.5 }) < 45);
console.log("coach ok");
