/**
 * Gesperrte Stellen (Baustelle, unangenehme Straße): Kreise {lat, lon, radius, label?}, um die der Routing-Dienst
 * herumführt. Hier das Reine: Prüfen gespeicherter Werte, Auswahl je Teilstück, Formate der Dienste und ob eine
 * Route trotzdem hindurchführt. Bedienung in js/app/blocksView.js.
 *
 * Trotzdem hindurch kann sie, wenn Start, Ziel oder ein Zwischenstopp in der Sperre liegt (BRouter lässt die Sperre
 * dann ohne Meldung weg), auf einem importierten Weg (wird nicht berechnet) und bei Valhalla (VALHALLA_PERIMETER).
 */
import { haversine } from '../utils.js';

/** Wählbare Radien (m). 50 m sperrt eine Straße, ohne in der Stadt gleich die Parallelstraße mitzunehmen. */
export const BLOCK_RADII = [25, 50, 100, 250, 500, 1000];
export const DEFAULT_RADIUS = 50;
/** So viele Sperren höchstens – sie stehen alle in der Adresse der Anfrage (Grenze auch in server/brouterProxy.mjs). */
export const MAX_BLOCKS = 50;
/** Valhalla nimmt zusammen höchstens 10 km Umfang an und lehnt sonst die ganze Anfrage ab. */
const VALHALLA_PERIMETER = 9500;
const M_PER_DEG = 111320;

/** ~1 m genau; dieselbe Stelle aus Link und eigener Liste ist so gleich */
const round5 = v => Math.round(v * 1e5) / 1e5;
export const sameBlock = (a, b) => a.lat === b.lat && a.lon === b.lon;

/** Werte aus Speicher, Konto-Abgleich oder Link prüfen: nur gültige Kreise, jede Stelle einmal, höchstens MAX_BLOCKS. */
export function cleanBlocks(list) {
  const out = [];
  for (const b of Array.isArray(list) ? list : []) {
    const lat = round5(Number(b?.lat ?? NaN)), lon = round5(Number(b?.lon ?? NaN));
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) continue;
    const block = { lat, lon, radius: BLOCK_RADII.includes(b.radius) ? b.radius : DEFAULT_RADIUS,
      ...(typeof b.label === 'string' && b.label && { label: b.label.slice(0, 80) }) };
    if (!out.some(o => sameBlock(o, block))) out.push(block);
  }
  return out.slice(0, MAX_BLOCKS);
}

/**
 * Sperren, die für die Strecke durch `points` zählen können: Umweg über sie höchstens doppelte Luftlinie + 50 km.
 * So bleiben gemerkte Teilstücke gültig, wenn anderswo eine Sperre dazukommt, und kein Dienst erfährt die übrigen.
 */
export function relevantBlocks(points, blocks = []) {
  return blocks.filter(b => points.some((p, i) => i > 0
    && haversine(points[i - 1], b) + haversine(b, p) <= 2 * haversine(points[i - 1], p) + 50000));
}

/** BRouter-Parameter `nogos`: „lon,lat,radius|…“ */
export const nogosParam = blocks => blocks.map(b => `${b.lon.toFixed(5)},${b.lat.toFixed(5)},${b.radius}`).join('|');

/** Kreis als geschlossenes Vieleck [[lon, lat], …]; die Ecken liegen etwas außerhalb, damit es den Kreis ganz deckt. */
export function blockRing(b, corners = 16) {
  const r = b.radius / Math.cos(Math.PI / corners);
  const ring = Array.from({ length: corners }, (_, i) => {
    const a = 2 * Math.PI * i / corners;
    return [b.lon + r * Math.cos(a) / (M_PER_DEG * Math.cos(b.lat * Math.PI / 180)), b.lat + r * Math.sin(a) / M_PER_DEG];
  });
  return [...ring, ring[0]];
}

/** Vielecke für Valhalla: kleine zuerst, bis der erlaubte Gesamtumfang erreicht ist. */
export function valhallaRings(blocks) {
  let perimeter = 0;
  return [...blocks].sort((a, b) => a.radius - b.radius)
    .filter(b => (perimeter += 2 * Math.PI * b.radius * 1.03) <= VALHALLA_PERIMETER).map(b => blockRing(b));
}

/** Führt die Linie durch den Kreis? Abstand zu den Strecken zwischen den Punkten, nicht nur zu den Punkten. */
function passes(coords, b) {
  const kx = M_PER_DEG * Math.cos(b.lat * Math.PI / 180);
  const limit = (b.radius * 0.9) ** 2; // Rand gestreift zählt nicht (Rundung der Koordinaten)
  let x0 = 0, y0 = 0;
  for (let i = 0; i < coords.length; i++) {
    const x1 = (coords[i][1] - b.lon) * kx, y1 = (coords[i][0] - b.lat) * M_PER_DEG;
    if (i) {
      const dx = x1 - x0, dy = y1 - y0, len = dx * dx + dy * dy;
      const t = len ? Math.min(1, Math.max(0, -(x0 * dx + y0 * dy) / len)) : 0;
      if ((x0 + t * dx) ** 2 + (y0 + t * dy) ** 2 < limit) return true;
    }
    x0 = x1; y0 = y1;
  }
  return false;
}

/** Sperren, durch die die Route trotzdem führt. */
export const blocksOnRoute = (coords, blocks = []) => blocks.filter(b => passes(coords, b));
