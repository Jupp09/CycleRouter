/** Gesperrte Stellen auf der Karte: roter, gestrichelter Kreis mit Marker und Popup, dazu der Knopf „Stelle sperren“. */
import { named, motion, coveredTop } from './mapUtil.js';

const L = window.L;

/** @param {any} map Leaflet-Karte */
export function createBlocks(map) {
  const layer = L.layerGroup().addTo(map);
  let markers = [], onClick = null;

  const Button = L.Control.extend({
    onAdd() {
      const box = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
      const a = L.DomUtil.create('a', 'block-button', box);
      a.href = '#';
      a.title = 'Stelle sperren – die Route führt herum';
      a.setAttribute('role', 'button');
      a.setAttribute('aria-label', 'Stelle sperren');
      a.setAttribute('aria-pressed', 'false');
      a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M7 12h10"/></svg>';
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.on(a, 'click', e => { L.DomEvent.preventDefault(e); onClick?.(a); });
      // role="button": Leertaste wie bei einem Knopf (Enter löst den Link schon aus)
      L.DomEvent.on(a, 'keydown', e => { if (e.key === ' ') { L.DomEvent.stop(e); onClick?.(a); } });
      return box;
    },
  });
  const control = new Button({ position: 'topright' }).addTo(map);

  return {
    set(list) {
      const open = markers.findIndex(m => m.isPopupOpen());
      layer.clearLayers();
      markers = list.map(b => {
        L.circle([b.lat, b.lon], { radius: b.radius, interactive: false, className: 'block-area', weight: 2, dashArray: '5 5' }).addTo(layer);
        return named(L.marker([b.lat, b.lon], {
          icon: L.divIcon({ className: 'marker-hit', iconSize: [36, 36], iconAnchor: [18, 18], popupAnchor: [0, -14], html: '<div class="block-pin"></div>' }),
          zIndexOffset: 550, title: b.title,
        }), b.title).bindPopup(b.popup, { autoPanPaddingTopLeft: [5, 5 + coveredTop()] }).addTo(layer);
      });
      // Nachgetragener Name: Das offene Popup bleibt offen
      if (open >= 0 && open < markers.length) markers[open].openPopup();
    },
    open(index, jump) {
      const m = markers[index];
      if (!m) return;
      if (jump) map.setView(m.getLatLng(), Math.max(map.getZoom(), 15), motion());
      m.openPopup();
    },
    onButton(fn) { onClick = fn; },
    pressed(on) { control.getContainer().firstChild.setAttribute('aria-pressed', String(on)); },
  };
}
