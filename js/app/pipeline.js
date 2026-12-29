/**
 * Berechnungsablauf: Route berechnen bzw. erzeugen, anzeigen und schrittweise ergänzen.
 *
 *   Grundroute ─▶ (Mehrtagestour: Unterkünfte, Route durch sie) ─▶ (Verpflegungsstopps, Route durch sie)
 *                                                                  ─▶ (Feiertage angewendet, ggf. neu geplant)
 *
 * Nach jedem Schritt wird die Route angezeigt, sie ist also nutzbar, bevor die Suche nach Unterkünften
 * oder Stopps fertig ist. Jeder Schritt liefert eine *neue* Route, die die vorige behält (route.origin,
 * route.base – siehe CLAUDE.md). Eine neue Berechnung bricht die laufende ab; AbortError wird still
 * verschluckt.
 */
import { route, variantRoute, onRoutingNotice } from '../routing/index.js';
import { generateLoop, generateOneWay } from '../generators.js';
import { addStops, holidayContext, applyHolidays } from '../stops.js';
import { warmRoute } from '../poiTiles.js';
import { announce } from '../announce.js';
import { isMultiDayCandidate, planStays, routeThroughStays } from '../stays.js';
import { seededRandom, formatNumber } from '../utils.js';
import { locateOnRoute, insertWaypoints, near } from '../routeGeometry.js';
import { state, emit, provider, routeOpts, departureDate, activeVias, originRoute, activeTrack, loopByTime } from './state.js';
import { setStatus } from './dom.js';
import { map, relayout, drawRouteLine, updateMarkers } from './mapView.js';
import { setPoint, setRoutePoints } from './waypoints.js';
import { routeSummary } from './resultsView.js';
import { checkpoint } from './history.js';
import { sheetCovered, sheetAfterRoute } from './sheetView.js';

let controller = null;
let running = false; // läuft gerade eine Berechnung? (nicht nur: gab es schon eine)

/**
 * Zeitmessung einer Berechnung je Schritt – erscheint in der Browser-Konsole, z. B.
 * „Berechnung: Grundroute 1,2 s · Orte laden 0,3 s · Stopps planen 0,05 s · Route durch Stopps 0,9 s … · gesamt 2,6 s“.
 * Grundlage, um zu entscheiden, wo sich Optimierung lohnt. Nur für fertige (nicht abgebrochene) Berechnungen.
 */
function stopwatch() {
  const t0 = performance.now();
  let last = t0;
  const parts = [];
  const sec = ms => `${formatNumber(ms / 1000, { maximumFractionDigits: ms < 100 ? 2 : 1 })} s`;
  return {
    /** Abschnitt seit der letzten Marke abschließen. */
    mark(label) { const now = performance.now(); parts.push(`${label} ${sec(now - last)}`); last = now; },
    /** Parallel gelaufener Schritt mit eigener Dauer (z. B. Feiertagsprüfung). */
    add(label, ms) { parts.push(`${label} ${sec(ms)} (parallel)`); },
    done() { console.info(`Berechnung: ${[...parts, `gesamt ${sec(performance.now() - t0)}`].join(' · ')}`); },
  };
}

/**
 * Grundroute für die Statusseite der Admins melden (POST /api/route-stats, server/statusApi.mjs): welcher Dienst
 * gerechnet hat, wie lange es dauerte bzw. woran es scheiterte – keine Orte, keine Länge. Daraus sieht der
 * Betreiber den Anteil der Ausweichrouten (Valhalla) und der zu langen Strecken. Ohne Server oder ohne Netz
 * geht die Meldung still verloren; sie bremst nie die Berechnung.
 * @param {Route | null} r @param {number} ms @param {any} [error]
 */
function reportRoute(r, ms, error) {
  let body;
  if (error) {
    const kind = error.tooLong ? 'tooLong' : error.busy ? 'busy'
      : /befahrbare|kein Weg/.test(error.message) ? 'notRoutable' : 'other';
    body = { ms, error: kind };
  } else {
    const servers = [...Object.keys(r.servers || {}), ...(r.fallback ? ['valhalla'] : []), ...(state.provider === 'ors' ? ['ors'] : [])];
    if (!servers.length) return; // z. B. importierte GPX-Strecke: nichts berechnet
    body = { ms, servers };
  }
  fetch(new URL('../../api/route-stats', import.meta.url), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true,
  }).catch(() => {});
}

// Hinweise der Routing-Schicht (z. B. „BRouter ist ausgelastet – neuer Versuch in 2 s …“) während einer Berechnung zeigen –
// nicht bei Anfragen daneben (Navigation, andere Strecken): Dort räumte niemand die Statuszeile wieder auf
onRoutingNotice(text => { if (running && !controller.signal.aborted) setStatus(text, 'loading'); });

/** Laufende Berechnung (inkl. Unterkunfts- und Stoppsuche) abbrechen. */
export function abortCalculation() {
  controller?.abort();
}

// ---------- Anzeige ----------

/**
 * Route auf Karte und im Panel zeigen. Karte und Marker werden hier gesetzt; alles Weitere (Kennzahlen,
 * Höhenprofil, Stopps, Etappen, Speichern …) erledigen die Ansichten über das Ereignis 'route'.
 * @param {Route} r
 * @param {{fit?: boolean}} [options]
 */
export function showRoute(r, { fit = true } = {}) {
  state.route = r;
  drawRouteLine();
  updateMarkers();
  emit('route', r);
  relayout();
  // Erst im nächsten Bild einpassen: Mit der Route erscheint das Höhenprofil, am Handy wächst die Karte (CSS) –
  // sofort eingepasst gälte die alte Kartengröße, und die Route füllte nur einen Teil der Karte
  // Handy: Blatt auf „Kurz“ und die Route darüber einpassen, nicht unter Blatt und Höhenprofil (sheetView.js)
  if (fit) requestAnimationFrame(() => { sheetAfterRoute(); map.invalidateSize(); map.fitRoute(r.coords, { bottom: sheetCovered() }); });
}

/** Route verwerfen – samt Bezug zu einer gespeicherten Route und Mehrtagesplanung. */
export function clearRoute() {
  abortCalculation();
  Object.assign(state, {
    route: null, saved: null, loadedName: null, track: null,
    multiDay: false, stayChoices: [], stageKm: [], staysLoading: false, staysError: null,
  });
  map.setRoute(null);
  setStatus(null);
  emit('route', null);
  updateMarkers();
  relayout();
}

// ---------- Ablauf ----------

/** Ohne Netz? Dann sagt die Fehlermeldung das, statt den technischen Fehler des Dienstes zu zeigen. */
const offline = () => navigator.onLine === false;

/**
 * Berechnung ausführen: `task(signal)` liefert die Grundroute; danach – je nach Einstellung – Mehrtagestour
 * und Verpflegungsstopps. Fehler eines Ergänzungsschritts lassen die bis dahin berechnete Route stehen.
 */
export async function run(task, { loadingText = 'Route wird berechnet …', fit = true } = {}) {
  controller?.abort();
  const ctrl = controller = new AbortController();
  const { signal } = ctrl;
  running = true;
  state.staysLoading = false; // eine abgebrochene Unterkunftssuche darf den Knopf nicht gesperrt lassen
  setStatus(loadingText, 'loading');
  const watch = stopwatch();
  const t0 = performance.now();
  let based = false;
  try {
    let r = await task(signal);
    if (signal.aborted) return;
    watch.mark('Grundroute');
    based = true;
    reportRoute(r, performance.now() - t0);
    setStatus(null);
    showRoute(r, { fit });
    watch.mark('Anzeige');
    warmRoute(r); // Server lädt Orte entlang der Route vor (für Stopps, Suche, Mehrtagestour)

    // Mehrtagestour (nur auf Wunsch): Unterkünfte suchen und die Route durch sie führen
    if (state.multiDay && isMultiDayCandidate(r, state.stays.maxKm)) {
      r = await staysStep(r, ctrl, watch);
      if (!r) return;
    }
    if (!state.supply.enabled) { announce(routeSummary(r)); watch.done(); return; }
    await supplyStep(r, signal, watch);
  } catch (e) {
    if (e.name === 'AbortError') return;
    if (!offline()) console.error(e); // ohne Netz erwartet
    if (!based && !offline()) reportRoute(null, performance.now() - t0, e);
    setStatus(offline() ? 'Ohne Netz lassen sich keine neuen Routen berechnen.' : e.message, 'error');
  } finally {
    if (controller === ctrl) running = false;
  }
}

/**
 * Schritt Mehrtagestour: Unterkünfte suchen, Route durch sie führen und zeigen. → neue Route; bei einem Fehler die
 * bisherige (Stopps werden trotzdem geplant, die Meldung steht im Etappenkasten); null, wenn abgebrochen.
 * @param {Route} r @param {AbortController} ctrl @param {ReturnType<typeof stopwatch>} watch
 */
async function staysStep(r, ctrl, watch) {
  const { signal } = ctrl;
  setStatus('Unterkünfte für die Übernachtungen werden gesucht …', 'loading');
  state.staysLoading = true;
  state.staysError = null;
  emit('stages');
  try {
    const withNights = await withStays(r, signal);
    if (signal.aborted) return null;
    watch.mark('Unterkünfte');
    setStatus(null);
    state.staysLoading = false;
    showRoute(withNights, { fit: false });
    return withNights;
  } catch (e) {
    if (e.name === 'AbortError' || signal.aborted) return null;
    console.error(e);
    state.staysLoading = false;
    state.staysError = `Unterkünfte konnten nicht gesucht werden: ${e.message}`;
    setStatus(state.staysError, 'error');
    emit('stages');
    return r;
  } finally {
    if (controller === ctrl) state.staysLoading = false;
  }
}

/**
 * Schritt Verpflegungsstopps: Die Route steht schon auf der Karte; Stopps werden gesucht und die Route durch sie
 * geführt. Die Feiertagsprüfung läuft parallel – sie ist langsam (Nominatim, 1 Anfrage/s), die Stopps warten nicht
 * auf sie. Meist ist kein Feiertag, dann bekommen die Stopps nur ihre Regionen; sonst wird neu geplant.
 * Fehler hier lassen die Route ohne Stopps stehen.
 * @param {Route} r @param {AbortSignal} signal @param {ReturnType<typeof stopwatch>} watch
 */
async function supplyStep(r, signal, watch) {
  setStatus('Verpflegungsstopps werden gesucht … (die Route ist bereits nutzbar)', 'loading');
  const tHoliday = performance.now();
  const holidays = holidayContext(r, departureDate(), state.bike, signal);
  holidays.catch(() => {}); // ein Abbruch wird unten behandelt
  let holidayMs = null;
  holidays.then(() => { holidayMs = performance.now() - tHoliday; }, () => {});
  try {
    let withStops = await withSupply(r, signal, null, watch.mark);
    if (signal.aborted) return;
    setStatus(null);
    showRoute(withStops, { fit: false });
    watch.mark('Anzeige');
    announce(routeSummary(withStops)); // Screenreader: jetzt ist die Route mit Stopps fertig

    const ctx = await holidays;
    if (signal.aborted) return;
    watch.mark('Warten auf Feiertage');
    watch.add('Feiertagsprüfung', holidayMs ?? 0);
    const annotated = applyHolidays(withStops, ctx);
    if (annotated) { showRoute(annotated, { fit: false }); watch.done(); return; }
    setStatus('Feiertag auf der Strecke – Verpflegungsstopps werden angepasst …', 'loading');
    withStops = await withSupply(r, signal, ctx);
    if (signal.aborted) return;
    watch.mark('Neuplanung wegen Feiertag');
    setStatus(null);
    showRoute(withStops, { fit: false });
    announce(`Wegen eines Feiertags angepasst. ${routeSummary(withStops)}`);
    watch.done();
  } catch (e) {
    if (e.name === 'AbortError' || signal.aborted) return;
    if (!offline()) console.error(e); // ohne Netz erwartet
    setStatus(offline() ? 'Ohne Netz lassen sich keine Stopps planen – die Route selbst ist da.' : e.message, 'error');
  }
}

/**
 * Route (mit oder ohne Übernachtungen, ohne Stopps) um Verpflegungsstopps ergänzen.
 * `holidays`: Ergebnis der Feiertagsprüfung (holidayContext) – ohne wird zunächst ohne Feiertage geplant.
 * `mark`: optional, Zeitmarke je Teilschritt (stopwatch).
 */
function withSupply(base, signal, holidays = null, mark = undefined) {
  return addStops(base, {
    provider: provider(), opts: routeOpts(), bike: state.bike, signal, holidays, mark,
    interval: state.supply.intervalKm * 1000, style: state.supply.style,
    departure: departureDate(),
  });
}

/** Route ohne Übernachtungen und Stopps um Etappen und Unterkünfte ergänzen; merkt sich die Auswahl je Nacht. */
async function withStays(origin, signal) {
  const plan = await planStays(origin, {
    maxKm: state.stays.maxKm, budget: state.stays.budget, groups: state.stays.groups,
    endStay: state.stays.endStay && state.mode !== 'loop', // Rundkurs endet zu Hause
    departure: departureDate(), choices: state.stayChoices, hidden: state.hiddenStays, overrides: state.stageKm, signal,
  });
  state.stayChoices = plan.nights.map(n => n.chosen?.poi.id ?? null);
  state.stageKm = plan.overrides; // nicht mehr passende Anpassungen fallen weg (z. B. auf einer kürzeren Route)
  return routeThroughStays(origin, plan, { provider: provider(), opts: routeOpts(), signal });
}

/** Übernachtungen und Stopps für die aktuelle Route neu planen, ohne die Route selbst neu zu erzeugen. */
export function replanStops() {
  const base = originRoute();
  if (base) run(async () => base, { fit: false, loadingText: 'Wird neu geplant …' });
}

// ---------- Einstiege je Modus ----------

/** A→B: Route über Start, Zwischenstopps und Ziel (ohne Ziel nur die Marker aktualisieren). */
export function calcAB() {
  if (!state.start || !state.end) { updateMarkers(); return; }
  const points = abPoints();
  return run(signal => route(provider(), points, routeOpts(), signal));
}

/** So weit (m) darf ein Zwischenstopp neben einer gewählten anderen Strecke liegen, ohne dass sie verfällt */
const VARIANT_REACH = 1000;

/**
 * Wegpunkte einer A→B-Berechnung: entlang des festen Wegs (GPX, andere Strecke), sonst Start, Zwischenstopps, Ziel.
 * Eine andere Strecke gilt nur, solange die Zwischenstopps an ihr liegen (z. B. ein übernommenes Café). Wer weiter
 * weg einen setzt, will woanders lang – ein Stich dorthin und zurück wäre falsch, also frei neu rechnen.
 */
export function abPoints() {
  const track = activeTrack();
  if (track?.variant && activeVias().some(v => !near(track.coords, v.lat, v.lon, VARIANT_REACH))) state.track = null;
  if (activeTrack()) return alongTrack(track);
  return [state.start, ...activeVias(), state.end].map(offTrack);
}

/**
 * Wegpunkt ohne seine Stelle auf einem festen Weg (Kopie, falls er eine hat) – sonst lieferte route() wieder den Weg.
 * @param {Waypoint} p
 * @returns {Waypoint}
 */
export function offTrack(p) {
  if (!p.trackAt) return p;
  const { trackAt, ...rest } = p;
  return rest;
}

/**
 * Eine andere Strecke übernehmen (alternativesView.js) bzw. mit einer Route ohne `variant` zurück zum Vorschlag.
 * Unterkünfte und Tageslängen gehörten zur vorigen Strecke; Stopps und Etappen werden auf der neuen geplant.
 * @param {Route} r
 */
export function useVariant(r) {
  Object.assign(state, { track: r.variant ? r : null, stayChoices: [], stageKm: [], day: 0 });
  setRoutePoints(r.waypoints[0], r.waypoints.at(-1), state.vias);
  run(async () => r, { fit: false });
}

/** Route aus einem Link mit einer anderen Strecke (linkView.js); gibt es sie nicht mehr, gilt der Vorschlag. */
export function calcVariant(variant) {
  run(async signal => {
    try {
      const r = await variantRoute(provider(), state.start, state.end, routeOpts(), variant, signal);
      if (signal.aborted) return r;
      state.track = r;
      setRoutePoints(r.waypoints[0], r.waypoints.at(-1), state.vias);
      if (!activeVias().length) return r;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      console.info(`Andere Strecke aus dem Link: ${e.message} – rechne den Vorschlag`);
    }
    return route(provider(), abPoints(), routeOpts(), signal);
  });
}

/**
 * Wegpunkte entlang eines importierten Wegs: Start, Stützpunkte, Ziel – die Zwischenstopps dort einsortiert, wo
 * der Weg ihnen am nächsten kommt. Berechnet werden so nur die Abstecher zu den Zwischenstopps.
 */
function alongTrack(track) {
  const vias = activeVias();
  const along = locateOnRoute(track, vias);
  return insertWaypoints({ ...track, waypoints: [state.start, state.end] }, vias.map((point, i) => ({ along: along[i], point })));
}

/** Distanz/Rundkurs: Route mit Wunschlänge in der gewählten (oder gewürfelten) Richtung erzeugen. */
export function generate() {
  if (!state.start) { setStatus('Bitte zuerst einen Startort wählen.', 'error'); return; }
  checkpoint('Route erzeugt'); // „Rückgängig“ führt zur vorigen Variante
  const bearing = state.direction === 'random' ? seededRandom(state.seed)() * 360 : Number(state.direction);
  const generator = state.mode === 'loop' ? generateLoop : generateOneWay;
  return run(signal => generator({
    provider: provider(), start: state.start, distance: state.distanceKm * 1000, bearing, seed: state.seed,
    anyDirection: state.direction === 'random',
    // Rundkurs nach Fahrzeit (Einstellung): Ziel ist die reine Fahrzeit statt der Länge
    duration: loopByTime() ? state.durationMin * 60 : null, bike: state.bike,
    opts: routeOpts(), signal,
    onProgress: i => setStatus(`Suche passende ${state.mode === 'loop' ? 'Schleife' : 'Strecke'} … (Versuch ${i})`, 'loading'),
  }).then(r => {
    // Distanz-Modus: das gefundene Ende als Ziel eintragen
    if (state.mode === 'distance') setPoint('end', r.waypoints[r.waypoints.length - 1], { silent: true });
    return r;
  }));
}

/** Neu berechnen, nachdem sich Fahrrad, Verkehr, EuroVelo oder Dienst geändert haben. */
export function recalc() {
  if (!state.route) return;
  if (state.track?.variant) state.track = null; // andere Strecke der alten Einstellungen
  return state.mode === 'ab' ? calcAB() : generate();
}
