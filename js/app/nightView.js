/**
 * Übernachtungen einer Mehrtagestour: je Nacht Auswahlliste, Preis, Links und Menü (in der Tagesliste von
 * stagesView.js), dazu Marker und Popup der gewählten Unterkunft auf der Karte.
 */
import { STAY_TYPES, priceLabel, priceLink, websiteOf, AVAILABILITY_LABEL, shelterFacts, SHELTER_NOTE } from '../stays.js';
import { storage, formatKm, formatDayDate, osmNoteUrl } from '../utils.js';
import { state } from './state.js';
import { el, textLines, externalLink, linkButton, flashStatus, osmLinks, popupBox } from './dom.js';
import { map } from './mapView.js';
import { replanStops } from './pipeline.js';

const FIT_LABEL = { ok: 'im Budget', maybe: 'evtl. im Budget', over: 'über Budget' };

/** Marker der gewählten Unterkünfte für die Karte. */
export function stayMarkers(plan) {
  return plan.nights.filter(n => n.chosen).map(n => ({
    id: n.chosen.poi.id, lat: n.chosen.poi.lat, lon: n.chosen.poi.lon, icon: STAY_TYPES[n.chosen.poi.type].icon, popup: stayPopup(n),
    title: `${n.end ? 'Übernachtung am Ziel' : `Nacht ${n.index + 1}`}: ${n.chosen.poi.name || STAY_TYPES[n.chosen.poi.type].label}`,
  }));
}

/**
 * Eine Nacht: Auswahlliste der Unterkünfte, darunter Art, Preis und Umweg (Budget, Saison und veraltete Angaben
 * stehen als Badges am Tag, dayWarnings), „Preis prüfen“ und „Auf der Karte“. Seltenes (Webseite, Fehler melden,
 * Ausblenden) im Menü „⋯“, damit nicht unter jedem Tag fünf Links stehen.
 */
export function renderNight(night) {
  const box = document.createElement('div');
  box.className = 'night';
  const label = document.createElement('span');
  label.className = 'meta';
  label.textContent = night.end ? 'Übernachtung am Ziel' : `Übernachtung nach Tag ${night.index + 1}`;
  box.append(label);
  if (!night.options.length) {
    const none = document.createElement('span');
    none.className = 'meta over';
    none.textContent = 'Keine passende Unterkunft bis 3 km neben der Route – km pro Tag oder Unterkunftsarten anpassen.';
    box.append(none);
    return box;
  }
  const select = document.createElement('select');
  select.ariaLabel = label.textContent;
  for (const o of night.options) {
    const opt = document.createElement('option');
    opt.value = o.poi.id;
    opt.textContent = optionLabel(o);
    opt.selected = o === night.chosen;
    select.append(opt);
  }
  select.addEventListener('change', () => {
    state.stayChoices[night.index] = select.value;
    replanStops(); // Route durch die neue Unterkunft führen, Stopps neu planen
  });

  const c = night.chosen;
  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = `${STAY_TYPES[c.poi.type].label} · ${priceLabel(c.price)} · ${formatKm(c.offset)} neben der Route`
    + (c.open === 'open' ? ` · ${AVAILABILITY_LABEL.open}` : '')
    + (c.poi.type === 'shelter' && shelterFacts(c.poi) ? ` · ${shelterFacts(c.poi)}` : '');

  const links = document.createElement('div');
  links.className = 'links';
  links.append(...bookingLinks(night), linkButton('Auf der Karte', () => map.openStay(c.poi.id)), moreMenu(night));
  box.append(select, meta, links);
  return box;
}

/** Menü „⋯“ einer Nacht: Webseite, Fehler melden (Hinweis in OpenStreetMap), Ausblenden. */
function moreMenu(night) {
  const { poi } = night.chosen;
  const menu = el('details', 'more-menu');
  const summary = el('summary', '', '⋯');
  summary.setAttribute('aria-label', 'Weitere Aktionen zur Unterkunft');
  summary.title = 'Weitere Aktionen';
  const list = el('div', 'more-menu-list');
  const web = websiteLink(poi);
  if (web) list.append(web);
  list.append(externalLink('Fehler melden', osmNoteUrl(poi)),
    linkButton('Ausblenden', () => hideStay(night), 'Diese Unterkunft nicht mehr vorschlagen (z. B. existiert nicht oder bietet keine Übernachtung)'));
  menu.append(summary, list);
  // Schließen, wenn der Fokus das Menü verlässt (wie ein Ausklappmenü)
  menu.addEventListener('focusout', e => { if (!menu.contains(/** @type {Node} */ (e.relatedTarget))) menu.open = false; });
  return menu;
}

/** Link „Webseite“ einer Unterkunft (nur http/https; Shelter haben ihre Seite schon als „Infos & Buchung“) oder null. */
function websiteLink(poi) {
  const web = poi.type !== 'shelter' && websiteOf(poi);
  return web && /^https?:[/][/]/i.test(web) ? externalLink('Webseite', web) : null;
}

/** Eintrag der Auswahlliste, z. B. „🏨 Hotel Post 3★ · ca. 70–110 € · 0,8 km“. */
function optionLabel(o) {
  const t = STAY_TYPES[o.poi.type];
  const name = o.poi.name || t.label;
  return `${t.icon} ${name}${o.poi.tags.stars ? ` ${o.poi.tags.stars}★` : ''}${o.poi.count > 1 ? ` (${o.poi.count})` : ''} · ${priceLabel(o.price)} · ${(o.offset / 1000).toFixed(1)} km`
    + `${o.fit === 'over' ? ' · über Budget' : ''}${o.open === 'season' ? ' · Saison prüfen' : ''}${o.stale ? ' · evtl. veraltet' : ''}`;
}

function stayPopup(night) {
  const { poi, price, fit, offset } = night.chosen;
  const box = popupBox(`${STAY_TYPES[poi.type].icon} ${poi.name || STAY_TYPES[poi.type].label}`);
  box.append(...textLines([
    `${night.end ? 'Übernachtung am Ziel' : `Nacht ${night.index + 1}`} · ${formatDayDate(night.date)}`,
    `${STAY_TYPES[poi.type].label}${poi.tags.stars ? ` · ${poi.tags.stars}★` : ''} · ${(offset / 1000).toFixed(1)} km neben der Route`,
    `${priceLabel(price)} – ${FIT_LABEL[fit]}`,
    // Bei Unterkünften meist die Rezeptionszeiten – nur zeigen; fehlende sind keinen Hinweis wert
    ...(poi.tags.opening_hours ? [`Öffnungszeiten: ${poi.tags.opening_hours}`] : []),
    ...(poi.type === 'shelter' ? [shelterFacts(poi), SHELTER_NOTE].filter(Boolean) : []),
  ]), osmLinks(poi, popupLinks(night))); // Preis/Webseite + In OSM ansehen, Bearbeiten, Fehler melden
  return box;
}

/** „Preis prüfen“ (bei Sheltern „Infos & Buchung“) der gewählten Unterkunft → [Link]. */
function bookingLinks(night) {
  const { poi } = night.chosen;
  // Shelter: eine Seite für Infos und Buchung (oft udinaturen.dk), ohne Preissuche; ohne Seite und Namen kein Link
  if (poi.type === 'shelter') {
    const page = priceLink(poi, night);
    return page ? [externalLink('Infos & Buchung', page)] : [];
  }
  return [externalLink('Preis prüfen', priceLink(poi, night))];
}

/** Links im Karten-Popup einer Unterkunft: Preis prüfen und Webseite. */
function popupLinks(night) {
  const web = websiteLink(night.chosen.poi);
  return [...bookingLinks(night), ...(web ? [web] : [])];
}

/** Unterkunft nie wieder vorschlagen (z. B. existiert nicht, keine Übernachtung möglich) – wird mit dem Konto abgeglichen. */
function hideStay(night) {
  const { poi } = night.chosen;
  state.hiddenStays = [...new Set([...state.hiddenStays, poi.id])];
  storage.set('hiddenStays', state.hiddenStays);
  delete state.stayChoices[night.index]; // nächstbeste Unterkunft für diese Nacht wählen
  flashStatus(`„${poi.name || STAY_TYPES[poi.type].label}“ wird nicht mehr vorgeschlagen.`);
  replanStops();
}
