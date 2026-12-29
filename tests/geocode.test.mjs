// Ortssuche, wenn die Suchdienste diesen Anschluss sperren: Photon → Nominatim → eigener Server (/api/geocode).
// Alle drei sind nachgestellt; der echte Endpunkt wird nur mit ungültigen Anfragen geprüft (keine Abfrage nach außen).
import { BONN } from './lib/app.mjs';

export const title = 'Ortssuche über den Server als Ausweich';

const START = `document.querySelector('#start-input')`;
const LIST = `[...document.querySelectorAll('#' + ${START}.getAttribute('aria-controls') + ' li')].map(li => li.textContent)`;

export default async function ({ app, page: newPage, check, step }) {
  step('Photon und Nominatim gesperrt');
  const page = await newPage({ search: false, height: 950 });
  const asked = { photon: 0, nominatim: 0, server: [] };
  await page.intercept(['https://photon.komoot.io/*'], () => { asked.photon++; return [503, {}]; });
  await page.intercept(['https://nominatim.openstreetmap.org/*'], () => { asked.nominatim++; return [503, {}]; });
  let answer = [200, { results: [{ lat: '50.7323', lon: '7.0969', name: 'Bonn Hauptbahnhof', address: { road: 'Am Hauptbahnhof', postcode: '53111', city: 'Bonn', country: 'Deutschland' } }] }];
  await page.intercept(['*/api/geocode'], ({ body }) => { asked.server.push(body); return /** @type {[number, any]} */ (answer); });
  await page.open(app, { view: BONN });
  await page.ev(`${START}.focus(); true`);
  await page.type('Bonn Haupt');
  check('Hinweis: Enter drücken', await page.waitFor(`/Enter drücken/.test(${LIST}.join())`, 10000), await page.ev(`${LIST}.join()`));
  check('Beim Tippen fragt niemand den Server', asked.server.length === 0 && asked.nominatim === 0, JSON.stringify(asked));
  await page.key('Enter');
  check('Treffer vom eigenen Server', await page.waitFor(`${LIST}.length === 1 && ${LIST}[0].startsWith('Bonn Hauptbahnhof')`, 10000), await page.ev(`${LIST}.join()`));
  const sent = asked.server[0];
  check('Gesendet: Suchtext und grobe Kartenmitte (0,1°)', sent?.q === 'Bonn Haupt' && [sent.lat, sent.lon].every(v => Number.isFinite(v) && Math.abs(v * 10 - Math.round(v * 10)) < 1e-6), JSON.stringify(sent));
  await page.key('ArrowDown'); await page.key('Enter');
  check('Treffer übernommen', await page.ev(`${START}.value`) === 'Bonn Hauptbahnhof', await page.ev(`${START}.value`));

  step('Auch der Server kann nicht suchen');
  // Vor dem Kartenklick: Mit Start und Ziel entsteht eine Route, und das Formular klappt ein
  const found = answer;
  answer = [502, { error: 'Die Ortssuche ist gerade nicht erreichbar.' }];
  await page.ev(`${START}.focus(); ${START}.select(); true`);
  await page.type('Königswinter');
  await page.key('Enter');
  check('Meldung mit Ausweg', await page.waitFor(`/auf der Karte anklicken/.test(${LIST}.join())`, 10000), await page.ev(`${LIST}.join()`));
  answer = found;

  step('Adresse eines Kartenklicks');
  await page.clickMap(50.72, 7.12);
  check('Adresse über den Server', await page.waitFor(`document.querySelector('#end-input').value.startsWith('Bonn Hauptbahnhof')`, 10000), await page.ev(`document.querySelector('#end-input').value`));
  check('Gesperrter Dienst wird nicht jedes Mal neu gefragt', asked.nominatim === 1 && asked.photon === 1 && !!asked.server.at(-1).reverse, JSON.stringify({ ...asked, server: asked.server.length }));

  step('Endpunkt');
  const status = (body, headers = { 'Content-Type': 'application/json' }) => fetch(new URL('api/geocode', app), { method: 'POST', headers, body: JSON.stringify(body) }).then(r => r.status);
  check('Zu kurzer Suchtext → 400', await status({ q: 'ab' }) === 400);
  check('Fremde Herkunft → 403', await status({ q: 'Bonn' }, { 'Content-Type': 'application/json', Origin: 'https://fremd.example' }) === 403);
}
