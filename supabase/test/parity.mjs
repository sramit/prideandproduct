import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { collect, NoData } from "../functions/health/collect.js";
import { buildAdvice } from "../functions/health/advice.js";

const fx = JSON.parse(readFileSync(process.argv[2], "utf8"));
const json = x => JSON.parse(JSON.stringify(x)); // also turns -0 into 0
const sorted = x => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object"
  ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sorted(x[k])])) : x;
const fetcher = async (url, init) => {
  const u = new URL(url), body = init.body ? JSON.parse(init.body) : null;
  const page = u.searchParams.has("pageToken") || Boolean(body?.pageToken);
  const { pageToken, ...rest } = body ?? {};
  const key = `${u.pathname}|${page ? "True" : "False"}|${JSON.stringify(sorted(rest))}`;
  assert.ok(key in fx.responses, "unexpected request " + key);
  const res = fx.responses[key];
  return res === null ? new Response("{}", { status: 403 }) : Response.json(res);
};

const got = await collect("t", new Date(fx.now), fetcher);
for (const k of ["today", "clock", "hours", "days", "workouts", "summary", "good", "improve", "missing"])
  assert.deepStrictEqual(json(got[k]), json(fx.python[k]), "differs: " + k);
for (const [i, c] of fx.cases.entries())
  assert.deepStrictEqual(buildAdvice(c.rows, c.beds, fx.today), c.out, "advice case " + i);
await assert.rejects(collect("t", new Date(fx.now), async () => new Response("{}", { status: 403 })), NoData);
await assert.rejects(collect("t", new Date(fx.now), async () => new Response("{}", { status: 401 })), /HTTP 401/);
console.log(`parity ok: full sync and ${fx.cases.length} advice cases`);
