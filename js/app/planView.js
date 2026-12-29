/**
 * Eingaben nach dem Berechnen einklappen: Sobald eine Route angezeigt wird, schrumpft das Formular (#plan: Modus,
 * Wegpunkte, Distanz/Richtung, Fahrrad, Mehr Optionen) zu einer Karte mit Fahrrad und Tempo, der Strecke
 * („Köln → Bonn“) und „Ändern“ – das Ergebnis rückt nach oben, statt unter allen Eingaben zu stehen. Darunter
 * bei A → B die Zwischenstopps zum Entfernen und „+ Zwischenstopp“, bei Distanz/Rundkurs „Neu würfeln“, weil man
 * das nach dem Erzeugen oft braucht. Mit festgelegter Abfahrt steht sie neben dem Fahrrad: Das Formular hat das einzige Abfahrtsfeld, Stopps und Mehrtagestour verweisen mit
 * „Abfahrt ändern“ darauf (editDeparture).
 *
 * Hat der Nutzer aufgeklappt, bleibt es offen, bis er wieder einklappt oder die Route gelöscht wird – er ist
 * dann gerade am Ändern, und jede Neuberechnung würde ihm sonst das Formular wegnehmen. Kartenklicks, Marker
 * und Rückgängig wirken auch eingeklappt.
 */
import { state, on, BIKE_LABELS, loopByTime, departureFixed, departureLabel } from './state.js';
import { $, $$, el } from './dom.js';
import { formatDuration, averageSpeed } from '../utils.js';
import { setSheet, sheetState } from './sheetView.js';
import { removeVia } from './waypoints.js';

const plan = $('#plan'), summary = $('#plan-summary'), text = $('#plan-summary-text');
const edit = $('#btn-plan-edit'), reroll = $('#btn-reroll-summary');
let openedByUser = false;

const place = p => (p?.label ? p.label.split(',')[0].trim() : p ? `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}` : '–');

/** Obere, kleine Zeile: Fahrrad, Tempo in der Ebene und – falls festgelegt – die Abfahrt. */
function metaText() {
  return [BIKE_LABELS[state.bike], `${averageSpeed(state.bike)} km/h`, departureFixed() ? departureLabel() : ''].filter(Boolean).join(' · ');
}

function routeText() {
  if (state.mode === 'ab') return [state.start, state.end].map(place).join(' → ');
  const size = loopByTime() ? formatDuration(state.durationMin * 60) : `${state.distanceKm} km`;
  return `${state.mode === 'loop' ? 'Rundkurs' : 'Strecke'} ${size} ab ${place(state.start)}`;
}

/** Zwischenstopps als Chips mit „Entfernen“ (nur A → B; bei Distanz/Rundkurs stecken sie in der Route). */
function renderViaChips() {
  const chips = $('#via-chips');
  const vias = state.mode === 'ab' ? state.vias.map((via, i) => ({ via, i })).filter(v => v.via.lat != null) : [];
  chips.hidden = !vias.length;
  chips.replaceChildren(...vias.map(({ via, i }, n) => {
    const chip = el('li', 'via-chip');
    const name = via.label ? place(via) : 'Zwischenstopp';
    const remove = el('button');
    remove.type = 'button';
    remove.title = 'Zwischenstopp entfernen';
    remove.setAttribute('aria-label', `Zwischenstopp ${n + 1} (${name}) entfernen`);
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    remove.addEventListener('click', () => {
      edit.focus({ preventScroll: true }); // dieser Knopf verschwindet gleich
      removeVia(i);
    });
    chip.append(el('span', '', `${n + 1}. ${name}`), remove);
    return chip;
  }));
}

function render() {
  const route = state.route;
  const collapsed = !!route && !openedByUser;
  const focusInside = plan.contains(document.activeElement);
  plan.hidden = collapsed;
  summary.hidden = !route;
  edit.textContent = collapsed ? 'Ändern' : 'Einklappen';
  edit.setAttribute('aria-expanded', String(!collapsed));
  reroll.hidden = !route || state.mode === 'ab';
  // Aufgeklappt stehen Zwischenstopps und „+ Zwischenstopp“ direkt darunter im Formular
  $('#plan-summary-foot').hidden = !collapsed;
  $('#btn-summary-via').hidden = state.mode !== 'ab';
  $('#sheet-bar-title').textContent = route ? 'Ergebnis' : 'Route planen';
  const headerRoute = $('#brand-route');
  headerRoute.hidden = !route;
  headerRoute.textContent = route ? routeText() : '';
  if (route) {
    text.textContent = routeText();
    $('#plan-summary-meta').textContent = metaText();
    renderViaChips();
  }
  // Fokus nicht im verschwundenen Formular lassen (z. B. nach Enter in der Zielsuche). Am Handy auf den Griff des
  // Blatts: „Ändern“ läge in Stufe „Kurz“ unter dem Bildschirmrand, und Fokus dort öffnete das Blatt wieder ganz
  if (collapsed && focusInside) (sheetState() ? $('#sheet-handle') : edit).focus({ preventScroll: true });
}

on('route', r => {
  if (!r) openedByUser = false;
  render();
});

// Namen von Zwischenstopps kommen oft erst nach der Route (Rückwärtssuche)
on('vias', () => { if (state.route) renderViaChips(); });

edit.addEventListener('click', () => {
  openedByUser = plan.hidden;
  if (openedByUser) setSheet('full'); // Handy: zum Ändern das ganze Blatt
  render();
  if (!plan.hidden) plan.querySelector('[aria-checked="true"], input, button')?.focus({ preventScroll: true });
});
// Aufklappen und gleich die leere Zeile anlegen; sie holt sich den Fokus selbst (waypoints.js)
$('#btn-summary-via').addEventListener('click', () => {
  if (plan.hidden) edit.click();
  $('#btn-add-via').click();
});
reroll.addEventListener('click', () => $('#btn-reroll').click());

/** Formular aufklappen und ins Abfahrtsfeld springen (von „Abfahrt ändern“ bei Stopps und Mehrtagestour). */
export function editDeparture() {
  if (plan.hidden) openedByUser = true;
  setSheet('full');
  render();
  const field = $('#plan-departure');
  field.focus();
  field.scrollIntoView({ block: 'center' });
}
for (const b of $$('.departure-edit')) b.addEventListener('click', editDeparture);
// Abfahrt geändert (setDeparture → syncUi) → Zeile neu, ohne auf eine neue Route zu warten
$('#plan-departure').addEventListener('change', () => queueMicrotask(render));
