/**
 * Mehrtagestouren – nur auf Knopfdruck: Ist die Route deutlich länger als die Tagesetappe, bietet
 * „Als Mehrtagestour planen“ die Aufteilung an. Dann werden je Nacht Unterkünfte vorgeschlagen (Auswahl
 * per Liste) und die Route durch die gewählten geführt. Dazu die Einstellungen im Zahnrad-Dialog
 * (km pro Tag, Budget, Unterkunftsarten, Übernachtung am Ziel). Die Länge eines Tages lässt sich in einem
 * eigenen Fenster mit Schieberegler einstellen (Fahrzeit, Höhenmeter, Ankunft und Tageslicht laufen mit; die
 * Tage danach teilen sich den Rest, stageTargets in stays.js). Jeder Tag lässt sich einzeln als GPX ausgeben
 * und zeigt, ob er bei Tageslicht zu schaffen ist.
 */
import {
  STAY_TYPES, STAY_GROUPS, isMultiDayCandidate, priceLabel, priceLink, websiteOf,
  AVAILABILITY_LABEL, lastConfirmed, stageTargets, MIN_LAST_DAY, shelterFacts, SHELTER_NOTE,
} from '../stays.js';
import { stageStats, dayTimes } from '../timeline.js';
import { daylightNote } from '../sun.js';
import {
  storage, indexAtDistance, cumulativeAscent, estimateTime, formatKm, formatM, formatDuration, formatDayDate,
  formatClock, formatWeekday, osmNoteUrl, clampInt,
} from '../utils.js';
import { state, on, emit, departureDate, originRoute } from './state.js';
import { $, $$, el, span, textLines, externalLink, linkButton, flashStatus, osmLinks, popupBox } from './dom.js';
import { map, drawDayFocus } from './mapView.js';
import { replanStops } from './pipeline.js';
import { openExport } from './exportView.js';
import { setSheet, sheetCovered } from './sheetView.js';
import { checkpoint } from './history.js';
import { syncRideButtons } from './rideView.js';

on('route', renderStages);
on('stages', renderStages);

const FIT_LABEL = { ok: 'im Budget', maybe: 'evtl. im Budget', over: 'über Budget' };

// ---------- Etappen und Nächte ----------

/** Knopf, Zusammenfassung, Tagesliste mit Unterkunftswahl und Unterkunfts-Marker auf der Karte. */
function renderStages() {
  const box = $('#stages');
  $('#day-tabs').hidden = true; // nur mit aufgeteilter Route (renderDayTabs)
  $('#btn-day-prev').hidden = $('#btn-day-next').hidden = true;
  const r = state.route;
  const origin = originRoute();
  const candidate = !!origin && isMultiDayCandidate(origin, state.stays.maxKm);
  box.hidden = !r || (!candidate && !state.multiDay);
  // Wird die Mehrtagestour angeboten, ist sie die Hauptaktion – „GPX exportieren“ tritt dann zurück
  const gpx = $('#btn-gpx');
  gpx.classList.add('primary');
  syncSheetActions(false);
  const plan = r?.stays;
  map.setStays(plan ? stayMarkers(plan) : []);
  if (box.hidden) { state.day = 0; return; }

  renderMultiDayButton(origin, gpx);
  $('#stages-body').hidden = !state.multiDay || !plan;
  if (!plan) { if (!state.staysLoading) state.day = 0; return; } // neue Aufteilung beginnt mit allen Tagen

  const stats = stageStats(r, state.bike);
  const chosen = plan.nights.filter(n => n.chosen);
  const sum = k => chosen.reduce((s, n) => s + n.chosen.price[k], 0);
  const missing = plan.nights.length - chosen.length;
  $('#stages-summary').textContent = `${stats.length} Tage · ${plan.nights.length} ${plan.nights.length === 1 ? 'Nacht' : 'Nächte'}`
    + (chosen.length ? ` · Übernachtungen geschätzt ${sum('min')}–${sum('max')} €` : '')
    + (missing ? ` · für ${missing} ${missing === 1 ? 'Nacht' : 'Nächte'} keine passende Unterkunft gefunden` : '');

  // Gewählter Tag nicht mehr da (weniger Tage nach einer Neuplanung) → alle Tage
  if (state.day > stats.length) state.day = 0;
  const start = departureDate();
  const times = dayTimes(r, start, state.bike);
  // Tageslicht: Sonnenaufgang am Start des Tages, Sonnenuntergang an seinem Ziel
  const lights = stats.map((s, i) => daylightNote(times[i], r.coords[indexAtDistance(r, s.from)], r.coords[indexAtDistance(r, s.to)]));
  const warnings = stats.map((s, i) => dayWarnings(plan.nights[i], lights[i]));
  renderDayTabs(stats, start, warnings);
  renderTourHints(warnings);
  // Handy, Kurzzeile: ‹ › blättern von „alle Tage“ über Tag 1 bis zum letzten Tag
  const prev = $('#btn-day-prev'), next = $('#btn-day-next');
  prev.hidden = next.hidden = false;
  prev.disabled = state.day === 0;
  next.disabled = state.day === stats.length;
  prev.setAttribute('aria-label', state.day > 1 ? `Zurück zu Tag ${state.day - 1}` : 'Zurück zu allen Tagen');
  next.setAttribute('aria-label', `Weiter zu Tag ${Math.min(stats.length, state.day + 1)}`);
  $('#stage-list').replaceChildren(...stats.map((s, i) => dayRow(plan, s, i, start, lights[i], warnings[i])));
}

// ---------- Tagesauswahl ----------

/**
 * Hinweise zu einem Tag: Tageslicht reicht nicht, keine Unterkunft, über Budget, Saison, veraltete Angaben.
 * Sie stehen als Badges im Tag, als Symbol in seiner Kopfzeile und als Punkt an seinem Knopf in der Tagesauswahl.
 * → [{text, warn}] – `warn: false` für Angaben, die nur zur Vorsicht mahnen („evtl. im Budget“).
 */
function dayWarnings(night, light) {
  const out = [];
  if (light?.warn) out.push({ text: DAYLIGHT_SHORT, warn: true });
  const c = night?.chosen;
  if (night && !night.options.length) out.push({ text: 'keine Unterkunft gefunden', warn: true });
  if (c?.fit === 'over') out.push({ text: `über Budget (${state.stays.budget} €)`, warn: true });
  if (c?.fit === 'maybe') out.push({ text: `evtl. über Budget (${state.stays.budget} €)`, warn: false });
  if (c?.open === 'season') out.push({ text: 'Saison prüfen', warn: true });
  if (c?.stale) {
    const year = lastConfirmed(c.poi);
    out.push({ text: year ? `Angaben von ${year} – vorher prüfen` : 'Angaben evtl. veraltet', warn: true });
  }
  return out;
}

const DAYLIGHT_SHORT = 'Tageslicht reicht nicht';

/** Zugeklappt merken, solange die Seite offen ist (aufgeklappt ist der Normalfall) */
let hintsOpen = true;
$('#tour-hints').addEventListener('toggle', e => { hintsOpen = e.target.open; });

/**
 * Alle Hinweise der Tour an einer Stelle über der Liste („3 Hinweise zur Tour“); ein Eintrag wählt seinen Tag,
 * dort stehen die Einzelheiten. Nur echte Warnungen – „evtl. über Budget“ bleibt im Tag.
 */
function renderTourHints(warnings) {
  const box = $('#tour-hints');
  const items = warnings.flatMap((ws, i) => ws.filter(w => w.warn).map(w => ({ day: i + 1, text: w.text })));
  box.hidden = !items.length;
  if (!items.length) return;
  box.open = hintsOpen;
  $('#tour-hints-title').textContent = `${items.length} ${items.length === 1 ? 'Hinweis' : 'Hinweise'} zur Tour`;
  $('#tour-hints-list').replaceChildren(...items.map(h => {
    const b = el('button', 'tour-hint');
    b.type = 'button';
    b.append(span('day', `Tag ${h.day}`), span('text', h.text), span('go', '›'));
    b.lastChild.setAttribute('aria-hidden', 'true');
    if (state.day === h.day) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => setDay(h.day));
    const li = el('li');
    li.append(b);
    return li;
  }));
}

/** Wochentag kurz, z. B. „Sa“ (für die Knöpfe der Tagesauswahl). */
const weekdayShort = d => d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '');

/**
 * Knöpfe „Alle | 1 | 2 | …“ über den Kennzahlen (#day-tabs): Ein Tag zeigt Kennzahlen, Karte, Höhenprofil,
 * Stopps, Wasser, Wetter und Anstiege nur für diesen Tag. Ein Punkt markiert Tage mit Hinweis.
 */
function renderDayTabs(stats, start, warnings) {
  const tabs = $('#day-tabs');
  tabs.hidden = false;
  const make = (day, label, sub, aria, warn) => {
    const b = el('button', warn ? 'has-warn' : '');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.day = String(day);
    const on = state.day === day;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1; // eine Tabulatorstelle (wie radioGroup in dom.js – die Knöpfe entstehen erst hier)
    b.setAttribute('aria-label', aria);
    const small = el('small', '', sub);
    b.append(span('', label), small);
    return b;
  };
  tabs.replaceChildren(
    make(0, 'Alle', `${stats.length} Tage`, `Alle ${stats.length} Tage`, false),
    ...stats.map((s, i) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const warn = warnings[i].some(w => w.warn);
      return make(s.day, String(s.day), weekdayShort(date), `Tag ${s.day}, ${formatDayDate(date)}${warn ? ' – mit Hinweis' : ''}`, warn);
    }),
  );
}

/** Tag in der Tagesauswahl wählen (0 = alle) – die Ansichten folgen über das Ereignis 'day'. */
function setDay(day) {
  if (day === state.day) return;
  state.day = day;
  if (day) openDay = day; // die Zeile des Tags aufgeklappt zeigen
  emit('day');
}

$('#btn-day-prev').addEventListener('click', () => setDay(Math.max(0, state.day - 1)));
$('#btn-day-next').addEventListener('click', () => setDay(Math.min(state.route?.stays?.days ?? 0, state.day + 1)));

$('#day-tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-day]');
  if (b) setDay(Number(b.dataset.day));
});

on('day', () => {
  renderStages();
  // Karte auf den Tag (bzw. die ganze Route) einpassen – nur hier, beim Wechsel durch den Nutzer
  const coords = drawDayFocus() || state.route?.coords;
  if (coords?.length) map.fitRoute(coords, { bottom: sheetCovered() });
});

/** Marker der gewählten Unterkünfte für die Karte. */
function stayMarkers(plan) {
  return plan.nights.filter(n => n.chosen).map(n => ({
    id: n.chosen.poi.id, lat: n.chosen.poi.lat, lon: n.chosen.poi.lon, icon: STAY_TYPES[n.chosen.poi.type].icon, popup: stayPopup(n),
    title: `${n.end ? 'Übernachtung am Ziel' : `Nacht ${n.index + 1}`}: ${n.chosen.poi.name || STAY_TYPES[n.chosen.poi.type].label}`,
  }));
}

/**
 * Knopf „Als Mehrtagestour planen“ / „… aufheben“ samt Fehlerzeile. Wird die Mehrtagestour angeboten, ist sie die
 * Hauptaktion; „GPX exportieren“ (`gpx`) tritt dann zurück.
 */
function renderMultiDayButton(origin, gpx) {
  const { days } = stageTargets(origin.distance, state.stays.maxKm, state.stageKm);
  const btn = $('#btn-multiday');
  btn.disabled = !!state.staysLoading;
  btn.textContent = state.staysLoading
    ? `Unterkünfte für ${days - 1}+ Nächte werden gesucht …`
    : state.multiDay
      ? 'Mehrtagestour aufheben'
      : `Als Mehrtagestour planen (${days} Tage à ca. ${Math.round(origin.distance / days / 1000)} km)`;
  btn.className = state.multiDay && !state.staysLoading ? '' : 'primary';
  gpx.classList.toggle('primary', btn.className !== 'primary');
  syncSheetActions(!state.multiDay && !state.staysLoading);
  // Fehler direkt am Knopf anzeigen (die Statuszeile oben ist auf dem Handy oft nicht im Blick)
  const err = $('#stages-error');
  err.hidden = !state.staysError || state.staysLoading;
  err.textContent = state.staysError || '';
}

/** Aufgeklappte Tageszeile (0 = keine): bleibt beim Neuzeichnen offen, und nur eine ist offen (Akkordeon). */
let openDay = 0;

/** Kleines Warndreieck (statisches SVG) für die Kopfzeile eines Tages. */
function warnIcon() {
  const i = span('warn-icon');
  i.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17v.5"/></svg>';
  return i;
}

/**
 * Eine Tageszeile als einklappbarer Block (<details>): Kopfzeile mit Tag, Datum, Kennzahlen und der Unterkunft
 * danach, bei Hinweisen ein Warnsymbol. Aufgeklappt: Tageslicht, Hinweise als Badges, die Nacht (Auswahlliste,
 * Preis, Links) und „Länge ändern“, „Exportieren …“. Mit gewähltem Tag (Tagesauswahl) steht nur dieser da.
 * @param {any} plan @param {any} s Tag aus stageStats @param {number} i @param {Date} start Abfahrt am ersten Tag
 * @param {{text: string, warn: boolean} | null} light Tageslicht-Hinweis @param {{text: string, warn: boolean}[]} warnings
 */
function dayRow(plan, s, i, start, light, warnings) {
  const li = document.createElement('li');
  li.dataset.day = String(s.day);
  li.hidden = !!state.day && state.day !== s.day;
  const details = document.createElement('details');
  details.className = 'stage';
  details.open = openDay === s.day || state.day === s.day;
  details.addEventListener('toggle', () => {
    if (details.open) {
      openDay = s.day;
      // Akkordeon: die anderen Tage zuklappen (per Skript statt <details name>, das ältere Browser nicht kennen)
      for (const d of $$('#stage-list details.stage')) if (d !== details) d.open = false;
    } else if (openDay === s.day) openDay = 0;
  });

  const summary = document.createElement('summary');
  const num = span('num', String(s.day));
  num.setAttribute('aria-hidden', 'true');
  const head = span('head');
  const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
  const day = span('day');
  // „fest“: Länge vom Nutzer festgelegt (im Fenster „Länge ändern“ wieder freizugeben)
  day.append(span('', `Tag ${s.day} · ${formatDayDate(date)}`),
    el('small', '', `${formatKm(s.distance)} · ${formatM(s.ascent)} ↑ · ca. ${formatDuration(s.time)}${plan.fixed[i] ? ' · fest' : ''}`));
  head.append(day, span('stay-line', stayLine(plan.nights[i])));
  summary.append(num, head);
  if (warnings.some(w => w.warn)) {
    const icon = warnIcon();
    icon.append(span('sr-only', ` – ${warnings.length === 1 ? '1 Hinweis' : `${warnings.length} Hinweise`}`));
    summary.append(icon);
  }
  details.append(summary);

  const body = el('div', 'stage-body');
  if (light) body.append(el('small', 'sun' + (light.warn ? ' warn' : ''), light.text));
  const badges = warnings.filter(w => w.text !== DAYLIGHT_SHORT); // das sagt die Zeile darüber schon
  if (badges.length) {
    const box = el('p', 'badges');
    box.append(...badges.map(w => span('badge' + (w.warn ? ' warn' : ''), w.text)));
    body.append(box);
  }
  // Nacht nach diesem Tag (bzw. am Ziel nach dem letzten Tag)
  const night = plan.nights[i];
  if (night) body.append(renderNight(night));

  const actions = el('div', 'day-links');
  // Der letzte Tag ist immer der Rest der Strecke – seine Länge ergibt sich aus den anderen
  if (i < plan.days - 1) {
    const edit = linkButton('Länge ändern', () => openStageDialog(plan, i));
    edit.classList.add('length-edit');
    edit.setAttribute('aria-label', `Länge von Tag ${s.day} ändern`);
    edit.disabled = !!state.staysLoading;
    actions.append(edit);
  }
  // GPX, FIT und alle Tage auf einmal: im Fenster „Exportieren“, mit diesem Tag vorgewählt
  const exp = linkButton('Exportieren …', () => openExport(s.day));
  exp.classList.add('day-export');
  exp.setAttribute('aria-label', `Tag ${s.day} exportieren`);
  actions.append(exp);
  if (!state.day) {
    const show = linkButton('Nur diesen Tag zeigen', () => setDay(s.day));
    show.setAttribute('aria-label', `Nur Tag ${s.day} zeigen – Karte, Höhenprofil, Stopps und Wetter`);
    actions.append(show);
  }
  body.append(actions);
  details.append(body);
  li.append(details);
  return li;
}

/** Zweite Zeile im Kopf eines Tages: die Unterkunft danach, z. B. „🏨 Hotel Post · ca. 70–110 €“. */
function stayLine(night) {
  if (!night) return 'Ziel';
  const c = night.chosen;
  if (!c) return night.options.length ? 'Unterkunft wählen' : 'Keine Unterkunft gefunden';
  const t = STAY_TYPES[c.poi.type];
  return `${t.icon} ${c.poi.name || t.label} · ${priceLabel(c.price)}${night.end ? ' · am Ziel' : ''}`;
}

// ---------- Fenster „Länge ändern“ ----------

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
function openStageDialog(plan, i) {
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

/**
 * Eine Nacht: Auswahlliste der Unterkünfte, darunter Art, Preis und Umweg (Budget, Saison und veraltete Angaben
 * stehen als Badges am Tag, dayWarnings), „Preis prüfen“ und „Auf der Karte“. Seltenes (Webseite, Fehler melden,
 * Ausblenden) im Menü „⋯“, damit nicht unter jedem Tag fünf Links stehen.
 */
function renderNight(night) {
  const box = document.createElement('div');
  box.className = 'night';
  const label = document.createElement('span');
  label.className = 'meta';
  label.textContent = night.end ? 'Übernachtung am Ziel' : `Übernachtung nach Tag ${night.index + 1}`;
  box.append(label);
  if (!night.options.length) {
    const none = document.createElement('span');
    none.className = 'meta over';
    none.textContent = 'Keine passende Unterkunft bis 3 km neben der Route – km pro Tag oder Unterkunftsarten anpassen.';
    box.append(none);
    return box;
  }
  const select = document.createElement('select');
  select.ariaLabel = label.textContent;
  for (const o of night.options) {
    const opt = document.createElement('option');
    opt.value = o.poi.id;
    opt.textContent = optionLabel(o);
    opt.selected = o === night.chosen;
    select.append(opt);
  }
  select.addEventListener('change', () => {
    state.stayChoices[night.index] = select.value;
    replanStops(); // Route durch die neue Unterkunft führen, Stopps neu planen
  });

  const c = night.chosen;
  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = `${STAY_TYPES[c.poi.type].label} · ${priceLabel(c.price)} · ${formatKm(c.offset)} neben der Route`
    + (c.open === 'open' ? ` · ${AVAILABILITY_LABEL.open}` : '')
    + (c.poi.type === 'shelter' && shelterFacts(c.poi) ? ` · ${shelterFacts(c.poi)}` : '');

  const links = document.createElement('div');
  links.className = 'links';
  links.append(...bookingLinks(night), linkButton('Auf der Karte', () => map.openStay(c.poi.id)), moreMenu(night));
  box.append(select, meta, links);
  return box;
}

/** Menü „⋯“ einer Nacht: Webseite, Fehler melden (Hinweis in OpenStreetMap), Ausblenden. */
function moreMenu(night) {
  const { poi } = night.chosen;
  const menu = el('details', 'more-menu');
  const summary = el('summary', '', '⋯');
  summary.setAttribute('aria-label', 'Weitere Aktionen zur Unterkunft');
  summary.title = 'Weitere Aktionen';
  const list = el('div', 'more-menu-list');
  const web = websiteLink(poi);
  if (web) list.append(web);
  list.append(externalLink('Fehler melden', osmNoteUrl(poi)),
    linkButton('Ausblenden', () => hideStay(night), 'Diese Unterkunft nicht mehr vorschlagen (z. B. existiert nicht oder bietet keine Übernachtung)'));
  menu.append(summary, list);
  // Schließen, wenn der Fokus das Menü verlässt (wie ein Ausklappmenü)
  menu.addEventListener('focusout', e => { if (!menu.contains(/** @type {Node} */ (e.relatedTarget))) menu.open = false; });
  return menu;
}

/** Link „Webseite“ einer Unterkunft (nur http/https; Shelter haben ihre Seite schon als „Infos & Buchung“) oder null. */
function websiteLink(poi) {
  const web = poi.type !== 'shelter' && websiteOf(poi);
  return web && /^https?:[/][/]/i.test(web) ? externalLink('Webseite', web) : null;
}

/** Eintrag der Auswahlliste, z. B. „🏨 Hotel Post 3★ · ca. 70–110 € · 0,8 km“. */
function optionLabel(o) {
  const t = STAY_TYPES[o.poi.type];
  const name = o.poi.name || t.label;
  return `${t.icon} ${name}${o.poi.tags.stars ? ` ${o.poi.tags.stars}★` : ''}${o.poi.count > 1 ? ` (${o.poi.count})` : ''} · ${priceLabel(o.price)} · ${(o.offset / 1000).toFixed(1)} km`
    + `${o.fit === 'over' ? ' · über Budget' : ''}${o.open === 'season' ? ' · Saison prüfen' : ''}${o.stale ? ' · evtl. veraltet' : ''}`;
}

function stayPopup(night) {
  const { poi, price, fit, offset } = night.chosen;
  const box = popupBox(`${STAY_TYPES[poi.type].icon} ${poi.name || STAY_TYPES[poi.type].label}`);
  box.append(...textLines([
    `${night.end ? 'Übernachtung am Ziel' : `Nacht ${night.index + 1}`} · ${formatDayDate(night.date)}`,
    `${STAY_TYPES[poi.type].label}${poi.tags.stars ? ` · ${poi.tags.stars}★` : ''} · ${(offset / 1000).toFixed(1)} km neben der Route`,
    `${priceLabel(price)} – ${FIT_LABEL[fit]}`,
    // Bei Unterkünften meist die Rezeptionszeiten – nur zeigen; fehlende sind keinen Hinweis wert
    ...(poi.tags.opening_hours ? [`Öffnungszeiten: ${poi.tags.opening_hours}`] : []),
    ...(poi.type === 'shelter' ? [shelterFacts(poi), SHELTER_NOTE].filter(Boolean) : []),
  ]), osmLinks(poi, popupLinks(night))); // Preis/Webseite + In OSM ansehen, Bearbeiten, Fehler melden
  return box;
}

/** „Preis prüfen“ (bei Sheltern „Infos & Buchung“) der gewählten Unterkunft → [Link]. */
function bookingLinks(night) {
  const { poi } = night.chosen;
  // Shelter: eine Seite für Infos und Buchung (oft udinaturen.dk), ohne Preissuche; ohne Seite und Namen kein Link
  if (poi.type === 'shelter') {
    const page = priceLink(poi, night);
    return page ? [externalLink('Infos & Buchung', page)] : [];
  }
  return [externalLink('Preis prüfen', priceLink(poi, night))];
}

/** Links im Karten-Popup einer Unterkunft: Preis prüfen und Webseite. */
function popupLinks(night) {
  const web = websiteLink(night.chosen.poi);
  return [...bookingLinks(night), ...(web ? [web] : [])];
}

/** Unterkunft nie wieder vorschlagen (z. B. existiert nicht, keine Übernachtung möglich) – wird mit dem Konto abgeglichen. */
function hideStay(night) {
  const { poi } = night.chosen;
  state.hiddenStays = [...new Set([...state.hiddenStays, poi.id])];
  storage.set('hiddenStays', state.hiddenStays);
  delete state.stayChoices[night.index]; // nächstbeste Unterkunft für diese Nacht wählen
  flashStatus(`„${poi.name || STAY_TYPES[poi.type].label}“ wird nicht mehr vorgeschlagen.`);
  replanStops();
}

/**
 * Handy: die Hauptaktionen unten am Blatt (#sheet-actions) – GPX und, solange angeboten, die Mehrtagestour, dann
 * als Hauptaktion. Sie lösen die Knöpfe im Ergebnis aus; Beschriftung von dort („GPX teilen“ je nach Gerät).
 */
function syncSheetActions(offer) {
  $('#sheet-actions').hidden = !state.route;
  const gpx = $('#btn-sheet-gpx');
  gpx.textContent = $('#btn-gpx').textContent;
  gpx.className = offer ? '' : 'primary';
  $('#btn-sheet-multiday').hidden = !offer;
  syncRideButtons(); // „Losfahren“ steht dort nur ohne das Angebot der Mehrtagestour
}
$('#btn-sheet-gpx').addEventListener('click', () => $('#btn-gpx').click());
$('#btn-sheet-multiday').addEventListener('click', () => {
  $('#btn-multiday').click();
  setSheet('full'); // die Tage und Unterkünfte erscheinen im Ergebnis
  $('#stages').scrollIntoView({ block: 'nearest' });
});

$('#btn-multiday').addEventListener('click', () => {
  state.multiDay = !state.multiDay;
  state.staysError = null;
  if (!state.multiDay) Object.assign(state, { stayChoices: [], stageKm: [] });
  renderStages(); // sofortige Rückmeldung am Knopf
  replanStops();
});


// ---------- Einstellungen (Zahnrad-Dialog) ----------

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
