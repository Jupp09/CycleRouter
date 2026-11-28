/**
 * „Losfahren“: Navigation im Browser entlang der angezeigten Route, mit dem Navigationsmodul (js/navigation.js),
 * das auch eine spätere App für iOS/Android nutzen soll. Hier ist es zugleich sein Testfeld am Lenker.
 *
 * - Position über `watchPosition` (hohe Genauigkeit). Sie bleibt im Browser: nichts davon geht an einen Server.
 * - Der Bildschirm bleibt an (Wake Lock), solange die Seite sichtbar ist; der Browser gibt die Sperre beim
 *   Wechsel in den Hintergrund frei, beim Zurückkommen wird sie neu angefordert. Im Hintergrund und bei gesperrtem
 *   Bildschirm läuft im Browser keine Navigation – deshalb braucht es dafür später eine App.
 * - Ansagen über die Sprachausgabe, aber nur mit einer Stimme, die auf dem Gerät selbst läuft (`localService`):
 *   Online-Stimmen (z. B. „Google Deutsch“ in Chrome am Rechner) schicken den Text – samt Straßennamen – an einen
 *   Dienst. Ohne solche Stimme oder mit ausgeschalteten Ansagen gehen sie an den Screenreader (announce()).
 * - Die Karte folgt der Position, bis man sie selbst verschiebt („Zentrieren“ holt das zurück).
 * - Ändert sich die Route (Stopps kommen dazu, neu berechnet), navigiert es auf der neuen weiter; ohne Route endet es.
 */
import { createNavigator, distanceText } from '../navigation.js';
import { routeWaypoints } from '../gpx.js';
import { formatClock, formatKm, storage } from '../utils.js';
import { announce } from '../announce.js';
import { state, on } from './state.js';
import { $, flashStatus } from './dom.js';
import { map } from './mapView.js';
import { setSheet, sheetCovered } from './sheetView.js';

const supported = typeof navigator !== 'undefined' && 'geolocation' in navigator;

/** Laufende Navigation: {route, nav, watch, wake, follow, last, done} oder null */
let session = null;

// ---------- Knöpfe ----------

/**
 * „Losfahren“ anbieten, wenn es eine Route gibt und das Gerät einen Standort kennt – zu sehen nur im Handy-Layout
 * (style.css): im Ergebnis und in der Leiste unten am Blatt, dort außer solange „Mehrtagestour planen“ angeboten
 * wird (stagesView.js ruft das nach syncSheetActions).
 */
export function syncRideButtons() {
  const can = supported && !!state.route && !session;
  $('#btn-ride').hidden = !can;
  $('#btn-sheet-ride').hidden = !can || !$('#btn-sheet-multiday').hidden;
}

$('#btn-ride').addEventListener('click', () => startRide());
$('#btn-sheet-ride').addEventListener('click', () => startRide());
$('#ride-stop').addEventListener('click', () => stopRide());
$('#ride-center').addEventListener('click', () => {
  if (!session) return;
  session.follow = true;
  $('#ride-center').hidden = true;
  if (session.last) map.followPosition(session.last, covered());
});
map.onUserMove(() => {
  if (!session || session.done) return;
  session.follow = false;
  $('#ride-center').hidden = false;
});

on('route', r => {
  if (session && !r) stopRide();
  else if (session && r !== session.route && !session.done) {
    // Neue Route (z. B. Stopps eingeplant): auf ihr weiter; die nächste Position ordnet sich neu ein
    session.route = r;
    session.nav = navigatorFor(r);
  }
  syncRideButtons();
});

// ---------- Ablauf ----------

function navigatorFor(route) {
  const points = routeWaypoints(route).map(p => ({ along: p.along, kind: p.kind, name: p.name }));
  return createNavigator(route, { bike: state.bike, points });
}

/** Navigation starten (Knopf „Losfahren“) */
export function startRide() {
  if (!supported || !state.route || session) return;
  session = { route: state.route, nav: navigatorFor(state.route), watch: null, wake: null, follow: true, last: null, done: false };
  document.documentElement.classList.add('riding');
  const panel = $('#ride-panel');
  panel.hidden = false;
  $('#ride-center').hidden = true;
  $('#ride-stop').textContent = 'Beenden';
  syncSpeechButton();
  render(null);
  syncRideButtons();
  setSheet('peek'); // Handy: die Karte frei machen
  keepAwake();
  session.watch = navigator.geolocation.watchPosition(onPosition, onPositionError,
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
  panel.focus();
}

/** Navigation beenden (Knopf „Beenden“, keine Route mehr) */
export function stopRide() {
  if (!session) return;
  stopTracking();
  session = null;
  document.documentElement.classList.remove('riding');
  $('#ride-panel').hidden = true;
  map.showPosition(null);
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  syncRideButtons();
  // Fokus nicht im ausgeblendeten Bereich verlieren: auf den Knopf, der zu sehen ist (unten am Blatt oder im Ergebnis)
  const back = [$('#btn-sheet-ride'), $('#btn-ride')].find(b => b.offsetParent !== null);
  back?.focus({ preventScroll: true });
}

function stopTracking() {
  if (session.watch != null) navigator.geolocation.clearWatch(session.watch);
  session.watch = null;
  session.wake?.release().catch(() => {});
  session.wake = null;
}

/** Von der Karte verdeckt: oben die Tafel (samt Abstand), unten Blatt und Höhenprofil (Handy) */
function covered() {
  const panel = $('#ride-panel');
  return { top: panel.offsetTop + panel.offsetHeight, bottom: sheetCovered() };
}

function onPosition(pos) {
  if (!session || session.done) return;
  const c = pos.coords;
  const fix = { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, time: pos.timestamp,
    ...(Number.isFinite(c.speed) && { speed: c.speed }) };
  const s = session.nav.update(fix);
  session.last = fix;
  map.showPosition(fix, { accuracy: c.accuracy, rejoin: s.status === 'offRoute' || s.status === 'start' ? s.rejoin : null });
  render(s); // vor dem Mitführen: Die Höhe der Tafel bestimmt, wo die Position hinkommt
  if (session.follow) map.followPosition(fix, covered());
  if (s.announce) say(s.announce, { urgent: s.status === 'offRoute' || s.wrongWay });
  if (s.status === 'finished') {
    // Am Ziel: GPS und Bildschirmsperre frei geben, die Tafel bleibt bis „Schließen“
    session.done = true;
    stopTracking();
    $('#ride-stop').textContent = 'Schließen';
  }
}

function onPositionError(err) {
  if (!session) return;
  if (err.code === 1) { // PERMISSION_DENIED
    stopRide();
    flashStatus('Ohne Zugriff auf den Standort geht die Navigation nicht – im Browser für diese Seite erlauben.');
    return;
  }
  // Kein Signal oder Zeitüberschreitung: weiter warten, watchPosition versucht es selbst erneut
  showStatus('Kein GPS-Signal – warte auf die Position …', true);
}

// ---------- Bildschirm an ----------

async function keepAwake() {
  const s = session;
  if (!('wakeLock' in navigator)) {
    hint('Dieser Browser hält den Bildschirm nicht an – stell die automatische Sperre länger, sonst stoppt die Navigation.');
    return;
  }
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (session !== s || s.done) { lock.release().catch(() => {}); return; }
    s.wake = lock;
    hint(null);
  } catch {
    hint('Der Bildschirm bleibt nicht von selbst an (Energiesparmodus?) – sonst stoppt die Navigation.');
  }
}
// Der Browser gibt die Sperre frei, sobald die Seite unsichtbar wird – beim Zurückkommen neu anfordern
document.addEventListener('visibilitychange', () => {
  if (session && !session.done && document.visibilityState === 'visible') keepAwake();
});

// ---------- Ansagen ----------

/** Eine deutsche Stimme, die auf dem Gerät läuft – oder null */
function localVoice() {
  if (typeof speechSynthesis === 'undefined') return null;
  return speechSynthesis.getVoices().find(v => v.localService && /^de\b/i.test(v.lang)) ?? null;
}
const speechOn = () => storage.get('rideSpeech', true) && !!localVoice();

function say(text, { urgent = false } = {}) {
  const voice = speechOn() ? localVoice() : null;
  if (!voice) { announce(text, { urgent }); return; }
  speechSynthesis.cancel(); // eine neue Ansage ersetzt die alte, sonst stauen sie sich
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  speechSynthesis.speak(u);
}

function syncSpeechButton() {
  const b = $('#ride-speech');
  const voice = localVoice();
  b.disabled = !voice;
  b.setAttribute('aria-pressed', String(!!voice && storage.get('rideSpeech', true)));
  b.textContent = voice ? 'Ansagen' : 'Keine Sprachausgabe';
  b.title = voice ? 'Ansagen ein- oder ausschalten' : 'Dieses Gerät hat keine deutsche Stimme, die ohne Internet spricht – Ansagen gehen an den Screenreader';
}
$('#ride-speech').addEventListener('click', () => {
  storage.set('rideSpeech', !storage.get('rideSpeech', true));
  if (!speechOn() && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  syncSpeechButton();
});
// Stimmen kommen in Chrome erst nach und nach
if (typeof speechSynthesis !== 'undefined') speechSynthesis.addEventListener?.('voiceschanged', () => { if (session) syncSpeechButton(); });

// ---------- Anzeige ----------

/** Symbol je Hinweis (navigation.js turnText → sign): ein Pfeil, gedreht; Kreisverkehr, Wenden und Ziel eigene */
const ROTATE = { left: -90, 'slight-left': -45, 'sharp-left': -135, right: 90, 'slight-right': 45, 'sharp-right': 135, 'keep-left': -25, 'keep-right': 25 };
const ARROW = '<path d="M24 42V12M12 24l12-12 12 12"/>';
const SIGNS = {
  roundabout: '<circle cx="24" cy="20" r="8"/><path d="M24 44V28M32 12l6-6M30 6h8v8"/>',
  uturn: '<path d="M30 42V18a8 8 0 0 0-16 0v4M8 18l6 6 6-6"/>',
  finish: '<path d="M12 44V6M12 8h24l-6 8 6 8H12"/>',
  off: '<circle cx="24" cy="24" r="16"/><path d="M24 14v12M24 32v1"/>',
};

function drawSign(sign) {
  const svg = $('#ride-sign');
  svg.innerHTML = SIGNS[sign] ?? `<g transform="rotate(${ROTATE[sign] ?? 0} 24 24)">${ARROW}</g>`;
}

function showStatus(text, warn = false) {
  const p = $('#ride-status');
  p.hidden = !text;
  p.textContent = text || '';
  p.classList.toggle('warn', warn);
}
function hint(text) {
  const p = $('#ride-hint');
  p.hidden = !text;
  p.textContent = text || '';
}

/** Tafel füllen; `s` = NavState aus navigation.js oder null (noch keine Position) */
function render(s) {
  const distance = $('#ride-distance'), instruction = $('#ride-instruction'), then = $('#ride-then');
  then.hidden = true;
  $('#ride-stats').hidden = !s || s.along == null || s.status === 'finished';
  if (!s) {
    drawSign('off');
    distance.textContent = '';
    instruction.textContent = 'Warte auf die Position …';
    showStatus(null);
    return;
  }
  if (s.status === 'finished') {
    drawSign('finish');
    distance.textContent = '';
    instruction.textContent = 'Ziel erreicht';
    showStatus(null);
    return;
  }
  if (s.status === 'start') {
    drawSign('off');
    distance.textContent = s.rejoin ? distanceText(s.rejoin.distance) : '';
    instruction.textContent = 'zur Route';
    showStatus('Noch nicht auf der Route – die gestrichelte Linie zeigt, wohin.');
    return;
  }
  if (s.next) {
    drawSign(s.next.sign);
    distance.textContent = s.next.distanceText;
    instruction.textContent = s.next.street ? `${s.next.text} auf ${s.next.street}` : s.next.text;
    if (s.next.then) { then.hidden = false; then.textContent = `dann ${s.next.then.toLowerCase()}`; }
  } else {
    drawSign('finish');
    distance.textContent = distanceText(s.remaining);
    instruction.textContent = 'bis zum Ziel';
  }
  if (s.status === 'offRoute') {
    drawSign('off');
    showStatus(`Route verlassen – zurück zur Route: ${s.rejoin ? distanceText(s.rejoin.distance) : '?'}`, true);
  } else if (s.wrongWay) showStatus('Falsche Richtung – bitte wenden', true);
  else if (s.weak) showStatus('GPS ungenau – Anzeige von eben');
  else showStatus(null);

  $('#ride-remaining').textContent = formatKm(s.remaining);
  $('#ride-eta').textContent = s.eta ? formatClock(new Date(s.eta)) : '–';
  $('#ride-point-row').hidden = !s.point;
  if (s.point) $('#ride-point').textContent = `${s.point.name}, ${distanceText(s.point.distance)}`;
}
