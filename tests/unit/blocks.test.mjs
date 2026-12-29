// Gesperrte Stellen (js/routing/blocks.js): Prüfung, Auswahl je Teilstück, Formate der Dienste, Route durch eine Sperre
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanBlocks, relevantBlocks, nogosParam, blockRing, valhallaRings, blocksOnRoute, MAX_BLOCKS } from '../../js/routing/blocks.js';
import { brouter } from '../../js/routing/brouter.js';
import { upstreamQuery } from '../../server/brouterProxy.mjs';
import { haversine } from '../../js/utils.js';

const koeln = { lat: 50.94, lon: 6.96 }, bonn = { lat: 50.73, lon: 7.1 }, bruehl = { lat: 50.83, lon: 6.93, radius: 50 };

test('Gespeicherte Sperren: Ungültiges fällt weg, dieselbe Stelle zählt einmal', () => {
  assert.deepEqual(cleanBlocks('kaputt'), []);
  assert.deepEqual(cleanBlocks([null, { lat: null, lon: 7 }, { lat: 95, lon: 7 }, { lat: 'x', lon: 7 }]), []);
  assert.deepEqual(cleanBlocks([{ lat: 50.123456, lon: 7, radius: 77, label: 'Ring', shared: true }, { lat: 50.12346, lon: 7, radius: 100 }]),
    [{ lat: 50.12346, lon: 7, radius: 50, label: 'Ring' }]);
  assert.equal(cleanBlocks(Array.from({ length: 80 }, (_, i) => ({ lat: 50 + i / 100, lon: 7, radius: 25 }))).length, MAX_BLOCKS);
});

test('Nur Sperren in der Nähe eines Teilstücks zählen', () => {
  const muenchen = { lat: 48.14, lon: 11.58, radius: 50 };
  assert.deepEqual(relevantBlocks([koeln, bonn], [bruehl, muenchen]), [bruehl]);
  assert.deepEqual(relevantBlocks([koeln, bonn]), []);
});

test('Vieleck deckt den Kreis, Valhalla bekommt höchstens 10 km Umfang', () => {
  const ring = blockRing({ ...bruehl, radius: 500 });
  assert.deepEqual(ring[0], ring.at(-1));
  for (let i = 1; i < ring.length; i++) {
    const mid = { lat: (ring[i][1] + ring[i - 1][1]) / 2, lon: (ring[i][0] + ring[i - 1][0]) / 2 };
    assert.ok(Math.abs(haversine(mid, bruehl) - 500) < 5);
  }
  assert.equal(valhallaRings([1000, 1000, 50].map(radius => ({ ...bruehl, radius }))).length, 2);
});

test('Route durch eine Sperre: auch zwischen zwei weit entfernten Punkten', () => {
  const line = [[50.94, 6.96], [50.73, 7.1]], middle = { lat: 50.835, lon: 7.03, radius: 50 };
  assert.deepEqual(blocksOnRoute(line, [middle, bruehl]), [middle]);
  assert.deepEqual(blocksOnRoute(line, undefined), []);
});

test('BRouter bekommt die Sperren; ohne Weg nennt die Meldung sie', async t => {
  let asked, answer;
  t.mock.method(globalThis, 'fetch', async url => {
    if (!String(url).startsWith('https://brouter.de/')) return new Response('', { status: 404 });
    asked = new URL(url).searchParams;
    return answer();
  });
  const go = blocks => brouter.route([koeln, bonn], { bike: 'trekking', traffic: 'normal', blocks }, new AbortController().signal);
  answer = () => Response.json({ features: [{ geometry: { coordinates: [[6.96, 50.94, 50], [7.1, 50.73, 60]] }, properties: {} }] });
  await go([bruehl]);
  assert.equal(asked.get('nogos'), '6.93000,50.83000,50');
  await go([]);
  assert.equal(asked.has('nogos'), false);
  answer = () => new Response('target island detected for section 0', { status: 400 });
  await assert.rejects(go([bruehl]), /gesperrten Stellen/);
  await assert.rejects(go([]), /zu weit von einem befahrbaren Weg/);
});

test('Proxy reicht Sperren durch und weist falsche ab, statt sie still wegzulassen', () => {
  const q = nogos => new URLSearchParams({ lonlats: '6.96,50.94|7.1,50.73', profile: 'trekking', nogos });
  const param = nogosParam([bruehl, { lat: -1.5, lon: -7, radius: 1000 }]);
  assert.equal(new URLSearchParams(upstreamQuery(q(param))).get('nogos'), param);
  assert.throws(() => upstreamQuery(q('6.9,50.8,50&x=1')), /Ungültige Sperren/);
  assert.throws(() => upstreamQuery(q(Array(51).fill('6.9,50.8,50').join('|'))), /Ungültige Sperren/);
});
