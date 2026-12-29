/**
 * Karte und Höhenprofil: Erzeugung, Routenlinie und die verschiebbaren Marker (Start, Ziel, Zwischenstopps).
 * Klicks und Marker-Verschiebungen gibt die Karte an Handler weiter, die waypoints.js über
 * setMapHandlers() einträgt – so braucht dieses Modul die Wegpunkt-Logik nicht zu kennen.
 */
import { createMap } from '../map.js';
import { createElevation } from '../elevation.js';
import { segmentsFor } from '../surfaces.js';
import { approxDist, indexAtDistance } from '../utils.js';
import { state, isLoop, activeVias, activeBreakdown, selectedStage } from './state.js';
import { $ } from './dom.js';
import { sheetCovered } from './sheetView.js';

const handlers = { onClick: null, onMarkerDrag: null, onRouteDragStart: null, onRouteDrag: null };

/** Reaktion auf Kartenklick, verschobene Marker und die gezogene Routenlinie eintragen. */
export function setMapHandlers(h) {
  Object.assign(handlers, h);
}

// Stelle auf der Routenlinie (Maus darüber oder angetippt) → im Höhenprofil zeigen, höchstens einmal pro Bild
let hovered, hoverFrame = 0;
function routeHover(point) {
  hovered = point;
  if (hoverFrame) return;
  hoverFrame = requestAnimationFrame(() => {
    hoverFrame = 0;
    const r = state.route;
    if (!hovered || !r) { elevation.clearAt(); return; }
    elevation.showAt(nearestAlong(r, hovered));
  });
}

/**
 * Position (m) des nächsten Routenpunkts. Bewusst über die ganze Route statt locateOnRoute: Das nimmt den ersten
 * Durchgang, bei Hin-und-zurück-Strecken also oft die falsche Richtung.
 */
function nearestAlong(r, p) {
  let best = Infinity, idx = 0;
  for (let j = 0; j < r.coords.length; j++) {
    const d = approxDist(p.lat, p.lon, r.coords[j][0], r.coords[j][1]);
    if (d < best) { best = d; idx = j; }
  }
  return r.cum[idx];
}

export const map = createMap($('#map'), {
  onClick: point => { routeHover(null); handlers.onClick?.(point); },
  onMarkerDrag: (index, point) => handlers.onMarkerDrag?.(index, point),
  onRouteHover: routeHover,
  onRouteDragStart: point => handlers.onRouteDragStart?.(point) ?? null,
  onRouteDrag: (grab, drop) => handlers.onRouteDrag?.(grab, drop),
  onFitRoute: () => {
    const coords = drawDayFocus() || state.route?.coords; // Tagesauswahl: nur dieser Tag
    if (coords?.length) map.fitRoute(coords, { bottom: sheetCovered() });
  },
});
// Die Kartenhöhe ändert sich auch ohne Fenster-Änderung (Handy: größer, sobald eine Route da ist; CSS) –
// Leaflet kennt sonst nur die alte Größe und lässt Kacheln grau
new ResizeObserver(() => map.invalidateSize()).observe($('#map'));

export const elevation = createElevation($('#elevation-chart'), { onHover: p => map.showHover(p) });

/** Karte nach Layout-Änderungen (z. B. Höhenprofil ein-/ausgeblendet) neu vermessen. */
export function relayout() {
  requestAnimationFrame(() => map.invalidateSize());
}

/** Routenlinie zeichnen – auf Wunsch nach Untergrund, Wegtyp bzw. Steigung eingefärbt. */
export function drawRouteLine() {
  const r = state.route;
  const kind = state.colorRoute && r ? activeBreakdown(r) : null;
  map.setRoute(r?.coords, kind && segmentsFor(r, kind), kind);
  drawDayFocus();
}

/**
 * Tagesauswahl einer Mehrtagestour (state.day): auf Karte und Höhenprofil die anderen Tage blass, der gewählte
 * bleibt, wie er ist. → Koordinaten des gewählten Tags (zum Einpassen, stagesView.js) oder null.
 */
export function drawDayFocus() {
  const r = state.route;
  const day = r && selectedStage(r);
  elevation.setRange(day);
  if (!day) { map.setDimmed(null); return null; }
  const i0 = indexAtDistance(r, day.from), i1 = indexAtDistance(r, day.to);
  map.setDimmed([r.coords.slice(0, i0 + 1), r.coords.slice(i1)]);
  return r.coords.slice(i0, i1 + 1);
}

/** Beschriftung eines Zwischenstopp-Markers: Kategorie-Symbol oder laufende Nummer. */
const manualMarker = (p, n) => ({ text: p.icon || String(n), title: `Zwischenstopp ${n}${p.label ? ': ' + p.label : ''}` });
/** Name für Start-/Ziel-Marker, z. B. „Start: Bremen“ (vorgelesen und als Tooltip). */
const placeName = (kind, p) => (p?.label ? `${kind}: ${p.label.split(',')[0]}` : kind);

/**
 * Verschiebbare Marker setzen. Mit Route: aus deren Wegpunkten (`index` = Wegpunkt-Index für das
 * Verschieben); Verpflegungsstopps und Unterkünfte haben eigene, nicht verschiebbare Marker, die
 * Stützpunkte eines importierten Wegs gar keinen.
 * Ohne Route: Start, Ziel und schon gewählte Zwischenstopps.
 */
export function updateMarkers() {
  const r = state.route;
  if (r && r.waypoints.length >= 2) {
    const loop = isLoop(r);
    const wps = loop ? r.waypoints.slice(0, -1) : r.waypoints;
    const last = r.waypoints.length - 1;
    let n = 0;
    map.setMarkers(wps.map((point, index) => {
      const kind = index === 0 ? 'start' : !loop && index === last ? 'end' : point.manual ? 'manual' : 'via';
      const title = kind === 'start' ? placeName('Start', state.start) : kind === 'end' ? placeName('Ziel', state.end) : undefined;
      return { point, index, kind, title, ...(kind === 'manual' && manualMarker(point, ++n)) };
    }).filter(m => !m.point.stop && !m.point.stay && !m.point.anchor));
    return;
  }
  const markers = [];
  if (state.start) markers.push({ point: state.start, kind: 'start', index: 0, title: placeName('Start', state.start) });
  if (state.mode === 'ab') {
    // Ohne Route (z. B. Ziel fehlt) Zwischenstopps trotzdem zeigen; `index` 'via<n>' kennzeichnet sie
    activeVias().forEach((v, i) => markers.push({ point: v, kind: 'manual', index: `via${i}`, ...manualMarker(v, i + 1) }));
    if (state.end) markers.push({ point: state.end, kind: 'end', index: 1, title: placeName('Ziel', state.end) });
  }
  map.setMarkers(markers);
}
