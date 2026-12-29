/**
 * Fenster „Länge ändern“ einer Mehrtagestour: Länge eines Tages mit einem Schieberegler einstellen; Fahrzeit,
 * Höhenmeter, Ankunft und Tageslicht laufen mit. Die Tage danach teilen sich den Rest (stageTargets in stays.js).
 */
import { MIN_LAST_DAY } from '../stays.js';
import { daylightNote } from '../sun.js';
import {
  indexAtDistance, cumulativeAscent, estimateTime, formatM, formatDuration, formatDayDate, formatClock, formatWeekday,
} from '../utils.js';
import { state, departureDate, originRoute } from './state.js';
import { $, $$ } from './dom.js';
import { replanStops } from './pipeline.js';
import { checkpoint } from './history.js';

/** Bereich des Schiebereglers (km): kürzester Tag; längster Tag – höchstens die Reststrecke minus den letzten Tag. */
const MIN_DAY_KM = 10;
const MAX_DAY_KM = 300;

/** Offenes Fenster: Tag, Längen der Tage bis dahin (km), Start des Tages (m) und Abfahrt – null, wenn zu. */
let dialogDay = null;

/**
 * Fenster für die Länge von Tag `i` (nicht der letzte – der ist immer der Rest). Alle Werte beziehen sich auf die
 * Route ohne Übernachtungen (zwischen den Unterkünften entlang der Route), denn darauf bezieht sich die Anpassung
 * in planStays; die echte Etappe weicht um den Weg zur Unterkunft ab, deshalb steht überall „ca.“.
 */
export function openStageDialog(plan, i) {
  const origin = originRoute();
  const along = k => (k < 0 ? 0 : plan.nights[k].chosen?.along ?? plan.nights[k].target);
  const bases = Array.from({ length: i + 1 }, (_, k) => Math.round((along(k) - along(k - 1)) / 1000));
  const from = along(i - 1);
  // Abfahrt an Tag i wie in timeline(): Kalendertag weiterzählen, gleiche Uhrzeit (nicht + 24 h)
  const start = departureDate();
  const depart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, start.getHours(), start.getMinutes(), start.getSeconds());
  dialogDay = { i, bases, from, origin, depart, fixed: !!plan.fixed[i], asc: cumulativeAscent(origin.coords) };

  $('#stage-dialog-title').textContent = `Tag ${i + 1} · ${formatDayDate(depart)}`;
  const range = $('#stage-km');
  range.min = String(MIN_DAY_KM);
  range.max = String(Math.max(MIN_DAY_KM, Math.min(MAX_DAY_KM, Math.floor((origin.distance - from - MIN_LAST_DAY) / 1000))));
  range.value = String(bases[i]);
  $('#stage-release').hidden = !plan.fixed[i];
  updateStagePreview();
  const dlg = $('#stage-dialog');
  dlg.returnValue = '';
  dlg.showModal();
  range.focus();
}

/** Länge, Fahrzeit, Höhenmeter, Ankunft und Tageslicht für den eingestellten Wert – läuft beim Ziehen mit. */
function updateStagePreview() {
  const d = dialogDay;
  if (!d) return;
  const range = $('#stage-km');
  const km = Number(range.value);
  const to = Math.min(d.origin.distance, d.from + km * 1000);
  const i0 = indexAtDistance(d.origin, d.from), i1 = indexAtDistance(d.origin, to);
  const ascent = Math.max(0, Math.round((d.asc[i1] || 0) - (d.asc[i0] || 0)));
  const time = estimateTime(to - d.from, ascent, state.bike);
  const end = new Date(d.depart.getTime() + time * 1000);
  const sameDay = end.toDateString() === d.depart.toDateString();
  $('#stage-km-value').textContent = `${km} km`;
  $('#stage-time').textContent = `ca. ${formatDuration(time)}`;
  $('#stage-ascent').textContent = `${formatM(ascent)} ↑`;
  $('#stage-arrival').textContent = `ca. ${sameDay ? '' : `${formatWeekday(end)} `}${formatClock(end)}`;
  range.setAttribute('aria-valuetext', `${km} km, Fahrzeit ca. ${formatDuration(time)}`);
  // Tageslicht wie in der Tagesliste: Sonnenaufgang am Start des Tages, Sonnenuntergang am eingestellten Ziel
  const light = daylightNote({ start: d.depart, end }, d.origin.coords[i0], d.origin.coords[i1]);
  const note = $('#stage-daylight');
  note.hidden = !light;
  note.textContent = light?.text ?? '';
  note.classList.toggle('warn', !!light?.warn);
}

$('#stage-km').addEventListener('input', updateStagePreview);
$('#stage-dialog').addEventListener('close', () => {
  const d = dialogDay;
  dialogDay = null;
  if (!d) return;
  const action = $('#stage-dialog').returnValue;
  const km = Number($('#stage-km').value);
  // Unverändert übernommen: nichts tun (ein freier Tag soll dadurch nicht „fest“ werden)
  if (action === 'ok' && km !== d.bases[d.i]) setDayLength(d.i, km, d.bases);
  else if (action === 'release') setDayLength(d.i, null, d.bases);
});

/**
 * Länge von Tag `i` festlegen (km) oder freigeben (null) und neu planen. Beim Festlegen werden die Tage davor
 * auf ihrer jetzigen Länge (`bases`, km) festgehalten: Sonst teilten sich auch die früheren Tage die Strecke
 * neu, und schon gewählte Unterkünfte davor fielen weg. Die Unterkünfte ab dieser Nacht werden neu gewählt –
 * sonst hielten die alten die übrigen Tage auf ihrer bisherigen Länge fest.
 */
function setDayLength(i, km, bases) {
  checkpoint(km == null ? `Länge von Tag ${i + 1} freigegeben` : `Tag ${i + 1} auf ${km} km geändert`);
  const next = [...state.stageKm];
  if (km != null) for (let k = 0; k < i; k++) next[k] ??= bases[k];
  next[i] = km;
  while (next.length && next.at(-1) == null) next.pop();
  state.stageKm = next;
  state.stayChoices.length = Math.min(state.stayChoices.length, i);
  // Sofort sperren (kein Doppelklick auf alte Werte); während der Suche zeigt renderStages den Ladezustand
  for (const b of $$('#stage-list .length-edit')) b.disabled = true;
  replanStops();
}
