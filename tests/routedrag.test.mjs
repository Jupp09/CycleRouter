// Route mit der Maus ziehen (map.js startRouteDrag, waypoints.js handleRouteDrag): Wo man die Linie loslässt,
// entsteht ein Zwischenstopp im gepackten Teilstück. Kurzes Zucken bleibt ein Klick, Escape bricht ab, und der
// Klick nach dem Ziehen setzt keinen weiteren Zwischenstopp.
import { STATE, IDLE, HAS_ROUTE } from './lib/app.mjs';

export const title = 'Route ziehen';

// Bildschirmpunkt auf der Routenlinie: Anteil `f` der gezeichneten Trefferfläche (.route-hit)
const ON_LINE = f => `(() => { const p = document.querySelector('#map path.route-hit');
  const pt = p.getPointAtLength(p.getTotalLength() * ${f}), m = p.getScreenCTM(); return { x: m.a * pt.x + m.c * pt.y + m.e, y: m.b * pt.x + m.d * pt.y + m.f }; })()`;
const INFO = `(async () => { const s = ${STATE}; return { vias: s.vias.length, labels: s.vias.map(v => v.label).join(' | '),
  wps: s.route.waypoints.length, km: s.route.distance, undo: document.querySelector('#btn-undo').getAttribute('aria-label'),
  dragging: document.querySelector('#map').classList.contains('route-dragging') }; })()`;

export default async function ({ app, page: newPage, check, step, sleep }) {
  const page = await newPage();
  await page.open(app, { view: { center: [50.73, 7.10], zoom: 13 } });

  step('Route in Bonn');
  await page.clickMap(50.735, 7.07); await sleep(800);
  await page.clickMap(50.735, 7.13);
  check('Route berechnet', await page.waitFor(`${HAS_ROUTE} && ${IDLE}`, 120000));
  await sleep(1200); // einpassen
  const before = await page.ev(INFO);
  check('Noch kein Zwischenstopp', before.vias === 0 && before.wps === 2, JSON.stringify(before));
  check('Mauszeiger über der Linie: Hand', await page.ev(`getComputedStyle(document.querySelector('#map path.route-hit')).cursor`) === 'grab');

  step('Kurzes Zucken bleibt ein Klick');
  let a = await page.ev(ON_LINE(0.5));
  await page.drag(a.x, a.y, a.x + 2, a.y + 2, { steps: 2 });
  await sleep(600);
  let info = await page.ev(INFO);
  check('Kein Zwischenstopp, keine Neuberechnung', info.vias === 0 && info.km === before.km, JSON.stringify(info));

  step('Ziehen und mit Escape abbrechen');
  a = await page.ev(ON_LINE(0.5));
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y });
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: a.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 6; i++) { await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y - i * 15, button: 'left', buttons: 1 }); await sleep(16); }
  const mid = await page.ev(`(() => ({ dragging: document.querySelector('#map').classList.contains('route-dragging'),
    preview: [...document.querySelectorAll('#map .leaflet-overlay-pane path')].some(p => p.getAttribute('stroke-dasharray') === '8 8') }))()`);
  check('Während des Ziehens: gestrichelte Vorschau', mid.dragging && mid.preview, JSON.stringify(mid));
  await page.shot('0-ziehen');
  await page.key('Escape');
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: a.x, y: a.y - 90, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(800);
  info = await page.ev(INFO);
  check('Abgebrochen: kein Zwischenstopp, auch nicht vom Klick danach', info.vias === 0 && !info.dragging && info.km === before.km, JSON.stringify(info));

  step('Linie nach Norden ziehen');
  a = await page.ev(ON_LINE(0.5));
  await page.drag(a.x, a.y, a.x, a.y - 120);
  check('Neu berechnet', await page.waitFor(`(async () => ${STATE}.route.distance !== ${before.km} && ${IDLE})()`, 120000));
  await sleep(1500); // Ortsname per reverse()
  info = await page.ev(INFO);
  check('Genau ein Zwischenstopp (der Klick nach dem Ziehen zählt nicht)', info.vias === 1 && info.wps === 3, JSON.stringify(info));
  check('Route ist länger geworden', info.km > before.km, `${(before.km / 1000).toFixed(1)} → ${(info.km / 1000).toFixed(1)} km`);
  check('Rückgängig nennt „Route verschoben“', /Route verschoben/.test(info.undo), info.undo);
  check('Zwischenstopp liegt nördlich der alten Linie', await page.ev(`(async () => { const s = ${STATE}; return s.vias[0].lat > 50.737; })()`));
  await page.shot('1-gezogen');
  // Abseits der Linie (unten links in der Karte) verschiebt Ziehen weiter die Karte
  const center = `(async () => { const c = (await import('/js/app/mapView.js')).map.center(); return c.lat + ',' + c.lon; })()`;
  const c0 = await page.ev(center);
  const box = await page.ev(`(() => { const r = document.querySelector('#map').getBoundingClientRect(); return { x: r.x + r.width * 0.3, y: r.y + r.height * 0.85 }; })()`);
  await page.drag(box.x, box.y, box.x + 80, box.y - 40);
  await sleep(500);
  const after = await page.ev(INFO);
  check('Karte lässt sich danach wieder schieben, ohne neuen Stopp', await page.ev(center) !== c0 && after.vias === 1, `${c0} → ${await page.ev(center)}`);

  step('Zweites Teilstück: der neue Stopp landet zwischen Zwischenstopp und Ziel');
  a = await page.ev(ON_LINE(0.85));
  const firstVia = await page.ev(`(async () => { const v = ${STATE}.vias[0]; return [v.lat, v.lon]; })()`);
  await page.drag(a.x, a.y, a.x, a.y + 100);
  check('Neu berechnet', await page.waitFor(`(async () => ${STATE}.vias.length === 2 && ${IDLE})()`, 120000));
  const order = await page.ev(`(async () => { const v = ${STATE}.vias; return { first: [v[0].lat, v[0].lon], second: [v[1].lat, v[1].lon] }; })()`);
  // Mit kleinstem Umweg (addVia) gälte dasselbe – entscheidend ist, dass der neue Stopp nicht vor den alten rutscht
  check('Reihenfolge: alter Stopp zuerst, neuer östlich danach', order.first[0] === firstVia[0] && order.first[1] === firstVia[1] && order.second[1] > order.first[1],
    JSON.stringify({ firstVia, ...order }));

  step('Rückgängig');
  await page.ev(`document.querySelector('#btn-undo').click(); true`);
  await sleep(500);
  check('Wieder ein Zwischenstopp', await page.ev(`(async () => ${STATE}.vias.length)()`) === 1);
}
