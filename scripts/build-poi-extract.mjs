// Datenauszug für den POI-Cache: Orte aller Datenebenen (LAYERS in js/poiSource.js) für ganz Europa aus den
// OpenStreetMap-Auszügen von Geofabrik – statt sie kachelweise bei Overpass abzufragen.
//
//   node scripts/build-poi-extract.mjs [--out dist] [--work tmp] [--regions germany,austria]
//                                      [--geojson region=datei.geojsonseq …]   (Test ohne Download/osmium)
//
// Ablauf (ohne --regions für ganz Europa in einem Stück, mit --regions je Land nacheinander):
//   1. europe-latest.osm.pbf (gut 35 GB) bzw. <land>-latest.osm.pbf laden (curl)
//   2. `osmium tags-filter` → nur die benötigten Objekte (samt Knoten für Flächen)
//   3. `osmium export` → GeoJSON-Zeilen
//   4. Orte wie bei Overpass einordnen (toPoi) und den Zellen (0,5°) zuordnen
// Warum Europa am Stück: Geofabrik liefert die Länder-Auszüge seit Ende 2026 nur noch mit etwa 1 MB/s je Download
// (gemessen, auch außerhalb von GitHub); die knapp 30 GB Länder dauerten so länger als die 6 Stunden, die ein
// GitHub-Lauf darf (Läufe vom 7. und 14.12.2026 abgebrochen). Europa (wie Deutschland) leitet Geofabrik selbst auf
// den Spiegel ftp.gwdg.de um, der 30–80 MB/s schafft – das ist mehr Daten, aber in Minuten statt Stunden.
// Danach entsteht ein Paket aus zwei Dateien:
//   pois-europe.ndjson.gz  erste Zeile Metadaten, danach eine Zeile je Zelle {cell, layers: {ebene: {kachel: [poi]}}}
//   pois-europe.json       Kurzbeschreibung (Zeitpunkt, Prüfsumme) – der Server prüft damit, ob es Neues gibt
//
// Eine Zelle steht nur im Paket, wenn sie vollständig in den verarbeiteten Ländern liegt (Grenzen aus dem
// Geofabrik-Index). Am Rand Europas gilt sonst „keine Orte“, obwohl der Auszug dort nur endet – dort bleibt es
// bei Overpass. Läuft in GitHub Actions (.github/workflows/poi-extract.yml); braucht Linux/macOS mit curl und
// osmium-tool. Daten: © OpenStreetMap-Mitwirkende (ODbL), Auszüge von Geofabrik.
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { lines as readLines } from '../server/lines.mjs';
import { parsePoly } from './poly.mjs';
import { createGzip } from 'node:zlib';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { LAYERS, tileKey, cellOfTile, cacheName, toPoi, CELL } from '../js/poiSource.js';

const INDEX = 'https://download.geofabrik.de/index-v1.json';
// Sammel-Regionen, die sich mit Ländern überschneiden – würden Europa doppelt laden
const COMPOSITE = new Set(['alps', 'dach', 'britain-and-ireland', 'united-kingdom']);
const USER_AGENT = 'CycloRouter-Datenauszug/1.0 (+https://github.com/Jupp09/CycleRouter)';
const NAME = 'pois-europe';

// ---------- Aufruf ----------

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const OUT = opt('out') || 'dist';
const WORK = opt('work') || 'tmp-extract';
const onlyRegions = opt('regions')?.split(',');
// Test: fertige GeoJSON-Zeilen statt Download + osmium, z. B. --geojson liechtenstein=li.geojsonseq
const givenGeojson = new Map(args.flatMap((a, i) => (a === '--geojson' ? [/** @type {[string, string]} */ (args[i + 1].split('='))] : [])));

const log = msg => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);

function run(cmd, cmdArgs) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, cmdArgs, { stdio: ['ignore', 'inherit', 'inherit'] });
    p.on('error', reject);
    p.on('exit', code => (code === 0 ? resolve(undefined) : reject(new Error(`${cmd} endete mit Code ${code}`))));
  });
}

// ---------- Sammeln ----------

const layers = Object.keys(LAYERS);
const cells = new Map(); // zelle → Map(cacheName → Map(kachel → Map(id → poi)))
let poiCount = 0;

/** Mittelpunkt des umschließenden Rechtecks einer GeoJSON-Geometrie – wie `out center` bei Overpass. */
function bboxCenter(geometry) {
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
  const walk = c => {
    if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); }
    else c.forEach(walk);
  };
  walk(geometry.coordinates);
  return Number.isFinite(s) ? { lat: (s + n) / 2, lon: (w + e) / 2 } : null;
}

/** Ein Objekt aus `osmium export` (GeoJSON-Feature, Attribute mit „@“) einordnen. */
function addFeature(f) {
  const p = f.properties || {};
  const type = p['@type'], osmId = p['@id'];
  if (!type || osmId == null || !f.geometry) return;
  const center = f.geometry.type === 'Point'
    ? { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }
    : bboxCenter(f.geometry);
  if (!center) return;
  const tags = {};
  for (const [k, v] of Object.entries(p)) if (!k.startsWith('@')) tags[k] = v;
  const obj = { id: `${type}/${osmId}`, lat: center.lat, lon: center.lon, tags, timestamp: p['@timestamp'], version: p['@version'] };
  const tile = tileKey(center.lat, center.lon);
  for (const layer of layers) {
    const poi = toPoi(obj, layer);
    if (!poi) continue;
    const cell = cellOfTile(tile);
    if (!cells.has(cell)) cells.set(cell, new Map());
    const byLayer = cells.get(cell);
    const name = cacheName(layer);
    if (!byLayer.has(name)) byLayer.set(name, new Map());
    const byTile = byLayer.get(name);
    if (!byTile.has(tile)) byTile.set(tile, new Map());
    // Länder-Auszüge überlappen an den Grenzen – gleiche Objekte nur einmal
    if (!byTile.get(tile).has(poi.id)) poiCount++;
    byTile.get(tile).set(poi.id, poi);
  }
}

let skipped = 0;
/**
 * GeoJSON-Zeilen einlesen. Fehlerhafte Zeilen werden übersprungen, aber gezählt und der erste Fehler je Datei
 * gemeldet – ein stiller Fehler hat sonst schon einmal eine ganze Ebene verschluckt.
 */
async function readGeojsonSeq(file) {
  const lines = readLines(createReadStream(file));
  let n = 0, bad = 0, firstError = null;
  for await (const raw of lines) {
    const line = raw.replace(/^\x1e/, '').trim(); // Datensatz-Trenner von GeoJSON Text Sequences
    if (!line) continue;
    try { addFeature(JSON.parse(line)); n++; } catch (e) { bad++; firstError ??= `${e.message} – ${line.slice(0, 200)}`; }
  }
  if (bad) log(`  ${bad} Zeilen übersprungen, erster Fehler: ${firstError}`);
  skipped += bad;
  return n;
}

// ---------- Laden (Geofabrik, notfalls Spiegel) ----------

// Geofabrik lehnt manche Rechner der GitHub-Runner ab (ECONNREFUSED oder 404 für alles, gesehen bei Runnern
// in AWS-Rechenzentren). Scheitern so viele Länder nacheinander, gilt dieser Rechner als gesperrt: Der Lauf
// bricht dann ab und startet sich auf einem anderen Rechner neu (Workflow, EXTRACT_ATTEMPT). Im letzten
// Versuch kommen die übrigen Länder vom Spiegel download.openstreetmap.fr – soweit er sie unter demselben
// Namen führt (etwa die Hälfte). Seine Auszüge haben eigene Grenzen, daher gilt für die Abdeckung dann
// sein .poly statt des Geofabrik-Polygons; sonst stünden Zellen mit Lücken als „keine Orte“ im Paket.
const BLOCKED_AFTER = 3;
const ATTEMPT = Number(process.env.EXTRACT_ATTEMPT) || 1;
const LAST_ATTEMPT = Number(process.env.EXTRACT_MAX_ATTEMPTS) || 3;
const MIRROR = 'https://download.openstreetmap.fr';
let geofabrikFailures = 0; // nacheinander
let geofabrikBlocked = false;

/** Für den Workflow: Abbruch, weil dieser Rechner nicht laden darf – ein neuer Lauf soll es woanders versuchen. */
class BlockedError extends Error {}

async function blocked(reason) {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, 'retry'), reason);
  return new BlockedError(`${reason} – Versuch ${ATTEMPT} von ${LAST_ATTEMPT}, neuer Lauf auf einem anderen Rechner`);
}

const curl = (url, file) => run('curl', ['-fsSL', '--retry', '3', '--retry-delay', '30', '--retry-connrefused',
  '-A', USER_AGENT, '-o', file, url]);

/** Auszug eines Landes laden. → Geometrie, die für die Abdeckung gilt (Geofabrik oder die des Spiegels). */
async function download(region, pbf) {
  if (!geofabrikBlocked) {
    try {
      await curl(region.pbf, pbf);
      geofabrikFailures = 0;
      return region.geometry;
    } catch (e) {
      if (++geofabrikFailures >= BLOCKED_AFTER) {
        geofabrikBlocked = true;
        if (ATTEMPT < LAST_ATTEMPT) throw await blocked(`Geofabrik: ${BLOCKED_AFTER} Länder nacheinander nicht ladbar`);
        log(`Geofabrik scheint diesen Rechner abzulehnen – die übrigen Länder kommen, soweit vorhanden, vom Spiegel`);
      } else {
        throw e;
      }
    }
  }
  const res = await fetch(`${MIRROR}/polygons/europe/${region.id}.poly`, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`weder bei Geofabrik noch beim Spiegel (Polygon: HTTP ${res.status})`);
  const geometry = parsePoly(await res.text());
  await curl(`${MIRROR}/extracts/europe/${region.id}-latest.osm.pbf`, pbf);
  log(`${region.id}: vom Spiegel ${MIRROR} (mit dessen Grenzen)`);
  return geometry;
}

/** Ein Land: laden, filtern, exportieren, einlesen – und die großen Zwischendateien gleich wieder löschen. */
async function processRegion(region) {
  if (givenGeojson.has(region.id)) return readGeojsonSeq(givenGeojson.get(region.id));
  const pbf = join(WORK, `${region.id}.osm.pbf`);
  try {
    region.geometry = await download(region, pbf);
    log(`${region.id}: ${((await stat(pbf)).size / 1e9).toFixed(2)} GB geladen`);
    return await filterAndRead(region.id, pbf);
  } finally {
    await rm(pbf, { force: true });
  }
}

const freeGb = async dir => { const s = await statfs(dir); return (s.bavail * s.bsize) / 1e9; };

/**
 * Ganz Europa in einem Stück (siehe Kopf der Datei). Die URL aus dem Geofabrik-Index leitet auf den Spiegel um;
 * curl folgt (-L). Bricht der Download ab, wiederholt curl ihn – bei 35 GB lieber von vorn als gar nicht.
 */
async function processEurope(europe) {
  const pbf = join(WORK, 'europe.osm.pbf');
  try {
    log(`Europa wird geladen (${europe.pbf}) – ${(await freeGb(WORK)).toFixed(0)} GB frei`);
    const t0 = Date.now();
    await curl(europe.pbf, pbf);
    const gb = (await stat(pbf)).size / 1e9;
    log(`Europa: ${gb.toFixed(2)} GB geladen in ${Math.round((Date.now() - t0) / 1000)} s (${(gb * 1000 / ((Date.now() - t0) / 1000)).toFixed(0)} MB/s)`);
    return await filterAndRead('europe', pbf);
  } finally {
    await rm(pbf, { force: true });
  }
}

/** Auszug filtern, exportieren und einlesen; der Auszug wird nach dem Filtern gelöscht (Platz). */
async function filterAndRead(id, pbf) {
  const filtered = join(WORK, `${id}-pois.osm.pbf`);
  const geojson = join(WORK, `${id}.geojsonseq`);
  try {
    const filters = layers.flatMap(l => LAYERS[l].filters);
    await run('osmium', ['tags-filter', pbf, ...filters, '-o', filtered, '--overwrite', '--no-progress']);
    await rm(pbf, { force: true });
    await run('osmium', ['export', filtered, '-f', 'geojsonseq', '-a', 'type,id,version,timestamp',
      '-x', 'print_record_separator=false', '--geometry-types=point,linestring,polygon', '-o', geojson, '--overwrite', '--no-progress']);
    return await readGeojsonSeq(geojson);
  } finally {
    await Promise.all([filtered, geojson].map(f => rm(f, { force: true })));
  }
}

// ---------- Abdeckung ----------

/** Punkt in (Multi-)Polygon – Strahlverfahren, innere Ringe sind Löcher. */
function inPolygon(lon, lat, polygons) {
  let inside = false;
  for (const rings of polygons) {
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
      }
    }
  }
  return inside;
}

function bboxOf(polygons) {
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
  for (const rings of polygons) for (const [x, y] of rings[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return { s, w, n, e };
}

/**
 * Zellen, die vollständig in den verarbeiteten Ländern liegen: 9 Prüfpunkte je Zelle (Ecken, Kantenmitten,
 * Mitte) müssen jeweils in mindestens einem Land liegen – und, wenn `bound` gegeben ist (Europa am Stück), auch
 * in dessen Umriss: Länder am Rand (Türkei, Georgien …) reichen womöglich über den Europa-Auszug hinaus.
 */
function coveredCells(regions, bound = null) {
  const shapeOf = geometry => {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    return { polygons, box: bboxOf(polygons) };
  };
  const shapes = regions.map(r => shapeOf(r.geometry));
  const within = ({ polygons, box }, lon, lat) =>
    lat >= box.s && lat <= box.n && lon >= box.w && lon <= box.e && inPolygon(lon, lat, polygons);
  const outline = bound && shapeOf(bound);
  const inside = (lon, lat) => shapes.some(s => within(s, lon, lat)) && (!outline || within(outline, lon, lat));
  const all = { s: Math.min(...shapes.map(x => x.box.s)), n: Math.max(...shapes.map(x => x.box.n)),
    w: Math.min(...shapes.map(x => x.box.w)), e: Math.max(...shapes.map(x => x.box.e)) };
  const out = new Set();
  const eps = 1e-6;
  for (let ci = Math.floor(all.s / CELL); ci * CELL < all.n; ci++) {
    for (let cj = Math.floor(all.w / CELL); cj * CELL < all.e; cj++) {
      const s = ci * CELL + eps, n = (ci + 1) * CELL - eps, w = cj * CELL + eps, e = (cj + 1) * CELL - eps;
      const pts = [[w, s], [e, s], [w, n], [e, n], [(w + e) / 2, s], [(w + e) / 2, n], [w, (s + n) / 2], [e, (s + n) / 2], [(w + e) / 2, (s + n) / 2]];
      if (pts.every(([x, y]) => inside(x, y))) out.add(`${ci}_${cj}`);
    }
  }
  return out;
}

// ---------- Ausgabe ----------

/** Orte je Ebene in den abgedeckten Zellen. */
function countLayers(covered) {
  const counts = Object.fromEntries(layers.map(l => [cacheName(l), 0]));
  for (const cell of covered) {
    for (const [name, byTile] of cells.get(cell) || []) for (const pois of byTile.values()) counts[name] += pois.size;
  }
  return counts;
}

async function writeBundle(covered, regionIds, counts) {
  await mkdir(OUT, { recursive: true });
  const file = join(OUT, `${NAME}.ndjson.gz`);
  const t = Date.now();
  const meta = { type: 'meta', t, cell: CELL, layers: layers.map(cacheName), counts, regions: regionIds,
    attribution: '© OpenStreetMap-Mitwirkende (ODbL), Auszüge: Geofabrik' };
  async function* lines() {
    yield JSON.stringify(meta) + '\n';
    for (const cell of [...covered].sort()) {
      const byLayer = cells.get(cell);
      const out = {};
      for (const [name, byTile] of byLayer || []) {
        out[name] = Object.fromEntries([...byTile].map(([tile, pois]) => [tile, [...pois.values()]]));
      }
      yield JSON.stringify({ cell, layers: out }) + '\n';
    }
  }
  await pipeline(lines, createGzip({ level: 9 }), createWriteStream(file));
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  const manifest = { t, file: `${NAME}.ndjson.gz`, bytes: (await stat(file)).size, sha256: hash.digest('hex'),
    cells: covered.size, pois: poiCount, counts, regions: regionIds.length };
  await writeFile(join(OUT, `${NAME}.json`), JSON.stringify(manifest, null, 1));
  return manifest;
}

// ---------- Ablauf ----------

/** Geofabrik-Index (Länder, Download-Adressen, Grenzen) – mit Wiederholungen, ohne ihn geht nichts. */
async function loadIndex() {
  let last;
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise(r => setTimeout(r, 30_000));
    try {
      const res = await fetch(INDEX, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      last = e;
      log(`Geofabrik-Index: ${e.message}${e.cause ? ` (${e.cause.code || e.cause.message})` : ''}`);
    }
  }
  if (ATTEMPT < LAST_ATTEMPT) throw await blocked('Geofabrik-Index nicht ladbar');
  throw last;
}

log(`Geofabrik-Index wird geladen … (Versuch ${ATTEMPT} von ${LAST_ATTEMPT})`);
const index = await loadIndex();
const regions = index.features
  .filter(f => f.properties.parent === 'europe' && !COMPOSITE.has(f.properties.id))
  .filter(f => !onlyRegions || onlyRegions.includes(f.properties.id))
  .map(f => ({ id: f.properties.id, pbf: f.properties.urls.pbf, geometry: f.geometry }));
log(`${regions.length} Regionen: ${regions.map(r => r.id).join(', ')}`);
await mkdir(WORK, { recursive: true });

const done = [];
let bound = null;
// Europa am Stück – außer bei ausgewählten Ländern oder Testdaten. Klappt es nicht, startet der Lauf auf einem
// anderen Rechner neu; im letzten Versuch geht es Land für Land weiter (langsam, aber besser als nichts).
const europe = index.features.find(f => f.properties.id === 'europe');
let wholeEurope = !onlyRegions && !givenGeojson.size && !!europe;
if (wholeEurope) {
  const t0 = Date.now();
  try {
    const n = await processEurope({ pbf: europe.properties.urls.pbf });
    done.push(...regions);
    bound = europe.geometry;
    log(`Europa: ${n} Objekte in ${Math.round((Date.now() - t0) / 1000)} s – ${poiCount} Orte`);
  } catch (e) {
    log(`Europa am Stück gescheitert: ${e.message}`);
    if (ATTEMPT < LAST_ATTEMPT) throw await blocked(`Europa-Auszug nicht ladbar (${e.message})`);
    log('Letzter Versuch – weiter Land für Land');
    wholeEurope = false;
  }
}
if (!wholeEurope) {
  for (const region of regions) {
    const t0 = Date.now();
    try {
      const n = await processRegion(region);
      done.push(region);
      log(`${region.id}: ${n} Objekte in ${Math.round((Date.now() - t0) / 1000)} s – bisher ${poiCount} Orte`);
    } catch (e) {
      if (e instanceof BlockedError) throw e;
      // Ein fehlendes Land ist kein Grund zum Abbruch – es wird nur nicht als abgedeckt markiert
      log(`${region.id}: übersprungen (${e.message})`);
    }
  }
}
if (!done.length) throw new Error('Keine Region verarbeitet');

const covered = coveredCells(done, bound);
// Orte außerhalb abgedeckter Zellen (Randzellen) fallen weg – dort bleibt es bei Overpass
const counts = countLayers(covered);
log(`Orte je Ebene: ${JSON.stringify(counts)}${skipped ? ` – ${skipped} Zeilen übersprungen` : ''}`);
// Sicherung: Eine leere Ebene würde auf den Servern die vorhandenen Daten überdecken → lieber nichts veröffentlichen
const empty = Object.entries(counts).filter(([, n]) => n === 0).map(([name]) => name);
if (empty.length && !givenGeojson.size) throw new Error(`Ebene ohne Orte: ${empty.join(', ')} – Paket wird nicht veröffentlicht`);
const manifest = await writeBundle(covered, done.map(r => r.id), counts);
log(`Fertig: ${manifest.cells} Zellen, ${manifest.pois} Orte, ${(manifest.bytes / 1e6).toFixed(1)} MB (${manifest.regions} Regionen)`);
await rm(WORK, { recursive: true, force: true });
