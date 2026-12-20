/**
 * Navigation entlang einer fertigen Route: Aus GPS-Positionen wird, wo man auf der Route ist, ob man sie verlassen
 * hat, was als Nächstes kommt (Abbiegen, Stopp, Wasser) und wann man ankommt – samt deutschen Ansagen.
 *
 * Rein und ohne Browser-Schnittstellen (wie poiSource.js): Die Web-App kann es mit `watchPosition` füttern, eine
 * spätere App für iOS/Android (React Native, Capacitor) mit ihrem Hintergrund-GPS – dieselbe Logik, dieselben
 * Tests (tests/unit/navigation.test.mjs spielen simulierte Fahrten auf echten BRouter-Routen ab;
 * `npm run nav:replay` eine eigene aufgezeichnete Fahrt).
 *
 * Positionen entlang der Route heißen wie überall `along` (m ab Start, vgl. route.cum).
 */
import { approxDist, computeStats, cumulativeAscent, estimateTime, formatNumber, indexAtDistance } from './utils.js';
import { deriveTurns } from './routeGeometry.js';

// ---------- Abbiegehinweise ----------

/**
 * BRouter-Befehle (parseTurns in routing/brouter.js; deriveTurns erzeugt dieselben) → Anzeige und Ansage.
 * `sign` ist ein neutraler Name für ein Symbol. Geradeaus (1) fehlt wie im FIT-Kurs: Es wäre an jeder Gabelung
 * eine Ansage, die nichts ändert.
 */
const TURNS = {
  2: ['left', 'Links abbiegen'], 3: ['slight-left', 'Leicht links abbiegen'], 4: ['sharp-left', 'Scharf links abbiegen'],
  5: ['right', 'Rechts abbiegen'], 6: ['slight-right', 'Leicht rechts abbiegen'], 7: ['sharp-right', 'Scharf rechts abbiegen'],
  8: ['keep-left', 'Links halten'], 9: ['keep-right', 'Rechts halten'],
  10: ['uturn', 'Wenden'], 11: ['uturn', 'Wenden'], 12: ['uturn', 'Wenden'],
  17: ['keep-left', 'Links abfahren'], 18: ['keep-right', 'Rechts abfahren'],
};

/** Text und Symbol eines Hinweises {cmd, exit} → {sign, text} oder null (kein Hinweis, z. B. geradeaus) */
export function turnText(t) {
  if (t.cmd === 14 || t.cmd === 15) {
    return { sign: 'roundabout', text: t.exit ? `Im Kreisverkehr die ${t.exit}. Ausfahrt nehmen` : 'Durch den Kreisverkehr' };
  }
  const entry = TURNS[t.cmd];
  return entry ? { sign: entry[0], text: entry[1] } : null;
}

/** Richtung von a nach b ([lat, lon], Grad ab Nord) und Winkel auf −180 … 180 */
const bearing = (a, b) => {
  const dy = b[0] - a[0], dx = (b[1] - a[1]) * Math.cos((a[0] + b[0]) * Math.PI / 360);
  return Math.atan2(dx, dy) * 180 / Math.PI;
};
const norm = d => ((d + 540) % 360) - 180;

// ---------- Entfernungen als Text ----------

/** Für die Anzeige: „80 m“, „450 m“, „1,2 km“ */
export function distanceText(m) {
  if (m < 1000) return `${roundDistance(m)} m`;
  return `${formatNumber(m / 1000, { maximumFractionDigits: m < 10000 ? 1 : 0 })} km`;
}
/** Für die Ansage: „In 200 Metern“, „In einem Kilometer“, „In 1,5 Kilometern“ */
export function distanceSpeech(m) {
  if (m < 1000) return `In ${roundDistance(m)} Metern`;
  const km = Math.round(m / 100) / 10;
  if (km === 1) return 'In einem Kilometer';
  return `In ${formatNumber(km, { maximumFractionDigits: km < 10 ? 1 : 0 })} Kilometern`;
}
/** Auf 10 m unter 200 m, darüber auf 50 m – genauer weiß GPS es ohnehin nicht */
const roundDistance = m => (m < 200 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50);
const lowerFirst = s => s[0].toLowerCase() + s.slice(1);
/** „Links abbiegen auf Hauptstraße“ – mit Straße, wenn der Dienst sie nennt */
const withStreet = next => (next.street ? `${next.text} auf ${next.street}` : next.text);

// ---------- Position auf der Route ----------

/** Erster Index mit cum[i] >= d (binäre Suche) */
function indexAt(cum, d) {
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < d) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Lot vom Ort auf den Abschnitt i → i+1: {along, offset (m), i} */
function project(route, i, lat, lon) {
  const [la1, lo1] = route.coords[i], [la2, lo2] = route.coords[i + 1];
  const kx = 111320 * Math.cos(la1 * Math.PI / 180), ky = 110540;
  const bx = (lo2 - lo1) * kx, by = (la2 - la1) * ky;
  const px = (lon - lo1) * kx, py = (lat - la1) * ky;
  const len2 = bx * bx + by * by;
  const t = len2 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
  return { along: route.cum[i] + t * (route.cum[i + 1] - route.cum[i]), offset: Math.hypot(px - t * bx, py - t * by), i };
}

/**
 * Die Stelle zwischen from und to (m) mit dem kleinsten `score(lot)`. Lote außerhalb des Fensters zählen nicht:
 * Ein langes gerades Stück, das ins Fenster ragt, führt bei hin und zurück sonst auf die Gegenrichtung.
 */
function bestIn(route, lat, lon, from, to, score = p => p.offset) {
  let best = null, bestScore = Infinity;
  const last = route.coords.length - 2;
  for (let i = Math.max(0, indexAt(route.cum, from) - 1); i <= last && route.cum[i] <= to; i++) {
    const p = project(route, i, lat, lon);
    if (p.along < from || p.along > to) continue;
    const s = score(p);
    if (s < bestScore) { best = p; bestScore = s; }
  }
  return best;
}

/**
 * Stellen, an denen die Route höchstens `limit` m am Ort vorbeiführt → je Vorbeifahrt die nächste Stelle.
 * Bei einem Rundkurs oder einer Strecke hin und zurück liegt ein Ort mehrfach an der Route.
 */
function passes(route, lat, lon, limit) {
  const out = [];
  const tol = (limit + 50) / 110540;
  let pass = null;
  for (let i = 0; i < route.coords.length - 1; i++) {
    const near = Math.abs(route.coords[i][0] - lat) <= tol || Math.abs(route.coords[i + 1][0] - lat) <= tol;
    const p = near ? project(route, i, lat, lon) : null;
    if (p && p.offset <= limit) {
      if (!pass || p.offset < pass.offset) pass = p;
    } else if (pass) {
      out.push(pass);
      pass = null;
    }
  }
  if (pass) out.push(pass);
  return out;
}

// ---------- Navigator ----------

/** Ab dieser Abweichung (m) gilt man als neben der Route – mehr bei ungenauem GPS, aber höchstens 100 m */
const offLimit = accuracy => Math.max(40, Math.min(100, (accuracy ?? 15) * 2));
/** So viele Positionen hintereinander und so lange (ms) neben der Route, bevor es „Route verlassen“ heißt */
const OFF_FIXES = 3, OFF_MS = 4000;
/** Positionen ungenauer als das (m) entscheiden nichts – im Tunnel oder Häuserschlucht springt GPS */
const WEAK = 100;
/** Ziel erreicht: so nah (m) am Ende der Route */
const ARRIVED = 30;
/** Ein Hinweis gilt als passiert, wenn man so weit (m) dahinter ist */
const PASSED = 12;
/**
 * Fahrtrichtung: aus der jüngsten Position, die mindestens HEADING_M zurückliegt (höchstens HEADING_MS alt) – über
 * kürzere Wege bestimmt das GPS-Rauschen die Richtung. Ein Abschnitt, der mehr als OPPOSITE Grad dagegen läuft,
 * kostet AGAINST m Zuschlag.
 */
const HEADING_M = 20, HEADING_MS = 20000, OPPOSITE = 110, AGAINST = 30;
/** Zuschlag je m, den eine Stelle weiter als 25 m von der erwarteten entfernt liegt: Wo Abschnitte dicht beieinander
 * liegen (Kreisverkehr, Kreuzung mit Versatz), springt die Zuordnung sonst mit dem GPS-Rauschen hin und her */
const JUMP = 0.3;
/**
 * Falsche Richtung: gegen die Route gefahren, mindestens WRONG_FIXES Positionen und WRONG_M zurück (in WRONG_MS),
 * und das seit WRONG_HOLD ms – ein GPS-Sprung entlang der Straße sieht sonst kurz wie Umkehren aus
 */
const WRONG_FIXES = 3, WRONG_M = 20, WRONG_MS = 15000, WRONG_HOLD = 4000;

/**
 * @typedef {object} Fix GPS-Position
 * @property {number} lat
 * @property {number} lon
 * @property {number} [accuracy] m
 * @property {number} [speed] m/s
 * @property {number} [time] ms (Date.now()); fehlt sie, gilt die aktuelle Zeit
 *
 * @typedef {object} NextTurn
 * @property {string} sign Symbolname (left, slight-right, roundabout …)
 * @property {string} text „Links abbiegen“
 * @property {number} along
 * @property {number} distance m bis dorthin
 * @property {string} distanceText
 * @property {string | null} street Straße, auf die man abbiegt (nur Valhalla und ORS; BRouter kennt keine Namen)
 * @property {string | null} then Text des folgenden Hinweises, wenn er gleich danach kommt (≤ 60 m)
 *
 * @typedef {object} NavState
 * @property {'start' | 'onRoute' | 'offRoute' | 'finished'} status `start`: noch nicht auf der Route
 * @property {number | null} along m ab Start (null, solange die Route nicht erreicht ist)
 * @property {number} offset Abstand zur Route (m)
 * @property {number | null} remaining m bis zum Ziel
 * @property {number | null} remainingTime reine Fahrzeit bis zum Ziel (s), angepasst an das bisherige Tempo
 * @property {number | null} eta Ankunft (ms) ohne Pausen
 * @property {boolean} wrongWay fährt rückwärts auf der Route
 * @property {boolean} weak Position zu ungenau, Zustand von vorher übernommen
 * @property {NextTurn | null} next
 * @property {{kind: string, name: string, along: number, distance: number} | null} point nächster Stopp, Wasser, Unterkunft …
 * @property {{lat: number, lon: number, along: number, distance: number} | null} rejoin wohin zurück (neben der Route und vor dem Start)
 * @property {string | null} announce was jetzt angesagt werden soll (höchstens eine Ansage je Position)
 */

/**
 * Navigator für eine Route. `update(fix)` nach jeder GPS-Position → NavState.
 * `points`: Hinweise entlang der Route [{along, kind, name}], z. B. routeWaypoints(route) aus gpx.js.
 * @param {Route} route
 * @param {{bike?: string, points?: {along: number, kind: string, name: string}[]}} [options]
 */
export function createNavigator(route, { bike = 'trekking', points = [] } = {}) {
  const turns = (route.turns?.length ? route.turns : deriveTurns(route))
    .map(t => ({ ...t, along: route.cum[t.i], ...turnText(t) }))
    .filter(t => t.text)
    .sort((a, b) => a.along - b.along);
  const stops = [...points].sort((a, b) => a.along - b.along);
  const ascent = cumulativeAscent(route.coords);
  const ascentAt = along => ascent[Math.min(ascent.length - 1, indexAt(route.cum, along))];
  const end = route.coords[route.coords.length - 1];

  let status = /** @type {NavState['status']} */ ('start');
  let along = null, offset = Infinity;
  let last = null; // letzte Position {lat, lon, time}
  let speed = null; // geglättet, m/s
  let offSince = null, offCount = 0;
  const recent = []; // {along, time} der letzten 15 s (für „falsche Richtung“)
  const trail = []; // Positionen der letzten 20 s (für die Fahrtrichtung)
  let wrongWay = false, againstCount = 0, wrongSince = null;
  const segBearing = [];
  /** Richtung des Abschnitts i → i+1 (Grad), null bei Länge 0 */
  const directionOf = i => {
    if (segBearing[i] === undefined) {
      const a = route.coords[i], b = route.coords[i + 1];
      segBearing[i] = a[0] === b[0] && a[1] === b[1] ? null : bearing(a, b);
    }
    return segBearing[i];
  };
  /** Läuft Abschnitt i gegen die Fahrtrichtung? */
  const against = (i, heading) => heading != null && directionOf(i) != null && Math.abs(norm(directionOf(i) - heading)) > OPPOSITE;
  let moving = 0, planned = 0; // bisher gefahrene Zeit und dafür geschätzte Zeit (s): Tempo-Faktor für die Ankunft
  let pace = null; // {along, time}: Beginn des laufenden Messabschnitts für den Tempo-Faktor
  const announced = new Set();
  /** @type {NavState} */
  let state = null;

  /** Erste Stelle auf der Route bzw. Wiedereinstieg: vor allem vorwärts, sonst die nächste */
  function locate(fix, limit, after) {
    const found = passes(route, fix.lat, fix.lon, limit);
    if (!found.length) return null;
    return found.find(p => p.along >= after) ?? found.reduce((a, b) => (b.offset < a.offset ? b : a));
  }

  /** Wohin zurück zur Route: die nächste Stelle in den nächsten 3 km (bzw. auf der ganzen Route vor dem Start) */
  function rejoinFrom(fix) {
    const p = along == null ? bestIn(route, fix.lat, fix.lon, 0, Infinity) : bestIn(route, fix.lat, fix.lon, along, along + 3000);
    if (!p) return null;
    const i = Math.min(p.i + 1, route.coords.length - 1);
    const at = route.cum[i] - p.along < p.along - route.cum[p.i] ? i : p.i;
    return { lat: route.coords[at][0], lon: route.coords[at][1], along: p.along, distance: Math.round(p.offset) };
  }

  /** @param {Fix} fix @returns {NavState} */
  function update(fix) {
    const time = fix.time ?? Date.now();
    // Ungenaue Position: nichts entscheiden und auch das Tempo nicht verfälschen
    if ((fix.accuracy ?? 0) > WEAK && state) return (state = { ...state, weak: true, announce: null });
    const dt = last ? Math.max(0, (time - last.time) / 1000) : 0;
    if (last && dt > 0) {
      const v = Number.isFinite(fix.speed) && fix.speed >= 0 ? fix.speed : approxDist(last.lat, last.lon, fix.lat, fix.lon) / dt;
      speed = speed == null ? v : speed * 0.7 + v * 0.3;
    }
    last = { lat: fix.lat, lon: fix.lon, time };
    trail.push(last);
    while (time - trail[0].time > HEADING_MS) trail.shift();
    let heading = null;
    for (let k = trail.length - 2; k >= 0; k--) {
      if (approxDist(trail[k].lat, trail[k].lon, fix.lat, fix.lon) >= HEADING_M) {
        heading = bearing([trail[k].lat, trail[k].lon], [fix.lat, fix.lon]);
        break;
      }
    }

    const limit = offLimit(fix.accuracy);
    const before = status;
    let announce = null;
    let matched = null; // Lot auf der Route aus der Suche um die letzte Stelle

    if (status === 'finished') {
      // bleibt beendet
    } else if (along == null) {
      // Noch nicht auf der Route: bei einem Rundkurs liegt der Start auch am Ende – die früheste Stelle zählt
      const p = locate(fix, limit, 0);
      if (p) { along = p.along; offset = p.offset; status = 'onRoute'; }
      else offset = bestIn(route, fix.lat, fix.lon, 0, Infinity)?.offset ?? Infinity;
    } else {
      // Auf der Route weiter: nur in der Nähe der letzten Stelle suchen, sonst springt man bei einem Rundkurs ans
      // Ende oder bei hin und zurück auf die Gegenrichtung. Wer schneller fährt, kommt pro Position weiter.
      // Bei hin und zurück auf derselben Straße passt der Ort auf beide Richtungen – dann entscheidet die
      // Fahrtrichtung: Ein Abschnitt, der dagegen läuft, kostet einen Zuschlag.
      const expected = along + (speed ?? 5) * dt;
      const ahead = Math.max(300, (speed ?? 5) * Math.min(dt, 120) * 3 + 100);
      const p = bestIn(route, fix.lat, fix.lon, along - 100, along + ahead,
        q => q.offset + JUMP * Math.max(0, Math.abs(q.along - expected) - 25) + (against(q.i, heading) ? AGAINST : 0));
      matched = p;
      if (p && p.offset <= limit) {
        along = p.along; offset = p.offset;
        offCount = 0; offSince = null;
        if (status === 'offRoute' && p.offset <= Math.max(25, limit * 0.6)) status = 'onRoute';
      } else {
        offset = p?.offset ?? Infinity;
        // Neben der Route – oder abgekürzt und weiter vorn (bzw. zurück) wieder drauf?
        const back = status === 'offRoute' ? locate(fix, Math.max(25, limit * 0.6), along - 200) : null;
        if (back) {
          along = back.along; offset = back.offset; status = 'onRoute';
          offCount = 0; offSince = null;
        } else if (status === 'onRoute') {
          offCount++;
          offSince ??= time;
          // Ein einzelner GPS-Ausreißer ist noch kein Verlassen der Route
          if (offCount >= OFF_FIXES && time - offSince >= OFF_MS) status = 'offRoute';
          else if (offCount >= 2 && time - offSince >= 10000) status = 'offRoute'; // seltene Positionen
        }
      }
    }

    if (status === 'onRoute' && along >= route.distance - ARRIVED && approxDist(fix.lat, fix.lon, end[0], end[1]) <= limit) {
      status = 'finished';
    }

    // Falsche Richtung: mehrere Positionen gegen die Route gefahren und dabei wirklich zurückgekommen – an einer
    // Wendeschleife oder Kehre zeigt die Richtung kurz in jede Richtung, ohne dass man zurückfährt
    if (status === 'onRoute') {
      if (before !== 'onRoute') { recent.length = 0; againstCount = 0; } // (Wieder-)Einstieg: kein Vergleich mit vorher
      recent.push({ along, time });
      while (time - recent[0].time > WRONG_MS) recent.shift();
      againstCount = matched && against(matched.i, heading) ? againstCount + 1 : 0;
      const back = againstCount >= WRONG_FIXES && Math.max(...recent.map(r => r.along)) - along > WRONG_M;
      wrongSince = back ? wrongSince ?? time : null;
      wrongWay = back && time - wrongSince >= WRONG_HOLD;
    } else if (status !== 'offRoute') { wrongWay = false; wrongSince = null; }

    // Tempo-Faktor: tatsächliche Fahrzeit gegenüber der Schätzung, je mindestens 10 s flüssig vorwärts (einzelne
    // Positionen zittern zu sehr); Stillstand, Rückwärts und Sprünge zählen nicht
    if (status !== 'onRoute' || before !== 'onRoute') pace = null;
    else if (!pace) pace = { along, time };
    else if (time - pace.time >= 10000) {
      const s = (time - pace.time) / 1000, d = along - pace.along;
      if (s <= 60 && d / s >= 1 && d / s < 25) {
        moving += s;
        planned += estimateTime(d, Math.max(0, ascentAt(along) - ascentAt(pace.along)), bike);
      }
      pace = { along, time };
    }
    const factor = planned >= 300 ? Math.min(1.8, Math.max(0.6, moving / planned)) : 1;

    const remaining = along == null ? null : status === 'finished' ? 0 : Math.max(0, route.distance - along);
    const remainingTime = remaining == null ? null
      : estimateTime(remaining, Math.max(0, ascent[ascent.length - 1] - ascentAt(along)), bike) * factor;

    // Nächster Hinweis und was gleich danach kommt
    let next = null;
    if (along != null && status !== 'finished') {
      const k = turns.findIndex(t => t.along > along - PASSED);
      if (k >= 0) {
        const t = turns[k], following = turns[k + 1];
        const distance = Math.max(0, t.along - along);
        next = { sign: t.sign, text: t.text, street: t.name ?? null, along: t.along, distance, distanceText: distanceText(distance),
          then: following && following.along - t.along <= 60 ? following.text : null };
        if (status === 'onRoute' && !wrongWay) announce = turnSpeech(k, next);
      }
    }
    const pk = along == null ? -1 : stops.findIndex(p => p.along > along - 20);
    const point = pk < 0 || status === 'finished' ? null
      : { kind: stops[pk].kind, name: stops[pk].name, along: stops[pk].along, distance: Math.max(0, stops[pk].along - along) };
    if (!announce && point && status === 'onRoute' && !wrongWay && point.distance <= 300 && once(`p${pk}`)) {
      announce = `${point.name} ${lowerFirst(distanceSpeech(point.distance))}`;
    }

    // Zustandswechsel gehen jeder anderen Ansage vor
    if (status !== before) {
      if (status === 'offRoute') announce = 'Route verlassen';
      else if (status === 'finished') announce = 'Ziel erreicht';
      else if (before === 'offRoute') announce = 'Zurück auf der Route';
    }
    if (wrongWay && once(`w${Math.round(along / 500)}`)) announce = 'Falsche Richtung – bitte wenden';

    state = {
      status, along, offset: Math.round(offset), remaining, remainingTime,
      eta: remainingTime == null ? null : time + remainingTime * 1000,
      wrongWay, weak: false, next, point,
      rejoin: status === 'offRoute' || status === 'start' ? rejoinFrom(fix) : null,
      announce,
    };
    return state;
  }

  const once = key => (announced.has(key) ? false : (announced.add(key), true));

  /**
   * Ansage für Hinweis k: früh („In 200 Metern links abbiegen“, je nach Tempo 120–400 m vorher) und kurz davor
   * („Links abbiegen“, 20–60 m). Liegen beide fast zusammen, nur die zweite.
   */
  function turnSpeech(k, next) {
    const v = speed ?? 5;
    const now = Math.min(60, Math.max(20, v * 5));
    const early = Math.min(400, Math.max(120, v * 20));
    const then = next.then ? `, dann ${lowerFirst(next.then)}` : '';
    if (next.distance <= now) {
      if (!once(`t${k}n`)) return null;
      // Der angehängte Hinweis ist damit gesagt – nicht wenige Meter später noch einmal
      if (next.then) { once(`t${k + 1}n`); once(`t${k + 1}e`); }
      return withStreet(next) + then;
    }
    if (next.distance <= early && next.distance > now + 40 && once(`t${k}e`)) {
      return `${distanceSpeech(next.distance)} ${lowerFirst(withStreet(next))}${then}`;
    }
    return null;
  }

  return {
    update,
    /** Hinweise auf der Route (aus der Route oder aus ihrer Form), für eine Liste oder die Karte */
    turns,
    get state() { return state; },
  };
}

// ---------- Neu berechnen unterwegs ----------

/** So weit hinter der Stelle, an der man zurück auf die Route käme, setzt die Neuberechnung an (m) */
export const REJOIN_AHEAD = 250;

/**
 * Wohin eine Neuberechnung unterwegs führt: die Stelle `REJOIN_AHEAD` m hinter der, an der man zurück auf die Route
 * käme (`rejoin.along` aus NavState), höchstens das Ziel. Etwas weiter vorne, damit der neue Weg nicht zurück
 * zu einem Punkt führt, den man auf dem Umweg schon hinter sich gelassen hat.
 * @param {{coords: Coord[], cum: number[], distance: number}} route
 * @param {number} along
 * @returns {{lat: number, lon: number, along: number}}
 */
export function rejoinTarget(route, along) {
  const i = indexAtDistance(route, Math.min(route.distance, Math.max(0, along) + REJOIN_AHEAD));
  return { lat: route.coords[i][0], lon: route.coords[i][1], along: route.cum[i] };
}

/**
 * Route für die Navigation nach einer Neuberechnung unterwegs: der berechnete Weg vom Standort (`leg`) und dann
 * der Rest der Route ab `join` (m, `rejoinTarget(…).along`). Die geplante Route bleibt, wie sie ist – Stopps,
 * Unterkünfte und Tage hängen an ihr; das hier ist nur der Weg, den die Navigation jetzt führt.
 * Hinweise: die des Wegs und die des Rests (Indizes verschoben), an der Nahtstelle die Abbiegung aus der Form
 * (keiner der beiden Teile kennt sie). `points` (Stopps, Wasser …) werden auf die neue Strecke umgerechnet; die
 * vor `join` fallen weg.
 * @param {{coords: Coord[], cum: number[], distance: number, turns?: any[]}} route
 * @param {{coords: Coord[], turns?: any[]}} leg
 * @param {number} join
 * @param {{along: number, kind: string, name: string}[]} [points]
 * @returns {{route: any, points: {along: number, kind: string, name: string}[]}}
 */
export function rejoinRoute(route, leg, join, points = []) {
  const j = indexAtDistance(route, join);
  const n = leg.coords.length;
  const coords = [...leg.coords, ...route.coords.slice(j)];
  const stats = computeStats(coords);
  const shape = { coords, ...stats };
  const seam = stats.cum[n - 1];
  const own = (route.turns ?? []).filter(t => t.i >= j && !t.derived).map(t => ({ ...t, i: t.i - j + n }));
  const atSeam = deriveTurns(shape).filter(t => Math.abs(stats.cum[t.i] - seam) <= SEAM);
  // Ein Hinweis aus den Teilen an derselben Stelle gewinnt gegen den aus der Form
  const known = [...(leg.turns ?? []), ...own];
  const turns = [...known, ...atSeam.filter(t => !known.some(k => Math.abs(stats.cum[k.i] - stats.cum[t.i]) <= SEAM))]
    .sort((a, b) => a.i - b.i);
  const shift = seam - route.cum[j];
  return {
    route: { ...shape, turns, waypoints: [], segments: [], detour: seam },
    points: points.filter(p => p.along >= route.cum[j]).map(p => ({ ...p, along: p.along + shift })),
  };
}
/** Abbiegung an der Nahtstelle: so nah (m) */
const SEAM = 40;
