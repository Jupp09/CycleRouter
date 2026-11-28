// npm run nav:replay -- <route.gpx> <fahrt.gpx> [Fahrrad]
//
// Spielt eine aufgezeichnete Fahrt (GPX mit Zeitstempeln, z. B. Export aus Strava, Garmin, Komoot) gegen eine
// Route (GPX aus CycloRouter) ab und zeigt, was die Navigation (js/navigation.js) unterwegs gesagt hätte: jede
// Ansage und jeder Zustandswechsel mit Uhrzeit und Stelle, am Ende eine Zusammenfassung. Zum Ausprobieren und
// Einstellen an echten Fahrten – die Dateien bleiben auf dem Rechner, nichts geht ins Netz.
//
// Die Abbiegehinweise kommen aus der Form der Route (GPX hat keine); Wegpunkte der Route (Stopps, Wasser,
// Unterkünfte) werden angekündigt.
import { readFileSync } from 'node:fs';
import { createNavigator } from '../js/navigation.js';
import { approxDist, computeStats, formatClock, formatKm } from '../js/utils.js';

const [routeFile, rideFile, bike = 'trekking'] = process.argv.slice(2);
if (!routeFile || !rideFile) {
  console.error('Aufruf: npm run nav:replay -- <route.gpx> <fahrt.gpx> [road|gravel|trekking|ebike]');
  process.exit(1);
}

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`))?.[1];
const child = (body, name) => body.match(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`))?.[1]?.trim();
const unescape = s => s?.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** Punkte eines Typs (trkpt, rtept, wpt) → [{lat, lon, ele, time, name}] */
function gpxPoints(xml, type) {
  const out = [];
  const re = new RegExp(`<${type}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${type}>)`, 'g');
  for (const m of xml.matchAll(re)) {
    const lat = Number(attr(m[1], 'lat')), lon = Number(attr(m[1], 'lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const body = m[2] ?? '';
    const ele = Number(child(body, 'ele'));
    const time = Date.parse(child(body, 'time') ?? '');
    out.push({ lat, lon, ele: Number.isFinite(ele) ? ele : null, time: Number.isFinite(time) ? time : null, name: unescape(child(body, 'name')) });
  }
  return out;
}

const routeXml = readFileSync(routeFile, 'utf8');
let track = gpxPoints(routeXml, 'trkpt');
if (!track.length) track = gpxPoints(routeXml, 'rtept');
if (track.length < 2) { console.error(`${routeFile}: keine Route gefunden (trkpt/rtept)`); process.exit(1); }
const coords = track.map(p => [p.lat, p.lon, p.ele]);
/** @type {any} */
const route = { coords, ...computeStats(coords), waypoints: [], segments: [] };

// Wegpunkte an der nächsten Stelle der Route (locateOnRoute nähme die erste Vorbeifahrt in der Nähe – richtig für
// geordnete Wegpunkte, aber ein Brunnen an der zweiten Passage eines Rundkurses läge dann an der ersten)
const wpts = gpxPoints(routeXml, 'wpt');
const points = wpts.map(w => {
  let best = Infinity, at = 0;
  coords.forEach(([lat, lon], i) => { const d = approxDist(lat, lon, w.lat, w.lon); if (d < best) { best = d; at = i; } });
  return { along: route.cum[at], kind: 'point', name: w.name || 'Wegpunkt' };
});

const ride = gpxPoints(readFileSync(rideFile, 'utf8'), 'trkpt').filter(p => p.time != null);
if (ride.length < 2) { console.error(`${rideFile}: keine Positionen mit Zeitstempel gefunden`); process.exit(1); }

const nav = createNavigator(route, { bike, points });
console.log(`Route: ${formatKm(route.distance)}, ${nav.turns.length} Abbiegehinweise (aus der Form), ${points.length} Wegpunkte`);
console.log(`Fahrt: ${ride.length} Positionen, ${formatClock(new Date(ride[0].time))}–${formatClock(new Date(ride.at(-1).time))}\n`);

let lastStatus = null, off = 0, maxOffset = 0, wrongWay = 0, said = 0;
const time = t => new Date(t).toLocaleTimeString('de-DE');
for (const p of ride) {
  const s = nav.update({ lat: p.lat, lon: p.lon, time: p.time });
  if (s.status === 'onRoute') maxOffset = Math.max(maxOffset, s.offset);
  if (s.status === 'offRoute' && lastStatus !== 'offRoute') off++;
  if (s.wrongWay) wrongWay++;
  const where = s.along == null ? '–' : formatKm(s.along);
  if (s.status !== lastStatus) {
    const extra = s.rejoin ? ` (zurück zur Route: ${s.rejoin.distance} m, bei ${formatKm(s.rejoin.along)})` : '';
    console.log(`${time(p.time)}  ${where.padStart(8)}  — ${s.status}${extra}`);
    lastStatus = s.status;
  }
  if (s.announce) {
    said++;
    console.log(`${time(p.time)}  ${where.padStart(8)}  „${s.announce}“`);
  }
}

const end = nav.state;
console.log(`\nAm Ende: ${end.status}, ${end.remaining == null ? '–' : formatKm(end.remaining)} vor dem Ziel`);
console.log(`${said} Ansagen, ${off}× Route verlassen, ${wrongWay} Positionen in falscher Richtung, größter Abstand auf der Route ${maxOffset} m`);
