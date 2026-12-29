import { storage } from './utils.js';
import { CATEGORIES } from './surfaces.js';
import { named, motion, reduceMotion, coveredTop } from './mapUtil.js';
import { createPois } from './mapPois.js';
import { createBlocks } from './mapBlocks.js';
import { createRouteDrag } from './mapRouteDrag.js';

const L = window.L;

const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende';

const cyclosm = (extra = {}) => L.tileLayer('https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png', {
  // Ab Stufe 19 rendert der Server fast jede Kachel erst auf Anfrage (2–4 s je Kachel) – der Bildschirm
  // bliebe lange grau. Stufe 19 zeigt daher die Kacheln von 18 vergrößert (maxNativeZoom).
  maxNativeZoom: 18, maxZoom: 19, attribution: `${OSM_ATTR} · Stil: <a href="https://www.cyclosm.org">CyclOSM</a>`, ...extra,
});

/** Standard für neue Nutzer; wer einen Stil gewählt hat, behält ihn (storage 'baseLayer'). */
const DEFAULT_BASE = 'CyclOSM ruhig';

const BASE_LAYERS = {
  // Dieselben Kacheln, per CSS entsättigt (.tiles-calm in style.css): Auf dem bunten CyclOSM ging die Route
  // unter. Kein weiterer Dienst, keine weiteren Nutzungsbedingungen; der Browser teilt sich die Kacheln.
  'CyclOSM ruhig': cyclosm({ className: 'tiles-calm' }),
  'CyclOSM': cyclosm(),
  'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: OSM_ATTR,
  }),
  'OpenTopoMap': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
    maxZoom: 17, attribution: `${OSM_ATTR} · <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
  }),
  'Satellit': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Bilder &copy; Esri, Maxar, Earthstar Geographics',
  }),
};

const OVERLAYS = {
  'Radrouten (Waymarked Trails)': L.tileLayer('https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png', {
    // Der Server liefert bis 18; auf Stufe 19 vergrößert statt ausgeblendet
    maxNativeZoom: 18, maxZoom: 19, opacity: 0.7, attribution: '<a href="https://cycling.waymarkedtrails.org">Waymarked Trails</a>',
  }),
};

// Kräftiges Magenta: kommt in CyclOSM/Topo/Satellit praktisch nicht vor und sticht daher heraus.
const ROUTE_COLOR = '#e6007e';

// Trefferfläche größer als der sichtbare Punkt (.marker-hit zentriert ihn): mindestens 24 px (WCAG 2.5.8), Start,
// Ziel und Zwischenstopps 32 px – sie werden mit dem Finger gezogen, 22 px waren auf dem Handy zu knapp.
// Das Ziel trägt eine Zielflagge (style.css): Start und Ziel unterscheiden sich so nicht nur in der Farbe.
const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 22V3" fill="none"/><path d="M5 3h14l-3.5 5 3.5 5H5z"/></svg>';
const icon = cls => L.divIcon({
  className: 'marker-hit', html: `<div class="marker-pin ${cls}">${cls === 'end' ? FLAG : ''}</div>`, iconSize: [32, 32], iconAnchor: [16, 16],
});
const viaIcon = L.divIcon({ className: 'marker-hit', html: '<div class="marker-pin via"></div>', iconSize: [24, 24], iconAnchor: [12, 12] });
/** Manuell hinzugefügter Zwischenstopp: Nummer oder Kategorie-Symbol. */
const manualIcon = text => L.divIcon({
  className: 'marker-hit', iconSize: [32, 32], iconAnchor: [16, 16],
  html: `<div class="via-pin">${text}</div>`,
});
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DASH = { dashed: '8 12', dotted: '0 11' };
const KIND_NAME = { start: 'Start', end: 'Ziel', via: 'Wegpunkt', manual: 'Zwischenstopp' };
/** Zusatz im Tooltip (nicht im aria-label: per Tastatur lässt sich ein Marker nicht ziehen). */
const DRAG_HINT = { start: 'ziehen zum Verschieben', end: 'ziehen zum Verschieben', via: 'ziehen, um die Route zu ändern', manual: 'ziehen zum Verschieben' };

/**
 * Legende der Kartensymbole als Leaflet-Steuerelement: ein <details> („Legende“), aufgeklappt gemerkt (nur auf
 * diesem Gerät). Die Symbole teilen sich die CSS-Regeln mit den Markern auf der Karte (style.css: `.stop-pin,
 * .pin-stop` usw.), tragen aber eigene Klassen – sonst zählten Code und Tests, die z. B. `.stop-pin` suchen, die
 * Legende mit. Statisches Markup ohne Daten aus OSM, daher innerHTML.
 */
function createLegend() {
  const Legend = L.Control.extend({
    onAdd() {
      const box = L.DomUtil.create('details', 'leaflet-control map-legend');
      box.open = !!storage.get('legendOpen', false);
      box.innerHTML = `<summary>Legende</summary><ul>
        <li><span class="legend-icon"><span class="pin-marker pin-start"></span></span>Start</li>
        <li><span class="legend-icon"><span class="pin-marker pin-end">${FLAG}</span></span>Ziel</li>
        <li><span class="legend-icon"><span class="pin-via">1</span></span>Zwischenstopp</li>
        <li><span class="legend-icon"><span class="pin-stop">🛒</span></span>Verpflegungsstopp (Symbol: Art)</li>
        <li><span class="legend-icon"><span class="pin-stop pin-warn">☕</span></span>Öffnungszeiten unklar oder evtl. zu</li>
        <li><span class="legend-icon"><span class="pin-water">💧</span></span>Trinkwasser</li>
        <li><span class="legend-icon"><span class="pin-stay">🏨</span></span>Unterkunft</li>
        <li><span class="legend-icon"><span class="pin-block"></span></span>Gesperrte Stelle</li>
        <li><span class="legend-icon"><span class="pin-cluster">3</span></span>Mehrere Orte – antippen zum Vergrößern</li>
      </ul>`;
      for (const pin of box.querySelectorAll('.legend-icon')) pin.setAttribute('aria-hidden', 'true');
      box.addEventListener('toggle', () => storage.set('legendOpen', box.open));
      // Klicks und Scrollen in der Legende nicht an die Karte (sonst setzte ein Klick einen Wegpunkt)
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.disableScrollPropagation(box);
      return box;
    },
  });
  return new Legend({ position: 'topleft' });
}

/** Knopf „Ganze Route zeigen“ zwischen Zoom und Kartenstil; ausgeblendet, solange es keine Route gibt. */
function createFitControl(onFit) {
  const Fit = L.Control.extend({
    onAdd() {
      const box = L.DomUtil.create('div', 'leaflet-bar map-fit');
      box.hidden = true;
      box.innerHTML = `<button type="button" title="Ganze Route zeigen" aria-label="Ganze Route zeigen">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg></button>`;
      box.querySelector('button').addEventListener('click', onFit);
      L.DomEvent.disableClickPropagation(box);
      return box;
    },
  });
  return new Fit({ position: 'topright' });
}

/** Leaflet-Steuerelemente mit deutschen Texten; Kartenstil und Ausschnitt werden gemerkt. */
function addControls(map, fit) {
  // Leaflets eigene Texte sind englisch; ein deutscher Screenreader läse sie mit deutscher Aussprache vor
  L.control.zoom({ position: 'topright', zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(map);
  fit.addTo(map);
  map.attributionControl.setPrefix(String(map.attributionControl.options.prefix)
    .replace('A JavaScript library for interactive maps', 'JavaScript-Bibliothek für interaktive Karten'));
  L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);

  const baseName = storage.get('baseLayer', DEFAULT_BASE);
  (BASE_LAYERS[baseName] || BASE_LAYERS[DEFAULT_BASE]).addTo(map);
  const layers = L.control.layers(BASE_LAYERS, OVERLAYS, { position: 'topright' }).addTo(map);
  const layersToggle = layers.getContainer().querySelector('.leaflet-control-layers-toggle');
  layersToggle.title = 'Kartenstil und Ebenen';
  layersToggle.setAttribute('aria-label', 'Kartenstil und Ebenen');
  map.on('baselayerchange', e => storage.set('baseLayer', e.name));
  map.on('moveend', () => {
    const c = map.getCenter();
    storage.set('view', { center: [c.lat, c.lng], zoom: map.getZoom() });
  });
}

/**
 * Popups per Tastatur: Öffnet ein per Tastatur fokussiertes Element das Popup (Listenzeile, Enter auf einem
 * Marker), wandert der Fokus hinein – sonst läge sein Inhalt hinter dem ganzen Panel und allen Markern in der
 * Tab-Reihenfolge, und niemand erführe, dass es aufging. Escape schließt es, der Fokus geht zurück zum Auslöser.
 * Mit Maus oder Finger (kein :focus-visible) bleibt der Fokus, wo er ist.
 */
function keyboardPopups(map, el) {
  let popupOpener = null;
  map.on('popupopen', e => {
    const box = e.popup.getElement();
    const close = box?.querySelector('.leaflet-popup-close-button');
    if (close) { close.setAttribute('aria-label', 'Schließen'); close.title = 'Schließen'; }
    const from = document.activeElement;
    popupOpener = from instanceof HTMLElement && from.matches(':focus-visible') ? from : null;
    const content = box?.querySelector('.leaflet-popup-content');
    if (!popupOpener || !content) return;
    content.tabIndex = -1;
    content.focus({ preventScroll: true });
  });
  map.on('popupclose', e => {
    const opener = popupOpener;
    popupOpener = null;
    const active = document.activeElement;
    const box = e.popup.getElement();
    if (opener?.isConnected && (!active || active === document.body || box?.contains(active))) opener.focus({ preventScroll: true });
  });
  // Leaflet fängt Escape nur ab, solange die Karte selbst den Fokus hat, nicht ein Element im Popup
  el.addEventListener('keydown', e => {
    if (e.key === 'Escape' && e.target instanceof Element && e.target.closest('.leaflet-popup')) {
      e.stopPropagation();
      map.closePopup();
    }
  });
}

/**
 * @param {HTMLElement} el
 * @param {{onClick: (p: {lat: number, lon: number}) => void, onMarkerDrag: Function,
 *   onRouteHover?: (p: {lat: number, lon: number} | null) => void,
 *   onRouteDragStart?: (p: {lat: number, lon: number}) => ({lat: number, lon: number}[] | null),
 *   onRouteDrag?: (grab: {lat: number, lon: number}, drop: {lat: number, lon: number}) => void,
 *   onFitRoute?: () => void}} handlers
 */
export function createMap(el, { onClick, onMarkerDrag, onRouteHover = () => {}, onRouteDragStart = () => null, onRouteDrag = () => {}, onFitRoute = () => {} }) {
  const view = storage.get('view', { center: [51.1657, 10.4515], zoom: 6 });
  // Auch Zoomen per Mausrad/Knopf springt dann, statt zu animieren (gilt ab dem nächsten Laden der Seite)
  const calm = reduceMotion.matches ? { zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false } : {};
  const map = L.map(el, { zoomControl: false, ...calm }).setView(view.center, view.zoom);
  // Die Karte ist fokussierbar (Leaflet: Pfeiltasten verschieben, +/− zoomt) – mit Namen und Bedienhinweis
  // (#map-help in index.html), sonst läse ein Screenreader beim Fokus nur den ganzen Inhalt vor
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Karte');
  el.setAttribute('aria-describedby', 'map-help');
  const fitControl = createFitControl(() => onFitRoute());
  addControls(map, fitControl);
  const drag = createRouteDrag(map, el, { color: ROUTE_COLOR, onRouteHover, onRouteDragStart, onRouteDrag });
  map.on('click', e => { if (!drag.swallowsClick()) onClick({ lat: e.latlng.lat, lon: e.latlng.lng }); });
  keyboardPopups(map, el);

  const markerLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  // Tagesauswahl einer Mehrtagestour: blasse Überdeckung der anderen Tage, über der Route, unter den Markern.
  // Eigene Ebene, damit die Linie des gewählten Tags bleibt, wie sie ist (auch nach Untergrund eingefärbt).
  map.createPane('routeDim').style.zIndex = '410';
  // Andere Strecken zum selben Ziel (setAlternatives) unter der Route (Leaflets overlayPane: 400)
  map.createPane('alternatives').style.zIndex = '390';
  const alternativeLayer = L.layerGroup().addTo(map);
  const dimLayer = L.layerGroup().addTo(map);
  const pois = createPois(map, el);
  const blocks = createBlocks(map);
  // Nicht interaktiv: Er sitzt genau unter dem Mauszeiger und würde der Routenlinie sonst die Maus wegnehmen
  // Weiß gefüllt: In Routenfarbe ginge er auf der Linie unter, auf der er sitzt
  const hoverMarker = L.circleMarker([0, 0], { radius: 8, color: '#111827', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false });

  // Eigene Position beim Navigieren (showPosition); Farben in style.css (.position-*)
  const positionLayer = L.layerGroup();
  // Neu berechneter Weg zurück zur Route (showDetour) – unter der Position, über der Route
  const detourLayer = L.layerGroup();
  const legend = createLegend();

  return {
    /** Legende der Marker (oben links) und „Ganze Route zeigen“ – nur solange eine Route angezeigt wird. */
    showRouteControls(on) {
      fitControl.getContainer().hidden = !on;
      if (on) legend.addTo(map);
      else legend.remove();
    },

    /**
     * markers: [{point, kind: 'start'|'end'|'via'|'manual', index, text?, title?}]
     * – `index` wird beim Verschieben zurückgegeben; 'manual' = vom Nutzer gesetzter Zwischenstopp.
     */
    setMarkers(markers) {
      markerLayer.clearLayers();
      for (const m of markers) {
        const name = m.title || KIND_NAME[m.kind];
        const marker = named(L.marker([m.point.lat, m.point.lon], {
          icon: m.kind === 'via' ? viaIcon : m.kind === 'manual' ? manualIcon(escapeHtml(m.text)) : icon(m.kind),
          draggable: true,
          zIndexOffset: m.kind === 'via' ? 0 : m.kind === 'manual' ? 600 : 1000,
          title: `${name} – ${DRAG_HINT[m.kind]}`,
        }), name);
        marker
          .on('dragend', e => {
            const ll = e.target.getLatLng();
            onMarkerDrag(m.index, { lat: ll.lat, lon: ll.lng });
          })
          .addTo(markerLayer);
      }
    },

    /** colorBy: null für einfarbig, sonst 'surface', 'waytype' oder 'grade' (`segments` in Kategorie-Farbe, vgl. segmentsFor). */
    setRoute(coords, segments, colorBy) {
      routeLayer.clearLayers();
      if (!coords) return;
      const latlngs = coords.map(c => [c[0], c[1]]);
      // Dreilagig: dunkle Kontur + weißer Halo + farbige Linie – hebt sich auf hellen wie dunklen Karten ab.
      const line = { interactive: false, lineCap: 'round', lineJoin: 'round' };
      L.polyline(latlngs, { ...line, color: '#111827', weight: 12, opacity: 0.75 }).addTo(routeLayer);
      L.polyline(latlngs, { ...line, color: '#fff', weight: 9, opacity: 1 }).addTo(routeLayer);
      // Zuoberst eine unsichtbare, breite Trefferfläche: Maus darüber bzw. Antippen zeigt die Stelle im
      // Höhenprofil. Der Klick geht nicht an die Karte – ein Zwischenstopp genau auf der Route brächte nichts.
      // Mit der Maus gezogen, verschiebt sie die Route (mapRouteDrag.js).
      const hit = () => L.polyline(latlngs, { lineCap: 'round', lineJoin: 'round', weight: 20, opacity: 0, className: 'route-hit' })
        .on('mousemove click', e => {
          L.DomEvent.stopPropagation(e);
          if (!drag.active()) onRouteHover({ lat: e.latlng.lat, lon: e.latlng.lng });
        })
        .on('mouseout', () => onRouteHover(null))
        .on('mousedown', drag.start);
      if (!colorBy || !segments?.length) {
        L.polyline(latlngs, { ...line, color: ROUTE_COLOR, weight: 6, opacity: 1 }).addTo(routeLayer);
        hit().addTo(routeLayer);
        return;
      }
      let run = null;
      const flush = () => {
        if (!run) return;
        const cat = CATEGORIES[colorBy][run.key];
        // Gestrichelt/gepunktet: In den Lücken scheint der weiße Halo durch. Mit runden Enden wird jeder
        // Strich um die Linienbreite länger – daher die kurzen Strich- und langen Lückenwerte.
        L.polyline(latlngs.slice(run.from, run.to + 1), {
          ...line, color: cat.color, weight: 6, opacity: 1, dashArray: DASH[cat.dash],
        }).addTo(routeLayer);
      };
      for (const s of segments) {
        if (run && run.key === s[colorBy]) { run.to = s.to; continue; }
        flush();
        run = { key: s[colorBy], from: s.from, to: s.to };
      }
      flush();
      hit().addTo(routeLayer);
    },

    /**
     * Andere Strecken zum selben Ziel: gestrichelt unter der Route (Asphalt ist auf ihr schon grau), ein Klick wählt
     * sie (alternativesView.js).
     * Nur für Maus und Finger – mit Tastatur und Screenreader geht dasselbe über die Liste im Ergebnis.
     * @param {{coords: any[], title: string, onSelect: () => void}[] | null} list
     */
    setAlternatives(list) {
      alternativeLayer.clearLayers();
      for (const { coords, title, onSelect } of list || []) {
        const latlngs = coords.map(c => [c[0], c[1]]);
        const line = { pane: 'alternatives', interactive: false, lineCap: 'round', lineJoin: 'round' };
        L.polyline(latlngs, { ...line, color: '#fff', weight: 9, opacity: 0.9 }).addTo(alternativeLayer);
        L.polyline(latlngs, { ...line, color: '#111827', weight: 4, opacity: 1, dashArray: '6 9', className: 'alternative-line' }).addTo(alternativeLayer);
        L.polyline(latlngs, { pane: 'alternatives', weight: 24, opacity: 0, className: 'alternative-hit' })
          .bindTooltip(title, { sticky: true })
          .on('click', e => { L.DomEvent.stopPropagation(e); onSelect(); })
          .addTo(alternativeLayer);
      }
    },

    /**
     * Stücke der Route blass überdecken: [[coords], …] – die Tage außerhalb der Tagesauswahl (leer/null = keine).
     * Nicht interaktiv: Maus und Finger erreichen darunter weiter die Routenlinie.
     */
    setDimmed(parts) {
      dimLayer.clearLayers();
      for (const coords of parts || []) {
        if (coords.length < 2) continue;
        L.polyline(coords.map(c => [c[0], c[1]]), {
          pane: 'routeDim', interactive: false, lineCap: 'round', lineJoin: 'round', color: '#e5e7eb', weight: 14, opacity: 0.85,
        }).addTo(dimLayer);
      }
    },

    /** Verpflegungsstopps: [{id, lat, lon, icon, warn, title?, popup: HTMLElement}] */
    setStops(stops = []) { pois.set('stop', stops); },
    /** Trinkwasser an der Route (nur angezeigt, kleiner als die Stopps): [{id, lat, lon, warn, title, popup}] */
    setWater(points = []) { pois.set('water', points); },
    /** Gewählte Unterkünfte einer Mehrtagestour: [{id, lat, lon, icon, title?, popup}] */
    setStays(stays = []) { pois.set('stay', stays); },
    /** Suchtreffer entlang der Route: [{id, lat, lon, icon, title?, popup}] */
    setSearchResults(results = []) { pois.set('search', results); },

    openStop(id) { pois.open('stop', id, 14); },
    openWater(id) { pois.open('water', id, 15); },
    openStay(id) { pois.open('stay', id, 14); },
    openSearchResult(id) { pois.open('search', id, 15); },

    /** Gesperrte Stellen: [{lat, lon, radius, title, popup: HTMLElement}] */
    setBlocks(list) { blocks.set(list); },
    /** Popup der Sperre `index` öffnen, auf Wunsch vorher dorthin springen */
    openBlock(index, jump = false) { blocks.open(index, jump); },
    /** Knopf „Stelle sperren“ auf der Karte: `fn(button)` bei Klick */
    onBlockButton(fn) { blocks.onButton(fn); },
    /** Auswahlmodus: Klicks gehen überall an die Karte, auch auf Routenlinie und Markern (style.css .picking) */
    setPicking(on) { map.closePopup(); el.classList.toggle('picking', on); blocks.pressed(on); },

    closePopup() { map.closePopup(); },

    /** `bottom`: unten von Blatt und Höhenprofil verdeckte Höhe (px, nur Handy) – dort nicht hineinlegen. */
    fitRoute(coords, { bottom = 0 } = {}) {
      const bounds = L.latLngBounds(coords.map(c => [c[0], c[1]]));
      const mobile = window.matchMedia('(max-width: 800px)').matches;
      const pad = mobile ? 20 : 50;
      // Kurze Routen nicht bis in die höchste Stufe einpassen. Viertelstufen nur hier: Mit ganzen Stufen
      // (jede verdoppelt den Maßstab) füllte die Route je nach Lage nur 50–100 % der Karte. Plus/Minus rasten
      // danach wieder auf ganze Stufen ein; Kacheln werden dazwischen höchstens um 2^0,25 ≈ 1,19 vergrößert.
      map.options.zoomSnap = 0.25;
      map.fitBounds(bounds, { paddingTopLeft: [pad, pad + coveredTop()], paddingBottomRight: [pad, pad + bottom], maxZoom: 16, ...motion() });
      map.options.zoomSnap = 1;
    },

    /** Ausschnitt auf ein Stück der Route einpassen (z. B. einen Anstieg). */
    fitSection(coords) {
      map.fitBounds(L.latLngBounds(coords.map(c => [c[0], c[1]])), { padding: [40, 40], maxZoom: 16, ...motion() });
    },

    flyTo(point, zoom = 13) {
      map.setView([point.lat, point.lon], Math.max(map.getZoom(), zoom), motion());
    },

    showHover(point) {
      if (!point) { hoverMarker.remove(); return; }
      hoverMarker.setLatLng([point.lat, point.lon]).addTo(map);
    },

    /**
     * Eigene Position beim Navigieren (rideView.js; null = aus): Punkt mit weißem Rand, bei ungenauem GPS ein Kreis
     * für die Genauigkeit, neben der Route eine gestrichelte Linie zur Stelle, an der es zurückgeht. Nicht
     * interaktiv – der Punkt sitzt oft auf der Route und nähme ihr sonst Maus und Finger weg.
     */
    showPosition(point, { accuracy = 0, rejoin = null } = {}) {
      positionLayer.clearLayers();
      if (!point) { positionLayer.remove(); return; }
      positionLayer.addTo(map);
      const at = [point.lat, point.lon];
      if (accuracy > 15) L.circle(at, { radius: accuracy, interactive: false, className: 'position-accuracy', weight: 1 }).addTo(positionLayer);
      if (rejoin) {
        L.polyline([at, [rejoin.lat, rejoin.lon]], { interactive: false, className: 'position-rejoin', weight: 4, dashArray: '2 9', lineCap: 'round' })
          .addTo(positionLayer);
      }
      L.circleMarker(at, { radius: 9, weight: 3, fillOpacity: 1, interactive: false, className: 'position-dot' }).addTo(positionLayer);
    },

    /**
     * Weg zurück zur Route nach „Neu berechnen“ unterwegs (rideView.js; null = weg): eine eigene Linie, denn die
     * geplante Route bleibt, wie sie ist. Nicht interaktiv wie die Position.
     */
    showDetour(coords) {
      detourLayer.clearLayers();
      if (!coords) { detourLayer.remove(); return; }
      detourLayer.addTo(map);
      L.polyline(coords.map(c => [c[0], c[1]]), { interactive: false, className: 'position-detour', weight: 6, lineCap: 'round', lineJoin: 'round' })
        .addTo(detourLayer);
    },

    /**
     * Karte auf die Position mitführen (mindestens Zoom 16); `top`/`bottom`: oben (Navigationstafel) bzw. unten
     * (Blatt, Höhenprofil) verdeckte Höhe in px – die Position kommt in die Mitte des freien Teils
     */
    followPosition(point, { top = 0, bottom = 0 } = {}) {
      const zoom = Math.max(map.getZoom(), 16);
      const target = map.unproject(map.project([point.lat, point.lon], zoom).add([0, (bottom - top) / 2]), zoom);
      map.setView(target, zoom, motion());
    },

    /** Der Nutzer verschiebt die Karte selbst (nicht durch setView) – dann hört das Mitführen auf */
    onUserMove(fn) { map.on('dragstart', fn); },

    center() {
      const c = map.getCenter();
      return { lat: c.lat, lon: c.lng };
    },

    invalidateSize() { map.invalidateSize(); },
  };
}
