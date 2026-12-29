import { destination, seededRandom, estimateTime, averageSpeed } from './utils.js';
import { route, withStats } from './routing/index.js';

// Straßen sind länger als die Luftlinie – Startwert für das Verhältnis Route/Geometrie.
const DETOUR = 1.3;
const TOLERANCE = 0.06;
const MAX_ITERATIONS = 5;
/** So viele Formen bzw. Richtungen höchstens, jede weitere mit weniger Versuchen (jeder kostet bis zu 4 Anfragen) */
const MAX_SHAPES = 4;
const MAX_RETRY_ITERATIONS = 3;
/** Mit dieser Abweichung (~15 %) lohnt keine andere Form mehr */
const GOOD_ENOUGH = 0.15;
/** Liegen zu kurz und zu lang so dicht beieinander (Verhältnis der Größen), springt die Länge dazwischen */
const JUMP_RANGE = 1.15;
const MAX_FAILURES = 4;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Standardmaß: Länge der Route in m */
const byDistance = res => res.distance;

/** Abweichung vom Ziel als Verhältnis: halb so lang ist genauso falsch wie doppelt so lang (0 = genau getroffen) */
const deviation = ratio => Math.abs(Math.log(ratio));

/**
 * Wiederholt `attempt(scale, variant)` und passt `scale` an, bis das Maß der Route (`measure`: Länge in m oder
 * Fahrzeit in s) nah genug am Ziel ist. Beide wachsen meist etwa linear mit `scale`, daher die Korrektur im
 * Verhältnis – aber nicht immer: Fällt ein Wegpunkt ans andere Flussufer, springt die Länge um den Umweg zur
 * nächsten Brücke, und mit dieser Form gibt es nichts dazwischen (am Rhein 4 oder 32 km statt 18). Deshalb
 * - bleibt `scale` zwischen dem größten zu kurzen und dem kleinsten zu langen Versuch, statt zu pendeln, und
 * - probiert die Suche eine andere Form (`variant`), wenn dort ein Sprung liegt oder die Versuche verbraucht sind.
 * Auch nach einem Routing-Fehler kommt die nächste Variante. Bei `shapes: 1` bleibt es sonst bei einer Form.
 */
async function iterate(target, initialScale, attempt, { signal, onProgress, measure = byDistance, shapes = MAX_SHAPES }) {
  let best = null, bestOff = Infinity, failures = 0, lastError, count = 0;
  for (let shape = 0; shape < shapes; shape++) {
    let scale = initialScale, low = 0, high = Infinity;
    for (let i = 0; i < (shape ? MAX_RETRY_ITERATIONS : MAX_ITERATIONS) && failures < MAX_FAILURES;) {
      signal?.throwIfAborted();
      onProgress?.(++count);
      let res;
      try {
        res = await attempt(scale, shape + failures);
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        lastError = e;
        failures++;
        low = 0; high = Infinity; // andere Form: Die Grenzen der vorigen gelten nicht
        continue;
      }
      i++;
      const ratio = measure(res) / target, off = deviation(ratio);
      if (off < bestOff) { best = res; bestOff = off; }
      if (Math.abs(ratio - 1) <= TOLERANCE) return best;
      if (ratio < 1) low = Math.max(low, scale); else high = Math.min(high, scale);
      if (bestOff > GOOD_ENOUGH && high / low < JUMP_RANGE) break; // Sprung zwischen zwei fast gleichen Größen
      scale *= clamp(1 / ratio, 0.5, 2);
      if (scale <= low || scale >= high) scale = Math.sqrt(low * high);
    }
    if (bestOff <= GOOD_ENOUGH || failures >= MAX_FAILURES) break;
  }
  if (!best) throw lastError || new Error('Es konnte keine Route gefunden werden.');
  return best;
}

/** Drehung der Richtung je Variante, wenn sie dem Zufall überlassen ist: zuerst gegenüber (weg vom Fluss) */
const TURNS = [0, 180, 90, 270];
const turned = (bearing, variant, anyDirection) => (anyDirection ? bearing + TURNS[variant % TURNS.length] : bearing);

/**
 * Rundkurs: Wegpunkte auf einem Kreis, der durch den Start geht und in Richtung `bearing` liegt.
 * Mit `duration` (s) statt nach Länge nach der reinen Fahrzeit (Tempo in der Ebene plus Anstiege, wie die
 * Fahrzeit im Ergebnis): Startwert ist die Länge, die bei diesem Tempo ohne Anstiege passen würde; die Anstiege
 * der ersten Runde verkürzen sie dann.
 * @param {object} p
 * @param {any} p.provider
 * @param {{lat: number, lon: number}} p.start
 * @param {number} p.distance Wunschlänge in m (ohne `duration`)
 * @param {number} p.bearing
 * @param {number} p.seed
 * @param {any} p.opts
 * @param {AbortSignal} p.signal
 * @param {(i: number) => void} [p.onProgress]
 * @param {number | null} [p.duration] gewünschte reine Fahrzeit in s
 * @param {string} [p.bike] Fahrradtyp für die Fahrzeit
 * @param {boolean} [p.anyDirection] Richtung zufällig: Die Suche darf sie ändern, wenn dort nichts Passendes liegt
 */
export function generateLoop({ provider, start, distance, bearing, seed, opts, signal, onProgress, duration = null, bike = 'trekking', anyDirection = false }) {
  const measure = duration ? res => estimateTime(res.distance, res.ascent, bike) : byDistance;
  const target = duration || distance;
  if (duration) distance = duration / 3600 * averageSpeed(bike) * 1000;
  if (provider.roundTrip) {
    return iterate(target, distance, async (length, variant) =>
      withStats(await provider.roundTrip(start, length, seed + variant, opts, signal), [start]),
    { signal, onProgress, measure, shapes: 1 }); // jede Anfrage belastet das Tageskontingent des Nutzers
  }

  const radius = distance / (2 * Math.PI * DETOUR);
  return iterate(target, radius, (r, variant) => {
    const rng = seededRandom(seed + variant * 7919);
    const towards = turned(bearing, variant, anyDirection);
    const dir = rng() < 0.5 ? 1 : -1;
    const via = [1, 2, 3].map(k => {
      const angle = towards + 180 + dir * (k * 90 + (rng() - 0.5) * 30);
      return { angle, factor: 0.8 + rng() * 0.4 };
    });
    const center = destination(start, towards, r);
    const points = via.map(v => destination(center, v.angle, r * v.factor));
    return route(provider, [start, ...points, start], opts, signal);
  }, { signal, onProgress, measure });
}

/** Start + Distanz: Ziel in passender Luftlinie Richtung `bearing`. */
export function generateOneWay({ provider, start, distance, bearing, seed, opts, signal, onProgress = undefined, anyDirection = false }) {
  return iterate(distance, distance / DETOUR, (airline, variant) => {
    const rng = seededRandom(seed + variant * 7919);
    const end = destination(start, turned(bearing, variant, anyDirection) + (rng() - 0.5) * 30, airline);
    return route(provider, [start, end], opts, signal);
  }, { signal, onProgress });
}
