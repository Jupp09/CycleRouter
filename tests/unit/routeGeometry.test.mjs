// Geometrie auf der Route (js/routeGeometry.js): legAt – in welchem Teilstück die Routenlinie gepackt wurde
// (Route mit der Maus ziehen, waypoints.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legAt, differingShare, insertWaypoints } from '../../js/routeGeometry.js';
import { route, trackRoute, variantRoute } from '../../js/routing/index.js';
import { computeStats, haversine } from '../../js/utils.js';

/** @returns {any} */
const asRoute = (coords, waypoints) => ({ coords, ...computeStats(coords), waypoints, segments: [] });
/** @param {number[]} c */
const at = c => ({ lat: c[0], lon: c[1] });

test('legAt: Teilstück zwischen den Wegpunkten', () => {
  // gerade Linie nach Osten, Wegpunkte bei 0, 5 und 10
  const coords = Array.from({ length: 11 }, (_, i) => [50, 7 + i * 0.01, 0]);
  const r = asRoute(coords, [at(coords[0]), at(coords[5]), at(coords[10])]);
  assert.equal(legAt(r, { lat: 50.001, lon: 7.02 }), 0);
  assert.equal(legAt(r, { lat: 49.999, lon: 7.08 }), 1);
  // ganz am Ende: nie hinter dem letzten Teilstück
  assert.equal(legAt(r, at(coords[10])), 1);
  assert.equal(legAt(r, at(coords[0])), 0);
});

test('legAt: Rundkurs – das Ende am Start zählt zum letzten Teilstück', () => {
  // Quadrat: Ost, Nord, West, Süd zurück zum Start
  const sq = [[50, 7], [50, 7.02], [50.02, 7.02], [50.02, 7], [50, 7]];
  const coords = [];
  for (let s = 0; s < 4; s++) for (let t = 0; t < 10; t++) {
    const [a, b] = [sq[s], sq[s + 1]];
    coords.push([a[0] + (b[0] - a[0]) * t / 10, a[1] + (b[1] - a[1]) * t / 10, 0]);
  }
  coords.push([50, 7, 0]);
  const start = at(coords[0]);
  const r = asRoute(coords, [start, at(coords[20]), start]);
  assert.equal(legAt(r, { lat: 50.0001, lon: 7.01 }), 0);
  // Westseite, zurück Richtung Start
  assert.equal(legAt(r, { lat: 50.01, lon: 7.0001 }), 1);
});

test('legAt: Wegpunkt eines importierten Tracks über trackAt', () => {
  // Hin und zurück auf derselben Linie: Die Suche fände den Wendepunkt-Anker sonst am Hinweg
  const out = Array.from({ length: 11 }, (_, i) => [50, 7 + i * 0.01, 0]);
  const coords = [...out, ...out.slice(0, -1).reverse()];
  const r = asRoute(coords, []);
  const anchor = { ...at(coords[15]), anchor: true, trackAt: { coords, segments: [], i: 15 } };
  r.waypoints = [at(coords[0]), anchor, at(coords[20])];
  // Der Anker liegt auf dem Rückweg (Index 15) an derselben Stelle wie Index 5 des Hinwegs. Ohne trackAt fände
  // locateOnRoute ihn am Hinweg, und eine Stelle bei Index 8 (Hinweg) läge fälschlich hinter ihm.
  assert.equal(legAt(r, at(coords[8])), 0);
  assert.equal(legAt(r, { lat: 50.0001, lon: 7.1 }), 0);
  const { trackAt, ...plain } = anchor;
  r.waypoints = [r.waypoints[0], plain, r.waypoints[2]];
  assert.equal(legAt(r, at(coords[8])), 1);
});

test('differingShare: gleiche, teilweise andere und ganz andere Strecke', () => {
  // Dicht gesetzte Punkte wie bei echten Routen (je Teilstück 50)
  const line = (/** @type {any[]} */ ...pts) => {
    /** @type {any} */
    const coords = pts.slice(1).flatMap((p, i) => Array.from({ length: 50 }, (_, k) =>
      [pts[i][0] + (p[0] - pts[i][0]) * k / 50, pts[i][1] + (p[1] - pts[i][1]) * k / 50])).concat([pts.at(-1)]);
    return { coords, ...computeStats(coords) };
  };
  const straight = line([50, 7], [50, 7.1]);
  assert.equal(differingShare(straight, line([50, 7], [50, 7.03], [50, 7.1])), 0); // andere Punkte, gleiche Linie
  const half = differingShare(line([50, 7], [50, 7.05], [50.02, 7.075], [50, 7.1]), straight);
  assert.ok(half > 0.5 && half < 0.75, String(half));
  assert.equal(differingShare(line([51, 7], [51, 7.1]), straight), 1);
});

test('variantRoute: fester Weg mit den Hinweisen des Diensts, Stopp dazwischen behält ihn', async () => {
  const coords = Array.from({ length: 61 }, (_, i) => [50, 7 + i * 0.001, 0]);
  const calls = [];
  const provider = {
    id: 'attrappe', perLeg: true,
    route: async ([a, b], opts) => {
      calls.push(opts.variant ?? 0);
      if (opts.variant) return { coords, segments: [{ from: 0, to: 60, surface: 'paved', waytype: 'road' }], turns: [{ i: 14, cmd: 2 }, { i: 50, cmd: 5 }], server: 'own' };
      return { coords: [[a.lat, a.lon, 0], [b.lat, b.lon, 0]], segments: [] };
    },
  };
  const a = { lat: 50, lon: 7 }, b = { lat: 50, lon: 7.06 }, opts = { bike: 'trekking', traffic: 'normal' };
  const { signal } = new AbortController();
  const r = await variantRoute(provider, a, b, opts, 1, signal);
  assert.equal(r.variant, 1);
  assert.equal(r.track, true);
  assert.ok(!('trackAt' in a) && !('trackAt' in b), 'Start und Ziel bleiben unverändert');
  assert.deepEqual(r.turns, [{ i: 14, cmd: 2 }, { i: 50, cmd: 5 }]);
  await variantRoute(provider, a, b, opts, 1, signal);
  assert.deepEqual(calls, [1], 'zweites Mal aus dem Speicher');
  await variantRoute(provider, a, b, opts, 2, signal);
  assert.deepEqual(calls, [1, 2], 'jede Nummer eigens');

  calls.length = 0;
  const stop = { lat: 50.001, lon: 7.03, stop: {} };
  const routed = await route(provider, insertWaypoints(r, [{ along: r.cum[30], point: stop }]), opts, signal);
  assert.deepEqual(calls, [0, 0], 'nur hin und zurück');
  // Stützpunkte bei 28 und 42 (je 1 km); der erste läge auf der Abbiegung 14, also 15
  assert.equal(routed.coords.length, 29 + 1 + 19, 'nur zwischen den zwei Stützpunkten um den Stopp ersetzt');
  assert.deepEqual(routed.turns.map(t => t.cmd), [2, 5], 'Hinweise bleiben, auch die am ersten Kilometer');
});

test('Importierter Weg mit wenigen Punkten: Ein Stopp ersetzt nur das Stück um sich herum', async () => {
  const wege = {
    'nur Ecken': [[50.80, 7.00, 50], [50.80, 7.03, 60], [50.82, 7.03, 70], [50.82, 7.06, 80], [50.84, 7.06, 90], [50.84, 7.09, 100]],
    'langes gerades Stück': [[50.80, 7.00, 50], [50.80, 7.09, null]],
  };
  for (const [name, coords] of Object.entries(wege)) {
    const requested = [];
    const provider = {
      id: `attrappe ${name}`, perLeg: true,
      route: async ([a, b]) => { requested.push(haversine(a, b)); return { coords: [[a.lat, a.lon, 0], [b.lat, b.lon, 0]], segments: [] }; },
    };
    /** @type {any[]} */
    const segments = coords.slice(1).map((_, i) => ({ from: i, to: i + 1, surface: i % 2 ? 'gravel' : 'paved', waytype: 'road' }));
    const r = trackRoute(/** @type {any} */ (coords), [at(/** @type {any} */ (coords[0])), at(/** @type {any} */ (coords.at(-1)))], segments);
    assert.ok(Math.abs(r.distance - computeStats(/** @type {any} */ (coords)).distance) < 5, `${name}: Länge bleibt`);
    for (const c of coords) assert.ok(r.coords.some(k => k[0] === c[0] && k[1] === c[1] && k[2] === c[2]), `${name}: jeder Punkt bleibt`);
    for (const [i, s] of r.segments.entries()) {
      assert.equal(s.surface, segments[i].surface);
      assert.deepEqual(r.coords[s.to].slice(0, 2), coords[i + 1].slice(0, 2), `${name}: Segmente enden an derselben Stelle`);
    }
    const along = r.distance * 0.45, mid = r.coords[r.cum.findIndex(c => c >= along)];
    const stop = { lat: mid[0] + 0.001, lon: mid[1], stop: {} };
    const wps = insertWaypoints(r, [{ along, point: stop }]);
    await route(provider, wps, { bike: 'trekking', traffic: 'normal' }, new AbortController().signal);
    assert.equal(requested.length, 2, `${name}: nur hin und zurück`);
    assert.ok(Math.max(...requested) < 1500, `${name}: berechnet wurden ${requested.map(Math.round).join(' + ')} m Luftlinie`);
  }
});
