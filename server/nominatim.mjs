// Gemeinsamer Zugang des Servers zu Nominatim (OpenStreetMap): für die Regionen (regions.mjs) und die Ausweich-Ortssuche
// (geocode.mjs). Nominatim erlaubt höchstens eine Anfrage pro Sekunde und verlangt einen aussagekräftigen User-Agent –
// das gilt für den ganzen Server, deshalb läuft alles durch diese eine Warteschlange.

const BASE = 'https://nominatim.openstreetmap.org';
const HEADERS = { 'User-Agent': 'CycloRouter/1.0 (+https://github.com/Jupp09/CycleRouter)' };
const MIN_GAP = 1100; // ms zwischen dem Ende einer und dem Beginn der nächsten Anfrage

/** Wartende Anfragen; `urgent` (jemand wartet am Suchfeld) geht vor den Regionen, die im Hintergrund laufen. */
const waiting = { urgent: [], normal: [] };
let running = false, last = 0;

async function request(path, timeout) {
  const res = await fetch(BASE + path, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  return res.json();
}

async function work() {
  if (running) return;
  running = true;
  while (waiting.urgent.length || waiting.normal.length) {
    const wait = last + MIN_GAP - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    // Erst nach der Pause auswählen: Eine eilige Anfrage, die inzwischen kam, geht noch vor
    const job = waiting.urgent.shift() ?? waiting.normal.shift();
    try { job.resolve(await request(job.path, job.timeout)); } catch (e) { job.reject(e); } finally { last = Date.now(); }
  }
  running = false;
}

/**
 * Anfrage einreihen → JSON-Antwort; Fehler und Zeitüberschreitung werfen.
 * @param {string} path Pfad mit Parametern, z. B. „/reverse?…“
 * @param {{urgent?: boolean, timeout?: number}} [options]
 * @returns {Promise<any>}
 */
export function nominatim(path, { urgent = false, timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    waiting[urgent ? 'urgent' : 'normal'].push({ path, timeout, resolve, reject });
    work();
  });
}

/** Wie viele eilige Anfragen warten gerade? */
export const urgentWaiting = () => waiting.urgent.length;
