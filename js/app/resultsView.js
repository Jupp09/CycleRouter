/**
 * Ergebnis-Panel: Kennzahlen (Distanz, Höhenmeter, reine Fahrzeit, Ankunft), Tageslicht, Anteil auf Radfernwegen, Routenname,
 * Höhenprofil und die Aufschlüsselung nach Untergrund, Wegtyp bzw. Steigung (samt Einfärbung der Routenlinie)
 * mit der Liste der größten Anstiege.
 */
import { summarize, estimatedShare, longDistanceShare, ferryCrossings } from '../surfaces.js';
import { findClimbs, hasElevation } from '../climbs.js';
import {
  storage, estimateTime, averageSpeed, haversine, indexAtDistance, formatKm, formatM, formatDuration, formatNumber, formatClock, formatWeekday,
  kmValue,
} from '../utils.js';
import { fetchPoisNear } from '../poiTiles.js';
import { dayTimes } from '../timeline.js';
import { daylightNote, daylightToday } from '../sun.js';
import { state, on, defaultName, departureDate, departureFixed, activeBreakdown, selectedStage } from './state.js';
import { $, $$, ui, rowButton, span } from './dom.js';
import { map, elevation, drawRouteLine } from './mapView.js';
import { syncUi } from './controls.js';
import { setSheet } from './sheetView.js';

on('route', r => {
  const summary = $('#route-summary');
  map.showLegend(!!r);
  if (!r) {
    elevation.hide();
    ui.results.hidden = true;
    summary.hidden = true;
    return;
  }
  elevation.show(r, activeBreakdown(r));
  renderBreakdown();
  syncUi(); // Umschalter: zeigt die Einteilung, die für diese Route gilt
  renderStats(r);
  renderSummaryLine(r);
  summary.hidden = false;
  renderDaylight(r);
  renderStation(r);
  // Name einer geöffneten gespeicherten/geteilten Route beibehalten
  ui.routeName.value = state.loadedName ?? defaultName(r);
  ui.results.hidden = false;
});

// Tagesauswahl einer Mehrtagestour (stagesView.js): Kennzahlen, Kurzzeile, Ankunft und Aufschlüsselung für den Tag
on('day', () => {
  const r = state.route;
  if (!r) return;
  renderStats(r);
  renderSummaryLine(r);
  renderDaylight(r);
  renderBreakdown();
});

/** Kurzzeile unter der Karte (nur Handy, CSS) – dort steht das Ergebnis weit unten. Mit gewähltem Tag dessen Zahlen. */
function renderSummaryLine(r) {
  const day = selectedStage(r);
  const dist = day ? day.distance : r.distance, up = day ? day.ascent : r.ascent;
  $('#route-summary-text').textContent = `${day ? `Tag ${day.day}: ` : ''}${formatKm(dist)} · ↑ ${heightText(up, r)} · `
    + formatDuration(day ? day.time : estimateTime(r.distance, r.ascent, state.bike));
}

/**
 * Zum Ergebnis springen (Sprunglink, „Details“ unter der Karte) – per Skript statt href="#results": Ein Anker
 * würde den Routen-Link in der Adresse (#v=1…, linkView.js) überschreiben.
 */
function goToResults(e) {
  e.preventDefault();
  setSheet('full'); // Handy: Ergebnis im ganzen Blatt (sheetView.js)
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  ui.results.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  ui.results.focus({ preventScroll: true });
}
$('.skip-link').addEventListener('click', goToResults);
$('#btn-summary-details').addEventListener('click', goToResults);

/**
 * Kurze Zusammenfassung für Screenreader, wenn eine Berechnung fertig ist (pipeline.js) –
 * z. B. „Route berechnet: 42 km, 310 m Anstieg, Fahrzeit ca. 2 h 5 min, 3 Verpflegungsstopps“.
 */
export function routeSummary(r) {
  const parts = [formatKm(r.distance), `${formatM(r.ascent)} Anstieg`, `Fahrzeit ca. ${formatDuration(estimateTime(r.distance, r.ascent, state.bike))}`];
  if (r.stops?.length) parts.push(`${r.stops.length} ${r.stops.length === 1 ? 'Verpflegungsstopp' : 'Verpflegungsstopps'}`);
  const nights = r.stays?.nights.filter(n => n.chosen).length;
  if (nights) parts.push(`${nights} ${nights === 1 ? 'Übernachtung' : 'Übernachtungen'}`);
  return `Route berechnet: ${parts.join(', ')}`;
}

/**
 * Höhenmeter für Kachel und Kurzzeile. Gezählt wird erst ab 4 m Unterschied (Messrauschen, utils.js) – auf ganz
 * flachen Strecken ergibt das 0, was nach fehlenden Daten aussähe. Dann „< 5 m“ (kurz, passt in die Kachel).
 * Ohne Höhendaten (z. B. GPX-Datei ohne <ele>) „–“.
 */
const heightText = (m, r) => (!hasElevation(r) ? '–' : m > 0 ? formatM(m) : '< 5 m');

/**
 * Welcher BRouter-Server gerechnet hat (route.servers, routing/index.js): der eigene über den CycloRouter-Server
 * (BROUTER_URL) oder brouter.de, bei beiden die Anteile nach Strecke. Ohne Angabe (ORS, importierter Weg, nur Valhalla) weg.
 */
function renderServer(r) {
  const el = $('#routing-server');
  const own = r.servers?.own || 0, pub = r.servers?.['brouter.de'] || 0;
  el.hidden = own + pub <= 0;
  if (el.hidden) return;
  const OWN = 'dem CycloRouter-Server';
  if (!pub) el.textContent = `Berechnet mit BRouter auf ${OWN}`;
  else if (!own) el.textContent = 'Berechnet mit BRouter auf brouter.de';
  else {
    const pctOwn = Math.round(own / (own + pub) * 100);
    el.textContent = `Berechnet mit BRouter: ${pctOwn} % auf ${OWN}, ${100 - pctOwn} % auf brouter.de `
      + '(wo der eigene Server ausgelastet war oder ihm Daten fehlten)';
  }
}

/**
 * Fähren auf der Route offen nennen: Wer Rad fahren will, soll nicht erst in der Aufschlüsselung nach Wegtyp
 * entdecken, dass ein Stück mit dem Schiff geht. Mit „Fähren meiden“ bleibt eine Fähre nur, wenn das Ziel ohne
 * sie nicht erreichbar ist (Valhalla meidet sie nur; BRouter und ORS sperren sie).
 */
function renderFerries(r) {
  const el = $('#ferry-share');
  const ferries = ferryCrossings(r);
  el.hidden = !ferries.length;
  if (!ferries.length) return;
  const total = ferries.reduce((sum, f) => sum + f.to - f.from, 0);
  const what = ferries.length === 1
    ? `eine Fährüberfahrt (${formatKm(total)} ab km ${formatNumber(Math.round(ferries[0].from / 1000))})`
    : `${ferries.length} Fährüberfahrten (zusammen ${formatKm(total)})`;
  el.textContent = `Enthält ${what}`
    + (state.avoidFerries ? ' – trotz „Fähren meiden“: Ohne Fähre ist das Ziel nicht erreichbar.' : ' – vermeiden lässt sich das unter „Mehr Optionen“: Fähren meiden.');
}

function renderStats(r) {
  // Teilstücke vom Ausweichdienst (routing/index.js): offen sagen, dass die Route anders bewertet wurde
  const fb = $('#routing-fallback');
  fb.hidden = !r.fallback;
  if (r.fallback) {
    fb.textContent = `BRouter war ausgelastet – die Route wurde ganz oder teilweise mit ${r.fallback} berechnet. `
      + 'Valhalla bewertet Wege etwas anders, eine EuroVelo-Bevorzugung gibt es dort nicht. Spätere Berechnungen versuchen es wieder mit BRouter.';
  }
  renderServer(r);
  renderFerries(r);
  // Mit gewähltem Tag (Tagesauswahl) dessen Zahlen
  const day = selectedStage(r);
  $('#stat-dist').textContent = formatKm(day ? day.distance : r.distance);
  $('#stat-up').textContent = heightText(day ? day.ascent : r.ascent, r);
  $('#stat-down').textContent = heightText(day ? day.descent : r.descent, r);
  $('#stat-time').textContent = formatDuration(day ? day.time : estimateTime(r.distance, r.ascent, state.bike));
  $('#stat-time').title = `Ø ${averageSpeed(state.bike)} km/h in der Ebene, Anstiege zusätzlich – einstellbar unter Einstellungen`;

  const ld = longDistanceShare(r);
  const evEl = $('#eurovelo-share');
  // Anzeigen, wenn bevorzugt wurde oder die Route ohnehin nennenswert auf Radfernwegen verläuft
  evEl.hidden = ld == null || (state.eurovelo === 'off' && ld.longDistance / r.distance < 0.05);
  if (!ld) return;
  const pct = d => Math.round(d / r.distance * 100);
  evEl.textContent = `Auf Radfernwegen (EuroVelo/national): ${formatKm(ld.longDistance)} (${pct(ld.longDistance)} %)`
    + (ld.eurovelo ? `, davon direkt als EuroVelo erfasst: ${pct(ld.eurovelo)} %` : '');
  evEl.title = 'In Deutschland verläuft EuroVelo meist über nationale D-Routen und ist in OpenStreetMap oft nur über diese erfasst – '
    + 'deshalb werden beide zusammen gezählt.';
}

/**
 * Tageslicht bei Touren an einem Tag (Mehrtagestouren: je Tag in der Tagesliste, stagesView.js). Ist die Abfahrt
 * sichtbar festgelegt (Verpflegungsstopps oder Mehrtagestour), wird gegen sie geprüft; sonst nur der helle Tag heute.
 */
function renderDaylight(r) {
  const el = $('#daylight');
  const first = r.coords[0], last = r.coords.at(-1);
  const day = !r.stageStarts?.length && departureFixed() ? dayTimes(r, departureDate(), state.bike)[0] : null;
  // Mehrtagestour mit gewähltem Tag: Ankunft dieses Tages (Tageslicht steht in seiner Zeile der Etappenliste)
  const stage = selectedStage(r);
  const arrival = renderArrival(stage ? dayTimes(r, departureDate(), state.bike)[stage.day - 1] : day);
  const note = r.stageStarts?.length ? null
    : day ? daylightNote(day, first, last)
    : daylightToday(first, estimateTime(r.distance, r.ascent, state.bike));
  // Handy, Stufe „Kurz“: die Warnung als kurze Zeile unter den Kennzahlen – sonst sähe man sie erst im ganzen Blatt
  const short = $('#route-summary-warn');
  short.hidden = !note?.warn;
  if (note?.warn) {
    short.textContent = note.overnight ? `Über Nacht – Ankunft ${arrival}` : day ? 'Teil der Fahrt im Dunkeln' : 'Länger als der helle Tag';
  }
  el.hidden = !note;
  // Auch ohne Hinweis zurücksetzen: Eine Warnung der Route an einem Stück bliebe sonst nach dem Aufteilen in Tage
  // stehen, und .day-check:has(.warn) färbte die ganze Etappenliste
  el.classList.toggle('warn', !!note?.warn);
  if (!note) return;
  el.textContent = note.text;
}

/**
 * Kachel „Ankunft“ (inkl. Pausen an den Stopps) – nur mit sichtbar festgelegter Abfahrt und an einem Stück bzw.
 * für den in der Tagesauswahl gewählten Tag; sonst steht die Ankunft je Tag in der Tagesliste. Liegt sie an einem späteren Tag, mit Wochentag,
 * sonst läse sich „03:41“ wie heute Nacht. → der angezeigte Text (ohne Abfahrt leer)
 */
function renderArrival(day) {
  const tile = $('#stat-arrival-tile');
  tile.hidden = !day;
  if (!day) return '';
  const later = day.end.toDateString() !== day.start.toDateString();
  const text = later ? `${formatWeekday(day.end)} ${formatClock(day.end)}` : formatClock(day.end);
  $('#stat-arrival').textContent = text;
  tile.title = 'Ankunft am Ziel inklusive Pausen an den Verpflegungsstopps';
  return text;
}

/** So weit vom Ziel wird ein Bahnhof für die Rückfahrt noch genannt (m). */
const STATION_REACH = 2500;
let stationController = null;

/**
 * A→B: nächster Bahnhof am Ziel, für die Rückfahrt. Nur aus dem Kachel-Cache – die Zeile wartet nie auf Overpass.
 * Fehlen die Kacheln noch, lädt der Server sie im Hintergrund; dann wird ein paar Mal nachgesehen. Keine Ansage.
 */
async function renderStation(r, attempt = 0) {
  const el = $('#station-hint');
  stationController?.abort();
  if (!attempt) el.hidden = true;
  if (state.mode !== 'ab' || !state.end) return;
  const ctrl = stationController = new AbortController();
  const [lat, lon] = r.coords.at(-1), end = { lat, lon };
  let pois;
  try {
    pois = await fetchPoisNear([end], ctrl.signal, ['service'], { cacheOnly: true });
  } catch {
    return; // ohne Daten keine Zeile
  }
  if (ctrl.signal.aborted) return;
  const station = pois.filter(p => p.type === 'station').map(p => ({ p, d: haversine(end, p) }))
    .filter(x => x.d <= STATION_REACH).sort((a, b) => a.d - b.d)[0];
  if (station) {
    el.textContent = `Nächster Bahnhof am Ziel: ${station.p.name || 'Bahnhof'}, ${formatKm(station.d)}`;
    el.hidden = false;
  } else if (!pois.complete && attempt < STATION_RETRY.length) {
    const timer = setTimeout(() => { if (!ctrl.signal.aborted && state.route === r) renderStation(r, attempt + 1); }, STATION_RETRY[attempt]);
    ctrl.signal.addEventListener('abort', () => clearTimeout(timer));
  }
}
/** Wartezeiten bis zum nächsten Blick in den Cache (ms) – ein kalter Overpass-Abruf dauert oft 30 s und mehr. */
const STATION_RETRY = [5000, 15000, 40000];

/** Balken und Legende „Untergrund“, „Wegtyp“ bzw. „Steigung“ mit km und Anteil; dazu die größten Anstiege. */
function renderBreakdown() {
  const r = state.route;
  const box = $('#breakdown');
  const surface = !!r?.segments?.length, grade = !!r && hasElevation(r);
  box.hidden = !surface && !grade;
  if (box.hidden) return;
  // Nur anbieten, wofür die Route Daten hat (importierter Weg ohne Höhen: keine Steigung)
  for (const b of $$('#breakdown-switch button')) b.hidden = b.dataset.value === 'grade' ? !grade : !surface;
  const kind = activeBreakdown(r);
  const day = selectedStage(r); // Tagesauswahl: nur dieser Tag
  renderClimbs(r, kind, day);

  const items = summarize(r, kind, day);
  $('#breakdown-bar').replaceChildren(...items.map(it => {
    const span = document.createElement('span');
    span.style.flex = String(it.share);
    span.style.background = it.color;
    span.title = `${it.label}: ${formatKm(it.distance)}`;
    return span;
  }));
  // Legende ohne Zeilen, die gerundet „0 km“ ergäben (unter 50 m) – im Balken sind sie ohnehin kaum zu sehen
  $('#breakdown-legend').replaceChildren(...items.filter(it => it.distance >= 50).map(it => {
    const li = document.createElement('li');
    const dot = document.createElement('i');
    dot.style.setProperty('--c', it.color);
    if (it.dash) dot.className = it.dash;
    li.append(dot, span('', it.label), span('km', formatKm(it.distance)), span('pct', `${Math.round(it.share * 100)} %`));
    return li;
  }));

  // Untergrund fehlt in OSM oft und wird aus dem Wegtyp geschätzt – das offen sagen
  const hint = $('#breakdown-hint');
  const estimated = surface ? estimatedShare(r) : 0;
  hint.hidden = kind !== 'surface' || estimated < 0.01;
  hint.textContent = `${Math.round(estimated * 100)} % des Untergrunds ist in OpenStreetMap nicht explizit erfasst und aus Straßen- bzw. Wegtyp abgeleitet.`;
}

/**
 * Die größten Anstiege als Liste (nur bei „Steigung“); ein Klick zeigt den Anstieg auf der Karte. Mit `day`
 * ({from, to}, Tagesauswahl) die größten, die an diesem Tag beginnen.
 */
function renderClimbs(r, kind, day = null) {
  const climbs = kind !== 'grade' ? []
    : day ? findClimbs(r, Infinity).filter(c => c.from >= day.from && c.from < day.to)
      .sort((a, b) => b.gain - a.gain).slice(0, 5).sort((a, b) => a.from - b.from)
    : findClimbs(r);
  $('#climbs').hidden = !climbs.length;
  const pct = g => formatNumber(g * 100, { maximumFractionDigits: g < 0.1 ? 1 : 0 });
  $('#climb-list').replaceChildren(...climbs.map(c => {
    const li = document.createElement('li');
    const main = span('main');
    const detail = document.createElement('small');
    detail.textContent = `Ø ${pct(c.mean)} %, bis ${pct(c.max)} %`;
    main.append(span('name', `${formatM(c.gain)} ↑ auf ${formatKm(c.length)}`), detail);
    li.append(rowButton([main, span('km', `km ${kmValue(c.from)}–${kmValue(c.to)}`)],
      () => map.fitSection(r.coords.slice(indexAtDistance(r, c.from), indexAtDistance(r, c.to) + 1))));
    return li;
  }));
}

$('#breakdown-switch').addEventListener('click', e => {
  const value = e.target.closest('button')?.dataset.value;
  if (!value || value === state.breakdown) return;
  state.breakdown = value;
  storage.set('breakdown', value);
  syncUi();
  renderBreakdown();
  drawRouteLine();
  elevation.setKind(activeBreakdown());
});

$('#color-route').addEventListener('change', e => {
  state.colorRoute = e.target.checked;
  storage.set('colorRoute', state.colorRoute);
  drawRouteLine();
});
