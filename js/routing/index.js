import { brouter } from './brouter.js';
import { ors } from './ors.js';
import { valhalla } from './valhalla.js';
import { nogosParam, relevantBlocks } from './blocks.js';
import { routingNotice } from './notice.js';
import { computeStats, haversine, formatKm } from '../utils.js';
import { mergeSegments } from '../surfaces.js';
import { deriveTurns, fillGaps } from '../routeGeometry.js';

export { onRoutingNotice } from './notice.js';

/** Wählbare Dienste (Einstellungen). Valhalla ist nur Ausweichdienst für BRouter, siehe FALLBACK. */
export const providers = { brouter, ors };

/** Ausweichdienst, wenn ein Dienst ausgelastet ist (nach dessen eigenen neuen Versuchen). */
const FALLBACK = { brouter: valhalla };

/**
 * Lange Teilstücke scheitern nicht an Überlastung, sondern an der Länge: Der eigene Server bricht nach dem
 * Proxy-Timeout ab, brouter.de nach wenigen Sekunden (Watchdog), und Valhalla rechnet höchstens 150 km am
 * Stück. Dann hilft kein neuer Versuch, nur Zwischenstopps – das soll die Meldung sagen.
 */
const FALLBACK_MAX = 150_000;
const tooLongError = (a, b) => Object.assign(new Error(
  `Diese Strecke ist zu lang, um sie am Stück zu berechnen (${formatKm(haversine(a, b))} Luftlinie). `
  + 'Setze einen oder mehrere Zwischenstopps (etwa alle 200–300 km), dann wird die Route in Teilen berechnet.'), { tooLong: true });

/**
 * Langes Teilstück, an dem auch der Ausweichdienst scheitert: Die Länge ist nicht immer der Grund.
 * - „Fähren meiden“ und Ziel auf einer Insel (Bremen → Kopenhagen): BRouter sucht das ganze Festland ab und wird
 *   abgebrochen, bevor er „no track found“ melden kann. Zwischenstopps helfen dann nicht.
 * - Eigener Server ausgefallen (`cause.ownDown`, brouter.js): Er hätte die Strecke geschafft, brouter.de nicht.
 */
function longLegError(a, b, { avoidFerries }, cause) {
  const km = `${formatKm(haversine(a, b))} Luftlinie`;
  if (avoidFerries) {
    return new Error(`Ohne Fähre wurde kein Weg gefunden (${km}) – liegt ein Punkt auf einer Insel? `
      + 'Dann unter „Mehr Optionen“ „Fähren meiden“ ausschalten. Sonst helfen Zwischenstopps (etwa alle 200–300 km).');
  }
  if (cause.ownDown) {
    return Object.assign(new Error('Der CycloRouter-Server ist gerade nicht erreichbar oder ausgelastet, und die Ausweichdienste '
      + `schaffen diese Strecke nicht am Stück (${km}). Versuche es in einer Minute noch einmal oder setze Zwischenstopps.`), { busy: true });
  }
  return tooLongError(a, b);
}

/**
 * Einheitliches Routenergebnis aller Provider:
 * { coords: [[lat, lon, ele]], cum: [m], distance, ascent, descent, waypoints, fallback?, servers? }
 * `fallback`: Name des Ausweichdiensts, falls Teilstücke nicht mit dem gewählten Dienst berechnet wurden.
 * `servers`: Meter je BRouter-Server ({own, 'brouter.de'}), siehe `serverShares`.
 * @param {{coords: Coord[], segments?: Segment[], fallback?: string, servers?: Record<string, number>, turns?: Turn[]}} result
 * @param {Waypoint[]} waypoints
 * @returns {Route}
 */
export function withStats(result, waypoints) {
  return { ...result, ...computeStats(result.coords), waypoints };
}

/**
 * Importierter Weg (GPX) als Route mit `track: true`. Er soll erhalten bleiben, auch wenn Stopps, Unterkünfte
 * oder Zwischenstopps dazukommen: Start und Ziel merken sich ihre Stelle auf dem Weg (`trackAt`), ebenso die
 * Stützpunkte, die `insertWaypoints` (routeGeometry.js) etwa jeden Kilometer setzt. Zwischen zwei solchen Punkten
 * liefert `route()` den Ausschnitt des Wegs, ohne einen Dienst zu fragen – nur die Abstecher werden berechnet.
 * Ohne `segments` gelten Untergrund und Wegtyp als unbekannt.
 * @param {Coord[]} coords
 * @param {Waypoint[]} waypoints
 * @param {Segment[] | null} [segments]
 * @param {Turn[]} [ownTurns] Abbiegehinweise des Diensts (variantRoute); ohne entstehen sie aus der Form
 * @returns {Route}
 */
export function trackRoute(coords, waypoints, segments = null, ownTurns = []) {
  segments = segments?.length ? segments : [{ from: 0, to: coords.length - 1, surface: 'unknown', waytype: 'other' }];
  ({ coords, segments, turns: ownTurns } = fillGaps(coords, segments, ownTurns));
  if (ownTurns.length) trackTurns.set(coords, ownTurns);
  waypoints[0].trackAt = { coords, segments, i: 0 };
  waypoints.at(-1).trackAt = { coords, segments, i: coords.length - 1 };
  const turns = turnsOfTrack(coords);
  return { ...withStats({ coords, segments }, waypoints), ...(turns.length && { turns }), track: true };
}

/** Höchstens so viele andere Strecken: BRouter rechnet für die n-te alle davor mit, brouter.de bricht dann oft ab. */
export const MAX_VARIANTS = 2;

/**
 * Andere Strecke zum selben Ziel (`variant` 1 … MAX_VARIANTS, „alternativeidx“ von BRouter) → Route mit `variant`.
 * Sie ist ein fester Weg wie ein importierter (`trackRoute`, mit den Abbiegehinweisen des Diensts): Neue Teilstücke
 * zu Stopps und Unterkünften rechnet der Dienst sonst wieder nach dem Standard, und die Wahl ginge verloren.
 * Die Wegpunkte sind Kopien, `a` und `b` bleiben ohne `trackAt`. Kein Ausweichdienst: Valhalla kennt sie nicht.
 * @param {any} provider @param {Waypoint} a @param {Waypoint} b @param {any} opts @param {number} variant
 * @param {AbortSignal} signal
 * @returns {Promise<Route>}
 */
export async function variantRoute(provider, a, b, opts, variant, signal) {
  const key = `${legKey(provider, a, b, opts)}|Variante ${variant}`;
  let value = cacheGet(key);
  if (!value) {
    value = await shared(key, s => provider.route([a, b], { ...opts, variant }, s), signal);
    cacheSet(key, value, LEG_TTL);
  }
  const r = trackRoute(value.coords, [{ ...a }, { ...b }], value.segments, value.turns);
  const servers = serverShares([value], r.cum);
  return { ...r, variant, ...(servers && { servers }) };
}

/** Abbiegehinweise je festem Weg: die des Diensts (Variante) oder aus der Form (importiert, `derived`), einmal berechnet */
const trackTurns = new WeakMap();
function turnsOfTrack(coords) {
  if (!trackTurns.has(coords)) trackTurns.set(coords, deriveTurns({ coords, ...computeStats(coords) }));
  return trackTurns.get(coords);
}

/** Liegen beide Punkte in dieser Reihenfolge auf demselben importierten Weg? */
const onTrack = (a, b) => !!a.trackAt && !!b.trackAt && a.trackAt.coords === b.trackAt.coords && b.trackAt.i > a.trackAt.i;

/**
 * Ausschnitt eines festen Wegs als Teilstück (samt dem Teil seiner Segmente). Bei importierten Wegen kommen die
 * Abbiegehinweise aus der Form des ganzen Wegs – so fehlt keine Ecke, die an einer Schnittstelle liegt – und sind
 * `derived` (der FIT-Kurs lässt sie weg, die Navigation nutzt sie); andere Strecken haben die des Diensts. Die
 * Abstecher zu Stopps bringen ihre eigenen mit.
 */
function trackLeg(a, b) {
  const { coords, segments } = a.trackAt, from = a.trackAt.i, to = b.trackAt.i;
  return {
    coords: coords.slice(from, to + 1),
    segments: segments.filter(s => s.to > from && s.from < to)
      .map(s => ({ ...s, from: Math.max(s.from, from) - from, to: Math.min(s.to, to) - from })),
    turns: turnsOfTrack(coords).filter(t => t.i > from && t.i < to).map(t => ({ ...t, i: t.i - from })),
  };
}

/**
 * Route durch `points`. Dienste mit `perLeg` (BRouter, Valhalla) werden Teilstück für Teilstück angefragt
 * (je zwei Wegpunkte), und jedes Teilstück wird für die Sitzung gemerkt: Kommt ein Verpflegungsstopp oder
 * eine Übernachtung hinzu, ändert sich das Tempo oder schaltet man eine Option hin und zurück, sind nur
 * die geänderten Teilstücke neu – das entlastet brouter.de spürbar. ORS rechnet weiter am Stück, weil dort
 * jede Anfrage das Tageskontingent des Nutzers belastet.
 * @param {any} provider Eintrag aus `providers`
 * @param {Waypoint[]} points
 * @param {any} opts routeOpts() (state.js)
 * @param {AbortSignal} signal
 * @returns {Promise<Route>}
 */
export async function route(provider, points, opts, signal) {
  // Importierter Weg: immer Teilstück für Teilstück, auch bei ORS – sonst ginge der Weg verloren
  const perLeg = provider.perLeg || points.some(p => p.trackAt);
  if (!perLeg || points.length < 2) return withStats(await provider.route(points, opts, signal), points);
  const pairs = points.slice(1).map((p, i) => [points[i], p]);
  const legs = await mapLimit(pairs, LEG_CONCURRENCY, ([a, b]) => leg(provider, a, b, opts, signal));
  const result = withStats(joinLegs(legs), points);
  const fallback = legs.find(l => l.fallback)?.fallback;
  if (fallback) result.fallback = fallback;
  const servers = serverShares(legs, result.cum);
  if (servers) result.servers = servers;
  return result;
}

/**
 * Wie viele Meter jeder BRouter-Server berechnet hat (`server` der Teilstücke, brouter.js): {own?, 'brouter.de'?}.
 * Teilstücke vom Ausweichdienst und aus einem importierten Weg zählen nicht. null, wenn kein Teilstück einen Server nennt.
 * Die Indizes folgen `joinLegs`: Jedes weitere Teilstück beginnt am letzten Punkt des vorigen.
 */
function serverShares(legs, cum) {
  const out = {};
  let start = 0;
  for (const l of legs) {
    const end = start + Math.max(0, l.coords.length - 1);
    if (l.server && !l.fallback) out[l.server] = (out[l.server] || 0) + (cum[end] - cum[start]);
    start = end;
  }
  return Object.keys(out).length ? out : null;
}

// ---------- Teilstücke ----------

/** Höchstens so viele Teilstücke gleichzeitig – mehr würde einen ausgelasteten Server weiter belasten. */
const LEG_CONCURRENCY = 2;
const LEG_CACHE_MAX = 400;               // Teilstücke im Speicher (ein 100-km-Stück ≈ 3000 Punkte)
const LEG_TTL = 60 * 60 * 1000;          // OSM-Daten bei BRouter ändern sich höchstens täglich
const FALLBACK_TTL = 5 * 60 * 1000;      // Ausweich-Teilstücke bald wieder mit dem gewählten Dienst versuchen
const BUSY_PAUSE = 60 * 1000;            // so lange nach einem „ausgelastet“ ohne neue Versuche direkt ausweichen

const legCache = new Map();              // schlüssel → {value, expires} (Einfügereihenfolge = LRU)
const inflight = new Map();              // schlüssel → {promise, ctrl, waiters}
const busyUntil = new Map();             // dienst-id → Zeitpunkt

const pointKey = p => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
const legKey = (provider, a, b, { bike, traffic, eurovelo, avoidFerries, blocks }) =>
  `${provider.id}|${bike}|${traffic}|${eurovelo}|${avoidFerries ? 'ohne Fähren' : ''}|${nogosParam(relevantBlocks([a, b], blocks))}|${pointKey(a)}|${pointKey(b)}`;

function cacheGet(key) {
  const hit = legCache.get(key);
  if (!hit) return null;
  legCache.delete(key);
  if (hit.expires < Date.now()) return null;
  legCache.set(key, hit); // nach hinten = zuletzt benutzt
  return hit.value;
}

function cacheSet(key, value, ttl) {
  legCache.delete(key);
  legCache.set(key, { value, expires: Date.now() + ttl });
  while (legCache.size > LEG_CACHE_MAX) legCache.delete(legCache.keys().next().value);
}

/**
 * Gleiche laufende Anfrage teilen: Fragen zwei Berechnungen dasselbe Teilstück an (z. B. Stopps und
 * Übernachtungen, oder eine neue Berechnung, bevor die alte fertig ist), geht nur eine Anfrage hinaus.
 * Abgebrochen wird sie erst, wenn alle Wartenden abgebrochen haben.
 */
function shared(key, factory, signal) {
  let entry = inflight.get(key);
  if (!entry) {
    const ctrl = new AbortController();
    entry = { ctrl, waiters: 0, promise: factory(ctrl.signal) };
    inflight.set(key, entry);
    const done = () => { if (inflight.get(key) === entry) inflight.delete(key); };
    entry.promise.then(done, done);
  }
  entry.waiters++;
  const own = entry;
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      if (--own.waiters === 0) {
        own.ctrl.abort();
        if (inflight.get(key) === own) inflight.delete(key);
      }
      reject(new DOMException('Abgebrochen', 'AbortError'));
    };
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    own.promise.then(
      v => { signal?.removeEventListener('abort', onAbort); resolve(v); },
      e => { signal?.removeEventListener('abort', onAbort); reject(e); },
    );
  });
}

async function leg(provider, a, b, opts, signal) {
  if (onTrack(a, b)) return trackLeg(a, b);
  const key = legKey(provider, a, b, opts);
  const hit = cacheGet(key);
  if (hit) return hit;
  const fallback = FALLBACK[provider.id];
  // Gerade als ausgelastet bekannt: nur ein Versuch, dann gleich ausweichen (sonst 7 s Wartezeit je Teilstück)
  const knownBusy = (busyUntil.get(provider.id) || 0) > Date.now();
  try {
    const value = await shared(key, s => provider.route([a, b], { ...opts, retries: !knownBusy }, s), signal);
    cacheSet(key, value, LEG_TTL);
    return value;
  } catch (e) {
    if (e.name === 'AbortError' || !e.busy || !fallback) throw e;
    busyUntil.set(provider.id, Date.now() + BUSY_PAUSE);
    const fkey = legKey(fallback, a, b, opts);
    const cached = cacheGet(fkey);
    if (cached) return cached;
    routingNotice(`${provider.name} ist ausgelastet – berechne mit ${fallback.name} …`);
    let value;
    try {
      value = { ...await shared(fkey, s => fallback.route([a, b], opts, s), signal), fallback: fallback.name };
    } catch (fe) {
      if (fe.name === 'AbortError') throw fe;
      if (fe.tooLong || haversine(a, b) > FALLBACK_MAX) throw longLegError(a, b, opts, e);
      throw e; // Ausweichdienst geht auch nicht → die ursprüngliche Meldung („BRouter ausgelastet“) zeigen
    }
    cacheSet(fkey, value, FALLBACK_TTL);
    return value;
  }
}

/** Teilstücke aneinanderhängen; Abschnitte (Indizes in coords) werden verschoben und an den Nähten verbunden. */
function joinLegs(legs) {
  const coords = [], segments = [], turns = [];
  for (const l of legs) {
    const offset = coords.length ? coords.length - 1 : 0;
    for (const t of l.turns || []) turns.push({ ...t, i: t.i + offset }); // Abbiegehinweise (BRouter) mitverschieben
    for (let i = coords.length ? 1 : 0; i < l.coords.length; i++) coords.push(l.coords[i]);
    for (const s of l.segments || []) segments.push({ ...s, from: s.from + offset, to: s.to + offset });
  }
  return { coords, segments: mergeSegments(segments), ...(turns.length && { turns }) };
}

/** `fn` für alle Elemente, höchstens `limit` gleichzeitig; Ergebnis in Eingabereihenfolge. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
