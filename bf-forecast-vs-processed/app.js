'use strict';

/* BF Forecast vs Processed: viz extension for the worksheet
   "Forecast vs Processed (all dates)". Encodings: date, metric (Measure Names), value (Measure Values). */

const IDS = Object.freeze({ date: 'date', metric: 'metric', value: 'value' });
const DEFAULTS = Object.freeze({
  title: 'Forecast vs Processed', decimals: '0', goodPct: '95', warnPct: '80',
  clickFilter: 'true', showBuffer: 'true', defaultView: 'daily'
});
const BASE = {
  forecast: { label: 'Forecast', kind: 'line', color: 'var(--grey)' },
  dropped: { label: 'Dropped', kind: 'bar', color: 'var(--blue-l)' },
  picked: { label: 'Picked', kind: 'bar', color: 'var(--blue-m)' },
  packed: { label: 'Packed', kind: 'bar', color: 'var(--green)' },
  shipped: { label: 'Shipped', kind: 'bar', color: 'var(--green-d)' },
  buffer: { label: 'Picked buffer', kind: 'strip', color: 'var(--amber)' }
};
const BASE_ORDER = ['forecast', 'dropped', 'picked', 'packed', 'shipped', 'buffer'];
const EXTRA_COLORS = ['var(--gold)', 'var(--green-m)', 'var(--red-d)', 'var(--blue-l)'];

const state = {
  worksheet: null, settings: { ...DEFAULTS }, fields: {}, model: null,
  mode: 'daily', hidden: new Set(), selected: new Set(), hot: null,
  first: true, prev: new Map(), dateFmtMap: new Map()
};
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const num = v => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^0-9.+\-eE]/g, '')); return Number.isFinite(n) ? n : null; };
const motionOK = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: no-preference)').matches;

/* ---------- pure data logic ---------- */

function classify(name) {
  const n = String(name ?? '').toLowerCase();
  if (n.includes('forecast')) return 'forecast';
  if (n.includes('buffer')) return 'buffer';
  if (n.includes('drop')) return 'dropped';
  if (n.includes('pick')) return 'picked';
  if (n.includes('ship')) return 'shipped';
  if (n.includes('pack')) return 'packed';
  return 'other:' + String(name ?? '').trim();
}

function parseDate(raw, native, formatted) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw ?? ''));
  if (m) return { time: Date.UTC(+m[1], +m[2] - 1, +m[3]), label: m[3] + '/' + m[2] };
  if (native instanceof Date && !isNaN(native)) {
    const d = native.getUTCDate(), mo = native.getUTCMonth() + 1;
    return { time: native.getTime(), label: String(d).padStart(2, '0') + '/' + String(mo).padStart(2, '0') };
  }
  const f = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(formatted ?? ''));
  if (f) { // Tableau shows m/d/yyyy in the en-US locale
    return { time: Date.UTC(+f[3], +f[1] - 1, +f[2]), label: String(f[2]).padStart(2, '0') + '/' + String(f[1]).padStart(2, '0') };
  }
  return { time: null, label: String(formatted ?? raw ?? '') };
}

/* recs: [{ key, raw, native, formatted, metric, value }] */
function buildModel(recs) {
  const dates = new Map();
  const sums = new Map();
  const extras = [];
  for (const r of recs) {
    if (r.key == null || r.key === '') continue;
    if (!dates.has(r.key)) {
      const p = parseDate(r.raw, r.native, r.formatted);
      dates.set(r.key, { key: r.key, raw: r.raw, time: p.time, label: p.label });
    }
    const v = num(r.value);
    if (v == null || r.metric == null) continue;
    const id = classify(r.metric);
    if (id.startsWith('other:') && !extras.includes(id)) extras.push(id);
    if (!sums.has(id)) sums.set(id, new Map());
    const m = sums.get(id);
    m.set(r.key, (m.get(r.key) || 0) + v);
  }
  let list = [...dates.values()];
  if (list.length && list.every(d => d.time != null)) list.sort((a, b) => a.time - b.time);
  const series = [];
  for (const id of BASE_ORDER) if (sums.has(id)) series.push({ id, ...BASE[id] });
  extras.forEach((id, i) => series.push({ id, label: id.slice(6) || 'Other', kind: 'bar', color: EXTRA_COLORS[i % EXTRA_COLORS.length] }));
  const vals = {};
  for (const s of series) vals[s.id] = Object.fromEntries(sums.get(s.id));
  return { dates: list, series, vals };
}

/* daily or cumulative values; the buffer is a level, so it is never accumulated */
function displayValues(model, mode) {
  const out = {};
  for (const s of model.series) {
    const o = {}; let run = 0;
    for (const d of model.dates) {
      const v = model.vals[s.id][d.key];
      if (mode === 'cumulative' && s.kind !== 'strip') { run += v || 0; o[d.key] = run; }
      else o[d.key] = v == null ? 0 : v;
    }
    out[s.id] = o;
  }
  return out;
}

function totals(model) {
  const t = {};
  for (const s of model.series) {
    const vs = model.vals[s.id];
    if (s.kind === 'strip') {
      let last = null;
      for (const d of model.dates) if (vs[d.key] != null) last = vs[d.key];
      t[s.id] = last;
    } else t[s.id] = Object.values(vs).reduce((a, b) => a + b, 0);
  }
  return t;
}

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / p;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return n * p;
}

const fmt = n => {
  const d = Math.max(0, Math.min(4, Math.round(num(state.settings.decimals) ?? 0)));
  return (n ?? 0).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
};
const pct = n => (Math.round(n * 10) / 10).toLocaleString('en-GB') + '%';

/* ---------- UI helpers ---------- */

function show(which, msg) {
  for (const id of ['loading', 'error', 'empty', 'content']) $(id).hidden = id !== which;
  if (which === 'error') $('error-msg').textContent = msg || '';
}
function flash(msg) {
  const n = $('notice'); n.textContent = msg; n.hidden = false;
  clearTimeout(flash.t); flash.t = setTimeout(() => { n.hidden = true; }, 5000);
}
const icon = name => ({
  up: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1l4 6H1z" fill="currentColor"/></svg>',
  down: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 9L1 3h8z" fill="currentColor"/></svg>',
  check: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5.5l2.5 2.5 4.5-5.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  warn: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1l4.5 8h-9z" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5 4v2.5" stroke="currentColor" stroke-width="1.3"/></svg>',
  bad: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2L2 8" stroke="currentColor" stroke-width="1.6"/></svg>',
  dot: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="2.5" fill="currentColor"/></svg>'
}[name] || '');

const tip = Object.assign(document.createElement('div'), { className: 'tip', role: 'tooltip' });
document.body.appendChild(tip);
function showTip(html, x, y) {
  tip.innerHTML = html; tip.classList.add('on');
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(x + 14, innerWidth - r.width - 8)) + 'px';
  tip.style.top = Math.max(8, Math.min(y + 14, innerHeight - r.height - 8)) + 'px';
}
const hideTip = () => tip.classList.remove('on');

/* ---------- KPI tiles ---------- */

function chipHtml(cls, ic, text) { return `<span class="chip ${cls}">${icon(ic)}${esc(text)}</span>`; }

function renderKpis() {
  const m = state.model, t = totals(m), has = id => t[id] != null && m.series.some(s => s.id === id);
  const good = num(state.settings.goodPct) ?? 95, warn = num(state.settings.warnPct) ?? 80;
  const tiles = [];
  const tile = (id, label, value, chip) => tiles.push(`<div class="kpi"><div class="lbl">${esc(label)}</div><div class="num" data-to="${value}" data-id="${id}">${esc(fmt(value))}</div>${chip || ''}</div>`);
  if (has('forecast')) tile('forecast', 'Forecast', t.forecast);
  if (has('dropped')) {
    let chip = '';
    if (has('forecast') && t.forecast > 0) {
      const d = (t.dropped / t.forecast - 1) * 100;
      chip = chipHtml('', d >= 0 ? 'up' : 'down', (d >= 0 ? '+' : '') + pct(d) + ' vs forecast');
    }
    tile('dropped', 'Dropped', t.dropped, chip);
  }
  if (has('picked')) {
    const chip = has('dropped') && t.dropped > 0 ? chipHtml('', 'dot', pct(t.picked / t.dropped * 100) + ' of dropped') : '';
    tile('picked', 'Picked', t.picked, chip);
  }
  if (has('shipped')) {
    let chip = '';
    if (has('dropped') && t.dropped > 0) {
      const r = t.shipped / t.dropped * 100;
      const st = r >= good ? ['good', 'check', 'On track'] : r >= warn ? ['warn', 'warn', 'Watch'] : ['bad', 'bad', 'Behind'];
      chip = chipHtml(st[0], st[1], st[2] + ': ' + pct(r) + ' of dropped');
    }
    tile('shipped', 'Shipped', t.shipped, chip);
  }
  if (has('buffer')) tile('buffer', 'Picked buffer (latest)', t.buffer, chipHtml('', 'dot', 'Units waiting to be picked'));
  const el = $('kpis');
  el.innerHTML = tiles.join('');
  if (state.first && motionOK()) {
    el.querySelectorAll('.num').forEach(n => {
      const to = Number(n.dataset.to) || 0, t0 = performance.now();
      const step = now => {
        const k = Math.min(1, (now - t0) / 600);
        n.textContent = fmt(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(step); else n.textContent = fmt(to);
      };
      requestAnimationFrame(step);
    });
  }
}

/* ---------- legend ---------- */

function renderLegend() {
  $('legend').innerHTML = state.model.series.map(s => {
    const on = !state.hidden.has(s.id);
    const sw = s.kind === 'line' ? '<span class="sw line"></span>' : `<span class="sw" style="background:${s.color}"></span>`;
    return `<button type="button" class="lg" data-s="${esc(s.id)}" aria-pressed="${on}">${sw}${esc(s.label)}</button>`;
  }).join('');
}

/* ---------- chart ---------- */

function renderChart() {
  const host = $('chart'), m = state.model;
  if (!m) return;
  const r = host.getBoundingClientRect();
  const W = Math.max(240, Math.floor(r.width)), H = Math.max(140, Math.floor(r.height));
  const disp = displayValues(m, state.mode);
  const vis = id => !state.hidden.has(id);
  const bars = m.series.filter(s => s.kind === 'bar' && vis(s.id));
  const fc = m.series.find(s => s.kind === 'line' && vis(s.id));
  const buf = state.settings.showBuffer !== 'false' ? m.series.find(s => s.kind === 'strip' && vis(s.id)) : null;
  const n = m.dates.length;
  if (!n || (!bars.length && !fc && !buf)) {
    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}"><text class="nodata" x="${W / 2}" y="${H / 2}" text-anchor="middle">${n ? 'All series are hidden. Use the legend to show them.' : 'No data for the current filters.'}</text></svg>`;
    return;
  }
  const ml = 46, mr = 10, mt = 10, mb = 22, gap = 18;
  const stripH = buf && H >= 250 ? Math.round(Math.min(90, H * 0.22)) : 0;
  const plotH = H - mt - mb - (stripH ? stripH + gap : 0);
  const plotW = W - ml - mr;
  let mx = 0;
  for (const s of bars) for (const d of m.dates) mx = Math.max(mx, disp[s.id][d.key] || 0);
  if (fc) for (const d of m.dates) mx = Math.max(mx, disp[fc.id][d.key] || 0);
  const yMax = niceMax(mx);
  const y = v => mt + plotH - (v / yMax) * plotH;
  const bw = plotW / n;
  const gw = Math.min(bw * 0.8, 70);
  const out = [];
  out.push(`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Forecast versus processed units per day">`);
  for (let i = 0; i <= 4; i++) {
    const v = yMax * i / 4, yy = y(v);
    out.push(`<line class="grid" x1="${ml}" x2="${W - mr}" y1="${yy}" y2="${yy}"/><text x="${ml - 6}" y="${yy + 4}" text-anchor="end">${esc(fmt(v))}</text>`);
  }
  out.push(`<line class="axis" x1="${ml}" x2="${W - mr}" y1="${mt + plotH}" y2="${mt + plotH}"/>`);
  // hover bands, drawn first so they sit behind the marks
  m.dates.forEach((d, i) => out.push(`<rect class="band" data-k="${esc(d.key)}" x="${ml + i * bw}" y="${mt}" width="${bw}" height="${H - mt - mb}"/>`));
  const next = new Map();
  const grow = (id, k, v) => { const key = id + '|' + k; next.set(key, v); return state.prev.get(key) !== v; };
  m.dates.forEach((d, i) => {
    const cx = ml + i * bw + bw / 2, x0 = cx - gw / 2, w = gw / Math.max(1, bars.length);
    bars.forEach((s, j) => {
      const v = disp[s.id][d.key] || 0, h = Math.max(v > 0 ? 1 : 0, mt + plotH - y(v));
      const g = grow(s.id, d.key, v);
      out.push(`<rect class="mk bar${g ? ' grow' : ''}" data-k="${esc(d.key)}" style="fill:${s.color};--dl:${Math.min(i * 12, 400)}ms" x="${x0 + j * w + 0.5}" y="${mt + plotH - h}" width="${Math.max(1, w - 1)}" height="${h}" rx="2"/>`);
    });
  });
  if (fc) {
    const pts = m.dates.map((d, i) => [ml + i * bw + bw / 2, y(disp[fc.id][d.key] || 0)]);
    out.push(`<path class="fline${state.first ? ' grow' : ''}" d="M${pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L')}"/>`);
    m.dates.forEach((d, i) => out.push(`<circle class="mk dot${state.first ? ' grow' : ''}" data-k="${esc(d.key)}" cx="${pts[i][0]}" cy="${pts[i][1]}" r="3.5"/>`));
    m.dates.forEach(d => next.set(fc.id + '|' + d.key, disp[fc.id][d.key]));
  }
  if (stripH && buf) {
    const top = mt + plotH + gap, bMax = niceMax(Math.max(0, ...m.dates.map(d => disp[buf.id][d.key] || 0)));
    out.push(`<text x="${ml - 6}" y="${top + 10}" text-anchor="end">Buffer</text><line class="axis" x1="${ml}" x2="${W - mr}" y1="${top + stripH}" y2="${top + stripH}"/>`);
    out.push(`<text x="${ml - 6}" y="${top + stripH}" text-anchor="end">0</text><text x="${ml - 6}" y="${top + 22}" text-anchor="end" opacity=".7">${esc(fmt(bMax))}</text>`);
    m.dates.forEach((d, i) => {
      const v = disp[buf.id][d.key] || 0, h = (v / bMax) * (stripH - 4), g = grow(buf.id, d.key, v);
      out.push(`<rect class="mk bar${g ? ' grow' : ''}" data-k="${esc(d.key)}" style="fill:${buf.color};--dl:${Math.min(i * 12, 400)}ms" x="${ml + i * bw + (bw - gw) / 2 + 0.5}" y="${top + stripH - h}" width="${Math.max(1, gw - 1)}" height="${h}" rx="2"/>`);
    });
  }
  const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 46))));
  m.dates.forEach((d, i) => {
    if (i % step === 0) out.push(`<text class="xl" data-k="${esc(d.key)}" x="${ml + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(d.label)}</text>`);
  });
  // hit areas last so they receive the pointer
  m.dates.forEach((d, i) => out.push(`<rect class="hit" tabindex="0" data-k="${esc(d.key)}" aria-label="${esc(d.label)}: ${esc(summaryLabel(d, disp))}" x="${ml + i * bw}" y="${mt}" width="${bw}" height="${H - mt - mb}"/>`));
  out.push('</svg>');
  host.innerHTML = out.join('');
  state.prev = next;
  state.first = false;
  applySelection();
}

function summaryLabel(d, disp) {
  return state.model.series.map(s => `${s.label} ${fmt(disp[s.id][d.key])}`).join(', ');
}

function tipHtml(key) {
  const m = state.model, d = m.dates.find(x => x.key === key);
  if (!d) return '';
  const disp = displayValues(m, state.mode), v = id => disp[id] ? disp[id][key] : null;
  const rows = m.series.map(s => `<div class="tr"><span class="sw" style="background:${s.color}"></span><span class="tl">${esc(s.label)}</span><span class="tv">${esc(fmt(disp[s.id][key]))}</span></div>`).join('');
  const extra = [];
  const f = v('forecast'), dr = v('dropped'), sh = v('shipped'), pk = v('picked');
  if (f != null && dr != null && f > 0) { const diff = dr - f; extra.push(`Dropped vs forecast: ${diff >= 0 ? '+' : ''}${esc(fmt(diff))} (${diff >= 0 ? '+' : ''}${pct(diff / f * 100)})`); }
  if (dr != null && dr > 0 && sh != null) extra.push(`Shipped of dropped: ${pct(sh / dr * 100)}`);
  else if (dr != null && dr > 0 && pk != null) extra.push(`Picked of dropped: ${pct(pk / dr * 100)}`);
  const ex = extra.length ? `<div class="tx">${extra.join('<br>')}</div>` : '';
  const tv = (state.model.dates.find(x => x.key === key) || {}).time;
  const title = tv != null ? new Date(tv).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : d.label;
  return `<div class="te">${state.mode === 'cumulative' ? 'Cumulative' : 'Daily'}</div><div class="td">${esc(title)}</div>${rows}${ex}`;
}

function setHot(key) {
  const host = $('chart');
  host.querySelectorAll('.hot').forEach(e => e.classList.remove('hot'));
  host.classList.toggle('hovering', key != null);
  if (key != null) host.querySelectorAll('[data-k]').forEach(e => { if (e.dataset.k === key && !e.classList.contains('hit')) e.classList.add('hot'); });
  state.hot = key;
}

function applySelection() {
  const host = $('chart');
  host.classList.toggle('has-sel', state.selected.size > 0);
  host.querySelectorAll('[data-k]').forEach(e => e.classList.toggle('sel', state.selected.has(e.dataset.k)));
  $('reset').hidden = state.selected.size === 0;
}

/* ---------- Tableau selection ---------- */

async function pick(key, additive) {
  if (state.settings.clickFilter === 'false') return;
  const d = state.model.dates.find(x => x.key === key);
  if (!d || !state.fields.date) return;
  try {
    const T = tableau.SelectionUpdateType, has = state.selected.has(key);
    if (!additive && has && state.selected.size === 1) await state.worksheet.clearSelectedMarksAsync();
    else if (additive && has) await state.worksheet.selectMarksByValueAsync([{ fieldName: state.fields.date, value: [d.raw] }], T.Remove);
    else await state.worksheet.selectMarksByValueAsync([{ fieldName: state.fields.date, value: [d.raw] }], additive ? T.Add : T.Replace);
  } catch (e) { flash('Could not select that date in the dashboard: ' + (e?.message || e)); }
}

async function readSelection() {
  try {
    const sel = await state.worksheet.getSelectedMarksAsync();
    const t = sel.data[0], keys = new Set();
    if (t && state.fields.date) {
      const ci = t.columns.findIndex(c => c.fieldName === state.fields.date || c.caption === state.fields.date);
      if (ci >= 0) t.data.forEach(r => {
        const c = r[ci], k = String(c.value ?? c.nativeValue);
        keys.add(state.dateFmtMap.get(k) || k);
      });
    }
    state.selected = keys;
  } catch (e) { state.selected = new Set(); }
  applySelection();
}

/* ---------- data ---------- */

function encodingFieldName(spec, id) {
  const marks = spec?.marksSpecifications?.[spec.activeMarksSpecificationIndex ?? 0];
  const enc = (marks?.encodings || []).find(e => e.id === id);
  if (!enc) return null;
  const f = Array.isArray(enc.field) ? enc.field[0] : (enc.field ?? enc.fields?.[0]);
  return typeof f === 'string' ? f : (f?.name ?? f?.caption ?? f?.fieldName ?? null);
}

function readSettings() {
  const all = tableau.extensions.settings.getAll();
  state.settings = { ...DEFAULTS, ...all };
  $('title').textContent = state.settings.title || DEFAULTS.title;
}

async function refresh() {
  if ($('content').hidden) show('loading');
  try {
    readSettings();
    const firstRun = !state.model;
    if (firstRun) state.mode = state.settings.defaultView === 'cumulative' ? 'cumulative' : 'daily';
    const spec = await state.worksheet.getVisualSpecificationAsync();
    state.fields = Object.fromEntries(Object.values(IDS).map(id => [id, encodingFieldName(spec, id)]));
    if (!state.fields.date || !state.fields.metric || !state.fields.value) { state.model = null; return show('empty'); }
    const data = await state.worksheet.getSummaryDataAsync({ maxRows: 10000, ignoreSelection: true });
    const col = (name, alts) => {
      let i = data.columns.findIndex(c => c.fieldName === name || c.caption === name);
      if (i < 0 && alts) i = data.columns.findIndex(c => alts.includes(String(c.fieldName || c.caption).toLowerCase()));
      return i;
    };
    const ix = {
      date: col(state.fields.date),
      metric: col(state.fields.metric, ['measure names']),
      value: col(state.fields.value, ['measure values'])
    };
    if (ix.date < 0 || ix.metric < 0 || ix.value < 0) throw new Error('The assigned fields were not found in the worksheet data.');
    state.dateFmtMap = new Map();
    const recs = data.data.map(row => {
      const dc = row[ix.date], raw = dc?.value ?? dc?.nativeValue ?? null;
      const rec = { key: raw == null ? null : String(raw), raw, native: dc?.nativeValue, formatted: dc?.formattedValue, metric: row[ix.metric]?.formattedValue ?? row[ix.metric]?.value, value: row[ix.value]?.nativeValue ?? row[ix.value]?.value };
      if (rec.key != null && dc?.formattedValue != null) state.dateFmtMap.set(String(dc.formattedValue), rec.key);
      return rec;
    });
    state.model = buildModel(recs);
    for (const id of [...state.hidden]) if (!state.model.series.some(s => s.id === id)) state.hidden.delete(id);
    show('content');
    syncMode();
    renderKpis();
    renderLegend();
    renderChart();
    await readSelection();
  } catch (e) { show('error', e?.message || String(e)); }
}

function syncMode() {
  $('mode-daily').setAttribute('aria-pressed', String(state.mode === 'daily'));
  $('mode-cum').setAttribute('aria-pressed', String(state.mode === 'cumulative'));
}

/* ---------- wiring ---------- */

function wire() {
  const chart = $('chart');
  chart.addEventListener('pointermove', e => {
    const h = e.target.closest?.('.hit');
    if (!h) return;
    if (state.hot !== h.dataset.k) setHot(h.dataset.k);
    showTip(tipHtml(h.dataset.k), e.clientX, e.clientY);
  });
  chart.addEventListener('pointerleave', () => { setHot(null); hideTip(); });
  chart.addEventListener('focusin', e => {
    const h = e.target.closest?.('.hit');
    if (!h) return;
    setHot(h.dataset.k);
    const r = h.getBoundingClientRect();
    showTip(tipHtml(h.dataset.k), r.left + r.width / 2, r.top + 10);
  });
  chart.addEventListener('focusout', () => { setHot(null); hideTip(); });
  chart.addEventListener('click', e => {
    const h = e.target.closest?.('.hit');
    if (h) pick(h.dataset.k, e.ctrlKey || e.metaKey);
  });
  chart.addEventListener('keydown', e => {
    const h = e.target.closest?.('.hit');
    if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(h.dataset.k, e.ctrlKey || e.metaKey); }
  });
  $('legend').addEventListener('click', e => {
    const b = e.target.closest('.lg');
    if (!b) return;
    const id = b.dataset.s;
    if (state.hidden.has(id)) state.hidden.delete(id); else state.hidden.add(id);
    renderLegend(); renderChart();
  });
  document.querySelector('.seg').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.dataset.mode === state.mode) return;
    state.mode = b.dataset.mode; syncMode(); state.prev = new Map(); renderChart();
  });
  $('reset').addEventListener('click', async () => {
    try { await state.worksheet.clearSelectedMarksAsync(); } catch (e) { flash('Could not clear the selection: ' + (e?.message || e)); }
  });
  let t;
  const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(renderChart, 120); });
  ro.observe(chart);
}

function openConfig() {
  return tableau.extensions.ui.displayDialogAsync(new URL('config.html', location.href).href, '', { height: 560, width: 460 })
    .then(refresh).catch(e => { if (e?.errorCode !== tableau.ErrorCodes.DialogClosedByUser) throw e; });
}

async function initialize() {
  try {
    wire();
    await tableau.extensions.initializeAsync({ configure: openConfig });
    state.worksheet = tableau.extensions.worksheetContent.worksheet;
    state.worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, refresh);
    state.worksheet.addEventListener(tableau.TableauEventType.MarkSelectionChanged, readSelection);
    tableau.extensions.settings.addEventListener(tableau.TableauEventType.SettingsChanged, refresh);
    await refresh();
  } catch (e) { show('error', e?.message || String(e)); }
}
document.addEventListener('DOMContentLoaded', initialize);
