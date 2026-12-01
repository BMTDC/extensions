'use strict';

const DEFAULTS = Object.freeze({
  title: 'Orders per stage',
  unit: 'orders',
  stageOrder: '',
  showConversion: 'true',
  decimals: '0'
});
const $ = id => document.getElementById(id);

function fill(values) {
  $('title').value = values.title;
  $('unit').value = values.unit;
  $('stageOrder').value = values.stageOrder;
  $('decimals').value = values.decimals;
  $('showConversion').checked = String(values.showConversion) !== 'false';
}

async function initialize() {
  try {
    await tableau.extensions.initializeDialogAsync();
    fill({ ...DEFAULTS, ...tableau.extensions.settings.getAll() });
  } catch (e) {
    $('msg').textContent = e?.message || String(e);
  }
  $('reset').addEventListener('click', () => fill(DEFAULTS));
  $('cancel').addEventListener('click', () => tableau.extensions.ui.closeDialog('cancel'));
  $('save').addEventListener('click', save);
}

async function save() {
  const decimals = parseInt($('decimals').value, 10);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 3) {
    $('msg').textContent = 'Decimals must be a whole number between 0 and 3.';
    return;
  }
  try {
    const s = tableau.extensions.settings;
    s.set('title', $('title').value.trim() || DEFAULTS.title);
    s.set('unit', $('unit').value.trim() || DEFAULTS.unit);
    s.set('stageOrder', $('stageOrder').value.trim());
    s.set('decimals', String(decimals));
    s.set('showConversion', String($('showConversion').checked));
    await s.saveAsync();
    tableau.extensions.ui.closeDialog('saved');
  } catch (e) {
    $('msg').textContent = e?.message || String(e);
  }
}

document.addEventListener('DOMContentLoaded', initialize);
