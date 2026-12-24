// Ortssuche (Photon) und Orte an der Route (/api/pois, sonst aus Overpass) nachgestellt – für Browsertests, die die
// Bedienung prüfen und nicht die Dienste: Diese sind zeitweise nicht erreichbar oder drosseln viele Testläufe.
// `t.page({ services: true })` schaltet sie ein, `npm test -- <name> --live` nimmt trotzdem die echten Dienste.
// Routen (BRouter), Nominatim und Kartenkacheln bleiben echt.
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

/** Photon: /api (Suche nach Namen; Kategorien `include=` ohne Treffer) und /reverse (immer eine Adresse). */
function photon(path, params) {
  const q = params.get('q')?.toLowerCase();
  const features = path === '/reverse'
    ? [feature({ street: 'Teststraße', housenumber: '1', postcode: '50000', city: 'Testort', lat: Number(params.get('lat')), lon: Number(params.get('lon')) })]
    : PLACES.filter(p => q && p.name.toLowerCase().includes(q)).map(feature);
  return { type: 'FeatureCollection', features };
}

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

/** Beide Dienste auf dieser Seite nachstellen. */
export async function attachServices(page) {
  await page.intercept(['https://photon.komoot.io/*'], ({ path, search }) => [200, photon(path.replace(/\/$/, ''), search)]);
  await page.intercept(['*/api/pois'], ({ body }) => [200, {
    tiles: Object.fromEntries(body.tiles.map(k => [k, body.layers.flatMap(l => tilePois(k, l))])),
  }]);
  // Vorladen entlang der Route: Der Testserver riefe sonst im Hintergrund Overpass
  await page.intercept(['*/api/warm-route'], () => [200, { ok: true }]);
}
