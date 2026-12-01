'use strict';

const DEFAULTS = Object.freeze({
  title: 'Forecast vs Processed', decimals: '0', goodPct: '95', warnPct: '80',
  clickFilter: 'true', showBuffer: 'true', defaultView: 'daily'
});
const $ = id => document.getElementById(id);

function fill(s) {
  $('title').value = s.title;
  $('defaultView').value = s.defaultView === 'cumulative' ? 'cumulative' : 'daily';
  $('decimals').value = s.decimals;
  $('goodPct').value = s.goodPct;
  $('warnPct').value = s.warnPct;
  $('clickFilter').checked = s.clickFilter !== 'false';
  $('showBuffer').checked = s.showBuffer !== 'false';
}

async function save(ev) {
  ev.preventDefault();
  const dec = Number($('decimals').value), good = Number($('goodPct').value), warn = Number($('warnPct').value);
  if (!Number.isInteger(dec) || dec < 0 || dec > 4) return ($('err').textContent = 'Decimals must be a whole number from 0 to 4.');
  if (!Number.isFinite(good) || !Number.isFinite(warn) || good < 0 || warn < 0) return ($('err').textContent = 'Thresholds must be numbers of 0 or more.');
  if (warn > good) return ($('err').textContent = 'The watch threshold cannot be higher than the on-track threshold.');
  const s = tableau.extensions.settings;
  s.set('title', $('title').value.trim() || DEFAULTS.title);
  s.set('defaultView', $('defaultView').value);
  s.set('decimals', String(dec));
  s.set('goodPct', String(good));
  s.set('warnPct', String(warn));
  s.set('clickFilter', String($('clickFilter').checked));
  s.set('showBuffer', String($('showBuffer').checked));
  try { await s.saveAsync(); tableau.extensions.ui.closeDialog('saved'); }
  catch (e) { $('err').textContent = 'Could not save: ' + (e?.message || e); }
}

async function init() {
  try {
    await tableau.extensions.initializeDialogAsync();
    fill({ ...DEFAULTS, ...tableau.extensions.settings.getAll() });
    $('form').addEventListener('submit', save);
    $('reset').addEventListener('click', () => { fill(DEFAULTS); $('err').textContent = ''; });
    $('cancel').addEventListener('click', () => tableau.extensions.ui.closeDialog('cancel'));
  } catch (e) { $('err').textContent = e?.message || String(e); }
}
document.addEventListener('DOMContentLoaded', init);
