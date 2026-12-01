'use strict';

const IDS = Object.freeze({ stage: 'stage', orders: 'orders', split: 'split' }); // = trex encoding ids
const DEFAULTS = Object.freeze({
  title: 'Order flow',
  unit: 'orders',
  stageOrder: 'Hold + Released + Allocated\nPicked + Packed\nReady for shipment\nShipped', // one stage per line (or ;), top to bottom
  mode: 'cumulative',      // cumulative = orders that reached the stage or later; current = orders currently in the stage
  showConversion: 'true',
  clickFilter: 'true',     // clicking a stage selects it in Tableau so the dashboard reacts
  decimals: '0'
});
const SERIES = ['#d20c14', '#545960', '#577dae', '#789070', '#d3985a', '#a2b7d2', '#52634d', '#937029', '#8b080e'];

const state = {
  worksheet: null,
  settings: { ...DEFAULTS },
  fields: {},            // encoding id -> field name from the visual spec
  selFields: {},         // encoding id -> column fieldName used for selecting marks
  rows: [],              // [{ stage, value, split }]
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

/**
 * rows: [{ stage, value, split }] -> model { stages, splits, skipped, ignored, mode }
 * Values are summed per stage (and per split). Rows with a blank stage or a
 * non-numeric value are skipped and counted.
 * cumulative: a snapshot counts every order in one status only, so "reached stage k"
 * is stage k plus every later stage.
 */
function buildModel(rows, stageOrderText, mode) {
  const stages = new Map();
  const splits = [];
  let skipped = 0;
  for (const r of rows) {
    const name = r.stage === null || r.stage === undefined ? '' : String(r.stage).trim();
    const v = num(r.value);
    if (!name || v === null) { skipped++; continue; }
    if (!stages.has(name)) stages.set(name, { name, total: 0, parts: new Map() });
    const st = stages.get(name);
    st.total += v;
    if (r.split !== null && r.split !== undefined) {
      const sp = String(r.split).trim() || '(blank)';
      if (!splits.includes(sp)) splits.push(sp);
      st.parts.set(sp, (st.parts.get(sp) || 0) + v);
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
  if (mode === 'cumulative') {
    let run = 0;
    const runParts = new Map();
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      run += s.total;
      for (const [k, v] of s.parts) runParts.set(k, (runParts.get(k) || 0) + v);
      list[i] = { name: s.name, own: s.total, total: run, parts: new Map(runParts) };
    }
  } else {
    list = list.map(s => ({ ...s, own: s.total }));
  }
  return { stages: list, splits, skipped, ignored, mode };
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
    'Optionally add a dimension such as Order type on <b>Split (optional)</b>.';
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
  const rows = allSplits.length ? state.rows.filter(r => !state.hidden.has(keyOf(r))) : state.rows;
  const model = buildModel(rows, state.settings.stageOrder, mode);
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
  const base = cumulative ? first : stages.reduce((a, s) => a + s.total, 0);
  const max = Math.max(...stages.map(s => s.total));
  const { steps, biggest } = stepInfo(stages);
  const unit = esc(state.settings.unit);
  const showConv = String(state.settings.showConversion) !== 'false';
  const interactive = String(state.settings.clickFilter) !== 'false';
  const nextPrev = new Map();

  $('title').textContent = state.settings.title || DEFAULTS.title;
  for (const b of $('modeCtl').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));

  /* KPI tiles */
  const total1 = cumulative ? first : base;
  const lastVal = cumulative ? last.total : last.own;
  const tiles = [];
  tiles.push(kpi('Total orders', 'kpi:total', total1, `${stages.length} stage${stages.length === 1 ? '' : 's'}`, ''));
  tiles.push(kpi(last.name, 'kpi:last', lastVal, base > 0 ? `${pct(lastVal / base)} of ${cumulative ? 'total' : 'all orders'}` : '', cumulative && base > 0 && lastVal === base ? `<span class="chip good">${ICON.good}All shipped</span>` : ''));
  if (cumulative) {
    if (biggest > 0) {
      const stuck = stages[biggest - 1];
      tiles.push(kpi('Biggest bottleneck', 'kpi:third', steps[biggest].drop * 100, `${stuck.name}: ${fmt(stuck.own)} ${state.settings.unit} still here`, `<span class="chip warn">${ICON.warn}Bottleneck</span>`, '%'));
    } else {
      tiles.push(kpi('Biggest bottleneck', 'kpi:third', null, 'No drop-off between stages', ''));
    }
  } else {
    const big = stages.reduce((a, s) => (s.own > a.own ? s : a), stages[0]);
    tiles.push(kpi('Largest stage', 'kpi:third', big.own, big.name, ''));
  }
  $('kpis').innerHTML = tiles.join('');
  for (const el of $('kpis').querySelectorAll('.count')) {
    const key = el.dataset.key, to = Number(el.dataset.to);
    const from = state.prev.has(key) ? state.prev.get(key) : 0;
    if (el.dataset.suffix === '%') {
      el.textContent = to.toFixed(1) + '%';
    } else {
      countUp(el, from, to);
    }
    nextPrev.set(key, to);
  }

  /* Legend (toggle chips) */
  $('legend').innerHTML = allSplits.map(s =>
    `<button type="button" class="chipbtn" data-split="${esc(s)}" aria-pressed="${!state.hidden.has(s)}"><i style="background:${state.colour[s]}"></i>${esc(s)}</button>`).join('');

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
    const share = base > 0 ? pct(s.total / base) + ' of ' + (cumulative ? 'total' : 'all orders') : '';
    const aria = `${s.name}: ${fmt(s.total)} ${state.settings.unit}${base > 0 ? ', ' + pct(s.total / base) : ''}`;
    html += `<div class="row" data-i="${i}" data-name="${esc(s.name)}" tabindex="0" role="button" aria-pressed="false" aria-label="${esc(aria)}">
      <div class="label">${esc(s.name)}</div>
      <div class="track"><div class="bar${cumulative && i === stages.length - 1 ? ' done' : ''}" data-w="${w}" style="width:${startW}%">${inner}</div></div>
      <div class="value"><b class="count" data-key="row:${esc(s.name)}" data-to="${s.total}">${esc(fmt(s.total))}</b><small>${share}</small></div>
    </div>`;
    nextPrev.set('w:' + s.name, w);
  });
  const funnel = $('funnel');
  funnel.innerHTML = html;
  funnel.classList.toggle('clickable', interactive);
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
  if (model.ignored) parts.push(`${model.ignored} stage${model.ignored === 1 ? '' : 's'} not in the stage order ignored`);
  if (model.skipped) parts.push(`${model.skipped} row${model.skipped === 1 ? '' : 's'} ignored (blank stage or non-numeric value)`);
  if (interactive) parts.push('click a stage to filter the dashboard, Ctrl/Cmd-click to add');
  $('foot').innerHTML = parts.join(' &middot; ');

  show('content');
  state.ready = true;
  applySelection();
}

function kpi(label, key, value, sub, chip, suffix) {
  const v = value === null ? '&ndash;' : `<span class="count" data-key="${key}" data-to="${value}"${suffix ? ` data-suffix="${suffix}"` : ''}>${esc(state.fmt(value))}</span>`;
  return `<div class="kpi"><p class="eyebrow" title="${esc(label)}">${esc(label)}</p><div class="kpi-value">${v}</div><div class="kpi-sub" title="${esc(sub)}">${esc(sub)}</div>${chip || ''}</div>`;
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
  h += '</dl>';
  if (m.splits.length && s.total > 0) {
    h += '<hr>';
    for (const sp of m.splits) {
      const v = s.parts.get(sp) || 0;
      h += `<div class="sp${sp === splitName ? ' on' : ''}"><i style="background:${state.colour[sp]}"></i><span>${esc(sp)}</span><span>${esc(fmt(v))}</span><span>${pct(v / s.total)}</span></div>`;
    }
  }
  return h;
}

/* ---------- Selection (click to filter the dashboard) ---------- */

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
}

async function readSelection() {
  try {
    const sel = await state.worksheet.getSelectedMarksAsync();
    state.selection = selectionSets(sel?.data?.[0], [state.fields.stage, state.selFields.stage], [state.fields.split, state.selFields.split]);
  } catch (e) {
    state.selection = { stages: new Set(), splits: new Set() };
  }
  applySelection();
}

async function onSelect(i, splitName, additive) {
  if (String(state.settings.clickFilter) === 'false' || !state.selFields.stage || !state.model) return;
  const stage = state.model.stages[i].name;
  const criteria = [{ fieldName: state.selFields.stage, value: [stage] }];
  if (splitName && state.selFields.split) criteria.push({ fieldName: state.selFields.split, value: [splitName] });
  const sole = state.selection.stages.size === 1 && state.selection.stages.has(stage) &&
    (!splitName || (state.selection.splits.size === 1 && state.selection.splits.has(splitName)));
  try {
    if (sole && !additive) await state.worksheet.clearSelectedMarksAsync();
    else await state.worksheet.selectMarksByValueAsync(criteria, additive ? tableau.SelectionUpdateType.Add : tableau.SelectionUpdateType.Replace);
  } catch (e) {
    toast('Could not select this stage: ' + (e?.message || e));
  }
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
  $('reset').addEventListener('click', async () => {
    try { await state.worksheet.clearSelectedMarksAsync(); } catch (e) { toast('Could not clear the selection: ' + (e?.message || e)); }
  });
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
    state.rows = data.data.map(r => ({ stage: lab(r, ix.stage), value: val(r, ix.orders), split: ix.split >= 0 ? lab(r, ix.split) : null }));
    if (ix.split < 0) state.hidden.clear();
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
    .displayDialogAsync(new URL('config.html', location.href).href, '', { height: 560, width: 460 })
    .then(() => { state.mode = null; return refresh(); })
    .catch(e => { if (e?.errorCode !== tableau.ErrorCodes.DialogClosedByUser) show('error', e?.message || String(e)); });
}

if (typeof document !== 'undefined' && typeof tableau !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initialize);
}
if (typeof module !== 'undefined') module.exports = { buildModel, stepInfo, parseStageOrder, selectionSets, num };
