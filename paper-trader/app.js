'use strict';
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const DATA = LOCAL ? 'data/' : 'https://raw.githubusercontent.com/sramit/paper-trader/main/data/';
const API = 'https://data-api.binance.vision/api/v3/';
const HOUR = 36e5, START = 10000, $ = id => document.getElementById(id);
let state, trades = [], curve = [], scan, live = {}, range = 0, result = 'all', shown = 20;

// Coin names come from an outside feed, so everything is added as text, never as HTML.
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k != null));
  return n;
}
const money = (v, d = 2) => (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const signed = v => (v > 0 ? '+' : '') + money(v);
const pct = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';
const price = v => '$' + (v >= 1 ? v.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: v < 100 ? 3 : 2}) : v.toLocaleString('en-US', {maximumSignificantDigits: 4, maximumFractionDigits: 12}));
const when = t => new Date(t).toLocaleString([], {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'});
const tone = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
const span = ms => ms < HOUR ? Math.max(1, Math.round(ms / 6e4)) + ' min' : ms < 48 * HOUR ? Math.round(ms / HOUR) + ' h' : Math.round(ms / 864e5) + ' days';
const why = {stop: 'Stop hit', time: '14 days up', delisted: 'Coin delisted'};

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

function facts(node, rows) {
  node.replaceChildren(...rows.map(([k, v, c]) => el('div', {}, el('dt', {textContent: k}), el('dd', {textContent: v, className: c || ''}))));
}

/* One line chart for both uses. series: [{name, color, pts: [[t, v]]}], levels: [{name, v}], marks: [{name, t, v}] */
function lineChart(box, series, {fmt, levels = [], marks = []}) {
  const NS = 'http://www.w3.org/2000/svg', W = Math.max(320, box.clientWidth), H = W < 600 ? 260 : 340;
  const m = {l: 8, r: 84, t: 14, b: 30};
  const s = (tag, a, text) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); if (text != null) n.textContent = text; return n; };
  const xs = series[0].pts.map(p => p[0]);
  const all = series.flatMap(q => q.pts.map(p => p[1])).concat(levels.map(l => l.v), marks.map(k => k.v));
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo || hi * .01) * .08; lo -= pad; hi += pad;
  const t0 = xs[0], t1 = xs[xs.length - 1];
  const X = t => m.l + (W - m.l - m.r) * (t1 > t0 ? (t - t0) / (t1 - t0) : 1), Y = v => m.t + (H - m.t - m.b) * (1 - (v - lo) / (hi - lo));
  const svg = s('svg', {viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': series.map(q => `${q.name}: ${fmt(q.pts[q.pts.length - 1][1])} at the end`).join('. ')});
  const raw = (hi - lo) / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= raw);
  const ends = [];
  const place = (y, txt, cls) => { while (ends.some(e => Math.abs(e - y) < 16)) y += 4; ends.push(y); svg.append(s('text', {x: W - m.r + 8, y: y + 4, class: cls}, txt)); };
  for (let v = Math.ceil(lo / step) * step; v < hi; v += step) svg.append(s('line', {x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), stroke: 'var(--line)', 'stroke-width': 1}));
  const day = t1 - t0 < 30 * HOUR;
  for (let i = 0; i < 4 && t1 > t0; i++) {
    const t = t0 + (t1 - t0) * i / 3;
    svg.append(s('text', {x: X(t), y: H - 8, 'text-anchor': i === 0 ? 'start' : i === 3 ? 'end' : 'middle'},
      new Date(t).toLocaleString([], day ? {hour: 'numeric', minute: '2-digit'} : {day: 'numeric', month: 'short'})));
  }
  for (const l of levels) {
    svg.append(s('line', {x1: m.l, x2: W - m.r, y1: Y(l.v), y2: Y(l.v), stroke: 'var(--soft)', 'stroke-width': 1.5}));
    svg.append(s('text', {x: m.l + 4, y: Y(l.v) - 6}, l.name));
  }
  for (const q of series) {
    svg.append(s('path', {d: q.pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(''), fill: 'none', stroke: q.color, 'stroke-width': 2, 'stroke-linejoin': 'round'}));
    const e = q.pts[q.pts.length - 1];
    svg.append(s('circle', {cx: X(e[0]), cy: Y(e[1]), r: 4.5, fill: q.color, stroke: 'var(--page)', 'stroke-width': 2}));
  }
  series.map(q => q.pts[q.pts.length - 1][1]).sort((a, b) => b - a).forEach(v => place(Y(v), fmt(v), 'end'));
  for (let v = Math.ceil(lo / step) * step; v < hi; v += step) if (!ends.some(e => Math.abs(e - Y(v)) < 16)) place(Y(v), fmt(v), '');
  for (const k of marks) {
    const right = X(k.t) > W - m.r - 70;
    svg.append(s('circle', {cx: X(k.t), cy: Y(k.v), r: 6, fill: 'var(--ink)', stroke: 'var(--page)', 'stroke-width': 2}));
    svg.append(s('text', {x: X(k.t) + (right ? -11 : 11), y: Y(k.v) + 17, 'text-anchor': right ? 'end' : 'start', class: 'end'}, k.name));
  }
  const hair = s('line', {y1: m.t, y2: H - m.b, stroke: 'var(--soft)', 'stroke-width': 1, visibility: 'hidden'});
  svg.append(hair);
  const tip = el('div', {className: 'tip', hidden: true});
  let at = xs.length - 1;
  const show = i => {
    at = Math.max(0, Math.min(xs.length - 1, i));
    const x = X(xs[at]), scale = svg.clientWidth / W;
    hair.setAttribute('x1', x); hair.setAttribute('x2', x); hair.setAttribute('visibility', 'visible');
    tip.replaceChildren(el('span', {textContent: when(xs[at])}), ...series.map(q => { const i = el('i'); i.style.background = q.color; return el('div', {}, i, el('b', {textContent: fmt(q.pts[at][1])}), el('span', {textContent: q.name})); }));
    tip.hidden = false;
    const left = x * scale;
    tip.style.left = (left + tip.offsetWidth + 14 > box.clientWidth ? Math.max(0, left - tip.offsetWidth - 12) : left + 12) + 'px';
  };
  const hide = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect(), t = t0 + ((e.clientX - r.left) * W / r.width - m.l) / (W - m.l - m.r) * (t1 - t0);
    let i = xs.findIndex(x => x >= t); if (i < 0) i = xs.length - 1;
    if (i > 0 && t - xs[i - 1] < xs[i] - t) i--;
    show(i);
  });
  svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide); svg.addEventListener('focus', () => show(at));
  svg.addEventListener('keydown', e => { const d = {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (d) { e.preventDefault(); show(at + d); } });
  const legend = series.length > 1 ? el('div', {className: 'legend'}, ...series.map(q => { const i = el('i'); i.style.background = q.color; return el('span', {}, i, q.name); })) : null;
  box.replaceChildren(...[legend, svg, tip].filter(Boolean));
}

const now = p => live[p.coin] ?? p.last;
// What selling right now would leave, after the exit fee and slippage.
const gain = p => p.qty * now(p) * .999 * .999 - p.cost - p.fee_in;
const cell = (t, c) => el('td', {textContent: t, className: c || ''});
const coinBtn = (coin, go) => el('td', {}, el('button', {type: 'button', textContent: coin, onclick: go}));
function table(heads, rows) {
  return el('div', {className: 'scroll'}, el('table', {}, el('thead', {}, el('tr', {}, ...heads.map(([t, c]) => el('th', {textContent: t, scope: 'col', className: c || ''})))), el('tbody', {}, ...rows)));
}

function drawAccount() {
  const acct = state.account, eq = acct.cash + acct.positions.reduce((s, p) => s + p.qty * now(p), 0);
  const btc = state.btc_units * (live.BTC ?? curve[curve.length - 1][2] / state.btc_units), diff = eq - btc;
  $('equity').textContent = money(eq);
  $('change').textContent = `${signed(eq - START)} (${pct(eq / START * 100 - 100)}) since ${new Date(state.started).toLocaleDateString([], {day: 'numeric', month: 'short'})}`;
  $('versus').textContent = Math.abs(diff) < 1 ? 'Level with holding Bitcoin instead.' : `${money(Math.abs(diff))} ${diff > 0 ? 'ahead of' : 'behind'} holding Bitcoin instead.`;
  const wins = trades.filter(t => t.pnl > 0).length;
  facts($('stats'), [['Finished trades', trades.length], ['Won', trades.length ? Math.round(wins / trades.length * 100) + '%' : 'None yet'],
    ['Open now', acct.positions.length + ' of 10'], ['In cash', money(acct.cash, 0)],
    ['Fees paid', money(trades.reduce((s, t) => s + t.fees, 0) + acct.positions.reduce((s, p) => s + p.fee_in, 0))]]);
  return [eq, btc];
}

function drawCurve() {
  const [eq, btc] = drawAccount();
  let pts = [...curve, [Math.max(Date.now(), curve[curve.length - 1][0] + 1), eq, btc]];
  if (range) { const cut = Date.now() - range * 864e5, i = pts.findIndex(p => p[0] >= cut); pts = pts.slice(Math.min(i, pts.length - 2)); }
  lineChart($('curve'), [{name: 'Bot', color: 'var(--bot)', pts: pts.map(p => [p[0], p[1]])}, {name: 'Holding Bitcoin', color: 'var(--btc)', pts: pts.map(p => [p[0], p[2]])}], {fmt: v => money(v, 0)});
}

function drawOpen() {
  const ps = [...state.account.positions].sort((a, b) => gain(b) - gain(a));
  $('open').replaceChildren(ps.length ? table([['Coin'], ['Profit if sold now'], ['Bought at', 'hide-s'], ['Price now'], ['Stop', 'hide-s'], ['Held for', 'hide-s']], ps.map(p => el('tr', {},
    coinBtn(p.coin, () => openTrade(p.id)), cell(`${signed(gain(p))} (${pct(gain(p) / (p.cost + p.fee_in) * 100)})`, tone(gain(p))),
    cell(price(p.entry), 'hide-s'), cell(price(now(p))), cell(price(p.stop), 'hide-s'), cell(span(Date.now() - p.opened), 'hide-s'))))
    : el('p', {className: 'empty', textContent: scan.btc_up ? 'Nothing open. No coin has passed all the checks yet.' : 'Nothing open. Bitcoin is in a downtrend, and the bot only buys when Bitcoin is rising.'}));
}

function drawClosed() {
  const ts = trades.filter(t => result === 'all' || (t.pnl > 0) === (result === 'win')).sort((a, b) => b.closed - a.closed);
  $('csv').hidden = !trades.length;
  if (!ts.length) { $('closed').replaceChildren(el('p', {className: 'empty', textContent: trades.length ? 'None in this group.' : 'No finished trades yet. The first one will appear here when the bot sells.'})); return; }
  $('closed').replaceChildren(table([['Coin'], ['Result'], ['Bought at', 'hide-s'], ['Sold at', 'hide-s'], ['Why it sold'], ['Sold', 'hide-s']], ts.slice(0, shown).map(t => el('tr', {},
    coinBtn(t.coin, () => openTrade(t.id)), cell(`${signed(t.pnl)} (${pct(t.pct)})`, tone(t.pnl)), cell(price(t.entry), 'hide-s'), cell(price(t.exit), 'hide-s'), cell(why[t.reason] || t.reason), cell(when(t.closed), 'hide-s')))));
  if (ts.length > shown) $('closed').append(el('button', {type: 'button', className: 'plain more', textContent: `Show ${Math.min(20, ts.length - shown)} more`, onclick: () => { shown += 20; drawClosed(); }}));
}

const passed = c => c.breakout + c.trend + c.volume;
function drawScan() {
  const q = $('find').value.trim().toUpperCase(), by = $('sort').value;
  const order = {near: (a, b) => passed(b) - passed(a) || b.gap - a.gap, day: (a, b) => b.day - a.day, vol: (a, b) => b.vol - a.vol, coin: (a, b) => a.coin.localeCompare(b.coin)}[by];
  const cs = scan.coins.filter(c => c.coin.toUpperCase().includes(q)).sort(order);
  const full = scan.coins.filter(c => passed(c) === 3).length;
  $('scan-note').textContent = `${scan.coins.length} coins checked ${when(scan.updated)}. ${full || 'None'} passed all three coin checks. ` + (scan.btc_up ? 'Bitcoin is rising, so buying is on.' : 'Bitcoin is in a downtrend, so buying is off.');
  if (!cs.length) { $('coins').replaceChildren(el('p', {className: 'empty', textContent: 'That coin wasn’t among the 120 most traded in the last check.'})); return; }
  const mark = (ok, txt) => cell((ok ? '✓ ' : '') + txt, ok ? 'up' : 'off');
  $('coins').replaceChildren(table([['Coin'], ['Price', 'hide-s'], ['24 hours'], ['From 7-day high'], ['Volume', 'hide-s'], ['Trend', 'hide-s'], ['Checks passed']], cs.slice(0, q ? 120 : scanShown).map(c => el('tr', {},
    coinBtn(c.coin, () => openCoin(c)), cell(price(c.price), 'hide-s'), cell(pct(c.day), tone(c.day)), mark(c.breakout, pct(c.gap)), Object.assign(mark(c.volume, c.vol.toFixed(1) + '×'), {className: (c.volume ? 'up' : 'off') + ' hide-s'}),
    Object.assign(mark(c.trend, c.trend ? 'Up' : 'Down'), {className: (c.trend ? 'up' : 'off') + ' hide-s'}), cell(passed(c) + ' of 3')))));
  if (!q && cs.length > scanShown) $('coins').append(el('button', {type: 'button', className: 'plain more', textContent: `Show all ${cs.length}`, onclick: () => { scanShown = 120; drawScan(); }}));
}
let scanShown = 15;

async function coinChart(coin, from, to, opts) {
  const box = $('dchart'), me = box.dataset.job = String(Math.random());
  box.replaceChildren(el('p', {className: 'note', textContent: 'Loading prices…'}));
  try {
    const ks = await get(`${API}klines?symbol=${encodeURIComponent(coin)}USDT&interval=1h&limit=1000&startTime=${Math.floor(from)}&endTime=${Math.floor(to)}`);
    if (box.dataset.job !== me) return;
    if (!ks.length) throw new Error('empty');
    lineChart(box, [{name: coin, color: 'var(--bot)', pts: ks.map(k => [Math.min(k[6], to), +k[4]])}], {fmt: price, ...opts});
  } catch { if (box.dataset.job === me) box.replaceChildren(el('p', {className: 'empty', textContent: 'Binance didn’t send prices for this chart. The trade details below are unaffected.'})); }
}

function openTrade(id) {
  const t = trades.find(x => x.id === id), p = t || state.account.positions.find(x => x.id === id);
  if (!p) return;
  const pnl = t ? t.pnl : gain(p), share = t ? t.pct : pnl / (p.cost + p.fee_in) * 100, end = t ? t.closed : Date.now();
  $('dt').textContent = `${p.coin}: ${signed(pnl)} (${pct(share)})`;
  $('dsum').textContent = `Trade ${p.id}. Bought ${when(p.opened)}, ` + (t ? `sold ${when(t.closed)}.` : 'still open.');
  $('dwhy').textContent = `It bought because the hour closed at ${price(p.why.close)}, above the 7-day high of ${price(p.why.level)}, on ${p.why.vol.toFixed(1)} times the usual volume.` +
    (t ? ` It sold because ${t.reason === 'stop' ? 'the price fell to the stop' : t.reason === 'time' ? 'it had held the coin for 14 days' : 'Binance stopped trading the coin'}.` : ` It will sell if the price falls to ${price(p.stop)}.`);
  facts($('dfacts'), [['Bought at', price(p.entry)], [t ? 'Sold at' : 'Price now', price(t ? t.exit : now(p))], ['Amount', money(p.cost)], ['First stop', price(p.first_stop)], ['Last stop', price(p.stop)]]);
  history.replaceState(null, '', '#trade-' + id);
  if (!$('detail').open) $('detail').showModal();
  coinChart(p.coin, p.opened - 72 * HOUR, Math.min(Date.now(), end + 24 * HOUR), {levels: [{name: 'Stop', v: p.stop}], marks: [{name: 'Bought', t: p.opened, v: p.entry}, ...(t ? [{name: 'Sold', t: t.closed, v: t.exit}] : [])]});
}

function openCoin(c) {
  const held = state.account.positions.find(p => p.coin === c.coin);
  if (held) return openTrade(held.id);
  const no = [c.breakout ? '' : 'it hasn’t closed above its 7-day high', c.trend ? '' : 'its trend is down', c.volume ? '' : 'its volume is too low', scan.btc_up ? '' : 'Bitcoin is falling'].filter(Boolean);
  $('dt').textContent = c.coin; $('dsum').textContent = 'The last 7 days, hour by hour.';
  $('dwhy').textContent = no.length ? `The bot didn’t buy because ${new Intl.ListFormat('en').format(no)}.` : 'It passed every check but wasn’t bought. Either all 10 places were taken, the cash was used, or the bot sold this coin in the last 24 hours.';
  facts($('dfacts'), [['Price', price(c.price)], ['24 hours', pct(c.day), tone(c.day)], ['From 7-day high', pct(c.gap)], ['Volume', c.vol.toFixed(1) + '×']]);
  $('detail').showModal();
  coinChart(c.coin, Date.now() - 168 * HOUR, Date.now(), {levels: [{name: '7-day high to beat', v: c.level}]});
}

function drawStatus() {
  const age = Date.now() - state.updated;
  $('status').textContent = age > 3 * HOUR ? `The last check was ${span(age)} ago, so the bot is running late.` : `Last check ${span(age)} ago. It runs once an hour.`;
}

async function loadRuns() {
  // A run may land between two of these requests; the next refresh settles it.
  [state, trades, curve, scan] = await Promise.all(['state', 'trades', 'equity', 'scan'].map(n => get(DATA + n + '.json')));
  drawStatus(); drawScan(); drawClosed(); drawOpen(); drawCurve();
}

async function loadPrices() {
  if (!state || document.hidden) return;
  const list = [...new Set(['BTC', ...state.account.positions.map(p => p.coin)])].map(c => c + 'USDT');
  try { for (const t of await get(`${API}ticker/price?symbols=${encodeURIComponent(JSON.stringify(list))}`)) live[t.symbol.slice(0, -4)] = +t.price; }
  catch { live = {}; }  // fall back to the prices from the last run
  drawOpen(); drawAccount(); drawStatus();
}

function group(id, key, fn) {
  $(id).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !state) return;
    for (const x of $(id).children) x.setAttribute('aria-pressed', x === b);
    fn(b.dataset[key]);
  });
}
group('range', 'd', d => { range = +d; drawCurve(); });
group('result', 'r', r => { result = r; shown = 20; drawClosed(); });
$('find').addEventListener('input', () => scan && drawScan());
$('sort').addEventListener('change', () => scan && drawScan());
$('detail').addEventListener('close', () => { if (location.hash.startsWith('#trade-')) history.replaceState(null, '', location.pathname); });
$('detail').addEventListener('click', e => { if (e.target === $('detail')) $('detail').close(); });
$('csv').addEventListener('click', () => {
  const cols = ['id', 'coin', 'opened', 'closed', 'entry', 'exit', 'qty', 'cost', 'fees', 'pnl', 'pct', 'reason'];
  const row = t => cols.map(c => c === 'opened' || c === 'closed' ? new Date(t[c]).toISOString() : t[c]).join(',');
  const a = el('a', {href: URL.createObjectURL(new Blob([[cols.join(','), ...trades.map(row)].join('\n')], {type: 'text/csv'})), download: 'paper-trades.csv'});
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
let wide = innerWidth;
addEventListener('resize', () => { if (state && innerWidth !== wide) { wide = innerWidth; drawCurve(); } });
const fromLink = () => { const m = location.hash.match(/^#trade-(\d+)$/); if (m && state) openTrade(+m[1]); };
addEventListener('hashchange', fromLink);

loadRuns().then(async () => { await loadPrices(); drawCurve(); fromLink(); })
  .catch(() => { $('status').textContent = 'The trade data didn’t load. Try again in a minute.'; });
setInterval(loadPrices, 20000);
setInterval(() => { if (!document.hidden) loadRuns().catch(() => {}); }, 5 * 6e4);
