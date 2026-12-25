/**
 * Geometrie auf einer berechneten Route: Wo liegt ein Punkt entlang der Route, wie weit ist er entfernt,
 * und wie fügt man zusätzliche Wegpunkte (Verpflegungsstopps, Unterkünfte) an der richtigen Stelle ein?
 *
 * Positionen entlang der Route heißen überall `along` (Meter ab Start, vgl. `route.cum`).
 */
import { approxDist, haversine, sampleRoute, indexAtDistance } from './utils.js';

/**
 * Position (m) des nächsten Routenpunkts. Bewusst über die ganze Route statt locateOnRoute: Das nimmt den ersten
 * Durchgang, bei Hin-und-zurück-Strecken also oft die falsche Richtung.
 * @param {{coords: Coord[], cum: number[]}} r
 * @param {{lat: number, lon: number}} p
 */
export function nearestAlong(r, p) {
  let best = Infinity, idx = 0;
  for (let j = 0; j < r.coords.length; j++) {
    const d = approxDist(p.lat, p.lon, r.coords[j][0], r.coords[j][1]);
    if (d < best) { best = d; idx = j; }
  }
  return r.cum[idx];
}

/**
 * Teilstück der Route an einer Stelle (z. B. wo die Linie mit der Maus gepackt wurde): Index k des Wegpunkts davor,
 * die Stelle liegt also zwischen `waypoints[k]` und `waypoints[k + 1]`. Die Stelle ist der nächste Routenpunkt
 * über die ganze Route – nicht locateOnRoute, das nur den ersten Durchgang fände. Wegpunkte eines importierten
 * Tracks mit `trackAt` auf genau dieser Linie nehmen ihren Index (bei Rundkursen fände die Suche das Ende am Start).
 * @param {Route} r
 * @param {{lat: number, lon: number}} p
 */
export function legAt(r, p) {
  const along = nearestAlong(r, p);
  const located = locateOnRoute(r, r.waypoints);
  let k = 0;
  for (let i = 1; i < r.waypoints.length - 1; i++) {
    const at = r.waypoints[i].trackAt;
    if ((at?.coords === r.coords ? r.cum[at.i] : located[i]) <= along) k = i;
  }
  return k;
}

/**
 * Position (m ab Start) jedes Punkts auf der Route, in Reihenfolge der Punkte.
 * Gesucht wird vorwärts ab dem vorherigen Treffer; sobald der Punkt nah war und die Route sich
 * wieder entfernt, gilt er als passiert. Das ist wichtig bei Rundkursen und Hin-und-zurück-Strecken,
 * bei denen ein Ort mehrfach an der Route liegt.
 * @param {Route} r
 * @param {{lat: number, lon: number}[]} points
 * @returns {number[]}
 */
export function locateOnRoute(r, points) {
  let from = 0;
  return points.map(p => {
    let best = Infinity, bestIdx = from;
    for (let j = from; j < r.coords.length; j++) {
      const d = approxDist(p.lat, p.lon, r.coords[j][0], r.coords[j][1]);
      if (d < best) { best = d; bestIdx = j; }
      else if (best < 300 && d > best + 1000) break;
    }
    from = bestIdx;
    return r.cum[bestIdx];
  });
}

/**
 * Positionen (m, aufsteigend) einer Route auf eine andere übertragen: über den Ort, wenn die neue Route
 * dort vorbeikommt (≤ maxOffset); nimmt sie dort einen anderen Weg (z. B. zu einer Unterkunft), anteilig
 * nach der Länge. Ergebnis aufsteigend sortiert.
 */
export function transferPositions(from, to, positions, maxOffset = 500) {
  let start = 0;
  return positions.map(s => {
    const [lat, lon] = from.coords[indexAtDistance(from, s)];
    let best = Infinity, idx = start;
    for (let j = start; j < to.coords.length; j++) {
      const d = approxDist(lat, lon, to.coords[j][0], to.coords[j][1]);
      if (d < best) { best = d; idx = j; } else if (best < 300 && d > best + 1000) break;
    }
    if (best > maxOffset) return Math.min(to.distance, s * to.distance / from.distance);
    start = idx; // nur ein Treffer schiebt die Suche weiter (wichtig bei Rundkursen)
    return to.cum[idx];
  }).sort((x, y) => x - y);
}

/**
 * Nächster Punkt aus `samples` (siehe sampleRoute) zu einem Ort → {along, offset (m)}.
 * Der Breitengrad-Vorfilter spart bei vielen Orten die meisten Entfernungsberechnungen.
 */
export function nearestSample(samples, lat, lon, maxLatDiff = 0.05) {
  let offset = Infinity, along = 0;
  for (const s of samples) {
    if (Math.abs(s.lat - lat) > maxLatDiff) continue;
    const d = approxDist(s.lat, s.lon, lat, lon);
    if (d < offset) { offset = d; along = s.along; }
  }
  return { along, offset };
}

/**
 * Orte, die höchstens `maxOffset(poi)` m neben der Route liegen → [{poi, along, offset}].
 * Jede Passage zählt einzeln: Ein Ort am Hin- und am Rückweg wird zweimal Kandidat.
 * @param {Route} r
 * @param {any[]} pois
 * @param {(poi: any) => number} maxOffset
 * @param {number} [step]
 */
export function locateNearRoute(r, pois, maxOffset, step = 100) {
  const samples = sampleRoute(r, step);
  const out = [];
  for (const poi of pois) {
    const max = maxOffset(poi);
    const latTol = max / 110000;
    let pass = null;
    for (const s of samples) {
      const d = Math.abs(s.lat - poi.lat) > latTol ? Infinity : approxDist(s.lat, s.lon, poi.lat, poi.lon);
      if (d <= max) {
        if (!pass || d < pass.offset) pass = { poi, along: s.along, offset: d };
      } else if (pass) {
        out.push(pass);
        pass = null;
      }
    }
    if (pass) out.push(pass);
  }
  return out;
}

/**
 * Wegpunkte, die die Form einer Route festhalten. Normalerweise die Wegpunkte der Route selbst; ein
 * ORS-Rundkurs hat aber nur den Startpunkt – dann Stützpunkte bei 25/50/75 % der Strecke.
 */
function shapeAnchors(r) {
  if (r.track) return trackAnchors(r);
  if (r.waypoints.length >= 2) return r.waypoints;
  const start = r.waypoints[0];
  const at = f => { const c = r.coords[indexAtDistance(r, r.distance * f)]; return { lat: c[0], lon: c[1] }; };
  return [start, at(0.25), at(0.5), at(0.75), start]; // gleiches Objekt am Anfang und Ende: bleibt ein Rundkurs
}

/** Größter Abstand (m) zweier Punkte auf einem festen Weg, siehe fillGaps() */
const TRACK_GAP = 250;

/**
 * Lücken eines festen Wegs mit Punkten auf derselben Linie füllen. Von Hand geplante GPX-Dateien haben oft nur an den
 * Abbiegungen Punkte – dort setzt trackAnchors keine Stützpunkte, und ein Stopp ließe den ganzen Weg neu berechnen.
 * Indizes von Segmenten und Abbiegehinweisen wandern mit; ohne Lücken bleibt alles, wie es ist.
 * @param {Coord[]} coords
 * @param {Segment[]} segments
 * @param {Turn[]} turns
 */
export function fillGaps(coords, segments, turns) {
  /** @type {Coord[]} */
  const out = [coords[0]];
  const index = [0]; // alter → neuer Index
  for (let i = 1; i < coords.length; i++) {
    const [a, b] = [coords[i - 1], coords[i]];
    const n = Math.ceil(haversine({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] }) / TRACK_GAP);
    const between = (k, t) => a[k] + (b[k] - a[k]) * t;
    for (let k = 1; k < n; k++) {
      out.push([between(0, k / n), between(1, k / n), a[2] == null || b[2] == null ? null : between(2, k / n)]);
    }
    out.push(b);
    index.push(out.length - 1);
  }
  if (out.length === coords.length) return { coords, segments, turns };
  return {
    coords: out,
    segments: segments.map(s => ({ ...s, from: index[s.from], to: index[s.to] })),
    turns: turns.map(t => ({ ...t, i: index[t.i] })),
  };
}

/** Abstand der Stützpunkte auf einem importierten Weg (m): So weit reicht höchstens der Abstecher zu einem Stopp. */
const TRACK_ANCHOR_STEP = 1000;

/**
 * Importierter Weg (`trackRoute` in routing/index.js): seine Wegpunkte, dazwischen etwa jeden Kilometer ein
 * Stützpunkt mit `trackAt` – zwischen zwei Stützpunkten bleibt der Weg, wie er ist. Stützpunkte (`anchor`)
 * bekommen keinen Marker und werden nicht gespeichert.
 */
function trackAnchors(r) {
  const located = locateOnRoute(r, r.waypoints);
  // Start und Ziel kennen ihre Stelle – bei einer Runde fände die Suche das Ziel sonst am Start
  const index = r.waypoints.map((p, k) => (p.trackAt?.coords === r.coords ? p.trackAt.i : indexAtDistance(r, located[k])));
  // Kein Stützpunkt genau auf einer Abbiegung: trackLeg nimmt nur die Hinweise zwischen den Schnittstellen mit
  const corners = new Set((r.turns ?? []).map(t => t.i));
  const out = [];
  r.waypoints.forEach((p, k) => {
    out.push(p);
    if (k === r.waypoints.length - 1) return;
    let last = index[k];
    for (let a = (Math.floor(r.cum[index[k]] / TRACK_ANCHOR_STEP) + 1) * TRACK_ANCHOR_STEP; a < r.cum[index[k + 1]]; a += TRACK_ANCHOR_STEP) {
      let i = indexAtDistance(r, a);
      while (corners.has(i)) i++;
      if (i <= last || i >= index[k + 1]) continue;
      last = i;
      out.push({ lat: r.coords[i][0], lon: r.coords[i][1], anchor: true, trackAt: { coords: r.coords, segments: r.segments, i } });
    }
  });
  return out;
}

/**
 * Zusätzliche Wegpunkte an ihrer Position (`along`, m auf `base`) zwischen die vorhandenen Wegpunkte
 * einsortieren → neue Wegpunktliste für die Neuberechnung. items: [{along, point}]
 * @param {Route} base
 * @param {{along: number, point: Waypoint}[]} items
 * @returns {Waypoint[]}
 */
export function insertWaypoints(base, items) {
  const anchors = shapeAnchors(base);
  const located = locateOnRoute(base, anchors);
  const anchorAlong = anchors.map((p, k) => (p.trackAt?.coords === base.coords ? base.cum[p.trackAt.i] : located[k]));
  const wps = [];
  anchors.forEach((a, k) => {
    wps.push(a);
    if (k === anchors.length - 1) return;
    items.filter(it => it.along >= anchorAlong[k] && it.along < anchorAlong[k + 1])
      .sort((x, y) => x.along - y.along)
      .forEach(it => wps.push(it.point));
  });
  return wps;
}

/**
 * Anteil (0 … 1) der Strecke `a`, der woanders verläuft als `b` (weiter als `tolerance` m weg) – für „andere
 * Strecken“: Wie verschieden sind zwei Routen zum selben Ziel? Gemessen an höchstens 300 Stellen.
 * @param {{coords: Coord[], cum: number[], distance: number}} a
 * @param {{coords: Coord[]}} b
 */
export function differingShare(a, b, tolerance = 60) {
  const n = Math.min(300, Math.max(10, Math.round(a.distance / 100)));
  let off = 0;
  for (let k = 0; k <= n; k++) {
    const [lat, lon] = a.coords[indexAtDistance(a, a.distance * k / n)];
    if (!near(b.coords, lat, lon, tolerance)) off++;
  }
  return off / (n + 1);
}

/** Kommt die Linie dem Ort auf `limit` m nahe? Abstand zu den Strecken zwischen den Punkten, eben gerechnet. */
export function near(coords, lat, lon, limit) {
  const my = 111320, mx = my * Math.cos(lat * Math.PI / 180);
  let ax = (coords[0][1] - lon) * mx, ay = (coords[0][0] - lat) * my;
  for (let i = 1; i < coords.length; i++) {
    const bx = (coords[i][1] - lon) * mx, by = (coords[i][0] - lat) * my;
    const dx = bx - ax, dy = by - ay;
    const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(ax + t * dx, ay + t * dy) <= limit) return true;
    ax = bx; ay = by;
  }
  return false;
}

// ---------- Abbiegehinweise aus der Form ----------

/** Fenster (m) vor und nach einer Ecke, über das die Richtung gemessen wird – kürzer zählt GPS-Zacken mit */
const CORNER_SPAN = 15;
/** Ab dieser Richtungsänderung (Grad) wird aus der Form ein Hinweis; flachere Kurven folgen der Straße */
const CORNER_MIN = 55;

/** Richtung von a nach b ([lat, lon], Grad ab Nord) */
export const bearing = (a, b) => {
  const dy = b[0] - a[0], dx = (b[1] - a[1]) * Math.cos((a[0] + b[0]) * Math.PI / 360);
  return Math.atan2(dx, dy) * 180 / Math.PI;
};
/** Winkel auf −180 … 180 */
export const normAngle = d => ((d + 540) % 360) - 180;

/**
 * Abbiegehinweise aus der Form der Route, für Wege ohne eigene (importiertes GPX) → [{i, cmd, exit, angle,
 * derived: true}] wie parseTurns (routing/brouter.js); `route` braucht nur coords, cum und distance. An jeder Ecke
 * wird die Richtung 15 m davor mit der 15 m danach verglichen; von mehreren Punkten einer Ecke zählt der mit dem
 * größten Winkel. Ein Versatz (links und wenige Meter später rechts) hebt sich dabei auf. Grob, aber besser als nichts:
 * Eine enge Kurve ohne Abzweig kann einen Hinweis bekommen, eine Abzweigung im spitzen Winkel keinen.
 * @param {{coords: Coord[], cum: number[], distance: number}} route
 * @returns {Turn[]}
 */
export function deriveTurns(route) {
  const { coords, cum } = route;
  // Punkt genau `d` m ab Start auf der Linie – ein Routenpunkt wäre bei langen geraden Stücken die Ecke selbst
  const at = d => {
    const j = Math.min(coords.length - 1, Math.max(1, indexAtDistance(route, d)));
    const t = Math.min(1, Math.max(0, (d - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1)));
    return [coords[j - 1][0] + (coords[j][0] - coords[j - 1][0]) * t, coords[j - 1][1] + (coords[j][1] - coords[j - 1][1]) * t];
  };
  const found = [];
  for (let i = 1; i < coords.length - 1; i++) {
    if (cum[i] < CORNER_SPAN || cum[i] > route.distance - CORNER_SPAN) continue;
    const angle = normAngle(bearing(coords[i], at(cum[i] + CORNER_SPAN)) - bearing(at(cum[i] - CORNER_SPAN), coords[i]));
    if (Math.abs(angle) < CORNER_MIN) continue;
    const last = found[found.length - 1];
    if (last && cum[i] - cum[last.i] < 2 * CORNER_SPAN) {
      if (Math.abs(angle) > Math.abs(last.angle)) Object.assign(last, { i, angle });
      continue;
    }
    found.push({ i, angle });
  }
  return found.map(({ i, angle }) => {
    const a = Math.abs(angle), left = angle < 0;
    const cmd = a < 75 ? (left ? 3 : 6) : a < 140 ? (left ? 2 : 5) : (left ? 4 : 7);
    return { i, cmd, exit: 0, angle: Math.round(angle), derived: true };
  });
}
