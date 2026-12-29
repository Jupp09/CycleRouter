// Gemeinsame Ausdrücke und Abläufe für die Tests (werden im Seitenkontext ausgewertet).

/** Der App-Zustand – nur in async-Ausdrücken: `(async () => ${STATE}.route)()`. */
export const STATE = `(await import('/js/app/state.js')).state`;
/** Die Karte (map.js) – openStop, openWater, closePopup … */
export const MAP = `(await import('/js/app/mapView.js')).map`;

/** Keine Berechnung oder Suche mehr im Gange. */
export const IDLE = `(document.querySelector('#status').hidden || !/gesucht|geplant|berechnet|Berechne/.test(document.querySelector('#status').textContent))`;
/** Route mit Verpflegungsstopps und Trinkwasser fertig. */
export const SUPPLY_DONE = `!document.querySelector('#stops').hidden && !document.querySelector('#water').hidden && ${IDLE}`;
export const HAS_ROUTE = `!document.querySelector('#results').hidden && !!document.querySelector('#stat-dist').textContent`;
/** Die Karte steht: Nach dem Berechnen fährt sie noch kurz auf die Route – Bildschirmpunkte der Linie erst danach ablesen. */
export const MAP_STILL = `(async () => {
  const at = () => { const r = document.querySelector('#map path.route-hit')?.getBoundingClientRect(); return r && [r.x, r.y, r.width, r.height].join(); };
  const before = at(); await new Promise(done => setTimeout(done, 250));
  return !!before && before === at(); })()`;

/** Rund um Köln/Bonn – Ausschnitt, in dem die meisten Tests ihre Routen klicken. */
/**
 * Marker einer Art auf der Karte ('stop' | 'water' | 'search'): einzeln oder in einem zusammengefassten Marker
 * (map.js, refreshPois; der zählt seine Orte je Art in data-stop/-water/-search).
 */
export const markerCount = kind => `(document.querySelectorAll('.${kind}-pin').length
  + [...document.querySelectorAll('.cluster-pin')].reduce((n, c) => n + Number(c.dataset.${kind} || 0), 0))`;

export const BONN = { center: [50.83, 7.02], zoom: 11 };

/** Abfahrt nächsten Mittwoch um `time` – ein Werktag, damit Läden offen sind (das einzige Abfahrtsfeld, im Formular). */
export const departNextWednesday = (page, time = '10:00') => page.ev(`(() => {
  const d = document.querySelector('#plan-departure'), n = new Date();
  n.setDate(n.getDate() + ((3 - n.getDay() + 7) % 7 || 7));
  const pad = x => String(x).padStart(2, '0');
  d.value = n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(n.getDate()) + 'T${time}';
  d.dispatchEvent(new Event('change'));
  return true;
})()`);

/** Konto im Einstellungsdialog anlegen; der Dialog bleibt offen. */
export async function register(page, user, pass = 'geheim1234') {
  await page.ev(`document.querySelector('#btn-settings').click(); true`);
  await page.ev(`document.querySelector('#account-user').value = ${JSON.stringify(user)};
    document.querySelector('#account-pass').value = ${JSON.stringify(pass)};
    document.querySelector('#btn-register').click(); true`);
  return page.waitFor(`!document.querySelector('#account-in').hidden`, 10000);
}

/** Aktuelle Route speichern (optional mit Name) → wartet, bis sie in „Meine Routen“ steht. */
export async function saveRoute(page, name, count = 1) {
  await page.ev(`${name ? `document.querySelector('#route-name').value = ${JSON.stringify(name)};` : ''}
    document.querySelector('#btn-save-route').click(); true`);
  return page.waitFor(`document.querySelectorAll('#my-routes-list li').length === ${count}`, 10000);
}
