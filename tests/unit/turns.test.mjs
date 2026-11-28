// Abbiegehinweise von Valhalla und ORS im Format von BRouter (parseTurns), aus der Form importierter Wege, und
// was Navigation, FIT-Kurs und gespeicherte Routen daraus machen
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { valhallaTurns } from '../../js/routing/valhalla.js';
import { orsTurns } from '../../js/routing/ors.js';
import { trackRoute } from '../../js/routing/index.js';
import { createNavigator } from '../../js/navigation.js';
import { coursePoints } from '../../js/fit.js';
import { computeStats } from '../../js/utils.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/nav-bonn.json', import.meta.url), 'utf8'));

test('Valhalla: Manöver → Befehle, Winkel aus den Richtungen, Straße', () => {
  // Manöver einer echten Antwort (Bonn Hbf → Poppelsdorf, directions_type: maneuvers)
  const maneuvers = [
    { type: 1, bearing_after: 207, begin_shape_index: 0 },
    { type: 10, street_names: ['Quantiusstraße'], bearing_before: 208, bearing_after: 297, begin_shape_index: 6 },
    { type: 15, street_names: ['Meckenheimer Allee'], bearing_before: 259, bearing_after: 178, begin_shape_index: 19 },
    { type: 5, bearing_before: 206, begin_shape_index: 105 },
  ];
  assert.deepEqual(valhallaTurns(maneuvers, 106), [
    { i: 6, cmd: 5, exit: 0, angle: 89, name: 'Quantiusstraße' },
    { i: 19, cmd: 2, exit: 0, angle: -81, name: 'Meckenheimer Allee' },
  ]);
  // Kreisverkehr mit Ausfahrt; über die Nordrichtung gerechnet (350° → 20° ist +30°); Typen ohne Hinweis
  assert.deepEqual(valhallaTurns([
    { type: 26, roundabout_exit_count: 2, bearing_before: 350, bearing_after: 20, begin_shape_index: 3 },
    { type: 27, begin_shape_index: 5 }, { type: 8, begin_shape_index: 6 }, { type: 7, begin_shape_index: 7 },
  ], 20), [{ i: 3, cmd: 14, exit: 2, angle: 30 }]);
  assert.deepEqual(valhallaTurns(undefined, 10), []);
});

test('ORS: Schritte → Befehle, Ausfahrt, Straße („-“ = ohne Namen)', () => {
  const segments = [{ steps: [
    { type: 11, name: 'Am Hof', way_points: [0, 4] },
    { type: 0, name: 'Rathausgasse', way_points: [4, 9] },
    { type: 7, name: '-', exit_number: 3, way_points: [9, 12] },
    { type: 8, name: 'Bonner Straße', way_points: [12, 15] },
    { type: 13, name: 'B 9', way_points: [15, 30] },
    { type: 6, name: 'Gerade', way_points: [30, 31] },
  ] }, { steps: [{ type: 5, name: 'Rheinweg', way_points: [31, 39] }, { type: 10, name: '-', way_points: [39, 39] }] }];
  assert.deepEqual(orsTurns(segments, 40), [
    { i: 4, cmd: 2, exit: 0, angle: -90, name: 'Rathausgasse' },
    { i: 9, cmd: 14, exit: 3, angle: 0 },
    { i: 15, cmd: 9, exit: 0, angle: 20, name: 'B 9' },
    { i: 31, cmd: 6, exit: 0, angle: 45, name: 'Rheinweg' },
  ]);
  assert.deepEqual(orsTurns(undefined, 10), []);
});

test('Importierter Weg: Hinweise aus der Form, markiert als abgeleitet', () => {
  const coords = fx.ab.coords.map(c => [...c]);
  const r = trackRoute(coords, [{ lat: coords[0][0], lon: coords[0][1] }, { lat: coords.at(-1)[0], lon: coords.at(-1)[1] }]);
  assert.ok(r.turns.length >= 5 && r.turns.every(t => t.derived));
  // Der FIT-Kurs nimmt sie nicht (zu ungenau für ein Gerät, das sie ankündigt), die Navigation schon
  assert.equal(coursePoints(r, null, 0, coords.length - 1).length, 0);
  assert.equal(createNavigator(r).turns.length, r.turns.length);
});

test('Navigation und FIT nennen die Straße', () => {
  const coords = fx.ab.coords;
  /** @type {any} */
  const route = { coords, ...computeStats(coords), waypoints: [], segments: [],
    turns: [{ i: fx.ab.turns[0].i, cmd: 2, exit: 0, angle: -90, name: 'Quantiusstraße' }] };
  const nav = createNavigator(route);
  const at = coords[fx.ab.turns[0].i];
  const s = nav.update({ lat: coords[3][0], lon: coords[3][1], accuracy: 5, time: 0 });
  assert.equal(s.next.street, 'Quantiusstraße');
  const near = nav.update({ lat: at[0], lon: at[1], accuracy: 5, time: 20000 });
  assert.equal(near.announce, 'Links abbiegen auf Quantiusstraße');
  assert.equal(coursePoints(route, null, 0, coords.length - 1)[0].name, 'Links: Quantiusstraße');
});
