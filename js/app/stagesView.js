/**
 * Mehrtagestouren – nur auf Knopfdruck: Ist die Route deutlich länger als die Tagesetappe, bietet
 * „Als Mehrtagestour planen“ die Aufteilung an. Dann werden je Nacht Unterkünfte vorgeschlagen (nightView.js)
 * und die Route durch die gewählten geführt. Hier: Knopf, Tagesauswahl, Hinweise zur Tour und die Tagesliste;
 * jeder Tag zeigt, ob er bei Tageslicht zu schaffen ist, und lässt sich einzeln exportieren.
 * Die Länge eines Tages stellt ein eigenes Fenster ein (stageDialog.js), die Vorgaben stehen im
 * Zahnrad-Dialog (staySettings.js).
 */
import { STAY_TYPES, isMultiDayCandidate, priceLabel, lastConfirmed, stageTargets } from '../stays.js';
import { stageStats, dayTimes } from '../timeline.js';
import { daylightNote } from '../sun.js';
import { indexAtDistance, formatKm, formatM, formatDuration, formatDayDate } from '../utils.js';
import { state, on, emit, departureDate, originRoute } from './state.js';
import { $, $$, el, span, linkButton } from './dom.js';
import { map, drawDayFocus } from './mapView.js';
import { replanStops } from './pipeline.js';
import { openExport } from './exportView.js';
import { setSheet, sheetCovered } from './sheetView.js';
import { syncRideButtons } from './rideView.js';
import { openStageDialog } from './stageDialog.js';
import { renderNight, stayMarkers } from './nightView.js';

on('route', renderStages);
on('stages', renderStages);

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
