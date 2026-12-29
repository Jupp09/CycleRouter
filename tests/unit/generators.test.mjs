// Rundkurs- und Streckensuche (js/generators.js) mit nachgestelltem Dienst: gerade Wege, dazu auf Wunsch ein Fluss,
// dessen Überquerung einen festen Umweg kostet – so springt die Länge, statt mit der Größe zu wachsen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLoop, generateOneWay } from '../../js/generators.js';
import { estimateTime } from '../../js/utils.js';

const START = { lat: 50.8, lon: 7.05 };
const { signal } = new AbortController();

/** Dienst ohne `perLeg`; `river`: Längengrad des Flusses, Brücke 0,07° (~8 km) nördlich des Starts */
function service({ river = null, fail = 0 } = {}) {
  const p = {
    id: 'attrappe', calls: 0,
    route: async points => {
      p.calls++;
      if (p.calls <= fail) throw new Error('nicht erreichbar');
      const coords = [[points[0].lat, points[0].lon, 0]];
      points.slice(1).forEach((b, i) => {
        const a = points[i];
        if (river != null && (a.lon < river) !== (b.lon < river)) coords.push([START.lat + 0.07, river, 0]);
        coords.push([b.lat, b.lon, 0]);
      });
      return { coords };
    },
  };
  return p;
}
const loop = (provider, more = {}) => generateLoop({ provider, start: START, distance: 18000, bearing: 90, seed: 1, opts: {}, signal, ...more });

test('Rundkurs ohne Hindernis: trifft die Länge in wenigen Versuchen', async () => {
  const p = service();
  const r = await loop(p);
  assert.ok(Math.abs(r.distance / 18000 - 1) <= 0.06, String(r.distance));
  assert.ok(p.calls <= 3, String(p.calls));
});

test('Rundkurs am Fluss, Richtung egal: weicht auf die andere Seite aus', async () => {
  for (let seed = 1; seed <= 20; seed++) {
    const p = service({ river: START.lon + 0.004 });
    const r = await loop(p, { seed, anyDirection: true, duration: 3600, bike: 'trekking' });
    const min = estimateTime(r.distance, r.ascent, 'trekking') / 60;
    assert.ok(Math.abs(min - 60) <= 9, `Saat ${seed}: ${min} min`);
    assert.ok(p.calls <= 14, `Saat ${seed}: ${p.calls} Anfragen`);
    assert.equal(r.waypoints[0], r.waypoints.at(-1));
  }
});

test('Feste Richtung bleibt: alle Wegpunkte liegen dort', async () => {
  const r = await loop(service({ river: START.lon + 0.004 }), { seed: 3 });
  const mean = r.waypoints.slice(1, -1).reduce((s, w) => s + w.lon, 0) / 3;
  assert.ok(mean > START.lon, 'nach Osten');
});

test('Gibt es nur zu kurz oder zu lang, zählt das Verhältnis', async () => {
  // Immer 0,3- oder 2,1-fach: vorher gewann 0,3 (Abweichung 0,7 statt 1,1)
  let n = 0;
  const p = { id: 'attrappe', route: async () => {
    const km = n++ % 2 ? 18 * 0.3 : 18 * 2.1;
    return { coords: [[50, 7, 0], [50 + km / 111.195, 7, 0]] };
  } };
  assert.ok((await loop(p)).distance > 18000);
});

test('Fehler: nächste Variante, nach vier Fehlern gibt die Suche auf', async () => {
  const p = service({ fail: 2 });
  assert.ok((await loop(p)).distance > 0);
  const dead = service({ fail: Infinity });
  await assert.rejects(loop(dead), /nicht erreichbar/);
  assert.equal(dead.calls, 4);
});

test('Gleiche Saat, gleiches Ergebnis', async () => {
  const opts = { seed: 7, anyDirection: true };
  const [a, b] = [await loop(service({ river: 7.054 }), opts), await loop(service({ river: 7.054 }), opts)];
  assert.deepEqual(a.coords, b.coords);
});

test('Strecke: trifft die Länge', async () => {
  const r = await generateOneWay({ provider: service(), start: START, distance: 30000, bearing: 0, seed: 1, opts: {}, signal });
  assert.ok(Math.abs(r.distance / 30000 - 1) <= 0.06);
});
