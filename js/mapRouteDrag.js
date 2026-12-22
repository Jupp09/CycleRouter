/**
 * Routenlinie mit der Maus ziehen (wie bei brouter-web): Wo man loslässt, entsteht ein Zwischenstopp. Nur Maus
 * und Stift – mit dem Finger verschiebt die Linie weiter die Karte, sonst ließe sich auf dem Handy über einer
 * langen Route kaum noch schieben. Alternativen ohne Ziehen (WCAG 2.5.7): Kartenklick, „+ Zwischenstopp“.
 */
const L = window.L;

/**
 * → `start(e)`: mousedown auf der Routenlinie; `active()`: wird gerade gezogen?; `swallowsClick()`: Gehört der
 * Kartenklick von eben noch zum Ziehen? Handler wie bei createMap.
 * @param {any} map Leaflet-Karte
 * @param {HTMLElement} el
 * @param {{color: string, onRouteHover: Function, onRouteDragStart: Function, onRouteDrag: Function}} options
 */
export function createRouteDrag(map, el, { color, onRouteHover, onRouteDragStart, onRouteDrag }) {
  // Nach dem Ziehen der Routenlinie meldet der Browser noch einen Klick (Maus ging über der Linie runter und
  // woanders hoch, also auf der Karte) – der darf keinen weiteren Zwischenstopp setzen
  let swallowClick = false;
  let routeDragging = false;
  function startRouteDrag(e) {
    const ev = e.originalEvent;
    if (ev.button !== 0 || ev.pointerType === 'touch' || ev.sourceCapabilities?.firesTouchEvents) return;
    const grab = { lat: e.latlng.lat, lon: e.latlng.lng };
    // Nachbarn des neuen Zwischenstopps für die Vorschau; null = hier lässt sich nichts einfügen
    const ends = onRouteDragStart(grab);
    if (!ends) return;
    ev.preventDefault(); // keine Textauswahl beim Ziehen
    // Läuft vor Leaflets eigenem mousedown-Handler (Map horcht früher am Container) – die Karte bleibt still
    map.dragging.disable();
    const x0 = ev.clientX, y0 = ev.clientY;
    const preview = L.polyline([], { interactive: false, color: color, weight: 4, opacity: 0.9, dashArray: '8 8' });
    const ghost = L.circleMarker([0, 0], { radius: 8, color: '#111827', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false });
    let cancelled = false;
    /** Vorschau weg; true, wenn wirklich gezogen wurde. */
    const stop = () => {
      if (!routeDragging) return false;
      routeDragging = false;
      el.classList.remove('route-dragging');
      preview.remove();
      ghost.remove();
      return true;
    };
    const move = m => {
      // Ein paar Pixel Zittern bleiben ein Klick (zeigt die Stelle im Höhenprofil)
      if (cancelled || (!routeDragging && Math.hypot(m.clientX - x0, m.clientY - y0) < 5)) return;
      if (!routeDragging) {
        routeDragging = true;
        onRouteHover(null);
        el.classList.add('route-dragging');
        preview.addTo(map);
        ghost.addTo(map);
      }
      const ll = map.mouseEventToLatLng(m);
      preview.setLatLngs([ends[0], ll, ends[1]].filter(Boolean).map(p => ('lng' in p ? p : [p.lat, p.lon])));
      ghost.setLatLng(ll);
    };
    const up = u => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.removeEventListener('keydown', key, true);
      map.dragging.enable();
      const moved = stop();
      if (!moved && !cancelled) return;
      // Der Klick, den der Browser gleich nach dem Loslassen meldet, gehört zum Ziehen
      swallowClick = true;
      setTimeout(() => { swallowClick = false; });
      if (moved) {
        const ll = map.mouseEventToLatLng(u);
        onRouteDrag(grab, { lat: ll.lat, lon: ll.lng });
      }
    };
    // Escape bricht ab, die Route bleibt wie sie war; das Loslassen danach setzt auch keinen Stopp
    const key = k => { if (k.key === 'Escape' && routeDragging) { k.stopPropagation(); cancelled = true; stop(); } };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    document.addEventListener('keydown', key, true);
  }

  return { start: startRouteDrag, active: () => routeDragging, swallowsClick: () => swallowClick };
}
