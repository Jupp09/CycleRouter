// Angepasste BRouter-Profile (js/routing/brouter.js): Fähren im Gravel-Profil, EuroVelo-Bevorzugung
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brouter, profileSource, ownSearch } from '../../js/routing/brouter.js';
import { ferryCrossings } from '../../js/surfaces.js';

const brf = name => readFileSync(new URL(`../../profiles/${name}.brf`, import.meta.url), 'utf8');
const ferryLine = src => src.split('\n').find(l => /highway=\s+switch\s+not\s+route=ferry/.test(l));

test('Gravel: Fähren kosten so viel wie im Trekking-Profil', () => {
  const src = brf('gravel');
  assert.match(ferryLine(src), /10000\s+2\s*$/, 'Ausgangslage: Faktor 2 im Gravel-Profil');
  const out = profileSource(src, 'gravel');
  assert.match(ferryLine(out), /10000\s+5\.67\s*$/);
  assert.equal(out.length, src.length + 3, 'sonst nichts geändert');
});

test('Gravel mit EuroVelo: beide Anpassungen', () => {
  const out = profileSource(brf('gravel'), 'gravel', 3);
  assert.match(ferryLine(out), /5\.67/);
  assert.match(out, /^assign costfactor = multiply costfactor_base/m);
});

test('Andere Profile: Fähren unverändert, ohne EuroVelo gar nicht angepasst', () => {
  for (const name of ['trekking', 'fastbike', 'fastbike-lowtraffic', 'fastbike-verylowtraffic']) {
    assert.equal(profileSource(brf(name), name), brf(name), name);
  }
  assert.match(profileSource(brf('trekking'), 'trekking', 1.5), /^assign costfactor_base/m);
});

test('Unbekannte Gravel-Fassung: Fehler statt stillem Hochladen ohne Korrektur', () => {
  assert.throws(() => profileSource('assign costfactor 1\n', 'gravel'), /Fähren/);
});

test('Fähren meiden: hochgeladenes Profil sperrt Fähren, auch zusammen mit EuroVelo', () => {
  const solo = profileSource(brf('fastbike-verylowtraffic'), 'fastbike-verylowtraffic', undefined, true);
  assert.match(solo, /^assign costfactor = switch route=ferry 10000 costfactor_base$/m);
  assert.match(solo, /^assign costfactor_base\b/m);
  const both = profileSource(brf('gravel'), 'gravel', 1.5, true);
  assert.match(both, /^assign costfactor = switch route=ferry 10000 multiply costfactor_base switch route_bicycle_icn=yes 1 /m);
  assert.equal(both.match(/^assign costfactor\b/gm).length, 1, 'genau eine neue Zuweisung');
});

test('ferryCrossings: aneinandergrenzende Fährabschnitte sind eine Überfahrt', () => {
  const cum = [0, 1000, 3000, 5000, 6000, 9000];
  const seg = (from, to, waytype) => ({ from, to, surface: 'paved', waytype });
  const route = { cum, segments: [seg(0, 1, 'road'), seg(1, 2, 'ferry'), seg(2, 3, 'ferry'), seg(3, 4, 'track'), seg(4, 5, 'ferry')] };
  assert.deepEqual(ferryCrossings(route), [{ from: 1000, to: 5000 }, { from: 6000, to: 9000 }]);
  assert.deepEqual(ferryCrossings({ cum, segments: [] }), []);
  assert.deepEqual(ferryCrossings({ cum }), [], 'ohne Abschnitte (GPX)');
});

test('Eigener Server: lange Teilstücke suchen zielstrebiger, Gravel bleibt bei 2', () => {
  const koeln = { lat: 50.9375, lon: 6.9583 }, koblenz = { lat: 50.3569, lon: 7.5983 }, frankfurt = { lat: 50.1109, lon: 8.6821 };
  assert.deepEqual(ownSearch('trekking', [koeln, koblenz]), { pass1coefficient: 1.2, pass2coefficient: -1 });
  assert.deepEqual(ownSearch('fastbike', [koeln, frankfurt]), { pass1coefficient: 1.4, pass2coefficient: -1 });
  assert.deepEqual(ownSearch('gravel', [koeln, frankfurt]), { pass1coefficient: 2, pass2coefficient: -1 });
  assert.deepEqual(ownSearch('gravel', [koeln, koblenz]), { pass1coefficient: 2, pass2coefficient: -1 });
});

test('brouter.de: erst die Standardsuche, nach einem Abbruch die kürzere', async t => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async url => {
    if (!String(url).startsWith('https://brouter.de/')) return new Response('', { status: 404 }); // kein eigener Server
    asked.push(new URL(url).searchParams);
    if (asked.length === 1) return new Response('operation killed by thread-priority-watchdog after 1 seconds', { status: 400 });
    return Response.json({ features: [{ geometry: { coordinates: [[6.96, 50.94, 50], [7.1, 50.73, 60]] }, properties: {} }] });
  });
  const points = [{ lat: 50.94, lon: 6.96 }, { lat: 50.73, lon: 7.1 }];
  const r = await brouter.route(points, { bike: 'trekking', traffic: 'normal', avoidFerries: true }, new AbortController().signal);
  assert.equal(r.server, 'brouter.de');
  assert.deepEqual(asked.map(q => q.get('profile:pass1coefficient')), [null, '1.2']);
  assert.deepEqual(asked.map(q => q.get('profile:pass2coefficient')), [null, '-1']);
  assert.deepEqual(asked.map(q => q.get('profile:allow_ferries')), ['0', '0'], 'übrige Parameter bleiben');
});
