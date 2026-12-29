/**
 * Bedienelemente der Routenplanung: Fahrradtyp, Modus (Route/Strecke/Rundkurs), Verkehr, EuroVelo,
 * Routing-Dienst, Richtung und Wunschdistanz. `syncUi()` überträgt den Zustand auf alle Schalter und
 * blendet modusabhängige Felder (`data-show`) ein und aus.
 */
import { storage, newSeed, formatDuration } from '../utils.js';
import { state, provider, activeBreakdown, departureFixed, departureLabel, loopByTime, clampDuration } from './state.js';
import { $, $$, ui } from './dom.js';
import { clearRoute, calcAB, generate, recalc } from './pipeline.js';
import { checkpoint } from './history.js';

/** Zustand → Bedienelemente (Schalter, Felder, Hinweise). */
export function syncUi() {
  const check = (sel, attr, key, value) => {
    for (const b of document.querySelectorAll(sel)) b.setAttribute(attr, b.dataset[key] === value);
  };
  check('#bike-switch button', 'aria-checked', 'value', state.bike);
  check('#mode-tabs button', 'aria-checked', 'mode', state.mode);
  showOnly('#bike-switch', 'value', state.visibleBikes, state.bike);
  showOnly('#mode-tabs', 'mode', state.visibleModes, state.mode);
  check('#breakdown-switch button', 'aria-checked', 'value', activeBreakdown());
  for (const n of $$('[data-show]')) n.hidden = !n.dataset.show.split(' ').includes(state.mode);
  // Rundkurs nach Fahrzeit: Fahrzeit-Regler statt Distanz
  if (loopByTime()) $('#distance-field').hidden = true;
  else $('#duration-field').hidden = true;
  const duration = $('#duration-range');
  duration.value = state.durationMin;
  $('#duration-out').textContent = formatDuration(state.durationMin * 60);
  duration.setAttribute('aria-valuetext', formatDuration(state.durationMin * 60));

  $('#color-route').checked = state.colorRoute;
  $('#supply-enabled').checked = state.supply.enabled;
  $('#supply-options').hidden = !state.supply.enabled;
  $('#supply-interval').value = state.supply.intervalKm;
  // Abfahrt gibt es nur im Formular; Stopps und Mehrtagestour zeigen sie als Zeile mit „Abfahrt ändern“ (planView.js)
  for (const t of $$('.departure-text')) t.textContent = departureLabel();
  // Abfahrt im Formular: leer, solange keine festgelegt ist (dann rechnet das Ergebnis mit „jetzt“)
  $('#plan-departure').value = departureFixed() ? state.supply.departure : '';

  // Verkehrsarm gibt es nur für Rennrad bei Diensten, die es unterstützen (BRouter)
  $('#traffic-field').hidden = state.bike !== 'road' || !provider().supportsTraffic;
  $('#traffic').value = state.traffic;
  $('#eurovelo-field').hidden = !provider().supportsEurovelo;
  $('#eurovelo').value = state.eurovelo;
  $('#avoid-ferries').checked = state.avoidFerries;
  $('#provider').value = state.provider;
  $('#direction').value = state.direction;
  ui.range.value = state.distanceKm;
  ui.num.value = state.distanceKm;

  const hint = $('#provider-hint');
  hint.hidden = !(state.provider === 'ors' && state.bike === 'gravel');
  hint.textContent = 'OpenRouteService hat kein Gravel-Profil – es wird das allgemeine Fahrrad-Profil verwendet. Für echte Gravel-Routen BRouter wählen.';

  // „Mehr Optionen“ ist meist zugeklappt: Abweichungen vom Standard in der Überschrift nennen, damit sichtbar
  // bleibt, dass etwas eingestellt ist (nur, was für das aktuelle Fahrrad und den Dienst auch gilt)
  const active = [
    !$('#traffic-field').hidden && state.traffic !== 'normal' && `Verkehr meiden: ${$('#traffic').selectedOptions[0].textContent}`,
    !$('#eurovelo-field').hidden && state.eurovelo !== 'off' && `EuroVelo ${state.eurovelo === 'strong' ? 'stark bevorzugt' : 'bevorzugt'}`,
    state.avoidFerries && 'Fähren meiden',
    state.blocks.length > 0 && `${state.blocks.length} gesperrte ${state.blocks.length === 1 ? 'Stelle' : 'Stellen'}`,
    state.provider !== 'brouter' && $('#provider').selectedOptions[0].textContent,
  ].filter(Boolean);
  $('#more-options-active').textContent = active.length ? ` · ${active.join(' · ')}` : '';
}

/**
 * Nur die in den Einstellungen gewählten Knöpfe eines Umschalters zeigen. Der aktive Wert bleibt sichtbar,
 * auch wenn er ausgeblendet ist (z. B. eine geteilte Route mit anderem Fahrradtyp). Bleibt nur ein Knopf,
 * entfällt der ganze Umschalter – es gibt nichts zu wählen.
 */
function showOnly(sel, key, visible, active) {
  const group = $(sel);
  let shown = 0;
  for (const b of group.querySelectorAll('[role="radio"]')) {
    b.hidden = !visible.includes(b.dataset[key]) && b.dataset[key] !== active;
    if (!b.hidden) shown++;
  }
  group.hidden = shown < 2;
}

/** Fahrradtyp wählen (Umschalter oder Einstellungsdialog) und ggf. neu berechnen. */
export function selectBike(value) {
  if (value && value !== state.bike) setRoutingOption('bike', value);
}

/** Routenart wählen: verwirft die Route; im A→B-Modus wird mit vorhandenem Start/Ziel gleich neu berechnet. */
export function selectMode(mode) {
  if (!mode || mode === state.mode) return;
  state.mode = mode;
  storage.set('mode', mode);
  syncUi();
  clearRoute();
  if (mode === 'ab') calcAB();
}

/**
 * Routing-Einstellungen einer geöffneten (gespeicherten oder geteilten) Route übernehmen und speichern,
 * ohne neu zu berechnen. Fehlende Werte (undefined, null, '') bleiben, wie sie sind.
 */
export function applyRouteSettings(settings) {
  for (const key of ['mode', 'bike', 'traffic', 'eurovelo', 'avoidFerries', 'provider']) {
    const value = settings[key];
    if (value == null || value === '') continue;
    state[key] = value;
    storage.set(key, value);
  }
  syncUi();
}

/** Einstellung übernehmen, speichern und – falls schon eine Route da ist – neu berechnen. */
function setRoutingOption(key, value) {
  state[key] = value;
  storage.set(key, value);
  syncUi();
  recalc();
}

$('#bike-switch').addEventListener('click', e => selectBike(e.target.closest('button')?.dataset.value));
$('#traffic').addEventListener('change', e => setRoutingOption('traffic', e.target.value));
$('#eurovelo').addEventListener('change', e => setRoutingOption('eurovelo', e.target.value));
$('#provider').addEventListener('change', e => setRoutingOption('provider', e.target.value));
$('#avoid-ferries').addEventListener('change', e => setRoutingOption('avoidFerries', e.target.checked));

$('#mode-tabs').addEventListener('click', e => selectMode(e.target.closest('button')?.dataset.mode));

// Richtung gilt nur für die nächste Erzeugung und wird nicht gespeichert
$('#direction').addEventListener('change', e => { state.direction = e.target.value; });

/** Wunschdistanz (5–400 km) aus Schieberegler oder Zahlenfeld. */
function setDistance(km) {
  const v = Math.min(400, Math.max(5, Math.round(Number(km) || state.distanceKm)));
  state.distanceKm = v;
  storage.set('distanceKm', v);
  syncUi();
}
ui.range.addEventListener('input', () => setDistance(ui.range.value));
ui.num.addEventListener('change', () => setDistance(ui.num.value));

/** Wunschfahrzeit für Rundkurse (Minuten, 30 min bis 10 h in Viertelstunden). */
$('#duration-range').addEventListener('input', e => {
  state.durationMin = clampDuration(e.target.value);
  storage.set('durationMin', state.durationMin);
  syncUi();
});

$('#btn-generate').addEventListener('click', generate);
// Schnappschuss vor der neuen Saat: „Rückgängig“ soll auch die alte Saat zurückbringen (sonst erzeugte
// „Route erstellen“ danach die gewürfelte Variante statt der wiederhergestellten)
$('#btn-reroll').addEventListener('click', () => { checkpoint('Neu gewürfelt'); state.seed = newSeed(); generate(); });
