// Mehrere eigene BRouter-Server hinter /api/brouter (server/brouterProxy.mjs): Konfiguration, Wahl des Servers,
// Verteilung unter Last, lange Teilstücke, Ausfall, hochgeladene Profile mit eigener ID. Zwei Schein-BRouter auf
// freien Ports zählen gleichzeitige Anfragen und vergeben eigene Profil-IDs – kein Netz nötig.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { configure, parseBackends, pickBackend, legKm, handleBrouter } from '../../server/brouterProxy.mjs';

const SHORT = '7.100000,50.730000|7.150000,50.700000'; // Bonn, ~5 km
const LONG = '8.800000,53.080000|11.580000,48.140000'; // Bremen → München, ~580 km
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** @param {import('node:http').Server} server */
const portOf = server => /** @type {import('node:net').AddressInfo} */ (server.address()).port;
const servers = [];

/** Schein-BRouter: rechnet `delay` ms, zählt gleichzeitige Anfragen, kennt nur selbst hochgeladene Profile */
async function fakeBrouter(name, delay = 0) {
  const stats = { active: 0, max: 0, count: 0, uploads: 0, profiles: new Map() };
  let n = 0;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/brouter/profile' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const id = `custom_${name}_${++n}`;
      stats.profiles.set(id, body);
      stats.uploads++;
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ profileid: id }));
      return;
    }
    const profile = url.searchParams.get('profile');
    stats.count++;
    if (profile.startsWith('custom_') && !stats.profiles.has(profile)) {
      res.writeHead(400, { 'Content-Type': 'text/plain' }).end(`profile ${profile} does not exist`);
      return;
    }
    stats.active++;
    stats.max = Math.max(stats.max, stats.active);
    await sleep(delay);
    stats.active--;
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ backend: name, profile }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(null)));
  servers.push(server);
  return { url: `http://127.0.0.1:${portOf(server)}`, stats };
}

/** Adresse, an der niemand lauscht (Server weg) */
async function closedUrl() {
  const s = createServer();
  await new Promise(resolve => s.listen(0, '127.0.0.1', () => resolve(null)));
  const port = portOf(s);
  await new Promise(resolve => s.close(() => resolve(null)));
  return `http://127.0.0.1:${port}`;
}

const proxy = createServer((req, res) => { handleBrouter(req, res, new URL(req.url, 'http://localhost')); });
await new Promise(resolve => proxy.listen(0, '127.0.0.1', () => resolve(null)));
servers.push(proxy);
const P = `http://127.0.0.1:${portOf(proxy)}`;
const route = (lonlats, profile = 'trekking') => fetch(`${P}/api/brouter?lonlats=${encodeURIComponent(lonlats)}&profile=${profile}`)
  .then(async r => ({ status: r.status, text: await r.text() }));

after(() => {
  for (const s of servers) { s.closeAllConnections(); s.close(); }
});

test('parseBackends: eine Adresse wie bisher, Listen, PARALLEL je Server oder für alle, LONG', () => {
  assert.deepEqual(parseBackends({}), []);
  const one = parseBackends({ BROUTER_URL: 'https://brouter.example.org/brouter/', BROUTER_PARALLEL: '4' });
  assert.deepEqual(one, [{ name: 'brouter.example.org', base: 'https://brouter.example.org', parallel: 4, long: false, active: 0, downUntil: 0 }]);
  const two = parseBackends({ BROUTER_URL: 'http://a:17777, https://eos.example.org', BROUTER_PARALLEL: '2,8', BROUTER_LONG: 'https://eos.example.org/' });
  assert.deepEqual(two.map(b => [b.name, b.parallel, b.long]), [['a:17777', 2, false], ['eos.example.org', 8, true]]);
  assert.deepEqual(parseBackends({ BROUTER_URL: 'http://a,http://b', BROUTER_PARALLEL: '3' }).map(b => b.parallel), [3, 3], 'ein Wert gilt für alle');
  assert.deepEqual(parseBackends({ BROUTER_URL: 'http://a,http://b' }).map(b => b.parallel), [1, 1], 'Standard 1');
  assert.equal(parseBackends({ BROUTER_URL: 'http://a,http://a/' }).length, 1, 'doppelte Adresse nur einmal');
});

test('pickBackend: lange zuerst auf schnelle Server, kurze auf die übrigen, weggefallene und volle nie', () => {
  const now = 1000;
  const vs = { name: 'vs', base: 'vs', parallel: 2, long: false, active: 0, downUntil: 0 };
  const eos = { name: 'eos', base: 'eos', parallel: 8, long: true, active: 0, downUntil: 0 };
  assert.equal(pickBackend([vs, eos], true, now), eos);
  assert.equal(pickBackend([vs, eos], false, now), vs);
  assert.equal(pickBackend([{ ...vs, active: 2 }, eos], false, now), eos, 'voll → der andere');
  assert.equal(pickBackend([vs, { ...eos, downUntil: 5000 }], true, now), vs, 'weg → der andere');
  assert.equal(pickBackend([{ ...vs, active: 2 }, { ...eos, active: 8 }], false, now), null);
  // Ohne Vorzug: der am wenigsten ausgelastete
  const a = { ...vs, long: false, parallel: 2, active: 1 }, b = { ...vs, name: 'b', parallel: 8, active: 2 };
  assert.equal(pickBackend([a, b], false, now), b);
});

test('legKm: Luftlinie erster bis letzter Punkt', () => {
  assert.ok(Math.abs(legKm(LONG) - 584) < 10, String(legKm(LONG)));
  assert.ok(legKm(SHORT) < 10);
  assert.equal(legKm('7,50'), 0);
});

test('Unter Last rechnen beide Server, keiner über seine Plätze', async () => {
  const a = await fakeBrouter('a', 150), b = await fakeBrouter('b', 150);
  configure({ BROUTER_URL: `${a.url},${b.url}`, BROUTER_PARALLEL: '1,2' });
  const results = await Promise.all(Array.from({ length: 6 }, () => route(SHORT)));
  assert.ok(results.every(r => r.status === 200), JSON.stringify(results.map(r => r.status)));
  assert.ok(a.stats.max <= 1 && b.stats.max <= 2, `a ${a.stats.max}, b ${b.stats.max}`);
  assert.ok(a.stats.count > 0 && b.stats.count > 0, 'beide rechnen');
  assert.equal(a.stats.count + b.stats.count, 6);
});

test('Langes Teilstück geht an den Server in BROUTER_LONG, kurzes an den anderen', async () => {
  const vs = await fakeBrouter('vs'), eos = await fakeBrouter('eos');
  configure({ BROUTER_URL: `${vs.url},${eos.url}`, BROUTER_PARALLEL: '2,8', BROUTER_LONG: eos.url });
  assert.equal(JSON.parse((await route(LONG)).text).backend, 'eos');
  assert.equal(JSON.parse((await route(SHORT)).text).backend, 'vs');
});

test('Fällt ein Server aus, rechnet der andere; sind alle weg, kommt 503', async () => {
  const b = await fakeBrouter('b');
  configure({ BROUTER_URL: `${await closedUrl()},${b.url}` });
  const r = await route(SHORT);
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.text).backend, 'b');
  configure({ BROUTER_URL: `${await closedUrl()},${await closedUrl()}` });
  const none = await route(SHORT);
  assert.equal(none.status, 503);
  assert.match(none.text, /retry later/, 'der Browser weicht dann auf brouter.de aus');
});

test('Hochgeladenes Profil: auf beiden Servern, eigene ID, je Server umgeschrieben und bei Bedarf nachgeladen', async () => {
  const a = await fakeBrouter('a'), b = await fakeBrouter('b');
  configure({ BROUTER_URL: `${a.url},${b.url}`, BROUTER_PARALLEL: '1,1' });
  const up = await fetch(`${P}/api/brouter/profile`, { method: 'POST', body: '---context:global\nassign costfactor 1\n' });
  assert.equal(up.status, 200);
  const { profileid } = await up.json();
  assert.match(profileid, /^cr_[0-9a-f]{16}$/);
  assert.equal(a.stats.uploads, 1);
  assert.equal(b.stats.uploads, 1);
  // Gleicher Text → dieselbe ID, kein erneuter Upload
  const again = await (await fetch(`${P}/api/brouter/profile`, { method: 'POST', body: '---context:global\nassign costfactor 1\n' })).json();
  assert.equal(again.profileid, profileid);
  assert.equal(a.stats.uploads + b.stats.uploads, 2);

  // Beide gleichzeitig belegt → jeder bekommt seine eigene ID
  const [r1, r2] = await Promise.all([route(SHORT, profileid), route(SHORT, profileid)]);
  const seen = [JSON.parse(r1.text), JSON.parse(r2.text)].map(x => `${x.backend}:${x.profile}`).sort();
  assert.deepEqual(seen, ['a:custom_a_1', 'b:custom_b_1']);

  // Server a hat das Profil vergessen (Neustart) → einmal nachladen, Route trotzdem
  a.stats.profiles.clear();
  const r3 = await route(SHORT, profileid);
  assert.equal(r3.status, 200);
  assert.equal(JSON.parse(r3.text).profile, 'custom_a_2');
  assert.equal(a.stats.uploads, 2);
});

test('Unbekannte Proxy-Profil-ID → 400 mit „profile“, damit der Browser neu hochlädt', async () => {
  const a = await fakeBrouter('a');
  configure({ BROUTER_URL: a.url });
  const r = await route(SHORT, 'cr_0123456789abcdef');
  assert.equal(r.status, 400);
  assert.match(r.text, /profile/i);
  assert.equal(a.stats.count, 0, 'der Server wird gar nicht erst gefragt');
});
