// „Andere Strecken zeigen“ (js/app/alternativesView.js): vergleichen, übernehmen (Liste, Karte, Pfeiltasten),
// Rückgängig, Zwischenstopp auf der gewählten Strecke, Routen-Link, Speichern und Öffnen, Überlastung.
// BRouter ist nachgestellt (feste Linien je `alternativeidx`), damit das Ergebnis nicht von brouter.de abhängt.
import { STATE, HAS_ROUTE, IDLE, register, saveRoute } from './lib/app.mjs';

export const title = 'Andere Strecken zum selben Ziel';

const A = { lat: 50.94, lon: 6.95, label: 'Köln' }, B = { lat: 50.73, lon: 7.10, label: 'Bonn' };

/** Attrappe: Bogen zwischen den Punkten, je Nummer anders weit ausgebeult; `window.__alt` zählt und steuert. */
const STUB = `(() => {
  const real = window.fetch;
  window.__alt = { calls: [], busy: false, same: false };
  window.fetch = async (url, init) => {
    const u = String(url);
    if (!/brouter/.test(u) || !u.includes('lonlats=')) return /\\/api\\/brouter$/.test(u) ? new Response('', { status: 404 }) : real(url, init);
    const q = new URL(u).searchParams, idx = Number(q.get('alternativeidx'));
    window.__alt.calls.push(idx);
    if (window.__alt.busy && idx) return new Response('operation killed by thread-priority-watchdog', { status: 400 });
    const [[x0, y0], [x1, y1]] = q.get('lonlats').split('|').map(p => p.split(',').map(Number));
    const far = Math.hypot(x1 - x0, y1 - y0) > 0.05, bulge = window.__alt.same || !far ? 0 : [0, 0.05, -0.05][idx];
    const coordinates = Array.from({ length: 201 }, (_, i) => { const t = i / 200;
      return [x0 + (x1 - x0) * t + bulge * Math.sin(Math.PI * t), y0 + (y1 - y0) * t, 50 + 40 * idx * Math.sin(Math.PI * t)]; });
    return new Response(JSON.stringify({ features: [{ geometry: { coordinates },
      properties: { messages: [], voicehints: far ? [[60, 2, 0, 0, -90], [140, 5, 0, 0, 90]] : [] } }] }), { status: 200 });
  };
  return true;
})()`;

const NOW = `(async () => { const s = ${STATE}, r = s.route, o = r?.origin || r?.base || r;
  const rows = [...document.querySelectorAll('#alternatives-list [role=radio]')];
  return { variant: s.track?.variant ?? 0, km: Math.round(r.distance / 100) / 10, turns: r.turns?.length ?? 0, vias: s.vias.length,
    mid: r.coords.some(c => Math.abs(c[0] - 50.835) < 0.01 && c[1] > 7.06), originVariant: o?.variant ?? 0,
    offer: !document.querySelector('#alternatives').hidden && !document.querySelector('#alternatives-offer').hidden,
    rows: rows.map(b => b.textContent), checked: rows.findIndex(b => b.getAttribute('aria-checked') === 'true'),
    lines: document.querySelectorAll('.alternative-line').length, hash: location.hash,
    hint: document.querySelector('#alternatives-hint').textContent, calls: window.__alt?.calls.slice(),
    focus: rows.indexOf(document.activeElement), undo: document.querySelector('#btn-undo').getAttribute('aria-label') }; })()`;

export default async function ({ app, page: newPage, check, step, sleep }) {
  const page = await newPage({ height: 950, accounts: true });
  const { ev, waitFor } = page;
  const route = () => ev(`(async () => { const w = await import('/js/app/waypoints.js');
    w.setPoint('start', ${JSON.stringify(A)}, { label: 'Köln' }); w.setPoint('end', ${JSON.stringify(B)}, { label: 'Bonn' }); return true; })()`);
  const ready = () => waitFor(`${HAS_ROUTE} && ${IDLE}`, 30000);
  const find = () => ev(`document.querySelector('#btn-alternatives').click(); true`);
  const found = () => waitFor(`document.querySelectorAll('#alternatives-list button').length > 0`, 20000);
  await page.open(app, { view: { center: [50.83, 7.02], zoom: 11 }, storage: { bike: 'trekking', mode: 'ab' } });
  await ev(STUB);

  step('Suchen');
  await route();
  check('Route berechnet', await ready());
  let now = await ev(NOW);
  check('Angebot da, noch keine Anfrage dafür', now.offer && now.calls.every(i => i === 0), JSON.stringify(now));
  await find();
  check('Liste erscheint', await found());
  now = await ev(NOW);
  check('Drei Strecken, der Vorschlag gewählt', now.rows.length === 3 && now.checked === 0 && now.rows[0].startsWith('Vorschlag'), JSON.stringify(now.rows));
  check('Mit Länge, Höhenmetern, Zeit und Unterschied', /km · ↑ .* m · .*% anders/.test(now.rows[1]), now.rows[1]);
  check('Zwei gestrichelte Linien auf der Karte', now.lines === 2, String(now.lines));
  check('Fokus auf der gewählten', now.focus === 0, String(now.focus));
  await page.shot('1-vergleich');

  step('Übernehmen');
  await ev(`document.querySelectorAll('#alternatives-list button')[1].click(); true`); await ready(); await sleep(300);
  now = await ev(NOW);
  check('Andere Strecke gilt', now.variant === 1 && now.checked === 1 && now.mid, JSON.stringify(now));
  check('Liste bleibt, Abbiegehinweise des Diensts', now.rows.length === 3 && now.turns === 2, `${now.rows.length}, ${now.turns}`);
  check('Link trägt sie (a=1)', /[#&]a=1(&|$)/.test(now.hash), now.hash);
  check('Rückgängig nennt sie', now.undo === 'Rückgängig: Andere Strecke gewählt', now.undo);
  const link = now.hash;
  await ev(`document.querySelector('#btn-undo').click(); true`); await sleep(400);
  now = await ev(NOW);
  check('Rückgängig: wieder der Vorschlag, Liste bleibt', now.variant === 0 && now.checked === 0 && now.rows.length === 3 && !/[#&]a=/.test(now.hash), JSON.stringify(now));

  step('Pfeiltasten und Karte');
  await ev(`document.querySelector('#alternatives-list button').focus(); true`);
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  await ready(); await sleep(400);
  now = await ev(NOW);
  check('Pfeil nach unten wählt die nächste, Fokus bleibt', now.variant === 1 && now.focus === 1, JSON.stringify(now));
  await ev(`(() => { const p = [...document.querySelectorAll('.alternative-hit')].at(-1);
    const m = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM());
    p.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: m.x, clientY: m.y })); return true; })()`);
  await ready(); await sleep(400);
  now = await ev(NOW);
  check('Klick auf die Linie wählt sie, kein Zwischenstopp', now.variant === 2 && now.vias === 0, JSON.stringify(now));
  await ev(`document.querySelectorAll('#alternatives-list button')[1].click(); true`); await ready(); await sleep(300);

  step('Ausblenden');
  const calls = (await ev(NOW)).calls.length;
  await ev(`document.querySelector('#btn-alternatives-hide').click(); true`); await sleep(300);
  now = await ev(NOW);
  check('Liste und Linien weg, Auswahl bleibt, Angebot wieder da', now.offer && now.lines === 0 && now.variant === 1 && now.mid
    && await ev(`document.querySelector('#alternatives-box').hidden`), JSON.stringify(now));
  check('Fokus auf „Andere Strecken zeigen“', await ev(`document.activeElement.id`) === 'btn-alternatives');
  await page.shot('2-ausgeblendet');
  await find(); await sleep(400);
  now = await ev(NOW);
  check('Wieder zeigen ohne neue Anfrage, gleiche Auswahl', !now.offer && now.lines === 2 && now.checked === 1 && now.focus === 1 && now.calls.length === calls, JSON.stringify(now));

  step('Zwischenstopp');
  const via = (lat, lon) => ev(`(async () => { (await import('/js/app/waypoints.js')).addVia({ lat: ${lat}, lon: ${lon} }, { label: 'Café' }); return true; })()`);
  await via(50.835, 7.078); await ready(); await sleep(400);
  now = await ev(NOW);
  check('An der Strecke: sie bleibt', now.variant === 1 && now.mid && now.vias === 1, JSON.stringify(now));
  check('Mit Zwischenstopp kein Angebot', !now.offer && now.lines === 0, JSON.stringify(now));
  await ev(`document.querySelector('#btn-undo').click(); true`); await sleep(400);
  await via(50.83, 6.90); await ready(); await sleep(400);
  now = await ev(NOW);
  check('Weit weg: frei neu berechnet', now.variant === 0 && now.vias === 1 && !/[#&]a=/.test(now.hash), JSON.stringify(now));
  await ev(`document.querySelector('#btn-undo').click(); true`); await sleep(400);

  step('Speichern und Öffnen');
  check('Konto angelegt', await register(page, 'varianten'));
  await ev(`document.querySelector('#settings-dialog')?.close(); true`);
  check('Gespeichert', await saveRoute(page, 'Mit Bogen'));
  await ev(`document.querySelector('#btn-clear').click(); true`); await sleep(400);
  await ev(`(() => { const d = document.querySelector('#my-routes'); if ('open' in d) d.open = true; document.querySelector('#my-routes-list li button').click(); return true; })()`);
  await ready(); await sleep(500);
  now = await ev(NOW);
  check('Geöffnet als andere Strecke mit Hinweisen', now.variant === 1 && now.turns === 2 && now.mid, JSON.stringify(now));

  step('Andere Einstellung');
  await ev(`(async () => { const c = document.querySelector('#traffic'); c.value = [...c.options].find(o => o.value !== c.value).value;
    c.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(300); await ready(); await sleep(300);
  now = await ev(NOW);
  check('Wieder der Vorschlag', now.variant === 0 && !now.mid && now.offer, JSON.stringify(now));

  step('Keine andere Strecke, ausgelastet');
  await ev(`window.__alt.same = true; true`); await find();
  check('Meldung „keine andere“', await waitFor(`document.querySelector('#alternatives-hint').textContent.startsWith('Keine andere')`, 20000));
  await ev(`(async () => { window.__alt.busy = true; const c = document.querySelector('#avoid-ferries'); c.click(); return true; })()`);
  await sleep(300); await ready(); await sleep(300);
  await find();
  check('Meldung „ausgelastet“ nach den neuen Versuchen, Route bleibt',
    await waitFor(`document.querySelector('#alternatives-hint').textContent.includes('ausgelastet')`, 25000) && (await ev(NOW)).variant === 0);
  check('Statuszeile bleibt frei', await ev(`document.querySelector('#status').hidden || !document.querySelector('#status').textContent.includes('Versuch')`));

  step('Link öffnen');
  // Die Attrappe muss vor dem Start der App stehen
  const second = await newPage({ height: 950 });
  await second.send('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
  await second.open(app + link, {});
  await second.waitFor(`${HAS_ROUTE} && ${IDLE}`, 30000); await sleep(300);
  now = await second.ev(NOW);
  check('Dieselbe Strecke', now.variant === 1 && now.mid && /[#&]a=1(&|$)/.test(now.hash), JSON.stringify(now));

  step('Rundkurs');
  await second.ev(`document.querySelector('#mode-tabs [data-mode="loop"]').click(); true`); await sleep(300);
  check('Dort kein Angebot', await second.ev(`document.querySelector('#alternatives').hidden`));
}
