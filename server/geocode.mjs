// POST /api/geocode – Ortssuche über den Server, die letzte Ausweichstufe (js/geocode.js): Der Browser fragt zuerst
// Photon und dann Nominatim selbst. Beide sperren einzelne Anschlüsse, wenn von dort viele Anfragen kommen (auch
// geteilte Adressen: Firmen, Mobilfunk) – dann sucht der Server über Nominatim.
//
//   {q, lat?, lon?}        → {results: […]}  Suche; lat/lon: ungefähre Kartenmitte, Treffer in der Nähe zuerst
//   {reverse: {lat, lon}}  → {results: […]}  Adresse eines Punktes (höchstens ein Treffer)
//
// Nur auf Enter bzw. Kartenklick: Vorschläge beim Tippen verbietet Nominatim. POST statt GET, damit Suchtexte nicht in
// den Zugriffsprotokollen des Hostings landen; auch das eigene Log nennt sie nie. Die Antworten liegen nur im
// Arbeitsspeicher, ohne Bezug zum Nutzer (datenschutz.html Abschnitt 5).
import { sendJson, readJsonStrict, checkOrigin, HttpError } from './http.mjs';
import { clientIp } from './auth.mjs';
import { createLimiter } from './rateLimit.mjs';
import { nominatim, urgentWaiting } from './nominatim.mjs';

/** Neue Abfragen je Anschluss und Stunde – Antworten aus dem Zwischenspeicher zählen nicht. */
const budget = createLimiter({ windowMs: 60 * 60 * 1000, max: 60 });
/** So viele Suchende warten höchstens (eine Anfrage pro Sekunde) – darüber gleich absagen statt lange warten lassen. */
const MAX_WAITING = 8;
const TIMEOUT = 8000;

const TTL = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 1000;
/** Anfragepfad → {t, results}; die Map hält die Einfügereihenfolge, die ältesten fallen zuerst weg */
const cache = new Map();
/** Anfragepfad → laufende Abfrage (dieselbe Suche nur einmal stellen) */
const pending = new Map();

const ADDRESS = ['road', 'pedestrian', 'footway', 'cycleway', 'house_number', 'postcode', 'city', 'town', 'village',
  'municipality', 'county', 'country'];
/** Nur die Felder, die der Browser braucht (fromNominatim in js/geocode.js). */
const trim = r => ({
  lat: r.lat, lon: r.lon, name: r.name,
  address: Object.fromEntries(ADDRESS.filter(k => r.address?.[k]).map(k => [k, r.address[k]])),
});

const validPoint = p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon) && Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180;

/** Anfrage prüfen → Pfad bei Nominatim; Ungültiges wirft HttpError 400. */
export function geocodePath({ q, lat, lon, reverse } = /** @type {any} */ ({})) {
  if (reverse !== undefined) {
    if (!validPoint(reverse)) throw new HttpError(400, 'Ungültige Koordinaten');
    return `/reverse?${new URLSearchParams({ format: 'jsonv2', addressdetails: '1', zoom: '18', 'accept-language': 'de',
      lat: reverse.lat.toFixed(5), lon: reverse.lon.toFixed(5) })}`;
  }
  const text = typeof q === 'string' ? q.replace(/[\s\p{Cc}]+/gu, ' ').trim() : '';
  if (text.length < 3 || text.length > 200) throw new HttpError(400, 'Suchtext: 3 bis 200 Zeichen');
  const params = new URLSearchParams({ q: text, format: 'jsonv2', addressdetails: '1', limit: '6', 'accept-language': 'de' });
  if (lat !== undefined || lon !== undefined) {
    if (!validPoint({ lat, lon })) throw new HttpError(400, 'Ungültige Koordinaten');
    // Bevorzugter Bereich (±1°), auf 0,1° gerundet: Gleiche Suchen aus derselben Gegend treffen den Zwischenspeicher
    params.set('viewbox', [lon - 1, lat + 1, lon + 1, lat - 1].map(v => v.toFixed(1)).join(','));
  }
  return `/search?${params}`;
}

function lookup(path) {
  if (pending.has(path)) return pending.get(path);
  const p = nominatim(path, { urgent: true, timeout: TIMEOUT }).then(data => {
    // Suche: Liste; Adresse: ein Objekt, bei „nichts gefunden“ {error}
    const results = (Array.isArray(data) ? data : data?.address ? [data] : []).map(trim);
    cache.delete(path);
    cache.set(path, { t: Date.now(), results });
    while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
    return results;
  }).finally(() => pending.delete(path));
  pending.set(path, p);
  return p;
}

export async function handleGeocode(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Nur POST' });
  try {
    checkOrigin(req);
    const path = geocodePath(await readJsonStrict(req, 2048));
    const hit = cache.get(path);
    if (hit && Date.now() - hit.t < TTL) return sendJson(res, 200, { results: hit.results });
    if (!pending.has(path)) {
      if (urgentWaiting() >= MAX_WAITING) throw new HttpError(503, 'Die Ortssuche ist gerade ausgelastet.');
      if (!budget.take(clientIp(req))) throw new HttpError(429, 'Zu viele Suchanfragen – bitte später noch einmal.');
    }
    sendJson(res, 200, { results: await lookup(path) });
  } catch (e) {
    if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message });
    console.warn('/api/geocode:', e.message); // nur „Nominatim 503“ o. Ä., nie der Suchtext
    sendJson(res, 502, { error: 'Die Ortssuche ist gerade nicht erreichbar.' });
  }
}

/** Abgelaufenes auch ohne neue Anfragen löschen: nach höchstens 25 h (steht so in der Datenschutzerklärung). */
setInterval(() => {
  for (const [path, { t }] of cache) if (Date.now() - t >= TTL) cache.delete(path);
}, 60 * 60 * 1000).unref();
