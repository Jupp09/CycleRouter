// Weiterleitung an eigene BRouter-Server (BROUTER_URL) unter /api/brouter.
//
// Warum über diesen Server und nicht direkt aus dem Browser: Ein eigener BRouter spricht meist nur http://,
// die App läuft unter https:// – der Browser blockiert solche Anfragen (Mixed Content). Nebenbei bleibt die
// Adresse des Rechners verborgen, und er muss nur für diesen Server offen sein.
//
// Mehrere Server: BROUTER_URL darf eine Kommaliste sein (z. B. der eigene vServer und eine VM bei netcup eos).
// Jeder Server hat so viele Plätze, wie BRouter dort Threads hat (BROUTER_PARALLEL, als Liste in derselben
// Reihenfolge oder ein Wert für alle): Mehr Anfragen als Threads beendet BRouter nach 2 s („killed by
// thread-priority-watchdog“), statt sie warten zu lassen. Ein Teilstück rechnet BRouter immer auf einem Kern –
// mehrere Server helfen, wenn viele Teilstücke gleichzeitig anstehen (mehrere Nutzer, Routen mit Stopps). Lange
// Teilstücke (ab LONG_LEG_M Luftlinie) gehen zuerst an Server in BROUTER_LONG (schnelle Kerne), kurze zuerst an die
// übrigen, damit die schnellen frei bleiben. Wer warten muss, steht in einer gemeinsamen Schlange; ein frei
// werdender Platz geht an den Ersten. Ist ein Server nicht erreichbar, rechnen 30 s lang die anderen.
//
// Hochgeladene Profile (EuroVelo, Fähren meiden, Gravel): BRouter vergibt die Profil-ID je Server, eine ID von
// Server A kennt Server B nicht. Der Proxy lädt ein Profil deshalb auf alle erreichbaren Server und gibt eine eigene
// ID zurück („cr_“ + Hash des Texts). Beim Weiterleiten setzt er die ID des gewählten Servers ein; kennt der Server
// das Profil nicht (mehr) – beim Upload weg, neu gestartet –, lädt er den gemerkten Text nach.
//
// GET  /api/brouter                → {enabled} – der Browser fragt das einmal je Sitzung, bevor er den Weg nutzt
// GET  /api/brouter?lonlats=…      → Antwort von BRouter (Status und Text unverändert)
// POST /api/brouter/profile        → Profil hochladen → {profileid: "cr_…"}
//
// Sind alle eigenen Server weg, antwortet der Weg mit 503; der Browser rechnet dann mit brouter.de.
import { createHash } from 'node:crypto';
import { brotliCompress, gzip, constants as zlibConstants } from 'node:zlib';
import { promisify } from 'node:util';
import { noteBrouter, registerStatus } from './status.mjs';
import { HttpError, readBody, sendJson } from './http.mjs';
import { clientIp } from './auth.mjs';
import { createLimiter } from './rateLimit.mjs';
import { haversine } from '../js/utils.js';
import { LONG_LEG_M } from '../js/shared.js';

/** BRouter bricht selbst nach maxRunningTime ab (Standard 300 s) – etwas länger warten, um seine Meldung zu bekommen. */
const TIMEOUT = 310_000;
const UPLOAD_TIMEOUT = 20_000;
/** Nach einem Verbindungsfehler gilt ein Server so lange als weg (spart allen Nutzern das Warten auf Zeitlimits). */
const DOWN_MS = 30_000;
const MAX_PROFILE = 200 * 1024;
/**
 * Hochgeladene Profile, die sich der Proxy merkt. Verschiedene gibt es nur einige Dutzend (Profil × EuroVelo ×
 * Fähren); der Browser hält eine ID 6 h (PROFILE_TTL in js/routing/brouter.js), der Proxy länger.
 */
const PROFILE_MAX = 100;
const PROFILE_TTL = 12 * 3600 * 1000;
const PROXY_PROFILE = /^cr_[0-9a-f]{16}$/;

/**
 * Anfragen je IP und Stunde. Eine Route sind meist einige bis einige Dutzend Teilstücke, Rundkurse mit
 * Neuskalieren und Stopps mehr. Darüber antwortet der Weg mit 429, und der Browser nimmt brouter.de –
 * so kann niemand die eigenen Server für alle anderen dauerhaft belegen.
 */
const budget = createLimiter({ windowMs: 60 * 60 * 1000, max: 3000 });

// ---------- Server ----------

/** @typedef {{name: string, base: string, parallel: number, long: boolean, active: number, downUntil: number}} Backend */

/** Basisadresse ohne /brouter und ohne „/“ am Ende, z. B. http://192.0.2.1:17777 */
const normBase = s => String(s).trim().replace(/\/+$/, '').replace(/\/brouter$/, '');
const hostOf = base => { try { return new URL(base).host; } catch { return base; } };

/**
 * Server aus der Umgebung: BROUTER_URL (Kommaliste), BROUTER_PARALLEL (Liste in derselben Reihenfolge; fehlt ein
 * Wert, gilt der letzte; Standard 1), BROUTER_LONG (Adressen, die lange Teilstücke zuerst bekommen).
 * @param {Record<string, string | undefined>} [env]
 * @returns {Backend[]}
 */
export function parseBackends(env = process.env) {
  const urls = [...new Set(String(env.BROUTER_URL || '').split(',').map(normBase).filter(Boolean))];
  const parallel = String(env.BROUTER_PARALLEL || '').split(',').map(s => Math.max(1, Math.floor(Number(s)) || 1));
  const long = new Set(String(env.BROUTER_LONG || '').split(',').map(normBase).filter(Boolean));
  return urls.map((base, i) => ({
    name: hostOf(base), base, parallel: parallel[i] ?? parallel.at(-1), long: long.has(base), active: 0, downUntil: 0,
  }));
}

/** Luftlinie eines Teilstücks in km: erster bis letzter Punkt von `lonlats` („lon,lat|lon,lat|…“). */
export function legKm(lonlats) {
  const points = String(lonlats || '').split('|').map(p => p.split(',').map(Number));
  if (points.length < 2) return 0;
  const [[lon1, lat1], [lon2, lat2]] = [points[0], points.at(-1)];
  return haversine({ lat: lat1, lon: lon1 }, { lat: lat2, lon: lon2 }) / 1000;
}

/**
 * Server für ein Teilstück: erreichbar und mit freiem Platz – lange zuerst an `long`-Server, kurze zuerst an die
 * übrigen, darunter der am wenigsten ausgelastete. null, wenn alles belegt bzw. weg ist.
 * @param {Backend[]} list @param {boolean} long @param {number} [now]
 * @returns {Backend | null}
 */
export function pickBackend(list, long, now = Date.now()) {
  const free = list.filter(b => b.downUntil <= now && b.active < b.parallel);
  const preferred = free.filter(b => b.long === long);
  let best = null;
  for (const b of preferred.length ? preferred : free) {
    if (!best || b.active / b.parallel < best.active / best.parallel) best = b;
  }
  return best;
}

/** @type {Backend[]} */
let backends = [];
/** Wartende Anfragen in Ankunftsreihenfolge: {resolve, reject, long} */
const waiting = [];
/** Hochgeladene Profile: „cr_…“ → {text, ids: Map(Server → dessen ID), t} (Einfügereihenfolge = zuletzt benutzt) */
const profiles = new Map();
/** Laufende Uploads `${id}|${server}` – Teilstücke, die gleichzeitig dasselbe Profil brauchen, teilen sich einen */
const uploads = new Map();

export let brouterEnabled = false;

/** Konfiguration (neu) einlesen – beim Laden aus process.env, in Tests mit eigener Umgebung. */
export function configure(env = process.env) {
  backends = parseBackends(env);
  brouterEnabled = backends.length > 0;
  waiting.length = 0;
  profiles.clear();
  uploads.clear();
}
configure();

// Statusseite (server/status.mjs): Plätze, belegt und wartend insgesamt; je Server einzeln
registerStatus('brouter', () => {
  const now = Date.now();
  return {
    enabled: brouterEnabled,
    parallel: backends.reduce((n, b) => n + b.parallel, 0),
    active: backends.reduce((n, b) => n + b.active, 0),
    waiting: waiting.length,
    // „nicht erreichbar“ erst, wenn kein Server mehr erreichbar ist – vorher rechnen die übrigen
    downUntil: brouterEnabled && !anyUp(now) ? Math.min(...backends.map(b => b.downUntil)) : null,
    backends: backends.map(b => ({ name: b.name, parallel: b.parallel, active: b.active, long: b.long,
      downUntil: b.downUntil > now ? b.downUntil : null })),
  };
});

const anyUp = (now = Date.now()) => backends.some(b => b.downUntil <= now);
/** Mehr Wartende → „ausgelastet“; der Browser weicht dann auf brouter.de aus, statt lange zu warten. */
const maxWaiting = () => 20 * backends.reduce((n, b) => n + b.parallel, 0);

/** Auf einen freien Platz warten → Server; bei Abbruch (Nutzer weg) die Anfrage aus der Schlange nehmen. */
function acquire(signal, long) {
  if (!waiting.length) {
    const b = pickBackend(backends, long);
    if (b) { b.active++; return Promise.resolve(b); }
  }
  if (!anyUp()) return Promise.reject(new HttpError(503, 'BRouter nicht erreichbar, retry later'));
  if (waiting.length >= maxWaiting()) return Promise.reject(new HttpError(503, 'BRouter: Warteschlange voll, retry later'));
  return new Promise((resolve, reject) => {
    const entry = { resolve, reject, long };
    waiting.push(entry);
    signal.addEventListener('abort', () => {
      const i = waiting.indexOf(entry);
      if (i >= 0) { waiting.splice(i, 1); reject(signal.reason); }
    }, { once: true });
  });
}

function release(b) {
  b.active--;
  dispatch();
}

/** Freie Plätze an die Wartenden verteilen, in ihrer Reihenfolge. Ist kein Server mehr erreichbar, bekommen sie 503. */
function dispatch() {
  if (!anyUp()) {
    while (waiting.length) waiting.shift().reject(new HttpError(503, 'BRouter nicht erreichbar, retry later'));
    return;
  }
  while (waiting.length) {
    const b = pickBackend(backends, waiting[0].long);
    if (!b) return;
    b.active++;
    waiting.shift().resolve(b);
  }
}

/** Ein Server antwortet nicht (Verbindungsfehler, Zeitlimit) – dann rechnet ein anderer. */
class Unreachable extends HttpError {
  constructor() { super(503, 'BRouter nicht erreichbar, retry later'); }
}

/**
 * Anfrage an einen Server → {status, text, type}. Wirft Unreachable bei Verbindungsfehlern (der Server gilt dann
 * DOWN_MS lang als weg) und den Abbruchgrund, wenn der Browser nicht mehr wartet.
 * @param {Backend} b @param {string} path @param {RequestInit & {signal: AbortSignal}} init @param {number} timeout
 */
async function call(b, path, init, timeout) {
  try {
    const res = await fetch(b.base + path, { ...init, signal: AbortSignal.any([init.signal, AbortSignal.timeout(timeout)]) });
    // fetch entpackt eine komprimierte Antwort von BRouter/Caddy selbst
    return { status: res.status, text: await res.text(), type: res.headers.get('content-type') };
  } catch (e) {
    if (init.signal.aborted) throw init.signal.reason; // Browser ist weg – niemand wartet auf die Antwort
    b.downUntil = Date.now() + DOWN_MS;
    console.warn(`/api/brouter: ${b.name} nicht erreichbar (${e.cause?.code || e.message})`);
    throw new Unreachable();
  }
}

// ---------- Hochgeladene Profile ----------

/** Gemerktes Profil zu einer Proxy-ID oder null (abgelaufen bzw. unbekannt) */
function storedProfile(id) {
  const e = profiles.get(id);
  if (!e) return null;
  profiles.delete(id);
  if (Date.now() - e.t > PROFILE_TTL) return null;
  profiles.set(id, e); // nach hinten = zuletzt benutzt
  return e;
}

/** Profiltext merken → [Proxy-ID, Eintrag]; gleicher Text ergibt dieselbe ID. */
function storeProfile(text) {
  const id = `cr_${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;
  let e = storedProfile(id);
  if (e) e.t = Date.now();
  else {
    e = { text, ids: new Map(), t: Date.now() };
    profiles.set(id, e);
    while (profiles.size > PROFILE_MAX) profiles.delete(profiles.keys().next().value);
  }
  return [id, e];
}

/**
 * Profil auf einen Server hochladen → dessen ID (im Eintrag gemerkt). Der Upload gehört allen wartenden
 * Teilstücken, nicht dem ersten – daher ohne dessen Abbruchsignal, nur mit Zeitlimit. Wirft Unreachable bzw. einen
 * HttpError, dessen `upstream` die Antwort des Servers trägt.
 * @param {Backend} b @param {string} id @param {{text: string, ids: Map<string, string>}} entry
 * @returns {Promise<string>}
 */
function uploadTo(b, id, entry) {
  const key = `${id}|${b.base}`;
  if (!uploads.has(key)) {
    const p = (async () => {
      const r = await call(b, '/brouter/profile', {
        method: 'POST', body: entry.text, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, signal: new AbortController().signal,
      }, UPLOAD_TIMEOUT);
      let data = {};
      try { data = JSON.parse(r.text); } catch { /* kein JSON */ }
      if (r.status >= 400 || !data.profileid) {
        throw Object.assign(new HttpError(r.status >= 400 ? r.status : 502, data.error || 'BRouter: Profil konnte nicht hochgeladen werden'),
          { upstream: r });
      }
      entry.ids.set(b.base, data.profileid);
      return data.profileid;
    })();
    uploads.set(key, p);
    p.catch(() => {}).finally(() => uploads.delete(key));
  }
  return uploads.get(key);
}

/** POST /api/brouter/profile: auf alle erreichbaren Server, die das Profil noch nicht haben → {profileid: Proxy-ID} */
async function handleProfileUpload(req, res) {
  const text = await readBody(req, MAX_PROFILE);
  const [id, entry] = storeProfile(text);
  const now = Date.now();
  const up = backends.filter(b => b.downUntil <= now);
  if (!up.length) throw new HttpError(503, 'BRouter nicht erreichbar, retry later');
  const results = await Promise.allSettled(up.filter(b => !entry.ids.has(b.base)).map(b => uploadTo(b, id, entry)));
  if (up.some(b => entry.ids.has(b.base))) {
    sendJson(res, 200, { profileid: id }, { 'Cache-Control': 'no-store' });
    return;
  }
  // Kein Server hat es angenommen: die Antwort eines Servers weitergeben (z. B. Fehler im Profil), sonst 503
  const failed = results.map(r => r.status === 'rejected' && r.reason).find(e => e?.upstream);
  if (failed) {
    await sendUpstream(req, res, failed.upstream);
    return;
  }
  throw new HttpError(503, 'BRouter nicht erreichbar, retry later');
}

// ---------- Teilstücke ----------

const LONLATS = /^-?\d{1,3}(\.\d{1,8})?,-?\d{1,2}(\.\d{1,8})?(\|-?\d{1,3}(\.\d{1,8})?,-?\d{1,2}(\.\d{1,8})?){1,49}$/;
/** Gesperrte Stellen „lon,lat,radius|…“ (js/routing/blocks.js, dort höchstens MAX_BLOCKS = 50) */
const NOGOS = /^-?\d{1,3}(\.\d{1,8})?,-?\d{1,2}(\.\d{1,8})?,\d{1,4}(\|-?\d{1,3}(\.\d{1,8})?,-?\d{1,2}(\.\d{1,8})?,\d{1,4}){0,49}$/;
const NAME = /^[\w-]{1,64}$/;
const PARAM = /^profile:\w{1,40}$/;
const VALUE = /^[\w.-]{1,20}$/;

/**
 * Nur bekannte Parameter weiterreichen – die eigenen Server sollen nichts anderes zu sehen bekommen. `profile`:
 * der Profilname für diesen Server (bei hochgeladenen Profilen seine eigene ID statt der Proxy-ID).
 * Die Schlüssel bleiben unkodiert: URLSearchParams machte aus `profile:x` ein `profile%3Ax`. BRouter decodiert
 * seit 1.7.11 (#1008, 11/2026) nur noch die Werte, nicht die Schlüssel – der Profilparameter fiel dann still weg
 * (E-Bike-Routen waren normale Trekking-Routen). brouter.de mit älterer Version verstand beides.
 * Schlüssel und Werte sind oben per Muster geprüft, die Werte werden trotzdem kodiert.
 * @param {URLSearchParams} params @param {string | null} [profile]
 */
export function upstreamQuery(params, profile = params.get('profile')) {
  const lonlats = params.get('lonlats');
  if (!lonlats || !LONLATS.test(lonlats) || !profile || !NAME.test(profile)) throw new HttpError(400, 'Ungültige Anfrage');
  const out = new Map([
    ['lonlats', lonlats],
    ['profile', profile],
    ['alternativeidx', /^[0-3]$/.test(params.get('alternativeidx') ?? '') ? params.get('alternativeidx') : '0'],
    ['format', 'geojson'],
  ]);
  // Abbiegehinweise für den FIT-Kurs (js/routing/brouter.js)
  if (/^[0-9]$/.test(params.get('timode') ?? '')) out.set('timode', params.get('timode'));
  const nogos = params.get('nogos');
  if (nogos) {
    // Nicht still weglassen: Die Route führte sonst unbemerkt durch die Sperre
    if (!NOGOS.test(nogos)) throw new HttpError(400, 'Ungültige Sperren');
    out.set('nogos', nogos);
  }
  for (const [key, value] of params) {
    if (!PARAM.test(key)) continue;
    if (!VALUE.test(value)) throw new HttpError(400, 'Ungültiger Profilparameter');
    out.set(key, value);
  }
  return [...out].map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
}

/**
 * Teilstück auf einem Server rechnen → {status, text, type}. Hochgeladenes Profil: dessen ID für diesen Server
 * einsetzen (vorher hochladen, falls er es noch nicht hat); lehnt der Server die ID ab, einmal neu hochladen.
 */
async function routeOn(b, params, id, entry, signal) {
  const ask = async reupload => {
    const profile = !entry ? id
      : reupload || !entry.ids.has(b.base) ? await uploadTo(b, id, entry) : entry.ids.get(b.base);
    return call(b, `/brouter?${upstreamQuery(params, profile)}`, { signal }, TIMEOUT);
  };
  const r = await ask(false);
  // Server kennt das hochgeladene Profil nicht (mehr), z. B. nach seinem Neustart
  if (entry && r.status >= 400 && /profile/i.test(r.text)) return ask(true);
  return r;
}

/** GET /api/brouter?lonlats=…: Platz auf einem Server holen, rechnen, bei einem weggefallenen Server den nächsten */
async function handleRoute(req, res, url, signal) {
  const params = url.searchParams;
  const id = params.get('profile');
  upstreamQuery(params); // prüft die Anfrage (400 bei Unsinn), bevor sie einen Platz belegt
  let entry = null;
  if (PROXY_PROFILE.test(id)) {
    entry = storedProfile(id);
    // Unbekannt, z. B. nach einem Neustart der App: Der Browser lädt das Profil daraufhin neu hoch (brouter.js)
    if (!entry) throw new HttpError(400, 'Unbekanntes Profil (profile) – bitte neu hochladen');
  }
  const long = legKm(params.get('lonlats')) >= LONG_LEG_M / 1000;
  // Für die Statusseite: Dauer samt Warten in der Schlange, Ergebnis und Server (noteBrouter in server/status.mjs)
  const t0 = Date.now();
  let outcome = 'gone', served = null;
  try {
    let r;
    for (let tries = 1; ; tries++) {
      const b = await acquire(signal, long);
      served = b;
      try {
        r = await routeOn(b, params, id, entry, signal);
        break;
      } catch (e) {
        // Server weg: ein anderer rechnet, solange es noch einen gibt
        if (!(e instanceof Unreachable) || tries >= backends.length || !anyUp()) throw e;
      } finally {
        release(b);
      }
    }
    if (await sendUpstream(req, res, r)) outcome = r.status < 400 ? 'ok' : r.status < 500 ? 'rejected' : 'error';
  } catch (e) {
    if (e?.name === 'AbortError') { /* Browser wartet nicht mehr: 'gone' */ }
    else if (/Warteschlange/.test(e.message)) outcome = 'full';
    else if (e instanceof Unreachable || /nicht erreichbar/.test(e.message)) outcome = 'unreachable';
    else if (e instanceof HttpError && e.status < 500) outcome = 'rejected';
    else outcome = 'error';
    throw e;
  } finally {
    noteBrouter(Date.now() - t0, outcome, undefined, backends.length > 1 ? served?.name : null);
  }
}

// ---------- Antwort ----------

const brotli = promisify(brotliCompress), gzipAsync = promisify(gzip);

/**
 * Antwort komprimieren, wenn der Browser es kann. Eine Route mit Wegdaten (GeoJSON samt `messages`) hat einige
 * 100 KB und schrumpft auf etwa ein Fünftel – das zählt vor allem auf dem Handy. Apache/Plesk komprimiert
 * diesen Inhaltstyp nicht von sich aus. Brotli mit mittlerer Stufe: fast so klein wie die höchste, aber nur
 * wenige Millisekunden Rechenzeit.
 */
async function compress(text, accept = '') {
  if (text.length < 1024) return { body: text, encoding: null };
  if (/\bbr\b/.test(accept)) {
    return { body: await brotli(text, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } }), encoding: 'br' };
  }
  if (/\bgzip\b/.test(accept)) return { body: await gzipAsync(text), encoding: 'gzip' };
  return { body: text, encoding: null };
}

/** Antwort eines Servers an den Browser → false, wenn der nicht mehr wartet. */
async function sendUpstream(req, res, r) {
  if (res.writableEnded || res.destroyed) return false;
  const { body, encoding } = await compress(r.text, req.headers['accept-encoding']);
  if (res.writableEnded || res.destroyed) return false;
  res.writeHead(r.status, {
    'Content-Type': r.type || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Accept-Encoding',
    ...(encoding && { 'Content-Encoding': encoding }),
  }).end(body);
  return true;
}

/** Abbruch, sobald der Browser die Verbindung schließt (neue Berechnung, Seite verlassen). */
function clientGone(res) {
  const ctrl = new AbortController();
  res.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
  return ctrl.signal;
}

/** true, wenn die Anfrage diesem Weg gehört (auch dann, wenn kein eigener Server eingerichtet ist). */
export async function handleBrouter(req, res, url) {
  const path = url.pathname;
  if (path !== '/api/brouter' && path !== '/api/brouter/profile') return false;
  if (!brouterEnabled) {
    sendJson(res, 404, { enabled: false, error: 'Kein eigener BRouter eingerichtet' });
    return true;
  }
  try {
    if (path === '/api/brouter' && req.method === 'GET' && !url.searchParams.has('lonlats')) {
      sendJson(res, 200, { enabled: true }, { 'Cache-Control': 'no-store' });
      return true;
    }
    if (!anyUp()) throw new HttpError(503, 'BRouter nicht erreichbar, retry later');
    const ip = clientIp(req);
    if (!budget.take(ip)) throw new HttpError(429, 'Zu viele BRouter-Anfragen, retry later');
    const signal = clientGone(res);

    if (path === '/api/brouter/profile') {
      if (req.method !== 'POST') throw new HttpError(405, 'Nur POST');
      await handleProfileUpload(req, res);
      return true;
    }
    if (req.method !== 'GET') throw new HttpError(405, 'Nur GET');
    await handleRoute(req, res, url, signal);
  } catch (e) {
    if (e?.name === 'AbortError' || res.writableEnded || res.destroyed) return true;
    if (!(e instanceof HttpError)) console.error('/api/brouter:', e.message);
    // Klartext wie BRouter selbst – der Browser wertet Status und Text gleich aus wie bei brouter.de
    res.writeHead(e.status || 500, { 'Content-Type': 'text/plain; charset=utf-8' })
      .end(e instanceof HttpError ? e.message : 'Interner Fehler');
  }
  return true;
}
