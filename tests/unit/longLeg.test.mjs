// Lange Teilstücke, an denen alle Dienste scheitern: Die Meldung nennt den wahrscheinlichen Grund (js/routing/index.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route, providers } from '../../js/routing/index.js';

const BREMEN = { lat: 53.0793, lon: 8.8017 }, KOPENHAGEN = { lat: 55.6761, lon: 12.5683 };
const WATCHDOG = () => new Response('operation killed by thread-priority-watchdog', { status: 400 });
let now = Date.now();

/** Fehler der Route Bremen → Kopenhagen; `own`: Antwort des eigenen Servers, die übrigen Dienste geben auf */
async function failure(t, own, opts = {}) {
  now += 10 * 60 * 1000; // Pausen (eigener Server, „ausgelastet“) aus dem vorigen Test sind vorbei
  t.mock.method(Date, 'now', () => now);
  const later = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', fn => later(fn, 0)); // neue Versuche ohne Wartezeit
  t.mock.method(globalThis, 'fetch', async url => {
    const u = String(url);
    if (u.startsWith('https://brouter.de/')) return WATCHDOG();
    if (u.includes('valhalla')) return Response.json({ error_code: 154, error: 'too long' }, { status: 400 });
    return u.includes('lonlats=') ? own() : Response.json({ enabled: true });
  });
  const run = () => route(providers.brouter, [BREMEN, KOPENHAGEN],
    { bike: 'trekking', traffic: 'normal', eurovelo: 'off', avoidFerries: false, blocks: [], ...opts }, new AbortController().signal)
    .then(() => assert.fail('Fehler erwartet'), e => e);
  return { first: await run(), again: await run() }; // `again`: eigener Server pausiert noch
}

test('Eigener Server gibt auf: Strecke zu lang, Rat zu Zwischenstopps', async t => {
  const { first, again } = await failure(t, () => new Response('Gateway Timeout', { status: 504 }));
  for (const e of [first, again]) {
    assert.match(e.message, /^Diese Strecke ist zu lang, .*km Luftlinie.*Zwischenstopps/);
    assert.equal(e.tooLong, true);
  }
});

test('„Fähren meiden“: Meldung nennt die Option', async t => {
  const { first } = await failure(t, () => new Response('Gateway Timeout', { status: 504 }), { avoidFerries: true });
  assert.match(first.message, /^Ohne Fähre wurde kein Weg gefunden .*Insel.*„Fähren meiden“ ausschalten/);
});

test('Eigener Server weg oder voll: neuer Versuch statt „zu lang“', async t => {
  for (const text of ['BRouter nicht erreichbar, retry later', 'BRouter: Warteschlange voll, retry later']) {
    const { first, again } = await failure(t, () => new Response(text, { status: 503 }));
    for (const e of [first, again]) {
      assert.match(e.message, /^Der CycloRouter-Server ist gerade nicht erreichbar oder ausgelastet/);
      assert.equal(e.busy, true);
      assert.ok(!e.tooLong, 'zählt in der Statistik als ausgelastet');
    }
    t.mock.restoreAll();
  }
});
