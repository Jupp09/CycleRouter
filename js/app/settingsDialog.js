/**
 * Einstellungsdialog (Zahnrad): Darstellung, sichtbare Fahrradtypen und Routenarten, ORS-Schlüssel, Heimatadresse,
 * Durchschnittsgeschwindigkeit, Rundkurs nach Distanz oder Fahrzeit, Pausenstil, Mehrtagestour
 * und Konto. Die Abschnitte füllen und speichern ihre Felder selbst (homeView, stagesView, accountView);
 * hier wird nur beim Öffnen gefüllt und beim Speichern entschieden, was neu berechnet werden muss.
 */
import { storage, DEFAULT_SPEED, SPEED_MIN, SPEED_MAX, setAverageSpeed, clampInt } from '../utils.js';
import { state, emit, BIKE_LABELS } from './state.js';
import { $, $$ } from './dom.js';
import { showRoute, replanStops, recalc } from './pipeline.js';
import { renderStaySettings, saveStaySettings } from './staySettings.js';
import { openHomeSettings, saveHomeSettings, warmNewHome } from './homeView.js';
import { savedTheme, applyTheme, saveTheme } from './theme.js';
import { STYLES } from '../stops.js';
import { syncUi, selectBike, selectMode } from './controls.js';

// ---------- Durchschnittsgeschwindigkeit ----------
// Gespeichert als km/h oder null (= Standard je Fahrradtyp). Grundlage für Fahrzeit und Ankunftszeiten.

// Regler und Zahlenfeld zeigen denselben Wert; das Zahlenfeld nimmt eine genaue Eingabe an (10–35).
const speedRange = $('#speed-range'), speedNum = $('#speed-num');
let pendingSpeed = null; // Auswahl im Dialog, null = Standard

function renderSpeed() {
  const value = pendingSpeed ?? DEFAULT_SPEED[state.bike];
  speedRange.value = value;
  speedNum.value = value;
  speedRange.setAttribute('aria-valuetext', `${value} km/h${pendingSpeed == null ? `, Standard für ${BIKE_LABELS[state.bike]}` : ''}`);
  $('#speed-default').textContent = `Standard ${BIKE_LABELS[state.bike]}: ${DEFAULT_SPEED[state.bike]}`;
  $('#speed-reset').hidden = pendingSpeed == null;
}

speedRange.addEventListener('input', () => { pendingSpeed = Number(speedRange.value); renderSpeed(); });
// Erst beim Verlassen bzw. Enter übernehmen – beim Tippen von „25“ würde „2“ sonst schon auf 10 hochgesetzt
speedNum.addEventListener('change', () => {
  pendingSpeed = clampInt(speedNum.value, SPEED_MIN, SPEED_MAX, pendingSpeed ?? DEFAULT_SPEED[state.bike]);
  renderSpeed();
});
$('#speed-reset').addEventListener('click', () => { pendingSpeed = null; renderSpeed(); });

setAverageSpeed(storage.get('avgSpeed', null));

/** Fahrzeit und Ankunftszeiten nach geänderter Geschwindigkeit neu berechnen (Route bleibt gleich). */
function refreshTimes() {
  if (!state.route) return;
  if (state.supply.enabled) replanStops(); // Ankunftszeiten bestimmen Öffnungsstatus und Auswahl der Stopps
  else showRoute(state.route, { fit: false });
}

// ---------- Darstellung ----------
// Ein Klick zeigt das Schema sofort (Vorschau); „Abbrechen“ nimmt es zurück.

let pendingTheme = savedTheme();

function renderTheme() {
  for (const b of $$('#theme-switch button')) b.setAttribute('aria-checked', String(b.dataset.value === pendingTheme));
}

$('#theme-switch').addEventListener('click', e => {
  const value = e.target.closest('button')?.dataset.value;
  if (!value) return;
  pendingTheme = value;
  renderTheme();
  applyTheme(value);
});

// ---------- Pausenstil ----------
// Zügig: Supermarkt/Tankstelle, 10 min je Stopp; gemütlich: Café/Bäckerei/Restaurant, keine Tankstellen, 30 min.

let pendingStyle = state.supply.style;
const STYLE_HINTS = {
  fast: `Kurze Stopps, auch an Tankstellen – Supermärkte und Bäckereien bevorzugt. ${STYLES.fast.dwell} min Pause je Stopp.`,
  relaxed: `Zum Verweilen: Cafés, Bäckereien und Restaurants bevorzugt, keine Tankstellen. ${STYLES.relaxed.dwell} min Pause je Stopp.`,
};

function renderStyle() {
  for (const b of $$('#supply-style-switch button')) b.setAttribute('aria-checked', String(b.dataset.value === pendingStyle));
  $('#supply-style-hint').textContent = STYLE_HINTS[pendingStyle] ?? '';
}

$('#supply-style-switch').addEventListener('click', e => {
  const value = e.target.closest('button')?.dataset.value;
  if (!value) return;
  pendingStyle = value;
  renderStyle();
});

// ---------- Rundkurs nach Distanz oder Fahrzeit ----------
// Bei „Fahrzeit“ zeigt das Formular im Modus Rundkurs einen Fahrzeit-Regler statt der Distanz (controls.js),
// und generateLoop richtet die Schleife an der reinen Fahrzeit aus (generators.js).

let pendingLoopBy = state.loopBy;

function renderLoopBy() {
  for (const b of $$('#loop-by-switch button')) b.setAttribute('aria-checked', String(b.dataset.value === pendingLoopBy));
}

$('#loop-by-switch').addEventListener('click', e => {
  const value = e.target.closest('button')?.dataset.value;
  if (!value) return;
  pendingLoopBy = value;
  renderLoopBy();
});

// ---------- Auswahl anpassen ----------
// Welche Fahrradtypen und Routenarten die Umschalter zeigen (synchronisiert über visibleBikes/visibleModes).

const VISIBLE = { bike: '#visible-bikes', mode: '#visible-modes' };
const checkedIn = sel => $$(`${sel} input:checked`).map(cb => cb.value);

/** Das letzte Häkchen einer Gruppe lässt sich nicht entfernen (mindestens eins bleibt sichtbar). */
function lockLast(sel) {
  const boxes = $$(`${sel} input`);
  const on = boxes.filter(cb => cb.checked);
  for (const cb of boxes) cb.disabled = on.length === 1 && cb.checked;
}

function renderVisible() {
  for (const [sel, list] of [[VISIBLE.bike, state.visibleBikes], [VISIBLE.mode, state.visibleModes]]) {
    for (const cb of $$(`${sel} input`)) cb.checked = list.includes(cb.value);
    lockLast(sel);
  }
}
for (const sel of Object.values(VISIBLE)) $(sel).addEventListener('change', () => lockLast(sel));

/**
 * Auswahl speichern. Ist der aktive Fahrradtyp bzw. die aktive Routenart nicht mehr dabei, wird auf den
 * ersten sichtbaren Wert gewechselt (mit Neuberechnung) – sonst bliebe ein unsichtbarer Wert aktiv.
 */
function saveVisible() {
  const bikes = checkedIn(VISIBLE.bike), modes = checkedIn(VISIBLE.mode);
  if (bikes.length) { state.visibleBikes = bikes; storage.set('visibleBikes', bikes); }
  if (modes.length) { state.visibleModes = modes; storage.set('visibleModes', modes); }
  syncUi();
  return {
    bike: state.visibleBikes.includes(state.bike) ? null : state.visibleBikes[0],
    mode: state.visibleModes.includes(state.mode) ? null : state.visibleModes[0],
  };
}

// ---------- Zahlenfelder mit − / + (Mehrtagestour) ----------
// Je Klick 10 km bzw. 10 €, innerhalb der Grenzen des Felds; das Feld selbst nimmt jeden Wert an.

for (const b of $$('#settings-dialog [data-step]')) {
  b.addEventListener('click', () => {
    const input = $(`#${b.dataset.step}`);
    const min = Number(input.min), max = Number(input.max);
    input.value = String(clampInt(Number(input.value || min) + Number(b.dataset.delta), min, max, min));
  });
}

// ---------- ORS-Schlüssel anzeigen ----------
// Zum Prüfen nach dem Einfügen; beim Öffnen ist er wieder verdeckt.

const orsShow = $('#ors-show');
function showKey(show) {
  $('#ors-key').type = show ? 'text' : 'password';
  orsShow.setAttribute('aria-pressed', String(show));
  orsShow.lastChild.textContent = show ? 'Verbergen' : 'Anzeigen';
}
orsShow.addEventListener('click', () => showKey(orsShow.getAttribute('aria-pressed') !== 'true'));

// ---------- Öffnen und Speichern ----------

const dialog = $('#settings-dialog');
// „Abbrechen“ und das Kreuz verwerfen; nur „Speichern“ schickt ab, damit Enter in einem Feld speichert
for (const b of $$('#settings-dialog [data-close]')) b.addEventListener('click', () => dialog.close('cancel'));

$('#btn-settings').addEventListener('click', () => {
  // Der ORS-Schlüssel bleibt im Browser (localStorage) und wird nie mit dem Konto abgeglichen
  $('#ors-key').value = storage.get('orsKey', '');
  showKey(false);
  pendingTheme = savedTheme();
  renderTheme();
  pendingSpeed = storage.get('avgSpeed', null);
  renderSpeed();
  pendingStyle = state.supply.style in STYLES ? state.supply.style : 'fast';
  renderStyle();
  pendingLoopBy = state.loopBy;
  renderLoopBy();
  renderVisible();
  renderStaySettings();
  openHomeSettings();
  dialog.showModal();
  dialog.querySelector('.settings-body').scrollTop = 0;
});

dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'save') {
    applyTheme(savedTheme()); // Vorschau zurücknehmen (Abbrechen oder Esc)
    return;
  }
  saveTheme(pendingTheme);
  storage.set('orsKey', $('#ors-key').value.trim());

  const speedChanged = pendingSpeed !== storage.get('avgSpeed', null);
  if (speedChanged) {
    storage.set('avgSpeed', pendingSpeed);
    setAverageSpeed(pendingSpeed);
  }
  const styleChanged = pendingStyle !== state.supply.style;
  if (styleChanged) {
    state.supply.style = pendingStyle;
    storage.set('supplyStyle', pendingStyle);
  }
  // Gilt für den nächsten Rundkurs („Route erstellen“/„Neu würfeln“); die angezeigte Route bleibt
  if (pendingLoopBy !== state.loopBy) {
    state.loopBy = pendingLoopBy;
    storage.set('loopBy', pendingLoopBy);
    syncUi();
  }
  const staysChanged = saveStaySettings();
  if (state.provider !== 'ors') { // bei ORS berechnet recalc() unten ohnehin neu (der Schlüssel könnte neu sein)
    if (staysChanged && state.multiDay && state.route) replanStops(); // Etappen/Unterkünfte neu planen
    else if (speedChanged) refreshTimes();
    else if (styleChanged && state.supply.enabled && state.route) replanStops(); // andere Stopps, andere Pausen
    else if (staysChanged) emit('stages'); // z. B. Knopf „Als Mehrtagestour planen“ ein-/ausblenden
  }
  const newHome = saveHomeSettings();
  if (state.provider === 'ors') recalc();
  if (newHome) warmNewHome(newHome);
  // Aktiver Typ bzw. aktive Routenart ausgeblendet → auf den ersten sichtbaren wechseln (rechnet selbst neu)
  const fallback = saveVisible();
  if (fallback.mode) selectMode(fallback.mode);
  if (fallback.bike) selectBike(fallback.bike);
});
