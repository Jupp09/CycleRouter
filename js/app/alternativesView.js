/**
 * „Andere Strecken zeigen“: Zu einer A→B-Route bis zu zwei andere Wege des Routing-Diensts holen, mit dem Vorschlag
 * vergleichen (Länge, Höhenmeter, Fahrzeit, wie viel anders verläuft) und einen übernehmen – in der Liste im
 * Ergebnis oder mit einem Klick auf die gestrichelte Linie in der Karte.
 *
 * - „Auswahl behalten, andere ausblenden“ nimmt Liste und Linien weg; die gewählte Strecke bleibt. Gemerkt bleiben sie
 *   trotzdem: Wieder zeigen braucht dann keine Anfrage.
 * - Nur auf Knopfdruck: Jede Strecke ist eine eigene Anfrage, und BRouter rechnet dafür die Standardstrecke mit.
 * - Nur ohne Zwischenstopps: Mit ihnen gäbe es je Teilstück andere Wege, und wer sie setzt, formt die Route selbst.
 * - Eine übernommene Strecke ist ein fester Weg (`variantRoute`), auf dem Stopps und Unterkünfte geplant werden.
 *   Wechselt Fahrrad, Verkehr, Start oder Ziel, gilt wieder der Vorschlag.
 * - Die Liste gilt, solange die angezeigte Route auf einer ihrer Strecken beruht (originRoute(), Objektidentität) –
 *   also auch, wenn Stopps oder Etappen dazukommen oder „Rückgängig“ zu einer von ihnen führt.
 */
import { route, variantRoute, MAX_VARIANTS } from '../routing/index.js';
import { differingShare } from '../routeGeometry.js';
import { estimateTime, formatDuration, formatKm, formatM } from '../utils.js';
import { announce } from '../announce.js';
import { state, on, provider, routeOpts, activeVias, activeTrack, originRoute } from './state.js';
import { $, span } from './dom.js';
import { map } from './mapView.js';
import { offTrack, useVariant } from './pipeline.js';
import { checkpoint } from './history.js';
import { setSheet, sheetCovered, sheetState } from './sheetView.js';

/** Weniger als das anders als eine schon gefundene Strecke: keine Wahl, nur eine andere Straßenseite */
const MIN_DIFFERENCE = 0.05;

/** @type {{r: Route, name: string, share: number}[] | null} gefundene Strecken, die erste ist der Vorschlag */
let found = null;
/** Gefundene Strecken ausgeblendet? */
let hidden = false;
/** Fehlten welche, weil BRouter ausgelastet war? Dann sucht „zeigen“ noch einmal. */
let incomplete = false;
/** @type {{ctrl: AbortController, base: Route} | null} laufende Suche */
let search = null;

const possible = r => !!r && state.mode === 'ab' && !!provider().supportsVariants && !activeVias().length
  && (!originRoute().track || !!activeTrack()?.variant); // importierte GPX-Strecken haben kein „anders“

on('route', () => {
  const base = originRoute();
  if (search && search.base !== base) { search.ctrl.abort(); search = null; }
  if (found && !found.some(f => f.r === base)) { found = null; hidden = false; }
  if (!search) hint(null);
  render();
});

function render() {
  const base = originRoute();
  $('#alternatives').hidden = !possible(state.route);
  const button = $('#btn-alternatives');
  const shown = found && !hidden;
  $('#alternatives-offer').hidden = !!shown;
  button.disabled = !!search;
  button.textContent = search ? 'Suche andere Strecken …' : 'Andere Strecken zeigen';
  $('#alternatives-box').hidden = !shown;
  const list = $('#alternatives-list');
  // Knöpfe behalten, wenn nur die Auswahl wechselt: Der Fokus (Pfeiltasten) bliebe sonst nicht darin
  if (list.childElementCount !== (found?.length ?? 0) || list.dataset.for !== key()) {
    list.replaceChildren(...(found ?? []).map(row));
    list.dataset.for = key();
  }
  found?.forEach((f, i) => {
    const b = list.children[i];
    b.setAttribute('aria-checked', String(f.r === base));
    b.tabIndex = f.r === base ? 0 : -1;
  });
  map.setAlternatives(possible(state.route) && shown
    ? found.filter(f => f.r !== base).map(f => ({ coords: f.r.coords, title: `${f.name}: ${numbers(f.r)}`, onSelect: () => choose(f) }))
    : null);
}

const key = () => (found ?? []).map(f => `${f.name} ${f.r.distance} ${state.bike}`).join('|');
const numbers = r => `${formatKm(r.distance)} · ↑ ${formatM(r.ascent)} · ${formatDuration(estimateTime(r.distance, r.ascent, state.bike))}`;

function row(f) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.append(span('name', f.name), ' ', span('numbers', numbers(f.r) + (f.share ? ` · ${Math.round(f.share * 100)} % anders` : '')));
  b.addEventListener('click', () => choose(f));
  return b;
}

function choose(f) {
  if (f.r === originRoute()) return;
  checkpoint('Andere Strecke gewählt');
  useVariant(f.r);
}

$('#btn-alternatives').addEventListener('click', () => {
  if (!found || incomplete) { find(); return; }
  hidden = false;
  render();
  reveal();
});

$('#btn-alternatives-hide').addEventListener('click', () => {
  hidden = true;
  hint(null);
  render();
  // Fokus nicht im Verschwundenen lassen; am Handy öffnete er das Blatt ganz, die Stufe soll aber bleiben
  const sheet = sheetState();
  $('#btn-alternatives').focus({ preventScroll: true });
  if (sheet) setSheet(sheet);
  $('#alternatives-offer').scrollIntoView({ block: 'nearest' }); // die Liste darüber ist weg, der Inhalt rutscht hoch
  announce('Andere Strecken ausgeblendet');
});

/** Andere Strecken holen. Die angezeigte bleibt dasselbe Objekt, der Rest wird geholt (oder kommt aus dem Speicher). */
async function find() {
  const base = originRoute();
  if (search || !possible(base)) return;
  const ctrl = new AbortController(), { signal } = ctrl;
  const mine = search = { ctrl, base };
  hint(null);
  render();
  const [start, end] = [state.start, state.end].map(offTrack);
  const current = base.variant ?? 0;
  const jobs = Array.from({ length: MAX_VARIANTS + 1 }, (_, v) => (v === current ? Promise.resolve(base)
    : v ? variantRoute(provider(), start, end, routeOpts(), v, signal)
      : route(provider(), [start, end], routeOpts(), signal)));
  const results = await Promise.allSettled(jobs);
  if (search !== mine) return; // inzwischen eine andere Route
  search = null;
  const failed = results.filter(r => r.status === 'rejected').map(r => r.reason);
  const kept = [];
  for (const result of results) {
    if (result.status === 'rejected') continue;
    const r = result.value;
    // Die angezeigte bleibt immer in der Liste
    if (r !== base && [base, ...kept.map(k => k.r)].some(o => differingShare(r, o) < MIN_DIFFERENCE)) continue;
    kept.push({ r, share: kept.length ? differingShare(r, kept[0].r) : 0,
      name: r.variant ? `Andere Strecke ${kept.filter(k => k.r.variant).length + 1}` : 'Vorschlag' });
  }
  const busy = incomplete = failed.some(e => e.busy);
  if (kept.length < 2) {
    hint(navigator.onLine === false ? 'Ohne Netz lassen sich keine anderen Strecken berechnen.'
      : busy ? 'Andere Strecken ließen sich gerade nicht berechnen – BRouter ist ausgelastet. Bitte später noch einmal.'
        : 'Keine andere sinnvolle Strecke gefunden.', true);
    render();
    return;
  }
  found = kept;
  hidden = false;
  render();
  const n = kept.length - 1;
  announce(`${n} andere ${n === 1 ? 'Strecke' : 'Strecken'} gefunden`);
  if (busy) hint('Nicht alle ließen sich berechnen – BRouter ist ausgelastet.');
  reveal();
}

/** Liste und alle Strecken auf der Karte ins Bild holen. */
function reveal() {
  $('#alternatives-list [aria-checked="true"]').focus({ preventScroll: true });
  if (sheetState()) setSheet('half'); // Handy: Karte und Liste zugleich sehen – nach dem Fokus, der das Blatt ganz öffnet
  $('#alternatives-box').scrollIntoView({ block: sheetState() ? 'start' : 'nearest' });
  requestAnimationFrame(() => map.fitRoute(found.flatMap(f => f.r.coords), { bottom: sheetCovered() }));
}

function hint(text, speak = false) {
  const p = $('#alternatives-hint');
  p.hidden = !text;
  p.textContent = text || '';
  if (text && speak) announce(text);
}
