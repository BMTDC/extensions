'use strict';

const IDS = Object.freeze({ stage: 'stage', orders: 'orders', split: 'split' }); // = trex encoding ids
const DEFAULTS = Object.freeze({
  title: 'Order flow',
  unit: 'orders',
  stageOrder: 'Hold + Released + Allocated\nPicked + Packed\nReady for shipment\nShipped',  // one stage per line (or ;), top to bottom
  mode: 'cumulative',      // cumulative = orders that reached the stage or later; current = orders currently in the stage
  showConversion: 'true',
  decimals: '0'
});
const SERIES = ['#d20c14', '#545960', '#577dae', '#789070', '#d3985a', '#a2b7d2', '#52634d', '#937029', '#8b080e'];
const SINGLE_BAR = '#545960';

const state = { worksheet: null, settings: { ...DEFAULTS }, fields: {} };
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

function show(which, message) {
  for (const id of ['loading', 'error', 'empty', 'content']) $(id).hidden = id !== which;
  if (which === 'error') $('error').innerHTML = '<strong>Something went wrong</strong><br>' + esc(message || 'Unknown error');
  if (which === 'empty') $('empty').innerHTML = message || emptyHelp();
}

function emptyHelp() {
  return '<strong>Assign your fields</strong><br>' +
    'Drop a stage dimension on <b>Stage</b> and an order count on <b>Orders</b> in the Marks card. ' +
    'Optionally add a dimension on <b>Split (optional)</b>, for example Order Type.';
}

function readSettings() {
  state.settings = { ...DEFAULTS, ...tableau.extensions.settings.getAll() };
}

/* ---------- Pure logic (also used by the tests) ---------- */

function parseStageOrder(text) {
  return String(text || '').split(/[\n;]+/).map(s => s.trim()).filter(Boolean);  // commas are allowed inside a stage name
}

/**
 * rows: [{ stage, value, split }] -> model { stages, splits, skipped }
 * Values are summed per stage (and per split). Rows with a blank stage or a
 * non-numeric value are skipped and counted.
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
    // In a snapshot an order sits in exactly one status, so "reached stage k" = stage k plus every later stage.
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

/* ---------- Rendering ---------- */

function makeFormatters() {
  const d = Math.min(3, Math.max(0, parseInt(state.settings.decimals, 10) || 0));
  const nf = new Intl.NumberFormat('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  return { fmt: n => nf.format(n), pct: x => (x * 100).toFixed(1) + '%' };
}

function render(model) {
  const { fmt, pct } = makeFormatters();
  const { stages, splits } = model;
  const colour = Object.fromEntries(splits.map((s, i) => [s, SERIES[i % SERIES.length]]));
  const cumulative = model.mode === 'cumulative';
  const first = stages[0].total;
  const base = cumulative ? first : stages.reduce((a, s) => a + s.total, 0);
  const max = Math.max(...stages.map(s => s.total));
  const { steps, biggest } = stepInfo(stages);
  const showConv = String(state.settings.showConversion) !== 'false';
  const unit = esc(state.settings.unit);

  $('title').textContent = state.settings.title || DEFAULTS.title;
  $('legend').innerHTML = splits.map(s => `<span><i style="background:${colour[s]}"></i>${esc(s)}</span>`).join('');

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
    const width = s.total > 0 && max > 0 ? Math.max((s.total / max) * 100, 3) : 0;
    let inner;
    if (splits.length && s.total > 0) {
      inner = splits.map(sp => {
        const v = s.parts.get(sp) || 0;
        if (v <= 0) return '';
        return `<div class="seg" style="flex:${v};background:${colour[sp]}" title="${esc(sp)}: ${esc(fmt(v))} (${pct(v / s.total)})"></div>`;
      }).join('');
    } else {
      inner = `<div class="seg" style="flex:1;background:${SINGLE_BAR}"></div>`;
    }
    const share = base > 0 ? pct(s.total / base) + (cumulative ? ' of ' + esc(stages[0].name) : ' of all orders') : '';
    html += `<div class="row">
      <div class="label" title="${esc(s.name)}">${esc(s.name)}</div>
      <div class="track"><div class="bar" style="width:${width}%" title="${esc(s.name)}: ${esc(fmt(s.total))} ${unit}">${inner}</div></div>
      <div class="value"><b>${esc(fmt(s.total))}</b><small>${share}</small></div>
    </div>`;
  });
  $('funnel').innerHTML = html;

  const last = stages[stages.length - 1];
  const parts = [`${stages.length} stage${stages.length === 1 ? '' : 's'}`];
  parts.push(cumulative ? 'each bar counts orders that reached the stage or a later one' : 'each order is counted in its current stage only');
  if (cumulative && stages.length > 1 && first > 0) parts.push(`${esc(last.name)} is ${pct(last.total / first)} of ${esc(stages[0].name)}`);
  if (model.ignored) parts.push(`${model.ignored} stage${model.ignored === 1 ? '' : 's'} not in the stage order ignored`);
  if (model.skipped) parts.push(`${model.skipped} row${model.skipped === 1 ? '' : 's'} ignored (blank stage or non-numeric value)`);
  $('foot').innerHTML = parts.join(' &middot; ');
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
  show('loading');
  try {
    readSettings();
    const spec = await state.worksheet.getVisualSpecificationAsync();
    state.fields = Object.fromEntries(Object.values(IDS).map(id => [id, encodingFieldName(spec, id)]));
    if (!state.fields.stage || !state.fields.orders) return show('empty');

    const data = await state.worksheet.getSummaryDataAsync({ maxRows: 10000, ignoreSelection: true });
    const col = name => name ? data.columns.findIndex(c => c.fieldName === name || c.caption === name) : -1;
    const ix = Object.fromEntries(Object.entries(state.fields).map(([k, v]) => [k, col(v)]));
    if (ix.stage < 0 || ix.orders < 0) throw new Error('The assigned fields were not found in the worksheet data. Re-assign them on the Marks card.');

    const lab = (row, i) => i < 0 ? null : (row[i]?.formattedValue ?? row[i]?.nativeValue ?? row[i]?.value ?? null);
    const val = (row, i) => i < 0 ? null : (row[i]?.nativeValue ?? row[i]?.value ?? null);
    const rows = data.data.map(r => ({ stage: lab(r, ix.stage), value: val(r, ix.orders), split: ix.split >= 0 ? lab(r, ix.split) : null }));

    const model = buildModel(rows, state.settings.stageOrder, state.settings.mode);
    if (!model.stages.length) {
      const hint = rows.length && model.mode === 'cumulative' && model.ignored
        ? 'None of the stages in the data match the Stage order setting. Check the spelling in Configure.'
        : 'The worksheet returned no rows with a stage and a numeric order count. Check the filters.';
      return show('empty', '<strong>No data to show</strong><br>' + esc(hint));
    }
    render(model);
    show('content');
  } catch (e) {
    show('error', e?.message || String(e));
  }
}

async function initialize() {
  try {
    await tableau.extensions.initializeAsync({ configure: openConfig });
    state.worksheet = tableau.extensions.worksheetContent.worksheet;
    state.worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, refresh);
    tableau.extensions.settings.addEventListener(tableau.TableauEventType.SettingsChanged, refresh);
    await refresh();
  } catch (e) {
    show('error', e?.message || String(e));
  }
}

function openConfig() {
  return tableau.extensions.ui
    .displayDialogAsync(new URL('config.html', location.href).href, '', { height: 520, width: 460 })
    .then(refresh)
    .catch(e => { if (e?.errorCode !== tableau.ErrorCodes.DialogClosedByUser) show('error', e?.message || String(e)); });
}

if (typeof document !== 'undefined' && typeof tableau !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initialize);
}
if (typeof module !== 'undefined') module.exports = { buildModel, stepInfo, parseStageOrder, num };
