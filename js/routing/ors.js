import { storage, haversine } from '../utils.js';
import { blockRing, relevantBlocks } from './blocks.js';
import { ORS_SURFACE, ORS_WAYTYPE, mergeSegments } from '../surfaces.js';

const ENDPOINT = 'https://api.openrouteservice.org/v2/directions';

// ORS kennt kein Gravel-Profil; "cycling-regular" nutzt befestigte und unbefestigte Wege.
const PROFILES = { road: 'cycling-road', gravel: 'cycling-regular', trekking: 'cycling-regular', ebike: 'cycling-electric' };

async function request(bike, body, signal) {
  const key = storage.get('orsKey', '');
  if (!key) throw new Error('Kein OpenRouteService-API-Key hinterlegt. Bitte in den Einstellungen (Zahnrad) eintragen.');

  let res;
  try {
    res = await fetch(`${ENDPOINT}/${PROFILES[bike]}/geojson`, {
      method: 'POST',
      headers: { Authorization: key, 'Content-Type': 'application/json', Accept: 'application/geo+json' },
      // Anweisungen nur für Typ, Straßennamen und Punkt (orsTurns); die Texte baut navigation.js auf Deutsch
      body: JSON.stringify({ elevation: true, instructions: true, extra_info: ['surface', 'waytype'], ...body }),
      signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('OpenRouteService ist nicht erreichbar. Internetverbindung prüfen.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error('OpenRouteService lehnt den API-Key ab. Bitte in den Einstellungen prüfen.');
    if (res.status === 429) throw new Error('OpenRouteService-Kontingent erschöpft – bitte später erneut versuchen.');
    const msg = data.error?.message || data.error || res.statusText;
    if (data.error?.code === 2010) throw new Error('Ein Punkt liegt zu weit von einem befahrbaren Weg entfernt.');
    throw new Error('OpenRouteService-Fehler: ' + msg);
  }

  const feature = data.features[0];
  const coords = feature.geometry.coordinates.map(([lon, lat, ele]) => [lat, lon, ele ?? null]);
  return { coords, segments: parseExtras(feature.properties.extras, coords.length), turns: orsTurns(feature.properties.segments, coords.length) };
}

/**
 * ORS-Schritttyp → BRouter-Befehl (parseTurns in brouter.js). Fehlende Typen sind keine Hinweise: geradeaus (6),
 * Ausfahrt aus dem Kreisverkehr (8, die Ausfahrt steht schon in der Einfahrt), Ziel (10), Abfahrt (11).
 */
const STEP = { 0: 2, 1: 5, 2: 4, 3: 7, 4: 3, 5: 6, 7: 14, 9: 11, 12: 8, 13: 9 };
/** Ungefährer Winkel je Befehl – ORS nennt keinen; fit.js braucht ihn nur für die Richtung im Kreisverkehr */
const ANGLE = { 2: -90, 3: -45, 4: -135, 5: 90, 6: 45, 7: 135, 8: -20, 9: 20, 11: 180, 14: 0 };

/**
 * Schritte aller Abschnitte (properties.segments[].steps) → [{i, cmd, exit, angle, name?}]. `way_points[0]` ist
 * der Punkt des Manövers in der ganzen Route; `name` die Straße danach („-“ heißt: ohne Namen).
 * @returns {Turn[]}
 */
export function orsTurns(segments, count) {
  const out = [];
  for (const step of (segments || []).flatMap(s => s.steps || [])) {
    const cmd = STEP[step.type];
    const i = step.way_points?.[0];
    if (cmd == null || !Number.isInteger(i) || i <= 0 || i >= count - 1) continue;
    const name = step.name && step.name !== '-' ? String(step.name).slice(0, 100) : null;
    out.push({ i, cmd, exit: cmd === 14 ? Number(step.exit_number) || 0 : 0, angle: ANGLE[cmd], ...(name && { name }) });
  }
  return out;
}

/** ORS-extras ([[fromIdx, toIdx, code], …] je Merkmal) zu gemeinsamen Abschnitten zusammenführen. */
function parseExtras(extras, count) {
  if (!extras || count < 2) return [];
  const perIndex = (name, map, fallback) => {
    const out = new Array(count - 1).fill(fallback);
    for (const [from, to, code] of extras[name]?.values || []) {
      for (let i = from; i < to && i < out.length; i++) out[i] = map[code] ?? fallback;
    }
    return out;
  };
  const surface = perIndex('surface', ORS_SURFACE, 'unknown');
  const waytype = perIndex('waytype', ORS_WAYTYPE, 'other');
  return mergeSegments(surface.map((s, i) => ({ from: i, to: i + 1, surface: s, waytype: waytype[i], estimated: false })));
}

/** „Fähren meiden“ (bei ORS gesperrt, nicht nur gemieden) und gesperrte Stellen als Optionen der Anfrage */
const avoidOptions = (avoidFerries, blocks) => ({
  ...(avoidFerries && { avoid_features: ['ferries'] }),
  ...(blocks.length && { avoid_polygons: { type: 'MultiPolygon', coordinates: blocks.map(b => [blockRing(b)]) } }),
});

export const ors = {
  id: 'ors',
  name: 'OpenRouteService',
  supportsTraffic: false,

  route(points, { bike, avoidFerries = false, blocks = [] }, signal) {
    const options = avoidOptions(avoidFerries, relevantBlocks(points, blocks));
    return request(bike, { coordinates: points.map(p => [p.lon, p.lat]), ...(Object.keys(options).length && { options }) }, signal);
  },

  /** Nativer Rundkurs: ORS wählt die Schleife selbst. */
  roundTrip(start, length, seed, { bike, avoidFerries = false, blocks = [] }, signal) {
    return request(bike, {
      coordinates: [[start.lon, start.lat]],
      options: { round_trip: { length: Math.round(length), points: 4, seed }, ...avoidOptions(avoidFerries, blocks.filter(b => haversine(start, b) <= length)) },
    }, signal);
  },
};
