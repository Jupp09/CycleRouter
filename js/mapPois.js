/**
 * Orte mit Popup auf der Karte: Verpflegung, Trinkwasser, Unterkünfte und Suchtreffer. Nahe Marker werden auf
 * kleinen Zoomstufen zu einem zusammengefasst (groupNear in cluster.js).
 */
import { groupNear } from './cluster.js';
import { named, motion, coveredTop } from './mapUtil.js';

const L = window.L;

/** Ab dieser Zoomstufe zeigt die Karte jeden Ort einzeln (refreshPois). */
const CLUSTER_UNTIL = 13;
/** Marker, die sich näher kommen (px, Mitte zu Mitte), werden zusammengefasst – sie überdeckten sich sonst. */
const CLUSTER_PX = 34;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** „2 Verpflegungsstopps, 1 Trinkwasserstelle“ – für Namen und Tooltip eines zusammengefassten Markers. */
function clusterParts({ stop, water, search }) {
  return [stop && plural(stop, 'Verpflegungsstopp', 'Verpflegungsstopps'), water && plural(water, 'Trinkwasserstelle', 'Trinkwasserstellen'),
    search && plural(search, 'Suchtreffer', 'Suchtreffer')].filter(Boolean).join(', ');
}

/**
 * Orte mit Popup (Verpflegung, Wasser, Unterkunft, Suchtreffer): Aussehen je Art. `size` ist die Trefferfläche
 * in px, `hit` die vergrößerte Trefferfläche (.marker-hit), `lift` hebt das Popup über den Punkt, `z` stapelt
 * die Arten (Unterkünfte über Stopps über Suchtreffern über Wasser).
 */
const POI_KINDS = {
  stop: { pin: 'stop-pin', size: 28, lift: 14, z: 500 },
  water: { pin: 'water-pin', size: 32, lift: 11, z: 300, hit: true, icon: '💧' },
  stay: { pin: 'stay-pin', size: 30, lift: 15, z: 700 },
  search: { pin: 'search-pin', size: 24, lift: 12, z: 400 },
};

/** Marker eines Ortes: {lat, lon, icon?, warn?, title?, popup: HTMLElement} */
function poiMarker(kind, p) {
  const { pin, size, lift, z, hit, icon: fixed } = POI_KINDS[kind];
  return named(L.marker([p.lat, p.lon], {
    icon: L.divIcon({
      className: hit ? 'marker-hit' : '', iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -lift],
      html: `<div class="${pin}${p.warn ? ' warn' : ''}">${fixed ?? p.icon}</div>`,
    }),
    zIndexOffset: z,
    title: p.title || '',
  }), p.title).bindPopup(p.popup, { autoPanPaddingTopLeft: [5, 5 + coveredTop()] });
}

/**
 * Ebenen der Orte anlegen → `set(kind, items)` ersetzt die Orte einer Art, `open(kind, id, zoom)` springt zu einem
 * und öffnet sein Popup. `kind`: 'stop', 'water', 'stay' oder 'search' (POI_KINDS).
 * @param {any} map Leaflet-Karte
 * @param {HTMLElement} el ihr Element (bekommt den Fokus, wenn ein zusammengefasster Marker verschwindet)
 */
export function createPois(map, el) {
  const stayLayer = L.layerGroup().addTo(map);
  // Verpflegung, Trinkwasser und Suchtreffer liegen gemeinsam in poiLayer: Auf kleinen Zoomstufen fasst
  // refreshPois nahe Marker zu einem zusammen (sie überdeckten sich sonst, v. a. in Städten). Start, Ziel und
  // Zwischenstopps bleiben immer einzeln – sie werden gezogen; Unterkünfte sind wenige und liegen weit auseinander.
  const poiLayer = L.layerGroup().addTo(map);
  /** Marker je Art: id → Marker */
  const markersOf = { stop: new Map(), water: new Map(), search: new Map(), stay: new Map() };
  const poiSources = { stop: markersOf.stop, water: markersOf.water, search: markersOf.search };

  /** Orte einer Art ersetzen; Unterkünfte liegen in stayLayer (nie zusammengefasst), die übrigen in poiLayer. */
  function setPois(kind, items) {
    const markers = markersOf[kind];
    const layer = kind === 'stay' ? stayLayer : poiLayer;
    for (const m of markers.values()) layer.removeLayer(m);
    markers.clear();
    for (const p of items) {
      const marker = poiMarker(kind, p);
      markers.set(p.id, marker);
      if (kind === 'stay') marker.addTo(stayLayer);
    }
    if (kind !== 'stay') refreshPois();
  }

  /** Zu einem Ort springen und sein Popup öffnen – auch wenn er gerade in einem zusammengefassten Marker steckt. */
  function openPoi(kind, id, zoom) {
    const m = markersOf[kind].get(id);
    if (!m) return;
    map.setView(m.getLatLng(), Math.max(map.getZoom(), zoom), motion());
    if (kind !== 'stay') reveal(m);
    m.openPopup();
  }

  function refreshPois() {
    const zoom = map.getZoom();
    const items = Object.entries(poiSources).flatMap(([kind, markers]) => [...markers.values()].map(m => ({ kind, m })));
    // Ab CLUSTER_UNTIL alles einzeln; ein Marker mit offenem Popup immer, sonst schlösse das Zusammenfassen sein Popup
    const groups = groupNear(items, it => map.project(it.m.getLatLng(), zoom), zoom < CLUSTER_UNTIL ? CLUSTER_PX : 0,
      it => it.m.isPopupOpen());
    // Einzelne Marker nur hinzufügen bzw. entfernen, wenn sich etwas ändert – ein Marker, der schon da ist,
    // behält so seinen Fokus und sein Popup
    const single = new Set(groups.filter(g => g.length === 1).map(g => g[0].m));
    for (const layer of poiLayer.getLayers()) if (!single.has(layer)) poiLayer.removeLayer(layer);
    for (const m of single) if (!poiLayer.hasLayer(m)) poiLayer.addLayer(m);
    for (const g of groups) if (g.length > 1) clusterMarker(g).addTo(poiLayer);
  }

  /** Zusammengefasster Marker: Anzahl, je Art gezählt (data-*); Klick bzw. Enter zoomt auf die Orte. */
  function clusterMarker(group) {
    const counts = { stop: 0, water: 0, search: 0 };
    for (const it of group) counts[it.kind]++;
    const bounds = L.latLngBounds(group.map(it => it.m.getLatLng()));
    const name = `${group.length} Orte zusammengefasst: ${clusterParts(counts)} – zum Vergrößern antippen`;
    const marker = named(L.marker(bounds.getCenter(), {
      icon: L.divIcon({
        className: 'marker-hit', iconSize: [36, 36], iconAnchor: [18, 18],
        html: `<div class="cluster-pin" data-stop="${counts.stop}" data-water="${counts.water}" data-search="${counts.search}">${group.length}</div>`,
      }),
      zIndexOffset: 600,
      title: name,
    }), name);
    const zoomIn = () => {
      // Per Tastatur: Nach dem Zoomen gibt es diesen Marker nicht mehr – der Fokus geht an die Karte statt verloren
      if (marker.getElement() === document.activeElement) map.once('zoomend', () => el.focus({ preventScroll: true }));
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: CLUSTER_UNTIL + 1, ...motion() });
    };
    marker.on('click', zoomIn);
    // Enter: Leaflet macht aus Enter nur bei Markern mit Popup einen Klick (bindPopup hört auf keypress) –
    // dieser Marker hat keins
    marker.on('keypress', e => { if (e.originalEvent.key === 'Enter') zoomIn(); });
    return marker;
  }

  /** Marker sichtbar machen, auch wenn er gerade in einem zusammengefassten steckt (Popup aus einer Liste öffnen). */
  function reveal(m) {
    if (!poiLayer.hasLayer(m)) poiLayer.addLayer(m);
  }

  map.on('zoomend', refreshPois);

  return { set: setPois, open: openPoi };
}
