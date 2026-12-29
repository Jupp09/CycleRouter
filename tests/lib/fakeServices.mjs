// Nachgestellte Dienste für Browsertests. `npm test -- <name> --live` nimmt trotzdem die echten.
// - Suchdienste (attachSearch: Photon, Nominatim, /api/regions, /api/geocode): auf jeder Testseite, außer mit
//   `t.page({ search: false })`. Beide Dienste sperren einen Anschluss nach vielen Testläufen – dann fällt dort
//   auch die Ortssuche der echten App aus (so geschehen am 29.12.2026).
// - Orte an der Route (attachPois: /api/pois, sonst aus Overpass): nur mit `t.page({ services: true })`.
// Routen (BRouter), Wetter und Kartenkacheln bleiben echt.
//
// Die Antworten haben die Form der echten; Orte entstehen über toPoi() aus OSM-Tags, wie auf dem Server.
import { TILE, LAYERS, toPoi } from '../../js/poiSource.js';

const PLACES = [
  { name: 'Bonn Hauptbahnhof', street: 'Am Hauptbahnhof', postcode: '53111', city: 'Bonn', lat: 50.7323, lon: 7.0969 },
  { name: 'Königswinter', postcode: '53639', city: 'Königswinter', lat: 50.6739, lon: 7.1945 },
];
const feature = ({ lat, lon, ...properties }) => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { ...properties, country: 'Deutschland' },
});

/** Adresse eines Punktes; die Hausnummer hängt vom Punkt ab, damit Start und Ziel verschieden heißen. */
const addressAt = (lat, lon) => ({ street: 'Teststraße', housenumber: String(1 + Math.round(Math.abs(lat * 1000 + lon * 7000)) % 199), postcode: '50000', city: 'Testort' });
const matching = q => PLACES.filter(p => q && p.name.toLowerCase().includes(q.toLowerCase()));

/** Kategoriesuche (`include=osm.shop.bakery&bbox=W,S,O,N`): Orte im festen Raster von 0,01°. */
function category(include, bbox) {
  const [w, s, e, n] = bbox.split(',').map(Number), out = [];
  for (let a = Math.ceil(s * 100); a <= n * 100; a++) for (let b = Math.ceil(w * 100); b <= e * 100; b++) {
    out.push({ osm_type: 'N', osm_id: a * 100000 + b, osm_key: include.split('.')[1], osm_value: include.split('.')[2],
      name: `Testort ${a}-${b}`, street: 'Teststraße', city: 'Testort', lat: a / 100, lon: b / 100 });
  }
  return out.slice(0, 50);
}

/** Photon: /api (Suche nach Namen, Kategorien mit `include=`) und /reverse (immer eine Adresse). */
function photon(path, params) {
  const lat = Number(params.get('lat')), lon = Number(params.get('lon'));
  const found = path === '/reverse' ? [{ ...addressAt(lat, lon), lat, lon }]
    : params.get('include') ? category(params.get('include'), params.get('bbox')) : matching(params.get('q'));
  return { type: 'FeatureCollection', features: found.map(feature) };
}

/** Treffer in der Form von Nominatim (jsonv2). */
const osmPlace = ({ lat, lon, name, street, housenumber, postcode, city }) => ({
  lat: String(lat), lon: String(lon), name: name || '',
  address: { road: street, house_number: housenumber, postcode, city, country: 'Deutschland', country_code: 'de', state: 'Nordrhein-Westfalen', 'ISO3166-2-lvl4': 'DE-NW' },
});
const REGION = { country: 'DE', countryName: 'Deutschland', region: 'DE-NW', regionName: 'Nordrhein-Westfalen' };

const DAILY = 'Mo-Su 06:00-22:00';
/** Orte je Ebene: Tags und Rasterweite (Grad) – eng genug, dass an jeder Route welche liegen. `shift`: nicht aufeinander. */
const GRID = {
  supply: [{ tags: { shop: 'supermarket', name: 'Testmarkt', opening_hours: DAILY }, step: 0.02, shift: 0.003 },
    { tags: { amenity: 'drinking_water' }, step: 0.01, shift: 0.007 }],
  food: [{ tags: { shop: 'bakery', name: 'Testbäckerei', opening_hours: DAILY }, step: 0.02, shift: 0.013 }],
  stay: [{ tags: { tourism: 'hotel', name: 'Testhotel', stars: '3' }, step: 0.05, shift: 0.021 }],
  service: [],
};

function tilePois(key, layer) {
  const [i, j] = key.split('_').map(Number);
  return GRID[layer].flatMap(({ tags, step, shift }, kind) => {
    const n = Math.round(TILE / step), out = [];
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const id = `node/${Object.keys(LAYERS).indexOf(layer) + 1}${kind}${i}${j}${a}${b}`;
      const lat = Number((i * TILE + a * step + shift).toFixed(5)), lon = Number((j * TILE + b * step + shift).toFixed(5));
      out.push(toPoi({ id, lat, lon, tags, timestamp: '2026-01-01T00:00:00Z', version: 1 }, layer));
    }
    return out;
  });
}

/** Suchdienste auf dieser Seite nachstellen; alle Punkte liegen in Nordrhein-Westfalen. */
export async function attachSearch(page) {
  await page.intercept(['https://photon.komoot.io/*'], ({ path, search }) => [200, photon(path.replace(/\/$/, ''), search)]);
  await page.intercept(['https://nominatim.openstreetmap.org/*'], ({ path, search }) => {
    const lat = Number(search.get('lat')), lon = Number(search.get('lon'));
    return [200, path === '/reverse' ? osmPlace({ ...addressAt(lat, lon), lat, lon }) : matching(search.get('q')).map(osmPlace)];
  });
  await page.intercept(['*/api/regions'], ({ body }) => [200, { regions: Object.fromEntries(body.keys.map(k => [k, REGION])), missing: [] }]);
  await page.intercept(['*/api/geocode'], ({ body }) => [200, {
    results: (body.reverse ? [{ ...addressAt(body.reverse.lat, body.reverse.lon), ...body.reverse }] : matching(body.q)).map(osmPlace),
  }]);
}

/** Orte an der Route auf dieser Seite nachstellen. */
export async function attachPois(page) {
  await page.intercept(['*/api/pois'], ({ body }) => [200, {
    tiles: Object.fromEntries(body.tiles.map(k => [k, body.layers.flatMap(l => tilePois(k, l))])),
  }]);
  // Vorladen entlang der Route: Der Testserver riefe sonst im Hintergrund Overpass
  await page.intercept(['*/api/warm-route'], () => [200, { ok: true }]);
}
