// „Losfahren“ (js/app/rideView.js): Navigation im Browser mit vorgegebenen GPS-Positionen (CDP) entlang einer echten
// BRouter-Route – Tafel, Ansagen, Route verlassen und zurück, Karte mitführen, Ziel, Beenden; Handy-Leiste,
// verweigerter Standort, axe. Die Logik selbst prüfen die Unit-Tests (tests/unit/navigation.test.mjs).
import { BONN, HAS_ROUTE, IDLE, STATE } from './lib/app.mjs';

export const title = 'Losfahren (Navigation im Browser)';

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Ansagen gehen ohne Sprachausgabe an den Screenreader – im Test ausgeschaltet, damit sie mitzulesen sind
const STORAGE = { bike: 'trekking', mode: 'ab', rideSpeech: false };
const ROUTE = `(async () => { const w = await import('/js/app/waypoints.js');
  w.setPoint('start', { lat: 50.73, lon: 7.10, label: 'Bonn' }); w.setPoint('end', { lat: 50.70, lon: 7.15, label: 'Bad Godesberg' }); return true; })()`;

/** Positionen bei `alongs` (m) auf der angezeigten Route, `side` m quer dazu (+ rechts) */
const positions = (page, alongs, side = 0) => page.ev(`(async () => {
  const r = ${STATE}.route; const { indexAtDistance, destination } = await import('/js/utils.js');
  return ${JSON.stringify(alongs)}.map(a => {
    const i = Math.max(1, indexAtDistance(r, Math.min(a, r.distance))), p = r.coords[i - 1], q = r.coords[i];
    const t = Math.min(1, Math.max(0, (a - r.cum[i - 1]) / ((r.cum[i] - r.cum[i - 1]) || 1)));
    const at = { lat: p[0] + (q[0] - p[0]) * t, lon: p[1] + (q[1] - p[1]) * t };
    const heading = Math.atan2((q[1] - p[1]) * Math.cos(p[0] * Math.PI / 180), q[0] - p[0]) * 180 / Math.PI;
    return ${side} ? destination(at, heading + 90, ${side}) : at;
  }); })()`);

export default async function ({ app, page: newPage, check, step }) {
  step('Am Rechner nicht angeboten');
  const desk = await newPage();
  await desk.open(app, { view: BONN, storage: STORAGE });
  await desk.ev(ROUTE);
  check('Route berechnet', await desk.waitFor(`${HAS_ROUTE} && ${IDLE}`, 90000));
  check('Kein „Losfahren“ im Desktop-Layout', await desk.ev(`!document.querySelector('#btn-ride').hidden
    && document.querySelector('#btn-ride').offsetParent === null && document.querySelector('#btn-sheet-ride').offsetParent === null`));

  // Der Ablauf im Handy-Layout (bis 800 px), mit Maus statt Touch – so lässt sich die Karte im Test ziehen
  const page = await newPage({ width: 800, height: 1000 });
  const { ev, waitFor } = page;
  await page.open(app, { view: BONN, storage: STORAGE });
  await ev(ROUTE);
  check('Route berechnet (Handy-Layout)', await waitFor(`${HAS_ROUTE} && ${IDLE}`, 90000));
  const distance = await ev(`(async () => ${STATE}.route.distance)()`);

  step('Starten');
  check('„Losfahren“ unter „Route weiterverwenden“ und unten am Blatt', await waitFor(`!!document.querySelector('.route-actions #btn-ride')
    && document.querySelector('#btn-ride').offsetParent !== null && document.querySelector('#btn-sheet-ride').offsetParent !== null`, 5000));
  // Mitlesen, was angesagt wird (announce.js: zwei unsichtbare Live-Regionen)
  await ev(`window.__said = []; new MutationObserver(() => { for (const el of document.querySelectorAll('body > .sr-only[role]'))
    if (el.textContent && window.__said.at(-1) !== el.textContent) window.__said.push(el.textContent); })
    .observe(document.body, { subtree: true, childList: true, characterData: true }); true`);
  const [start] = await positions(page, [0]);
  await page.setGeolocation(start);
  await ev(`document.querySelector('#btn-sheet-ride').click(); true`);
  check('Tafel offen, Fokus darin, „Losfahren“ ausgeblendet', await waitFor(`!document.querySelector('#ride-panel').hidden
    && document.activeElement?.id === 'ride-panel' && document.querySelector('#btn-ride').hidden && document.querySelector('#btn-sheet-ride').hidden`, 5000));
  check('Eigene Position auf der Karte', await waitFor(`!!document.querySelector('path.position-dot')`, 10000));
  check('Ansagen aus (Einstellung) – Knopf zeigt den Zustand', await ev(`document.querySelector('#ride-speech').getAttribute('aria-pressed')`) === 'false');

  step('Fahren');
  const walk = await positions(page, Array.from({ length: 120 }, (_, k) => 10 + k * 10));
  const seen = new Set();
  for (const p of walk) {
    await page.setGeolocation(p);
    await sleep(200);
    seen.add(await ev(`document.querySelector('#ride-instruction').textContent`));
  }
  const panel = await ev(`({ distance: document.querySelector('#ride-distance').textContent, stats: !document.querySelector('#ride-stats').hidden,
    remaining: document.querySelector('#ride-remaining').textContent, eta: document.querySelector('#ride-eta').textContent,
    sign: document.querySelector('#ride-sign').innerHTML.length })`);
  check('Tafel: Entfernung, Hinweis, Rest und Ankunft', /^\d[\d,.]* (m|km)$/.test(panel.distance) && panel.stats
    && /km$/.test(panel.remaining) && /^\d\d:\d\d$/.test(panel.eta) && panel.sign > 0, JSON.stringify(panel));
  check('Hinweise wechseln unterwegs', [...seen].filter(t => /abbiegen|Kreisverkehr|halten|Ziel/.test(t)).length >= 2, [...seen].join(' | '));
  const said = await ev(`window.__said`);
  check('Abbiegungen angesagt (früh und kurz davor)', said.some(s => /^In \d+ Metern /.test(s)) && said.some(s => /^(Links|Rechts|Leicht|Scharf|Im Kreisverkehr|Durch)/.test(s)),
    said.join(' | '));

  step('Route verlassen und zurück');
  for (const p of await positions(page, [1200, 1200, 1210, 1210, 1220, 1220], 160)) {
    await page.setGeolocation(p);
    await sleep(1000);
  }
  check('„Route verlassen“ mit Weg zurück', await waitFor(`/Route verlassen – zurück zur Route: \\d+ m/.test(document.querySelector('#ride-status').textContent)
    && !!document.querySelector('path.position-rejoin')`, 3000), await ev(`document.querySelector('#ride-status').textContent`));
  check('…angesagt', (await ev(`window.__said`)).includes('Route verlassen'));
  for (const p of await positions(page, [1230, 1240, 1250, 1260])) {
    await page.setGeolocation(p);
    await sleep(300);
  }
  check('Zurück auf der Route', await waitFor(`document.querySelector('#ride-status').hidden && !document.querySelector('path.position-rejoin')`, 3000)
    && (await ev(`window.__said`)).includes('Zurück auf der Route'));

  step('Neu berechnen');
  const planned = await ev(`(async () => ${STATE}.route.distance)()`);
  for (const p of await positions(page, [2000, 2000, 2010, 2010, 2020, 2020], 220)) {
    await page.setGeolocation(p);
    await sleep(1000);
  }
  check('Neben der Route: Knopf „Neu berechnen“', await waitFor(`!document.querySelector('#ride-reroute').hidden`, 3000));
  await page.shot('ride-neben-der-route');
  await ev(`document.querySelector('#ride-reroute').click(); true`);
  check('Weg zurück berechnet, auf der Karte und angesagt', await waitFor(`!!document.querySelector('path.position-detour')
    && window.__said.includes('Route neu berechnet')`, 60000), (await ev(`window.__said`)).slice(-3).join(' | '));
  check('Auf dem neuen Weg: kein „Route verlassen“ mehr, Knopf weg', await waitFor(`!/Route verlassen/.test(document.querySelector('#ride-status').textContent)
    && document.querySelector('#ride-reroute').hidden`, 5000), await ev(`document.querySelector('#ride-status').textContent`));
  await page.shot('ride-neu-berechnet');
  check('Geplante Route unverändert', await ev(`(async () => ${STATE}.route.distance)()`) === planned);
  // Weiter auf der geplanten Route hinter dem Einstieg: Das ist der Rest des neuen Wegs
  for (const p of await positions(page, [2400, 2420, 2440, 2460])) {
    await page.setGeolocation(p);
    await sleep(300);
  }
  check('Danach weiter auf der Route', await waitFor(`document.querySelector('#ride-status').hidden`, 3000),
    await ev(`document.querySelector('#ride-status').textContent`));

  step('Karte mitführen');
  // Neben der Route greifen: Mit der Maus verschiebt Ziehen an der Linie die Route (map.js, startRouteDrag) statt der Karte
  const box = await ev(`(() => { const r = document.querySelector('#map').getBoundingClientRect(), y = r.y + r.height * 0.45;
    for (const f of [0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85]) {
      const x = r.x + r.width * f, e = document.elementFromPoint(x, y);
      if (e && !e.closest('.leaflet-interactive, .leaflet-marker-icon')) return { x, y };
    }
    return { x: r.x + r.width / 2, y }; })()`);
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  for (let k = 1; k <= 5; k++) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + k * 30, y: box.y, button: 'left', buttons: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x + 150, y: box.y, button: 'left', clickCount: 1 });
  check('Selbst verschoben: „Zentrieren“ erscheint', await waitFor(`!document.querySelector('#ride-center').hidden`, 3000));
  await ev(`document.querySelector('#ride-center').click(); true`);
  check('„Zentrieren“ führt wieder mit', await waitFor(`document.querySelector('#ride-center').hidden`, 3000));

  step('Ziel');
  const end = await positions(page, [distance - 1]);
  // Leicht zitternd wie echtes GPS: Bei unveränderter Vorgabe meldet Chrome keine neue Position
  for (const p of Array.from({ length: 8 }, (_, k) => ({ lat: end[0].lat + (k % 2) * 2e-5, lon: end[0].lon }))) {
    await page.setGeolocation(p);
    await sleep(1000);
  }
  check('„Ziel erreicht“, Knopf heißt „Schließen“', await waitFor(`document.querySelector('#ride-instruction').textContent === 'Ziel erreicht'
    && document.querySelector('#ride-stop').textContent === 'Schließen'`, 5000), await ev(`[...document.querySelectorAll('#ride-panel p, #ride-panel dd')].map(e => e.textContent).join(' / ')`));
  await ev(`document.querySelector('#ride-stop').click(); true`);
  check('Beendet: Tafel und Position weg, Fokus auf „Losfahren“ unten am Blatt', await waitFor(`document.querySelector('#ride-panel').hidden
    && !document.querySelector('path.position-dot') && document.activeElement?.id === 'btn-sheet-ride'`, 3000));
  await page.shot('ride-layout-800');

  step('Handy');
  const phone = await newPage({ mobile: true });
  await phone.open(app, { view: BONN, storage: STORAGE });
  await phone.ev(ROUTE);
  check('Route berechnet (Handy)', await phone.waitFor(`${HAS_ROUTE} && ${IDLE}`, 90000));
  check('„Losfahren“ in der Leiste unten am Blatt', await phone.waitFor(`!document.querySelector('#btn-sheet-ride').hidden
    && document.querySelector('#btn-sheet-ride').offsetParent !== null`, 5000));
  const [p0] = await positions(phone, [0]);
  await phone.setGeolocation(p0);
  await phone.ev(`document.querySelector('#btn-sheet-ride').click(); true`);
  check('Tafel offen, Blatt auf „Kurz“', await phone.waitFor(`!document.querySelector('#ride-panel').hidden
    && document.querySelector('.panel').dataset.sheet === 'peek' && !!document.querySelector('path.position-dot')`, 10000));
  const tall = await phone.ev(`[...document.querySelectorAll('#ride-panel button')].every(b => b.hidden || b.getBoundingClientRect().height >= 44)`);
  check('Knöpfe mindestens 44 px hoch', tall);
  const axe = await (await fetch('https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js')).text();
  await phone.ev(axe + '; true');
  const violations = await phone.ev(`axe.run(document.querySelector('#ride-panel'), { resultTypes: ['violations'] }).then(r => r.violations.map(v => v.id + ': ' + v.nodes.length))`);
  check('axe: 0 Verstöße in der Tafel', Array.isArray(violations) && !violations.length, JSON.stringify(violations));
  await phone.shot('ride-phone');

  step('Standort verweigert');
  const denied = await newPage();
  await denied.open(app, { view: BONN, storage: STORAGE });
  await denied.ev(ROUTE);
  check('Route berechnet', await denied.waitFor(`${HAS_ROUTE} && ${IDLE}`, 90000));
  await denied.denyGeolocation();
  await denied.ev(`document.querySelector('#btn-ride').click(); true`);
  check('Hinweis statt Navigation', await denied.waitFor(`document.querySelector('#ride-panel').hidden
    && /Zugriff auf den Standort/.test(document.querySelector('#status').textContent)`, 10000),
    await denied.ev(`document.querySelector('#status').textContent`));
}
