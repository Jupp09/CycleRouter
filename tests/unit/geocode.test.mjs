// Ortssuche über den Server (server/geocode.mjs, server/nominatim.mjs) – Nominatim ist nachgestellt, kein Netz.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { geocodePath, handleGeocode } from '../../server/geocode.mjs';
import { nominatim } from '../../server/nominatim.mjs';

const realFetch = globalThis.fetch;
/** Anfragen an Nominatim beantworten und mitschreiben; alles andere (der Testserver) geht echt durch. */
function fakeNominatim(answer) {
  const calls = [];
  mock.method(globalThis, 'fetch', async (url, init) => {
    if (!String(url).startsWith('https://nominatim.')) return realFetch(url, init);
    calls.push({ url: String(url), t: Date.now(), agent: init.headers['User-Agent'] });
    const [status, data] = answer(new URL(url));
    return new Response(JSON.stringify(data), { status });
  });
  return calls;
}

test('Anfrage prüfen und Pfad bilden', () => {
  const p = new URL(geocodePath({ q: '  Bonn\n Hbf ', lat: 50.734, lon: 7.099 }), 'https://x');
  assert.equal(p.pathname, '/search');
  assert.equal(p.searchParams.get('q'), 'Bonn Hbf');
  assert.equal(p.searchParams.get('viewbox'), '6.1,51.7,8.1,49.7');
  assert.equal(new URL(geocodePath({ q: 'Bonn' }), 'https://x').searchParams.has('viewbox'), false);
  assert.match(geocodePath({ reverse: { lat: 50.7323, lon: 7.0969 } }), /^\/reverse\?.*lat=50\.73230&lon=7\.09690$/);
  for (const bad of [undefined, {}, { q: 'ab' }, { q: 5 }, { q: 'x'.repeat(201) }, { q: 'Bonn', lat: 'x', lon: 7 }, { q: 'Bonn', lat: 50 },
    { reverse: null }, { reverse: { lat: 91, lon: 0 } }, { reverse: { lat: '50', lon: 7 } }]) {
    assert.throws(() => geocodePath(/** @type {any} */ (bad)), (/** @type {any} */ e) => e.status === 400, JSON.stringify(bad));
  }
});

test('Suche: gekürzte Treffer, Zwischenspeicher, Fehler ohne Einzelheiten, Grenze je Anschluss', async () => {
  const calls = fakeNominatim(url => (url.searchParams.get('q') === 'Ausfall' ? [503, {}]
    : [200, [{ lat: '50.73', lon: '7.10', name: 'Bonn', display_name: 'geheim', address: { city: 'Bonn', country: 'Deutschland', suburb: 'x' } }]]));
  const warn = mock.method(console, 'warn', () => {});
  const server = createServer(handleGeocode);
  await new Promise(r => server.listen(0, '127.0.0.1', () => r(true)));
  const base = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  const post = (body, headers = {}) => realFetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  try {
    const first = await post({ q: 'Bonn' });
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { results: [{ lat: '50.73', lon: '7.10', name: 'Bonn', address: { city: 'Bonn', country: 'Deutschland' } }] });
    assert.match(calls[0].agent, /CycloRouter/);
    await (await post({ q: ' Bonn ' })).json();
    assert.equal(calls.length, 1, 'zweite Suche aus dem Zwischenspeicher');

    assert.equal((await post({ q: 'ab' })).status, 400);
    assert.equal((await post({ q: 'Bonn' }, { Origin: 'https://fremd.example' })).status, 403);
    assert.equal((await realFetch(base)).status, 405);
    assert.equal(calls.length, 1);

    const failed = await post({ q: 'Ausfall' });
    assert.equal(failed.status, 502);
    assert.doesNotMatch(await failed.text(), /Nominatim/);
    assert.ok(!warn.mock.calls.some(c => c.arguments.join(' ').includes('Ausfall')), 'Suchtext nicht im Log');

    // Viele gleichzeitige neue Suchen: Die Warteschlange ist begrenzt, der Rest bekommt sofort eine Absage
    const many = Array.from({ length: 14 }, (_, i) => post({ q: `Ort ${i}` }).then(r => r.status));
    const refused = await Promise.race([Promise.any(many.map(async p => { assert.equal(await p, 503); return true; })), new Promise(r => setTimeout(r, 900, false))]);
    assert.equal(refused, true, 'Absage ohne Warten');
    server.closeAllConnections();
    await Promise.allSettled(many);
  } finally {
    server.close();
    mock.restoreAll();
  }
});

test('Warteschlange: höchstens eine Anfrage pro Sekunde, Eiliges zuerst', async () => {
  const calls = fakeNominatim(() => [200, {}]);
  try {
    await Promise.all([nominatim('/a'), nominatim('/b'), nominatim('/eilig', { urgent: true })]);
    const own = calls.filter(c => /\/(a|b|eilig)$/.test(c.url));
    assert.equal(own.at(-1).url.endsWith('/b'), true, own.map(c => c.url).join());
    for (let i = 1; i < calls.length; i++) assert.ok(calls[i].t - calls[i - 1].t >= 1000, `Abstand ${calls[i].t - calls[i - 1].t} ms`);
  } finally { mock.restoreAll(); }
});
