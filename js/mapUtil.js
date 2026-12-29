/** Kleine Helfer für alles, was auf der Leaflet-Karte liegt (map.js, mapPois.js). */

/**
 * Marker sind per Tastatur fokussierbar (Leaflet) – ohne Namen liest ein Screenreader nur „Schaltfläche“.
 * Leaflet setzt bei divIcon nur `title`; der zugängliche Name kommt zusätzlich als aria-label.
 */
export function named(marker, name) {
  if (!name) return marker;
  // Bei jedem Hinzufügen: Leaflet baut das Element neu, wenn ein Marker die Karte verlässt und wiederkommt
  // (z. B. beim Zusammenfassen naher Marker, mapPois.js)
  marker.on('add', () => marker.getElement()?.setAttribute('aria-label', name));
  return marker;
}

/**
 * „Bewegung reduzieren“ im System: Kartensprünge (Route einpassen, zu einem Ort springen) ohne
 * Flug-Animation. Bei jedem Aufruf neu abgefragt, damit eine Änderung der Systemeinstellung sofort gilt.
 */
export const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
export const motion = () => ({ animate: !reduceMotion.matches });

/** Oben von der Kopfzeile verdeckte Höhe der Karte (px, nur Handy; sheetView.js setzt --map-top). */
export const coveredTop = () => parseFloat(document.documentElement.style.getPropertyValue('--map-top')) || 0;
