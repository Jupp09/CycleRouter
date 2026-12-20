// Navigation (js/navigation.js): simulierte Fahrten auf echten BRouter-Routen in Bonn (fixtures/nav-bonn.json) –
// mit GPS-Rauschen, Ausreißern, Umweg, Abkürzung, Wenden. Eigene aufgezeichnete Fahrten: npm run nav:replay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNavigator, distanceSpeech, distanceText, rejoinRoute, rejoinTarget, turnText } from '../../js/navigation.js';
import { deriveTurns } from '../../js/routeGeometry.js';
import { approxDist, computeStats, destination, indexAtDistance, seededRandom } from '../../js/utils.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/nav-bonn.json', import.meta.url), 'utf8'));
/** @returns {any} */
const asRoute = ({ coords, turns }, withTurns = true) => ({ coords, turns: withTurns ? turns : [], ...computeStats(coords), waypoints: [], segments: [] });
const AB = asRoute(fx.ab), LOOP = asRoute(fx.loop);
const distance = (a, b) => approxDist(a.lat, a.lon, b.lat, b.lon);

/** Punkt bei `along` m auf der Route und die Fahrtrichtung dort (Grad) */
function pointAt(route, along) {
  const i = Math.max(1, indexAtDistance(route, Math.min(along, route.distance)));
  const [a, b] = [route.coords[i - 1], route.coords[i]];
  const span = route.cum[i] - route.cum[i - 1] || 1;
  const t = Math.min(1, Math.max(0, (along - route.cum[i - 1]) / span));
  const lat = a[0] + (b[0] - a[0]) * t, lon = a[1] + (b[1] - a[1]) * t;
  const heading = Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI;
  return { lat, lon, heading };
}

/**
 * Fahrt als GPS-Positionen: `plan` ist eine Liste von Abschnitten {to (m auf der Route), speed (m/s), side (m quer
 * zur Route, + rechts)}; jede Sekunde eine Position mit normalverteiltem Fehler `noise` (m).
 */
function ride(route, plan, { noise = 5, seed = 7, start = 0, t0 = Date.UTC(2026, 5, 1, 8) } = {}) {
  const rnd = seededRandom(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const fixes = [];
  let along = start, time = t0;
  for (const { to, speed = 5, side = 0 } of plan) {
    const dir = Math.sign(to - along) || 1;
    while ((to - along) * dir > 0) {
      along = dir > 0 ? Math.min(to, along + speed) : Math.max(to, along - speed);
      const p = pointAt(route, along);
      const off = side ? destination(p, p.heading + 90, side) : p;
      const q = destination(destination(off, 0, gauss() * noise), 90, gauss() * noise);
      fixes.push({ lat: q.lat, lon: q.lon, accuracy: 8, time: time += 1000, truth: along });
    }
  }
  return fixes;
}

function run(route, fixes, options) {
  const nav = createNavigator(route, options);
  const states = fixes.map(f => nav.update(f));
  return { nav, states, said: states.map(s => s.announce).filter(Boolean) };
}

test('Texte: Entfernungen und Hinweise', () => {
  assert.equal(distanceSpeech(180), 'In 180 Metern');
  assert.equal(distanceSpeech(430), 'In 450 Metern');
  assert.equal(distanceSpeech(1000), 'In einem Kilometer');
  assert.equal(distanceSpeech(1460), 'In 1,5 Kilometern');
  assert.equal(distanceSpeech(4), 'In 10 Metern');
  assert.equal(distanceText(80), '80 m');
  assert.equal(distanceText(12345), '12 km');
  assert.deepEqual(turnText({ cmd: 2 }), { sign: 'left', text: 'Links abbiegen' });
  assert.deepEqual(turnText({ cmd: 14, exit: 2 }), { sign: 'roundabout', text: 'Im Kreisverkehr die 2. Ausfahrt nehmen' });
  assert.equal(turnText({ cmd: 1 }), null, 'geradeaus ist kein Hinweis');
});

test('Normale Fahrt: jeder Hinweis rechtzeitig und in Reihenfolge, Ziel erreicht', () => {
  const { nav, states, said } = run(AB, ride(AB, [{ to: AB.distance + 10 }], { noise: 6 }));
  assert.ok(nav.turns.length >= 10, `${nav.turns.length} Hinweise`);
  assert.ok(!states.some(s => s.status === 'offRoute'), 'nie neben der Route');
  assert.ok(!states.some(s => s.wrongWay), 'nie falsche Richtung');
  assert.equal(states.at(-1).status, 'finished');
  assert.equal(said.at(-1), 'Ziel erreicht');
  // Jeder Hinweis kurz davor angesagt (gleich danach folgende als „…, dann …“), in der Reihenfolge der Route
  const now = states.filter(s => s.announce && s.next && s.announce.startsWith(s.next.text));
  for (let i = 1; i < now.length; i++) assert.ok(now[i].next.along > now[i - 1].next.along, `Reihenfolge bei ${now[i].announce}`);
  assert.ok(now.every(s => s.next.distance <= 60), 'kurz davor');
  const covered = new Set(now.map(s => s.next.along));
  for (const s of now.filter(n => n.next.then)) covered.add(nav.turns[nav.turns.findIndex(t => t.along === s.next.along) + 1].along);
  assert.equal(said.filter(s => / dann /.test(s) && !s.startsWith('In ')).length, now.filter(s => s.next.then).length);
  assert.ok(nav.turns.every(t => covered.has(t.along)), `${covered.size} von ${nav.turns.length} angesagt`);
  // Frühe Ansagen, wo der Abstand es zulässt
  const early = said.filter(s => /^In \d+ Metern /.test(s));
  assert.ok(early.length >= 5, early.join(' | '));
  assert.ok(early.every(s => /^In \d+ Metern [a-zä]/.test(s)), 'Hinweis klein weiter: „In 200 Metern links abbiegen“');
});

test('Position: Abstand und Rest plausibel, Ankunft nach Tempo', () => {
  const half = 1500; // nicht im Kreisverkehr bei 1755–1834 m, wo zwei Stellen der Route fast am selben Ort liegen
  const normal = run(AB, ride(AB, [{ to: half, speed: 5 }], { noise: 3 })).states.at(-1);
  assert.ok(Math.abs(normal.along - half) < 20, `along ${normal.along}`);
  assert.ok(normal.offset < 20);
  assert.ok(Math.abs(normal.remaining - (AB.distance - half)) < 20);
  assert.ok(normal.eta > Date.UTC(2026, 5, 1, 8));
  const slow = run(AB, ride(AB, [{ to: half, speed: 2.5 }], { noise: 3 })).states.at(-1);
  assert.ok(slow.remainingTime > normal.remainingTime * 1.5, `${slow.remainingTime} vs ${normal.remainingTime}`);
});

test('Umweg: „Route verlassen“, Weg zurück, „Zurück auf der Route“', () => {
  const fixes = ride(AB, [
    { to: 1200 }, { to: 1250, side: 60 }, { to: 1600, side: 160 }, { to: 1650, side: 60 }, { to: AB.distance + 10 },
  ]);
  const { states, said } = run(AB, fixes);
  const off = states.findIndex(s => s.status === 'offRoute');
  assert.ok(off > 0, 'als verlassen erkannt');
  assert.equal(said.filter(s => s === 'Route verlassen').length, 1);
  assert.ok(states[off].rejoin && states[off].rejoin.distance > 40, JSON.stringify(states[off].rejoin));
  assert.equal(said.filter(s => s === 'Zurück auf der Route').length, 1);
  assert.ok(said.indexOf('Route verlassen') < said.indexOf('Zurück auf der Route'));
  assert.equal(states.at(-1).status, 'finished');
  // neben der Route keine Abbiegeansagen
  const back = states.findIndex((s, i) => i > off && s.status === 'onRoute');
  assert.ok(states.slice(off + 1, back).every(s => !s.announce), 'still, solange neben der Route');
});

test('GPS-Ausreißer und ungenaue Positionen ändern nichts', () => {
  const fixes = ride(AB, [{ to: 2000 }]);
  fixes[200] = { ...fixes[200], lat: fixes[200].lat + 0.002 }; // 220 m daneben, eine Position
  fixes[300] = { ...fixes[300], lat: fixes[300].lat + 0.01, accuracy: 400 }; // 1 km daneben, aber als ungenau gemeldet
  const { states } = run(AB, fixes);
  assert.ok(!states.some(s => s.status === 'offRoute'));
  assert.equal(states[300].weak, true);
  assert.equal(states[300].along, states[299].along);
});

test('Rundkurs: beginnt am Start, nicht am Ziel, bleibt auf der richtigen Passage', () => {
  // Die Runde hat eine Stichstraße mit Wendeschleife, einen Kreisverkehr mit Kehrtwende und eine Wende – dort
  // liegen zwei Stellen der Route am selben Ort. Die Zuordnung darf dort wechseln, aber nur zwischen Stellen,
  // die wirklich beieinander liegen, und muss danach wieder stimmen. Mehrere Zufallsfahrten.
  for (let seed = 1; seed <= 8; seed++) {
    const fixes = ride(LOOP, [{ to: LOOP.distance + 10 }], { noise: 6, seed });
    const { states, said } = run(LOOP, fixes);
    assert.ok(states[0].along < 50, `Start bei ${states[0].along}`);
    let wrong = 0;
    states.forEach((s, i) => {
      const truth = Math.min(fixes[i].truth, LOOP.distance);
      if (Math.abs(s.along - truth) <= 60) return;
      wrong++;
      const a = pointAt(LOOP, s.along), b = pointAt(LOOP, truth);
      assert.ok(distance(a, b) < 40, `Seed ${seed}, Position ${i}: ${Math.round(s.along)} statt ${Math.round(truth)} m, ${Math.round(distance(a, b))} m entfernt`);
    });
    assert.ok(wrong < states.length * 0.03, `Seed ${seed}: ${wrong} Positionen auf der anderen Passage`);
    assert.ok(states.slice(-100).every((s, k) => Math.abs(s.along - Math.min(fixes[states.length - 100 + k].truth, LOOP.distance)) < 30));
    assert.ok(!states.some(s => s.status === 'offRoute' || s.wrongWay), `Seed ${seed}`);
    assert.ok(states.findIndex(s => s.status === 'finished') > states.length * 0.98, 'erst am Ende');
    assert.equal(said.at(-1), 'Ziel erreicht');
  }
});

test('Falsche Richtung: rückwärts gefahren, dann wieder vorwärts', () => {
  const { states, said } = run(AB, ride(AB, [{ to: 2000 }, { to: 1600 }, { to: 2600 }]));
  const wrong = states.findIndex(s => s.wrongWay);
  assert.ok(wrong > 400 && wrong < 420, `erkannt bei ${wrong}`);
  assert.ok(said.includes('Falsche Richtung – bitte wenden'));
  assert.equal(states.at(-1).wrongWay, false);
  assert.ok(!states.some(s => s.status === 'offRoute'));
});

test('Abkürzung: weiter vorn wieder auf der Route', () => {
  const a = pointAt(AB, 900), b = pointAt(AB, 2200);
  const fixes = ride(AB, [{ to: 900 }]);
  let time = fixes.at(-1).time;
  for (let k = 1; k <= 60; k++) {
    fixes.push({ lat: a.lat + (b.lat - a.lat) * k / 60, lon: a.lon + (b.lon - a.lon) * k / 60, accuracy: 8, time: time += 1000 });
  }
  fixes.push(...ride(AB, [{ to: 2800 }], { start: 2200, t0: time }));
  const { states } = run(AB, fixes);
  const last = states.at(-1);
  assert.equal(last.status, 'onRoute');
  assert.ok(Math.abs(last.along - 2800) < 30, `along ${last.along}`);
  assert.ok(!last.next || last.next.along > 2800 - 12);
});

test('Vor dem Start: Abstand und Weg zur Route, dann Einstieg', () => {
  const s = pointAt(AB, 0);
  const away = destination(s, 225, 500);
  const nav = createNavigator(AB);
  const first = nav.update({ ...away, accuracy: 8, time: 1000 });
  assert.equal(first.status, 'start');
  assert.equal(first.along, null);
  // die nächste Stelle der Route (hier nicht der Start), mit ihrem Abstand
  assert.ok(first.rejoin && first.rejoin.distance > 100 && first.rejoin.distance <= 500, JSON.stringify(first.rejoin));
  assert.ok(Math.abs(first.offset - first.rejoin.distance) <= 1);
  const on = nav.update({ lat: s.lat, lon: s.lon, accuracy: 8, time: 120000 });
  assert.equal(on.status, 'onRoute');
  assert.ok(on.along < 30);
});

test('Hinweise aus der Form der Route, wenn der Dienst keine liefert', () => {
  for (const route of [AB, LOOP]) {
    const clear = route.turns.filter(t => [2, 4, 5, 7].includes(t.cmd));
    const derived = deriveTurns(route);
    const side = c => ([2, 3, 4, 8, 17].includes(c) ? 'L' : 'R');
    const hit = clear.filter(t => derived.some(d => Math.abs(route.cum[d.i] - route.cum[t.i]) <= 25 && side(d.cmd) === side(t.cmd)));
    // Versätze (links und wenige Meter später rechts) heben sich über 15 m auf und fehlen – daher nicht alle
    assert.ok(hit.length >= clear.length * 0.65, `${hit.length} von ${clear.length} klaren Abbiegungen gefunden`);
    assert.ok(derived.length <= route.turns.length * 2, `${derived.length} abgeleitet, ${route.turns.length} von BRouter`);
  }
  const plain = asRoute(fx.ab, false);
  const { nav, said } = run(plain, ride(plain, [{ to: plain.distance + 10 }]));
  assert.ok(nav.turns.length >= 5);
  assert.ok(said.filter(s => /abbiegen/.test(s)).length >= 5, said.join(' | '));
});

test('Stopps und Wasser entlang der Route werden angekündigt', () => {
  const points = [{ along: 2500, kind: 'stop', name: 'Bäckerei: Kraus' }, { along: 3000, kind: 'water', name: 'Trinkwasser' }];
  const { states, said } = run(AB, ride(AB, [{ to: 2900 }]), { points });
  assert.ok(said.some(s => /^Bäckerei: Kraus in (250|300) Metern$/.test(s)), said.join(' | '));
  assert.equal(states.at(-1).point.name, 'Trinkwasser');
  assert.ok(Math.abs(states.at(-1).point.distance - 100) < 20);
});

test('Neu berechnen unterwegs: Weg vom Standort, dann der Rest der Route', () => {
  // Bei km 1,2 400 m neben der Route; der „berechnete“ Weg führt in einem Bogen zur Stelle 250 m weiter vorn
  const off = destination(pointAt(AB, 1200), pointAt(AB, 1200).heading + 90, 400);
  const target = rejoinTarget(AB, 1200);
  assert.ok(Math.abs(target.along - 1450) < 60, `Ziel bei ${Math.round(target.along)} m`);
  const mid = destination({ lat: (off.lat + target.lat) / 2, lon: (off.lon + target.lon) / 2 }, 0, 100);
  /** @type {any} */
  const leg = { coords: [[off.lat, off.lon, 60], [mid.lat, mid.lon, 60], [target.lat, target.lon, 60]], turns: [] };
  const points = [{ along: 800, kind: 'water', name: 'Brunnen' }, { along: 3000, kind: 'stop', name: 'Bäcker' }];
  const { route: r, points: p } = rejoinRoute(AB, leg, target.along, points);

  const legLength = r.cum[2];
  assert.ok(Math.abs(r.distance - (legLength + AB.distance - target.along)) < 1, 'Länge = Weg + Rest');
  assert.deepEqual(r.coords.at(-1), AB.coords.at(-1), 'endet am Ziel');
  assert.equal(r.detour, legLength);
  assert.deepEqual(p.map(x => x.name), ['Bäcker'], 'Halt hinter dem Einstieg bleibt, der davor fällt weg');
  assert.ok(Math.abs(p[0].along - (3000 - target.along + legLength)) < 1);
  // Hinweise des Rests zeigen weiter auf dieselben Stellen
  const after = AB.turns.filter(t => AB.cum[t.i] > target.along + 50);
  for (const t of after) {
    const moved = r.turns.find(u => u.cmd === t.cmd && r.coords[u.i] === AB.coords[t.i]);
    assert.ok(moved, `Hinweis bei ${Math.round(AB.cum[t.i])} m übernommen`);
  }

  // Fahrt auf dem neuen Weg: gleich „auf der Route“, nie daneben, Ziel erreicht
  const { states } = run(r, ride(r, [{ to: r.distance + 10 }], { noise: 5 }));
  assert.ok(!states.some(s => s.status === 'offRoute'), 'nie neben der Route');
  assert.equal(states.at(-1).status, 'finished');

  // Kurz vor dem Ziel: nicht über das Ziel hinaus
  assert.equal(rejoinTarget(AB, AB.distance - 100).along, AB.distance);
});
