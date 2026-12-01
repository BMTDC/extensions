'use strict';

const IDS = Object.freeze({ stage: 'stage', orders: 'orders', split: 'split', date: 'date' }); // = trex encoding ids
const DEFAULTS = Object.freeze({
  title: 'Order flow',
  unit: 'orders',
  stageOrder: 'Hold + Released + Allocated\nPicked + Packed\nReady for shipment\nShipped', // one stage per line (or ;), top to bottom
  mode: 'cumulative',      // cumulative = orders that reached the stage or later; current = orders currently in the stage
  showConversion: 'true',
  clickFilter: 'true',     // clicking a stage selects it in Tableau so the dashboard reacts
  ageRef: 'latest',        // ageing is measured to the latest order date in the data ('latest') or to today ('today')
  decimals: '0'
});
const SERIES = ['#d20c14', '#545960', '#577dae', '#789070', '#d3985a', '#a2b7d2', '#52634d', '#937029', '#8b080e'];

const state = {
  worksheet: null,
  settings: { ...DEFAULTS },
  fields: {},            // encoding id -> field name from the visual spec
  selFields: {},         // encoding id -> column fieldName used for selecting marks
  rows: [],              // [{ stage, value, split, date }]
  hasDateField: false,
  dateRange: null,       // { from, to } order-date keys (YYYY-MM-DD) filtering the funnel, in memory only
  base: null,            // model without the date range (detail panel and date strip)
  timeline: [],
  ref: null,             // reference date key for ageing
  lastName: null,
  hidden: new Set(),     // split values switched off in the legend (in memory only)
  mode: null,            // in-extension override of the counting mode
  model: null,
  colour: {},
  fmt: n => String(n),
  prev: new Map(),       // last rendered values, to animate only what changed
  selection: { stages: new Set(), splits: new Set() },
  ready: false
};

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const num = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[\s,]/g, '');   // tolerate thousands separators in formatted values
  if (s === '') return null;                   // Number('') would be 0
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const motionOk = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: no-preference)').matches;

/* ---------- Pure logic (also used by the tests) ---------- */

function parseStageOrder(text) {
  return String(text || '').split(/[\n;]+/).map(s => s.trim()).filter(Boolean);  // commas are allowed inside a stage name
}

/* ----- dates (keys are 'YYYY-MM-DD' strings, so they sort and compare as text) ----- */

const pad2 = n => String(n).padStart(2, '0');
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** Date key from a Tableau data cell. Prefers the ISO value; falls back to the native Date, then to dd/mm/yyyy text. */
function toDateKey(cell) {
  if (!cell) return null;
  const v = cell.value;
  if (typeof v === 'string') { const m = v.match(KEY_RE); if (m) return m[0]; }
  const n = cell.nativeValue;
  if (n instanceof Date && !isNaN(n)) return `${n.getFullYear()}-${pad2(n.getMonth() + 1)}-${pad2(n.getDate())}`;
  const f = cell.formattedValue;
  if (typeof f === 'string') {
    let m = f.match(KEY_RE);
    if (m) return m[0];
    m = f.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/);
    if (m) return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
  }
  return null;
}
const keyToUTC = k => { const m = String(k).match(KEY_RE); return Date.UTC(+m[1], +m[2] - 1, +m[3]); };
const utcToKey = ms => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
const daysBetween = (a, b) => Math.round((keyToUTC(b) - keyToUTC(a)) / 86400000);
const addDays = (k, n) => utcToKey(keyToUTC(k) + n * 86400000);
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
function fmtDate(k, withYear) {
  if (!k) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(keyToUTC(k)));
}
const inRange = (k, range) => !range || (k >= range.from && k <= range.to);
const sameRange = (a, b) => (!a && !b) || (!!a && !!b && a.from === b.from && a.to === b.to);

/**
 * rows: [{ stage, value, split, date }] -> model { stages, splits, skipped, ignored, mode, hasDates }
 * Values are summed per stage (and per split, and per order date). Rows with a blank stage or a
 * non-numeric value are skipped and counted.
 * cumulative: a snapshot counts every order in one status only, so "reached stage k"
 * is stage k plus every later stage. own/ownParts/dates always describe the orders currently in the stage.
 */
function buildModel(rows, stageOrderText, mode) {
  const stages = new Map();
  const splits = [];
  let skipped = 0, hasDates = false;
  for (const r of rows) {
    const name = r.stage === null || r.stage === undefined ? '' : String(r.stage).trim();
    const v = num(r.value);
    if (!name || v === null) { skipped++; continue; }
    if (!stages.has(name)) stages.set(name, { name, total: 0, parts: new Map(), dates: new Map() });
    const st = stages.get(name);
    st.total += v;
    let sp = null;
    if (r.split !== null && r.split !== undefined) {
      sp = String(r.split).trim() || '(blank)';
      if (!splits.includes(sp)) splits.push(sp);
      st.parts.set(sp, (st.parts.get(sp) || 0) + v);
    }
    if (r.date) {
      hasDates = true;
      let d = st.dates.get(r.date);
      if (!d) { d = { total: 0, parts: new Map() }; st.dates.set(r.date, d); }
      d.total += v;
      if (sp !== null) d.parts.set(sp, (d.parts.get(sp) || 0) + v);
    }
  }
  let list = [...stages.values()];
  const wanted = parseStageOrder(stageOrderText).map(s => s.toLowerCase());
  let ignored = 0;
  if (wanted.length) {
    const rank = s => wanted.indexOf(s.name.toLowerCase());   // -1 when the stage is not listed
    const listed = list.map((s, i) => ({ s, i })).filter(x => rank(x.s) >= 0)
      .sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map(x => x.s);
    const unlisted = list.filter(s => rank(s) < 0);
    if (mode === 'cumulative') { ignored = unlisted.length; list = listed; }   // unknown stages would distort the running total
    else list = listed.concat(unlisted);
  }
  const finish = (s, total, parts) => {
    let oldest = null;
    for (const [k, d] of s.dates) if (d.total > 0 && (oldest === null || k < oldest)) oldest = k;
    return { name: s.name, own: s.total, total, parts, ownParts: s.parts, dates: s.dates, oldest };
  };
  if (mode === 'cumulative') {
    let run = 0;
    const runParts = new Map();
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      run += s.total;
      for (const [k, v] of s.parts) runParts.set(k, (runParts.get(k) || 0) + v);
      list[i] = finish(s, run, new Map(runParts));
    }
  } else {
    list = list.map(s => finish(s, s.total, s.parts));
  }
  return { stages: list, splits, skipped, ignored, mode, hasDates };
}

/** Orders per calendar day (own counts of every stage in the model), with gaps filled by zero days. */
function buildTimeline(model) {
  const days = new Map();
  for (const s of model.stages) {
    for (const [date, d] of s.dates) {
      if (!(d.total > 0)) continue;
      let day = days.get(date);
      if (!day) { day = { date, total: 0, byStage: [], parts: new Map() }; days.set(date, day); }
      day.total += d.total;
      day.byStage.push({ name: s.name, v: d.total });
      for (const [k, v] of d.parts) day.parts.set(k, (day.parts.get(k) || 0) + v);
    }
  }
  const keys = [...days.keys()].sort();
  if (!keys.length) return [];
  const span = daysBetween(keys[0], keys[keys.length - 1]) + 1;
  if (span > 366) return keys.map(k => days.get(k));          // too sparse to fill, keep only the days with orders
  const out = [];
  for (let i = 0; i < span; i++) {
    const k = addDays(keys[0], i);
    out.push(days.get(k) || { date: k, total: 0, byStage: [], parts: new Map() });
  }
  return out;
}

/** Orders currently in the selected stage(s): total, split mix, per day, oldest and peak day. */
function detailFor(model, names, splitSel) {
  const sel = splitSel && splitSel.size ? splitSel : null;
  const pick = (total, parts) => sel ? [...parts].filter(([k]) => sel.has(k)).reduce((a, [, v]) => a + v, 0) : total;
  const parts = new Map(), byDate = new Map();
  let total = 0;
  for (const s of model.stages) {
    if (!names.includes(s.name)) continue;
    total += pick(s.own, s.ownParts);
    for (const [k, v] of s.ownParts) if (!sel || sel.has(k)) parts.set(k, (parts.get(k) || 0) + v);
    for (const [date, d] of s.dates) {
      const v = pick(d.total, d.parts);
      if (!(v > 0)) continue;
      let e = byDate.get(date);
      if (!e) { e = { total: 0, parts: new Map() }; byDate.set(date, e); }
      e.total += v;
      for (const [k, pv] of d.parts) if (!sel || sel.has(k)) e.parts.set(k, (e.parts.get(k) || 0) + pv);
    }
  }
  let oldest = null, peak = null, withDate = 0;
  for (const [k, e] of byDate) {
    withDate += e.total;
    if (oldest === null || k < oldest) oldest = k;
    if (!peak || e.total > peak.total || (e.total === peak.total && k < peak.date)) peak = { date: k, total: e.total };
  }
  return { names, total, parts, byDate, oldest, peak, withDate, hasDates: byDate.size > 0 };
}

/** null = all dates; otherwise { from, to } over the timeline's last days. */
function presetRange(timeline, key) {
  const n = timeline.length;
  if (!n || key === 'all') return null;
  const last = timeline[n - 1].date;
  if (key === 'latest') return { from: last, to: last };
  const days = Number(key);
  const first = timeline[Math.max(0, n - days)].date;
  return first === timeline[0].date ? null : { from: first, to: last };
}

function stepInfo(stages) {
  // Conversion of each stage relative to the previous one, and the largest drop-off.
  const steps = stages.map((s, i) => {
    if (i === 0) return null;
    const prev = stages[i - 1].total;
    if (!(prev > 0)) return { ratio: null, drop: null };
    const ratio = s.total / prev;
    return { ratio, drop: 1 - ratio };
  });
  let biggest = -1, max = 0;
  steps.forEach((st, i) => { if (st && st.drop !== null && st.drop > max) { max = st.drop; biggest = i; } });
  return { steps, biggest };
}

/** Selected stage / split values from a selected-marks data table. */
function selectionSets(table, stageNames, splitNames) {
  const out = { stages: new Set(), splits: new Set() };
  if (!table || !Array.isArray(table.columns)) return out;
  const find = names => table.columns.findIndex(c => names.filter(Boolean).includes(c.fieldName) || names.filter(Boolean).includes(c.caption));
  const si = find(stageNames), pi = find(splitNames);
  for (const row of table.data || []) {
    const sv = si >= 0 ? (row[si]?.formattedValue ?? row[si]?.value) : null;
    const pv = pi >= 0 ? (row[pi]?.formattedValue ?? row[pi]?.value) : null;
    if (sv !== null && sv !== undefined) out.stages.add(String(sv).trim());
    if (pv !== null && pv !== undefined) out.splits.add(String(pv).trim() || '(blank)');
  }
  return out;
}

/* ---------- UI helpers ---------- */

const ICON = {
  warn: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 15 14H1L8 1.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 6v4M8 11.8v.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  good: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  funnel: '<svg viewBox="0 0 120 90" aria-hidden="true"><rect x="8" y="8" width="104" height="14" rx="5" fill="#a2b7d2"/><rect x="22" y="30" width="76" height="14" rx="5" fill="#577dae"/><rect x="36" y="52" width="48" height="14" rx="5" fill="#545960"/><rect x="48" y="74" width="24" height="10" rx="4" fill="#d20c14"/></svg>'
};

function show(which, message) {
  for (const id of ['loading', 'error', 'empty', 'content']) $(id).hidden = id !== which;
  if (which === 'error') $('error').innerHTML = '<strong>Something went wrong</strong><br>' + esc(message || 'Unknown error');
  if (which === 'empty') $('empty').innerHTML = message || emptyHelp();
}

function emptyHelp() {
  return ICON.funnel + '<br><strong>Assign your fields</strong><br>' +
    'Drop a stage dimension (for example Status group) on <b>Stage</b> and an order count (for example SUM(Order count)) on <b>Orders</b> in the Marks card. ' +
    'Optionally add a dimension such as Order type on <b>Split (optional)</b> and <b>Order date</b> (exact date) on <b>Date (optional)</b> for the date strip, ageing and stage details.';
}

function toast(message) {
  const t = $('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 4000);
}

function readSettings() {
  state.settings = { ...DEFAULTS, ...tableau.extensions.settings.getAll() };
}

function makeFormatters() {
  const d = Math.min(3, Math.max(0, parseInt(state.settings.decimals, 10) || 0));
  const nf = new Intl.NumberFormat('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  state.fmt = n => nf.format(n);
  return { fmt: state.fmt, pct: x => (x * 100).toFixed(1) + '%' };
}

function countUp(el, from, to) {
  const fmt = state.fmt;
  if (!motionOk() || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / 450);
    el.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- Rendering ---------- */

function currentMode() {
  return state.mode || (state.settings.mode === 'current' ? 'current' : 'cumulative');
}
const isInteractive = () => String(state.settings.clickFilter) !== 'false';
const refKey = () => state.settings.ageRef === 'today' ? todayKey() : (state.timeline.length ? state.timeline[state.timeline.length - 1].date : todayKey());
function ageOf(oldest) { return oldest ? Math.max(0, daysBetween(oldest, state.ref || refKey())) : null; }
const ageText = oldest => oldest ? `${fmtDate(oldest)} · ${ageOf(oldest)} d` : '';
function rangeText(r) {
  if (!r) return '';
  const days = daysBetween(r.from, r.to) + 1;
  const txt = r.from === r.to ? fmtDate(r.from, true) : `${fmtDate(r.from, r.from.slice(0, 4) !== r.to.slice(0, 4))} – ${fmtDate(r.to, true)}`;
  return `${txt} · ${days} day${days === 1 ? '' : 's'}`;
}

function render() {
  const { fmt, pct } = makeFormatters();
  const mode = currentMode();
  const cumulative = mode === 'cumulative';

  // Split values in order of first appearance, so legend colours stay stable while chips are toggled.
  const allSplits = [];
  for (const r of state.rows) {
    if (r.split === null || r.split === undefined) continue;
    const sp = String(r.split).trim() || '(blank)';
    if (!allSplits.includes(sp)) allSplits.push(sp);
  }
  const keyOf = r => (r.split === null || r.split === undefined) ? '' : (String(r.split).trim() || '(blank)');
  const rowsVis = allSplits.length ? state.rows.filter(r => !state.hidden.has(keyOf(r))) : state.rows;
  const base = buildModel(rowsVis, state.settings.stageOrder, mode);     // no date range: feeds the date strip and the detail panel
  state.base = base;
  state.timeline = base.hasDates ? buildTimeline(base) : [];
  state.ref = refKey();
  if (state.dateRange && (!state.timeline.length || state.dateRange.to < state.timeline[0].date || state.dateRange.from > state.timeline[state.timeline.length - 1].date)) state.dateRange = null;
  const model = state.dateRange ? buildModel(rowsVis.filter(r => r.date && inRange(r.date, state.dateRange)), state.settings.stageOrder, mode) : base;
  if (!model.stages.length && state.dateRange) {
    state.dateRange = null;
    toast('No orders on the selected dates. Showing all dates.');
    return render();
  }
  if (!model.stages.length) {
    const hint = state.rows.length && cumulative && model.ignored
      ? 'None of the stages in the data match the Stage order setting. Check the spelling in Configure.'
      : 'The worksheet returned no rows with a stage and a numeric order count. Check the filters.';
    return show('empty', ICON.funnel + '<br><strong>No data to show</strong><br>' + esc(hint));
  }
  state.model = model;
  state.colour = Object.fromEntries(allSplits.map((s, i) => [s, SERIES[i % SERIES.length]]));

  const { stages, splits } = model;
  const first = stages[0].total;
  const wantedNames = parseStageOrder(state.settings.stageOrder).map(x => x.toLowerCase());
  const last = (!cumulative && wantedNames.length && [...stages].reverse().find(s => wantedNames.includes(s.name.toLowerCase()))) || stages[stages.length - 1];
  state.lastName = last.name;
  const total0 = cumulative ? first : stages.reduce((a, s) => a + s.total, 0);
  const max = Math.max(...stages.map(s => s.total));
  const { steps, biggest } = stepInfo(stages);
  const showConv = String(state.settings.showConversion) !== 'false';
  const interactive = isInteractive();
  const nextPrev = new Map();
  const spanNow = state.dateRange || (state.timeline.length ? { from: state.timeline[0].date, to: state.timeline[state.timeline.length - 1].date } : null);

  $('title').textContent = state.settings.title || DEFAULTS.title;
  for (const b of $('modeCtl').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));

  /* KPI tiles */
  const lastVal = cumulative ? last.total : last.own;
  const tiles = [];
  tiles.push(kpi('Total orders', 'kpi:total', total0, spanNow ? rangeText(spanNow) : `${stages.length} stage${stages.length === 1 ? '' : 's'}`, ''));
  tiles.push(kpi(last.name, 'kpi:last', lastVal, total0 > 0 ? `${pct(lastVal / total0)} of ${cumulative ? 'total' : 'all orders'}` : '', cumulative && total0 > 0 && lastVal === total0 ? `<span class="chip good">${ICON.good}All shipped</span>` : ''));
  if (cumulative) {
    if (biggest > 0) {
      const stuck = stages[biggest - 1];
      tiles.push(kpi('Biggest bottleneck', 'kpi:third', steps[biggest].drop * 100, `${stuck.name}: ${fmt(stuck.own)} ${state.settings.unit} still here`, `<span class="chip warn">${ICON.warn}Bottleneck</span>`, '%', stuck.oldest ? `Oldest order ${ageText(stuck.oldest)}` : ''));
    } else {
      tiles.push(kpi('Biggest bottleneck', 'kpi:third', null, 'No drop-off between stages', ''));
    }
  } else {
    const big = stages.reduce((a, s) => (s.own > a.own ? s : a), stages[0]);
    tiles.push(kpi('Largest stage', 'kpi:third', big.own, big.name, '', '', big.oldest && big.name !== last.name ? `Oldest order ${ageText(big.oldest)}` : ''));
  }
  $('kpis').innerHTML = tiles.join('');
  for (const el of $('kpis').querySelectorAll('.count')) {
    const key = el.dataset.key, to = Number(el.dataset.to);
    const from = state.prev.has(key) ? state.prev.get(key) : 0;
    if (el.dataset.suffix === '%') el.textContent = to.toFixed(1) + '%';
    else countUp(el, from, to);
    nextPrev.set(key, to);
  }

  /* Legend (toggle chips) */
  $('legend').innerHTML = allSplits.map(s =>
    `<button type="button" class="chipbtn" data-split="${esc(s)}" aria-pressed="${!state.hidden.has(s)}"><i style="background:${state.colour[s]}"></i>${esc(s)}</button>`).join('');

  renderDates();

  /* Funnel rows */
  let html = '';
  stages.forEach((s, i) => {
    if (i > 0 && showConv && cumulative) {
      const st = steps[i];
      if (st && st.ratio !== null) {
        const flag = i === biggest;
        html += `<div class="step${flag ? ' biggest' : ''}">&#9660; ${pct(st.ratio)} progressed &middot; ${pct(st.drop)} still in the previous stage` +
          (flag ? '<span class="tag">Biggest bottleneck</span>' : '') + '</div>';
      } else {
        html += '<div class="step">&#9660; n/a (previous stage is 0)</div>';
      }
    }
    const w = s.total > 0 && max > 0 ? Math.max((s.total / max) * 100, 3) : 0;
    const startW = state.prev.has('w:' + s.name) ? state.prev.get('w:' + s.name) : 0;
    let inner;
    if (splits.length && s.total > 0) {
      inner = splits.map(sp => {
        const v = s.parts.get(sp) || 0;
        return v > 0 ? `<div class="seg" data-split="${esc(sp)}" style="flex:${v};background:${state.colour[sp]}"></div>` : '';
      }).join('');
    } else {
      inner = '<div class="seg solo"></div>';
    }
    const share = total0 > 0 ? pct(s.total / total0) + ' of ' + (cumulative ? 'total' : 'all orders') : '';
    const aria = `${s.name}: ${fmt(s.total)} ${state.settings.unit}${total0 > 0 ? ', ' + pct(s.total / total0) : ''}` + (s.oldest && s.name !== last.name ? `, oldest order ${ageText(s.oldest)}` : '');
    const age = s.oldest && s.name !== last.name ? `<small class="age" title="Oldest order currently in this stage">Oldest ${esc(ageText(s.oldest))}</small>` : '';
    html += `<div class="row" data-i="${i}" data-name="${esc(s.name)}" tabindex="0" role="button" aria-pressed="false" aria-label="${esc(aria)}">
      <div class="label"><span class="nm">${esc(s.name)}</span>${age}</div>
      <div class="track"><div class="bar${cumulative && i === stages.length - 1 ? ' done' : ''}" data-w="${w}" style="width:${startW}%">${inner}</div></div>
      <div class="value"><b class="count" data-key="row:${esc(s.name)}" data-to="${s.total}">${esc(fmt(s.total))}</b><small>${share}</small></div>
    </div>`;
    nextPrev.set('w:' + s.name, w);
  });
  const funnel = $('funnel');
  funnel.innerHTML = html;
  funnel.classList.toggle('clickable', true);
  funnel.classList.toggle('dist', !cumulative);
  funnel.classList.remove('hovering');
  const animate = motionOk();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const b of funnel.querySelectorAll('.bar')) b.style.width = b.dataset.w + '%';
  }));
  for (const el of funnel.querySelectorAll('.count')) {
    const key = el.dataset.key, to = Number(el.dataset.to);
    const from = state.prev.has(key) ? state.prev.get(key) : 0;
    if (animate) countUp(el, from, to); else el.textContent = fmt(to);
    nextPrev.set(key, to);
  }
  state.prev = nextPrev;

  /* Footer */
  const parts = [`${stages.length} stage${stages.length === 1 ? '' : 's'}`];
  parts.push(cumulative ? 'each bar counts orders that reached the stage or a later one' : 'each order is counted in its current stage only');
  if (state.dateRange) parts.push('filtered to ' + rangeText(state.dateRange));
  if (model.ignored) parts.push(`${model.ignored} stage${model.ignored === 1 ? '' : 's'} not in the stage order ignored`);
  if (model.skipped) parts.push(`${model.skipped} row${model.skipped === 1 ? '' : 's'} ignored (blank stage or non-numeric value)`);
  parts.push(interactive ? 'click a stage for details and to filter the dashboard, Ctrl/Cmd-click to add' : 'click a stage for details');
  if (!state.hasDateField) parts.push('add Order date to the Date tile for ageing and the date strip');
  $('foot').innerHTML = parts.join(' &middot; ');

  show('content');
  state.ready = true;
  applySelection();
}

function kpi(label, key, value, sub, chip, suffix, extra) {
  const v = value === null ? '&ndash;' : `<span class="count" data-key="${key}" data-to="${value}"${suffix ? ` data-suffix="${suffix}"` : ''}>${esc(state.fmt(value))}</span>`;
  return `<div class="kpi"><p class="eyebrow" title="${esc(label)}">${esc(label)}</p><div class="kpi-value">${v}</div><div class="kpi-sub" title="${esc(sub)}">${esc(sub)}</div>${extra ? `<div class="kpi-sub extra" title="${esc(extra)}">${esc(extra)}</div>` : ''}${chip || ''}</div>`;
}

/* ---------- Date strip (orders per order date, drag to filter the funnel) ---------- */

function renderDates() {
  const box = $('dates');
  const tl = state.timeline;
  box.hidden = !tl.length;
  if (!tl.length) { box.innerHTML = ''; return; }
  const max = Math.max(...tl.map(d => d.total), 1);
  const r = state.dateRange;
  const inTl = state.timeline.reduce((a, d) => a + (inRange(d.date, r) ? d.total : 0), 0);
  const presets = [['all', 'All'], ['7', 'Last 7'], ['3', 'Last 3'], ['latest', 'Latest']].filter(([k]) => k === 'all' || (k === 'latest' ? tl.length > 1 : tl.length > Number(k)));
  const bars = tl.map((d, i) => {
    const h = d.total > 0 ? Math.max((d.total / max) * 100, 4) : 0;
    return `<div class="sbar${inRange(d.date, r) ? '' : ' out'}" data-i="${i}" aria-label="${esc(fmtDate(d.date, true) + ': ' + state.fmt(d.total) + ' ' + state.settings.unit)}"><div class="sfill" style="height:${h}%"></div></div>`;
  }).join('');
  const mid = tl.length >= 5 ? fmtDate(tl[Math.floor((tl.length - 1) / 2)].date) : '';
  box.innerHTML = `<div class="dates-head">
      <div><p class="eyebrow">Orders by order date</p><div class="range">${esc(rangeText(r || { from: tl[0].date, to: tl[tl.length - 1].date }))} &middot; ${esc(state.fmt(inTl))} ${esc(state.settings.unit)}</div></div>
      <div class="seg-ctl" id="presets" role="group" aria-label="Date range">${presets.map(([k, l]) => `<button type="button" data-preset="${k}" aria-pressed="${sameRange(r, presetRange(tl, k))}">${l}</button>`).join('')}</div>
    </div>
    <div class="strip" id="strip" role="group" aria-label="Orders per order date. Drag to select a range.">${bars}</div>
    <div class="strip-axis"><span>${esc(fmtDate(tl[0].date))}</span><span>${esc(mid)}</span><span>${esc(fmtDate(tl[tl.length - 1].date, true))}</span></div>`;
}

function setRange(r) {
  state.dateRange = r;
  render();
}

/* ---------- Detail panel for the selected stage(s) ---------- */

/** Split selection that really narrows the detail: Tableau reports every split when a whole stage is selected. */
function effSplits() {
  const sp = state.selection.splits;
  return state.base && sp.size && sp.size < state.base.splits.length ? sp : new Set();
}

function renderDetail() {
  const box = $('detail');
  if (!state.base) return;
  const names = [...state.selection.stages].filter(n => state.base.stages.some(s => s.name === n));
  box.classList.toggle('empty', !names.length);
  if (!names.length) {
    box.innerHTML = `<div class="hint-card">${ICON.funnel}<p><b>Select a stage</b> to see where its orders come from: orders by order date, the oldest order and the split.</p>` +
      (state.hasDateField ? '' : '<p class="muted">Add Order date to the Date tile to unlock dates and ageing.</p>') + '</div>';
    return;
  }
  const fmt = state.fmt;
  const eff = effSplits();
  const d = detailFor(state.base, names, eff);
  const title = names.length <= 2 ? names.join(' + ') : `${names.length} stages`;
  const onlyLast = names.every(n => n === state.lastName);
  const unit = state.settings.unit;
  let html = `<p class="eyebrow">${onlyLast ? 'Orders in' : 'Orders currently in'}</p><h2 title="${esc(names.join(' + '))}">${esc(title)}</h2>`;
  if (eff.size) html += `<p class="muted">Split: ${esc([...eff].join(', '))}</p>`;
  html += '<div class="mini">';
  html += `<div><span>Orders</span><b>${esc(fmt(d.total))}</b><small>${esc(unit)}</small></div>`;
  if (d.hasDates) {
    html += `<div><span>Oldest order</span><b>${esc(fmtDate(d.oldest))}</b><small>${onlyLast ? esc(fmtDate(d.oldest, true)) : ageOf(d.oldest) + ' days old'}</small></div>`;
    html += `<div><span>Peak day</span><b>${esc(fmtDate(d.peak.date))}</b><small>${esc(fmt(d.peak.total))} ${esc(unit)}</small></div>`;
  }
  html += '</div>';
  if (d.hasDates && state.timeline.length) {
    const tl = state.timeline;
    const max = Math.max(...tl.map(t => (d.byDate.get(t.date)?.total || 0)), 1);
    const r = state.dateRange;
    const sole = r && r.from === r.to ? r.from : null;
    const cols = tl.map(t => {
      const e = d.byDate.get(t.date);
      const v = e ? e.total : 0;
      const segs = v > 0 ? (state.base.splits.length
        ? state.base.splits.map(sp => { const pv = e.parts.get(sp) || 0; return pv > 0 ? `<div class="seg" style="flex:${pv};background:${state.colour[sp]}"></div>` : ''; }).join('')
        : '<div class="seg solo blue"></div>') : '';
      return `<div class="dbar${inRange(t.date, r) ? '' : ' out'}${sole === t.date ? ' on' : ''}${t.date === d.oldest ? ' oldest' : ''}" data-date="${t.date}" tabindex="0" role="button" aria-label="${esc(fmtDate(t.date, true) + ': ' + fmt(v) + ' ' + unit + ' in ' + title)}"><div class="dfill" style="height:${v > 0 ? Math.max(v / max * 100, 4) : 0}%">${segs}</div></div>`;
    }).join('');
    html += `<p class="eyebrow chart-title">By order date</p><div class="dchart" id="dchart">${cols}</div>
      <div class="strip-axis"><span>${esc(fmtDate(tl[0].date))}</span><span>${esc(fmtDate(tl[tl.length - 1].date, true))}</span></div>`;
    if (d.withDate < d.total) html += `<p class="muted">${esc(fmt(d.total - d.withDate))} ${esc(unit)} have no order date.</p>`;
  } else if (!state.hasDateField) {
    html += '<p class="muted">Add Order date to the Date tile to see these orders by date.</p>';
  }
  if (state.base.splits.length && d.total > 0) {
    html += '<p class="eyebrow chart-title">Split</p><div class="mix">';
    for (const sp of state.base.splits) {
      const v = d.parts.get(sp) || 0;
      if (v > 0) html += `<div class="sp"><i style="background:${state.colour[sp]}"></i><span>${esc(sp)}</span><span>${esc(fmt(v))}</span><span>${(v / d.total * 100).toFixed(1)}%</span></div>`;
    }
    html += '</div>';
  }
  if (d.hasDates) html += '<p class="muted hint-line">Click a day to filter the funnel to it. Click it again to clear.</p>';
  box.innerHTML = html;
}

/* ---------- Tooltip ---------- */

let tip;
function ensureTip() {
  if (!tip) {
    tip = Object.assign(document.createElement('div'), { className: 'tip' });
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  return tip;
}
function showTip(html, x, y) {
  const t = ensureTip();
  t.innerHTML = html;
  t.classList.add('on');
  const r = t.getBoundingClientRect();
  t.style.left = Math.max(8, Math.min(x + 14, innerWidth - r.width - 8)) + 'px';
  t.style.top = Math.max(8, Math.min(y + 14, innerHeight - r.height - 8)) + 'px';
}
const hideTip = () => { if (tip) tip.classList.remove('on'); };

function splitLines(parts, splits, total, highlight) {
  const fmt = state.fmt;
  let h = '<hr>';
  for (const sp of splits) {
    const v = parts.get(sp) || 0;
    if (!(v > 0)) continue;
    h += `<div class="sp${sp === highlight ? ' on' : ''}"><i style="background:${state.colour[sp]}"></i><span>${esc(sp)}</span><span>${esc(fmt(v))}</span><span>${total > 0 ? (v / total * 100).toFixed(1) + '%' : ''}</span></div>`;
  }
  return h;
}

function tipHtml(i, splitName) {
  const m = state.model;
  const s = m.stages[i];
  const fmt = state.fmt;
  const pct = x => (x * 100).toFixed(1) + '%';
  const cumulative = m.mode === 'cumulative';
  const first = m.stages[0];
  const base = cumulative ? first.total : m.stages.reduce((a, x) => a + x.total, 0);
  const line = (k, v) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`;
  let h = `<p class="eyebrow" style="margin:0">Stage ${i + 1} of ${m.stages.length}</p><b>${esc(s.name)}</b><dl>`;
  if (cumulative) {
    h += line('Reached this stage or later', fmt(s.total));
    h += line('Currently in this stage', fmt(s.own));
    if (i > 0 && m.stages[i - 1].total > 0) h += line('Progressed from previous', pct(s.total / m.stages[i - 1].total));
    if (base > 0) h += line('Share of ' + first.name, pct(s.total / base));
  } else {
    h += line('Currently in this stage', fmt(s.own));
    if (base > 0) h += line('Share of all orders', pct(s.total / base));
  }
  if (s.oldest && s.name !== state.lastName) h += line('Oldest order here', `${fmtDate(s.oldest, true)} (${ageOf(s.oldest)} d)`);
  h += '</dl>';
  if (m.splits.length && s.total > 0) h += splitLines(s.parts, m.splits, s.total, splitName);
  return h;
}

function dayTipHtml(date, total, byStage, parts, title) {
  const fmt = state.fmt;
  let h = `<p class="eyebrow" style="margin:0">Order date</p><b>${esc(fmtDate(date, true))}</b><dl><dt>${esc(title || 'Orders')}</dt><dd>${esc(fmt(total))}</dd></dl>`;
  if (byStage && byStage.length) {
    h += '<hr><dl>' + byStage.map(x => `<dt>${esc(x.name)}</dt><dd>${esc(fmt(x.v))}</dd>`).join('') + '</dl>';
  }
  if (parts && parts.size && state.base) h += splitLines(parts, state.base.splits, total, null);
  return h;
}

/* ---------- Selection (detail panel, plus click to filter the dashboard) ---------- */

function applySelection() {
  const f = $('funnel');
  const { stages, splits } = state.selection;
  const has = stages.size > 0;
  f.classList.toggle('has-sel', has);
  for (const r of f.querySelectorAll('.row')) {
    const sel = has && stages.has(r.dataset.name);
    r.classList.toggle('sel', sel);
    r.setAttribute('aria-pressed', String(sel));
    for (const s of r.querySelectorAll('.seg[data-split]')) s.classList.toggle('dim', sel && splits.size > 0 && !splits.has(s.dataset.split));
  }
  $('reset').hidden = !has;
  renderDetail();
}

async function readSelection() {
  if (!isInteractive()) return;     // selection is local only when clicking does not filter the dashboard
  try {
    const sel = await state.worksheet.getSelectedMarksAsync();
    state.selection = selectionSets(sel?.data?.[0], [state.fields.stage, state.selFields.stage], [state.fields.split, state.selFields.split]);
    applySelection();
  } catch (e) { /* keep the local selection */ }
}

async function onSelect(i, splitName, additive) {
  if (!state.model) return;
  const stage = state.model.stages[i].name;
  const cur = state.selection;
  const sole = cur.stages.size === 1 && cur.stages.has(stage) &&
    (!splitName || (cur.splits.size === 1 && cur.splits.has(splitName)));
  let next;
  if (additive) next = { stages: new Set([...cur.stages, stage]), splits: new Set(splitName ? [...cur.splits, splitName] : [...cur.splits]) };
  else if (sole) next = { stages: new Set(), splits: new Set() };
  else next = { stages: new Set([stage]), splits: new Set(splitName ? [splitName] : []) };
  state.selection = next;          // the panel reacts at once; Tableau confirms through MarkSelectionChanged
  applySelection();
  if (!isInteractive() || !state.selFields.stage) return;
  const criteria = [{ fieldName: state.selFields.stage, value: [stage] }];
  if (splitName && state.selFields.split) criteria.push({ fieldName: state.selFields.split, value: [splitName] });
  try {
    if (sole && !additive) await state.worksheet.clearSelectedMarksAsync();
    else await state.worksheet.selectMarksByValueAsync(criteria, additive ? tableau.SelectionUpdateType.Add : tableau.SelectionUpdateType.Replace);
  } catch (e) {
    toast('Could not filter the dashboard: ' + (e?.message || e));
  }
}

async function clearSelection() {
  state.selection = { stages: new Set(), splits: new Set() };
  applySelection();
  if (!isInteractive()) return;
  try { await state.worksheet.clearSelectedMarksAsync(); } catch (e) { toast('Could not clear the selection: ' + (e?.message || e)); }
}

/* ---------- Events (delegated, wired once) ---------- */

function wire() {
  const funnel = $('funnel');
  const setHover = row => {
    for (const r of funnel.querySelectorAll('.row.is-hover')) if (r !== row) r.classList.remove('is-hover');
    row.classList.add('is-hover');
    funnel.classList.add('hovering');
  };
  const clearHover = () => {
    for (const r of funnel.querySelectorAll('.row.is-hover')) r.classList.remove('is-hover');
    funnel.classList.remove('hovering');
    hideTip();
  };
  funnel.addEventListener('pointermove', e => {
    const row = e.target.closest('.row');
    if (!row || !state.model) return clearHover();
    const seg = e.target.closest('.seg[data-split]');
    setHover(row);
    showTip(tipHtml(Number(row.dataset.i), seg ? seg.dataset.split : null), e.clientX, e.clientY);
  });
  funnel.addEventListener('pointerleave', clearHover);
  funnel.addEventListener('scroll', hideTip);
  funnel.addEventListener('focusin', e => {
    const row = e.target.closest('.row');
    if (!row || !state.model) return;
    setHover(row);
    const r = row.getBoundingClientRect();
    showTip(tipHtml(Number(row.dataset.i), null), r.left + r.width / 2, r.top);
  });
  funnel.addEventListener('focusout', clearHover);
  funnel.addEventListener('click', e => {
    const row = e.target.closest('.row');
    if (!row) return;
    const seg = e.target.closest('.seg[data-split]');
    onSelect(Number(row.dataset.i), seg ? seg.dataset.split : null, e.ctrlKey || e.metaKey);
  });
  funnel.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest('.row');
    if (!row) return;
    e.preventDefault();
    onSelect(Number(row.dataset.i), null, e.ctrlKey || e.metaKey);
  });

  $('legend').addEventListener('click', e => {
    const b = e.target.closest('.chipbtn');
    if (!b) return;
    const sp = b.dataset.split;
    if (state.hidden.has(sp)) state.hidden.delete(sp);
    else {
      const total = new Set(state.rows.filter(r => r.split !== null && r.split !== undefined).map(r => String(r.split).trim() || '(blank)')).size;
      if (state.hidden.size + 1 >= total) return toast('Keep at least one split visible.');
      state.hidden.add(sp);
    }
    render();
  });
  $('modeCtl').addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (!b || b.dataset.mode === currentMode()) return;
    state.mode = b.dataset.mode;
    render();
  });
  $('reset').addEventListener('click', clearSelection);

  /* Date strip: presets, drag to brush, hover tooltip */
  const dates = $('dates');
  let drag = null;
  const idxAt = (strip, e) => {
    const n = state.timeline.length, r = strip.getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.floor((e.clientX - r.left) / Math.max(r.width, 1) * n)));
  };
  const paint = strip => {
    const lo = drag ? Math.min(drag.a, drag.b) : -1, hi = drag ? Math.max(drag.a, drag.b) : -1;
    strip.querySelectorAll('.sbar').forEach((b, i) => b.classList.toggle('brush', i >= lo && i <= hi));
    strip.classList.toggle('brushing', !!drag);
  };
  dates.addEventListener('click', e => {
    const b = e.target.closest('button[data-preset]');
    if (b) setRange(presetRange(state.timeline, b.dataset.preset));
  });
  dates.addEventListener('pointerdown', e => {
    const strip = e.target.closest('#strip');
    if (!strip || e.button > 0 || !state.timeline.length) return;
    const i = idxAt(strip, e);
    drag = { a: i, b: i, strip };
    try { strip.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointers */ }
    hideTip();
    paint(strip);
  });
  dates.addEventListener('pointermove', e => {
    const strip = e.target.closest('#strip');
    if (drag) { drag.b = idxAt(drag.strip, e); paint(drag.strip); return; }
    if (!strip || !state.timeline.length) return hideTip();
    const d = state.timeline[idxAt(strip, e)];
    showTip(dayTipHtml(d.date, d.total, d.byStage, d.parts, 'Orders'), e.clientX, e.clientY);
  });
  const endDrag = commit => {
    if (!drag) return;
    const { a, b, strip } = drag;
    drag = null;
    paint(strip);
    if (!commit) return;
    const tl = state.timeline, lo = Math.min(a, b), hi = Math.max(a, b);
    const next = lo === 0 && hi === tl.length - 1 ? null : { from: tl[lo].date, to: tl[hi].date };
    const r = state.dateRange;
    const toggleOff = lo === hi && r && r.from === r.to && r.from === tl[lo].date;
    setRange(toggleOff ? null : next);
  };
  dates.addEventListener('pointerup', () => endDrag(true));
  dates.addEventListener('pointercancel', () => endDrag(false));
  dates.addEventListener('pointerleave', e => { if (!drag) hideTip(); });

  /* Detail panel: hover and click a day */
  const detail = $('detail');
  const dayOf = e => e.target.closest('.dbar');
  detail.addEventListener('pointermove', e => {
    const bar = dayOf(e);
    if (!bar || !state.base) return hideTip();
    const names = [...state.selection.stages];
    const d = detailFor(state.base, names, effSplits());
    const x = d.byDate.get(bar.dataset.date);
    showTip(dayTipHtml(bar.dataset.date, x ? x.total : 0, null, x ? x.parts : null, 'In selected stage'), e.clientX, e.clientY);
  });
  detail.addEventListener('pointerleave', hideTip);
  const clickDay = bar => {
    const k = bar.dataset.date, r = state.dateRange;
    setRange(r && r.from === k && r.to === k ? null : { from: k, to: k });
  };
  detail.addEventListener('click', e => { const bar = dayOf(e); if (bar) clickDay(bar); });
  detail.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const bar = dayOf(e);
    if (!bar) return;
    e.preventDefault();
    clickDay(bar);
  });
  detail.addEventListener('focusin', e => {
    const bar = dayOf(e);
    if (!bar || !state.base) return;
    const d = detailFor(state.base, [...state.selection.stages], effSplits());
    const x = d.byDate.get(bar.dataset.date);
    const r = bar.getBoundingClientRect();
    showTip(dayTipHtml(bar.dataset.date, x ? x.total : 0, null, x ? x.parts : null, 'In selected stage'), r.left + r.width / 2, r.top);
  });
  detail.addEventListener('focusout', hideTip);
}

/* ---------- Tableau plumbing ---------- */

function encodingFieldName(spec, id) {
  const marks = spec?.marksSpecifications?.[spec.activeMarksSpecificationIndex ?? 0];
  const enc = (marks?.encodings || []).find(e => e.id === id);
  if (!enc) return null;
  const f = Array.isArray(enc.field) ? enc.field[0] : (enc.field ?? enc.fields?.[0]);
  return typeof f === 'string' ? f : (f?.name ?? f?.caption ?? f?.fieldName ?? null);
}

async function refresh() {
  if (!state.ready) show('loading');
  try {
    readSettings();
    const spec = await state.worksheet.getVisualSpecificationAsync();
    state.fields = Object.fromEntries(Object.values(IDS).map(id => [id, encodingFieldName(spec, id)]));
    if (!state.fields.stage || !state.fields.orders) { state.ready = false; return show('empty'); }

    // ignoreSelection keeps the picture stable; the selection is read separately for highlighting.
    const data = await state.worksheet.getSummaryDataAsync({ maxRows: 10000, ignoreSelection: true });
    const col = name => name ? data.columns.findIndex(c => c.fieldName === name || c.caption === name) : -1;
    const ix = Object.fromEntries(Object.entries(state.fields).map(([k, v]) => [k, col(v)]));
    if (ix.stage < 0 || ix.orders < 0) throw new Error('The assigned fields were not found in the worksheet data. Re-assign them on the Marks card.');
    state.selFields = Object.fromEntries(Object.entries(ix).map(([k, i]) => [k, i >= 0 ? data.columns[i].fieldName : null]));

    const lab = (row, i) => i < 0 ? null : (row[i]?.formattedValue ?? row[i]?.nativeValue ?? row[i]?.value ?? null);
    const val = (row, i) => i < 0 ? null : (row[i]?.nativeValue ?? row[i]?.value ?? null);
    state.hasDateField = ix.date >= 0;
    state.rows = data.data.map(r => ({
      stage: lab(r, ix.stage), value: val(r, ix.orders),
      split: ix.split >= 0 ? lab(r, ix.split) : null,
      date: ix.date >= 0 ? toDateKey(r[ix.date]) : null
    }));
    if (ix.split < 0) state.hidden.clear();
    if (ix.date < 0) state.dateRange = null;
    render();
    await readSelection();
  } catch (e) {
    state.ready = false;
    show('error', e?.message || String(e));
  }
}

async function initialize() {
  wire();
  try {
    await tableau.extensions.initializeAsync({ configure: openConfig });
    state.worksheet = tableau.extensions.worksheetContent.worksheet;
    state.worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, refresh);
    state.worksheet.addEventListener(tableau.TableauEventType.MarkSelectionChanged, readSelection);
    tableau.extensions.settings.addEventListener(tableau.TableauEventType.SettingsChanged, () => { state.mode = null; refresh(); });
    await refresh();
  } catch (e) {
    show('error', e?.message || String(e));
  }
}

function openConfig() {
  return tableau.extensions.ui
    .displayDialogAsync(new URL('config.html', location.href).href, '', { height: 600, width: 460 })
    .then(() => { state.mode = null; return refresh(); })
    .catch(e => { if (e?.errorCode !== tableau.ErrorCodes.DialogClosedByUser) show('error', e?.message || String(e)); });
}

if (typeof document !== 'undefined' && typeof tableau !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initialize);
}
if (typeof module !== 'undefined') module.exports = { buildModel, stepInfo, parseStageOrder, selectionSets, num, toDateKey, daysBetween, addDays, fmtDate, buildTimeline, detailFor, presetRange, inRange };
