// Geometrie auf der Route (js/routeGeometry.js): legAt – in welchem Teilstück die Routenlinie gepackt wurde
// (Route mit der Maus ziehen, waypoints.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legAt } from '../../js/routeGeometry.js';
import { computeStats } from '../../js/utils.js';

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
