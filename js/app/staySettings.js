/** Einstellungen für Mehrtagestouren im Zahnrad-Dialog: km pro Tag, Budget, Unterkunftsarten, Übernachtung am Ziel. */
import { STAY_GROUPS } from '../stays.js';
import { storage, clampInt } from '../utils.js';
import { state } from './state.js';
import { $, $$ } from './dom.js';

$('#stay-types').replaceChildren(...Object.entries(STAY_GROUPS).map(([key, g]) => {
  const label = document.createElement('label');
  label.className = 'check';
  label.innerHTML = `<input type="checkbox" value="${key}"> `; // key: feste Schlüssel aus STAY_GROUPS
  label.append(g.label);
  return label;
}));

/** Dialogfelder aus dem Zustand füllen. */
export function renderStaySettings() {
  $('#stage-max').value = state.stays.maxKm;
  $('#night-budget').value = state.stays.budget;
  $('#end-stay').checked = state.stays.endStay;
  for (const cb of $$('#stay-types input')) cb.checked = state.stays.groups.includes(cb.value);
}

/** Werte aus dem Dialog übernehmen und speichern → true, wenn sich etwas geändert hat. */
export function saveStaySettings() {
  const next = {
    maxKm: clampInt($('#stage-max').value, 30, 300, state.stays.maxKm),
    budget: clampInt($('#night-budget').value, 10, 500, state.stays.budget),
    groups: $$('#stay-types input:checked').map(cb => cb.value),
    endStay: $('#end-stay').checked,
  };
  if (!next.groups.length) next.groups = state.stays.groups; // mindestens eine Art
  const changed = JSON.stringify(next) !== JSON.stringify(state.stays);
  state.stays = next;
  storage.set('stageMaxKm', next.maxKm);
  storage.set('nightBudget', next.budget);
  storage.set('stayTypes', next.groups);
  storage.set('endStay', next.endStay);
  return changed;
}
