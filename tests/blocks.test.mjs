// Gesperrte Stellen (js/app/blocksView.js): auf der Route sperren → sie führt herum; Größe, Rückgängig, Speichern,
// Link, Tastatur, Hinweis bei einer Sperre am Start; am Handy macht das Blatt die Karte frei.
import { STATE, MAP, BONN, HAS_ROUTE, MAP_STILL } from './lib/app.mjs';

/** Auch „BRouter ist ausgelastet – neuer Versuch …“ heißt: noch nicht fertig */
const IDLE = `!document.querySelector('#status.loading')`;

export const title = 'Gesperrte Stellen';

const NOW = `(async () => { const s = ${STATE}; const { blocksOnRoute } = await import('/js/routing/blocks.js');
  return { n: s.blocks.length, radius: s.blocks[0]?.radius, vias: s.vias.length, km: s.route?.distance,
    through: s.route ? blocksOnRoute(s.route.coords, s.blocks).length : -1,
    stored: JSON.parse(localStorage.getItem('cyclerouter.blocks') || '[]').length,
    pins: document.querySelectorAll('.block-pin').length, list: document.querySelectorAll('#block-list li').length,
    picking: !document.querySelector('#block-panel').hidden, hint: document.querySelector('#block-hint').hidden ? '' : document.querySelector('#block-hint').textContent,
    active: document.querySelector('#more-options-active').textContent, link: location.hash }; })()`;

export default async function ({ app, page: newPage, check, step, sleep }) {
  const page = await newPage({ height: 950 });
  const { ev, waitFor } = page;
  const done = async () => { await sleep(500); return waitFor(`${HAS_ROUTE} && ${IDLE}`, 120000); };
  const key = async (k, code = k, vk = 0, modifiers = 0) => {
    await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
    await sleep(300);
  };
  await page.open(app, { view: BONN, storage: { bike: 'trekking', mode: 'ab' } });
  await ev(`(async () => { const w = await import('/js/app/waypoints.js');
    w.setPoint('start', { lat: 50.94, lon: 6.96, label: 'A' }); w.setPoint('end', { lat: 50.80, lon: 7.05, label: 'B' }); return true; })()`);
  check('Route berechnet', await done());
  await waitFor(MAP_STILL, 5000);

  step('Stelle auf der Routenlinie sperren');
  await ev(`document.querySelector('.block-button').click(); true`);
  let now = await ev(NOW);
  check('Auswahlmodus mit Hinweis', now.picking && await ev(`document.querySelector('.block-button').getAttribute('aria-pressed')`) === 'true');
  await key('Escape', 'Escape', 27);
  check('Escape bricht ab', !(await ev(NOW)).picking);
  await ev(`document.querySelector('.block-button').click(); true`);
  const at = await ev(`(() => { const p = document.querySelector('#map path.route-hit'), pt = p.getPointAtLength(p.getTotalLength() / 2), m = p.getScreenCTM();
    return { x: m.a * pt.x + m.c * pt.y + m.e, y: m.b * pt.x + m.d * pt.y + m.f }; })()`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await page.send('Input.dispatchMouseEvent', { type, ...at, ...(type !== 'mouseMoved' && { button: 'left', clickCount: 1 }) });
  }
  check('Neu berechnet', await done());
  now = await ev(NOW);
  check('Sperre statt Zwischenstopp', now.n === 1 && now.vias === 0 && !now.picking && now.pins === 1 && now.list === 1, JSON.stringify(now));
  check('Route führt herum, kein Hinweis', now.through === 0 && !now.hint, JSON.stringify(now));
  check('Gespeichert, in „Mehr Optionen“ genannt und im Link', now.stored === 1 && now.active.includes('1 gesperrte Stelle') && /[#&]g=/.test(now.link), JSON.stringify(now));
  check('Popup offen, mit Größe', await ev(`!!document.querySelector('.leaflet-popup select')`));
  await page.shot('1-gesperrt');

  step('Größe ändern');
  await ev(`{ const s = document.querySelector('.leaflet-popup select'); s.value = '250'; s.dispatchEvent(new Event('change')); } true`);
  check('Neu berechnet', await done());
  now = await ev(NOW);
  check('250 m, Route führt weiter herum', now.radius === 250 && now.through === 0 && now.n === 1, JSON.stringify(now));

  step('Rückgängig');
  await ev(`document.querySelector('#btn-undo').click(); true`); await sleep(400);
  check('Größe zurück', (await ev(NOW)).radius === 50);
  await ev(`document.querySelector('#btn-undo').click(); true`); await sleep(400);
  now = await ev(NOW);
  check('Sperre weg, alte Route da', now.n === 0 && now.stored === 0 && now.pins === 0 && now.km > 0, JSON.stringify(now));
  await ev(`document.querySelector('#btn-redo').click(); true`); await sleep(400);
  now = await ev(NOW);
  check('Wiederholt', now.n === 1 && now.through === 0, JSON.stringify(now));

  step('Link in einem anderen Browser');
  const guest = await newPage({ height: 950 });
  await guest.open(app, { view: BONN, storage: { bike: 'trekking' } });
  await guest.ev(`location.hash = ${JSON.stringify(now.link)}; location.reload(); true`); await sleep(1500);
  check('Route geöffnet', await guest.waitFor(`${HAS_ROUTE} && ${IDLE}`, 120000));
  const g = await guest.ev(NOW);
  check('Sperre gilt, wird aber nicht als eigene gespeichert', g.n === 1 && g.through === 0 && g.stored === 0, JSON.stringify(g));

  step('Tastatur: Kartenmitte, dann aufheben');
  await ev(`(async () => { (await import('/js/app/blocksView.js')).setBlocks([]); ${MAP}.flyTo({ lat: 50.94, lon: 6.96 }, 15); return true; })()`); await sleep(800);
  await ev(`document.querySelector('.block-button').focus(); true`);
  await key(' ', 'Space', 32);
  check('Leertaste öffnet, Fokus auf „Kartenmitte sperren“', await ev(`document.activeElement.id`) === 'block-center');
  await ev(`document.activeElement.click(); true`);
  await done();
  now = await ev(NOW);
  check('Sperre am Start: Hinweis nennt den Grund', now.n === 1 && now.hint.includes('Start, Ziel oder ein Stopp liegt darin'), JSON.stringify(now));
  await page.shot('2-am-start');
  await ev(`(() => { if (document.querySelector('#plan').hidden) document.querySelector('#btn-plan-edit').click(); document.querySelector('#more-options').open = true;
    [...document.querySelectorAll('#block-list button')].at(-1).click(); return true; })()`);
  await done();
  now = await ev(NOW);
  check('Aufgehoben, Hinweis weg, Fokus auf „Stelle sperren“', now.n === 0 && !now.hint && await ev(`document.activeElement.id`) === 'btn-add-block', JSON.stringify(now));

  step('Handy');
  const phone = await newPage({ mobile: true });
  await phone.open(app, { view: { center: [50.87, 7.0], zoom: 14 }, storage: { bike: 'trekking', blocks: [{ lat: 50.872, lon: 7.0, radius: 250, label: 'Baustelle' }] } });
  check('Gespeicherte Sperre ist da', await phone.waitFor(`document.querySelectorAll('.block-pin').length === 1`, 5000));
  await phone.ev(`document.querySelector('#more-options').open = true; document.querySelector('#btn-add-block').click(); true`); await sleep(600);
  check('Tafel frei sichtbar', await phone.ev(`(() => { const r = document.querySelector('#block-cancel').getBoundingClientRect();
    return r.width > 0 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.id === 'block-cancel'; })()`));
  await phone.shot('3-handy');
  await phone.ev(`(async () => { document.querySelector('#block-cancel').click(); (await import('/js/app/sheetView.js')).setSheet('full');
    document.querySelector('#block-list').scrollIntoView({ block: 'center' }); return true; })()`); await sleep(600);
  check('Liste passt in die Breite', await phone.ev(`(() => { const l = document.querySelector('#block-list'); return l.scrollWidth <= l.clientWidth + 1; })()`));
  await phone.shot('4-handy-liste');
}
