/**
 * Gesperrte Stellen: Baustelle oder unangenehme Straße auf der Karte antippen, und die Route führt herum. Sie gelten
 * für alle Routen, bleiben gespeichert und werden mit dem Konto abgeglichen (`blocks` in SYNC_KEYS).
 *
 * „Stelle sperren“ (Knopf auf der Karte, auch unter „Mehr Optionen“) schaltet in den Auswahlmodus: Der nächste
 * Kartenklick setzt die Sperre statt eines Wegpunkts. Ohne Maus geht es über „Kartenmitte sperren“, die Karte lässt
 * sich dafür mit den Pfeiltasten verschieben. Größe und Aufheben im Popup der Sperre und in der Liste.
 *
 * Sperren aus einem geöffneten Link (`shared`, linkView.js) gelten nur dort und werden nicht als eigene gespeichert.
 */
import { BLOCK_RADII, DEFAULT_RADIUS, MAX_BLOCKS, blocksOnRoute, cleanBlocks, sameBlock } from '../routing/blocks.js';
import { reverse } from '../geocode.js';
import { announce } from '../announce.js';
import { storage, formatM } from '../utils.js';
import { state, on } from './state.js';
import { $, ui, el, span, linkButton, popupBox, textLines, setStatus, flashStatus } from './dom.js';
import { map, pickPoint } from './mapView.js';
import { rerouteCurrent } from './waypoints.js';
import { checkpoint } from './history.js';
import { syncUi } from './controls.js';
import { setSheet, sheetState } from './sheetView.js';

const nameOf = b => b.label?.split(',')[0] || `${b.lat.toFixed(4)}, ${b.lon.toFixed(4)}`;

/** Liste übernehmen, speichern (ohne die aus einem Link) und anzeigen – ohne neu zu berechnen. */
export function setBlocks(list) {
  state.blocks = list;
  storage.set('blocks', cleanBlocks(list.filter(b => !b.shared)));
  render();
}

/** Sperren aus einem Link zusätzlich zu den eigenen; steht dieselbe Stelle schon da, bleibt die eigene. */
export function addSharedBlocks(list) {
  const extra = cleanBlocks(list).filter(b => !state.blocks.some(o => sameBlock(o, b)));
  if (extra.length) setBlocks([...state.blocks, ...extra.map(b => ({ ...b, shared: true }))].slice(0, MAX_BLOCKS));
}

function change(label, list) {
  checkpoint(label);
  setBlocks(list);
  // Bis die neue Route da ist, nichts über die alte sagen; scheitert die Berechnung, gilt der Hinweis wieder
  $('#block-hint').hidden = true;
  Promise.resolve(rerouteCurrent()).then(() => { if (!ui.status.classList.contains('loading')) renderHint(); });
}

function addBlock(point) {
  const [block] = cleanBlocks([{ ...point, radius: DEFAULT_RADIUS }]);
  if (state.blocks.some(b => sameBlock(b, block))) return;
  change('Stelle gesperrt', [...state.blocks, block]);
  map.openBlock(state.blocks.length - 1);
  if (!state.route) flashStatus('Stelle gesperrt – neue Routen führen herum.');
  else announce('Stelle gesperrt');
  // Am selben Objekt nachtragen: Der Verlauf (Rückgängig) hält dieselbe Sperre
  reverse(block).then(label => {
    block.label = label;
    if (!state.blocks.includes(block)) return;
    setBlocks(state.blocks);
    if (!$('#block-hint').hidden) renderHint();
  });
}

function removeBlock(block) {
  change('Sperre aufgehoben', state.blocks.filter(b => b !== block));
  announce('Sperre aufgehoben');
}

function resizeBlock(block, radius) {
  const { shared, ...own } = block; // selbst geändert → eigene Sperre
  change('Größe der Sperre geändert', state.blocks.map(b => (b === block ? { ...own, radius } : b)));
}

// ---------- Auswahlmodus ----------

let opener = null;

function startPicking(from) {
  if (state.blocks.length >= MAX_BLOCKS) {
    setStatus(`Mehr als ${MAX_BLOCKS} gesperrte Stellen gehen nicht – bitte erst welche aufheben.`, 'error');
    return;
  }
  opener = from;
  if (sheetState()) setSheet('peek'); // Handy: Karte frei machen
  $('#block-panel').hidden = false;
  map.setPicking(true);
  pickPoint(point => { stopPicking(); addBlock(point); });
  $('#block-center').focus({ preventScroll: true });
  announce('Stelle auf der Karte wählen, die gesperrt werden soll');
}

function stopPicking() {
  if ($('#block-panel').hidden) return;
  const inside = $('#block-panel').contains(document.activeElement);
  $('#block-panel').hidden = true;
  map.setPicking(false);
  pickPoint(null);
  if (inside) (opener?.offsetParent ? opener : $('#map')).focus({ preventScroll: true });
}

map.onBlockButton(button => { if ($('#block-panel').hidden) startPicking(button); else stopPicking(); });
$('#btn-add-block').addEventListener('click', e => startPicking(e.currentTarget));
$('#block-center').addEventListener('click', () => { stopPicking(); addBlock(map.center()); });
$('#block-cancel').addEventListener('click', stopPicking);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#block-panel').hidden && !document.querySelector('dialog[open]')) { e.preventDefault(); stopPicking(); }
});

// ---------- Anzeige ----------

/** Auswahl der Größe; `name` für Screenreader */
function radiusSelect(block, name) {
  const select = el('select');
  select.setAttribute('aria-label', `Größe der Sperre: ${name}`);
  for (const r of BLOCK_RADII) {
    const option = el('option', '', `${formatM(r)} Umkreis`);
    option.value = String(r);
    option.selected = r === block.radius;
    select.append(option);
  }
  select.addEventListener('change', () => {
    const i = state.blocks.indexOf(block);
    const inPopup = !!select.closest('.leaflet-popup');
    resizeBlock(block, Number(select.value));
    // Liste und Popup sind neu gebaut: dort weitermachen, wo man war
    if (inPopup) map.openBlock(i);
    else $('#block-list').children[i]?.querySelector('select')?.focus();
  });
  return select;
}

function blockPopup(block) {
  const box = popupBox('⛔ Gesperrte Stelle');
  const links = el('div', 'links');
  links.append(linkButton('Sperre aufheben', () => { map.closePopup(); removeBlock(block); }));
  box.append(...textLines([nameOf(block), block.shared ? 'Aus dem geöffneten Link, nicht als eigene Sperre gespeichert.' : 'Gilt für alle Routen.']),
    radiusSelect(block, nameOf(block)), links);
  return box;
}

function render() {
  map.setBlocks(state.blocks.map(b => ({ ...b, title: `Gesperrte Stelle: ${nameOf(b)}`, popup: blockPopup(b) })));
  $('#block-list').replaceChildren(...state.blocks.map((b, i) => {
    const li = el('li');
    const name = linkButton(nameOf(b), () => { if (sheetState()) setSheet('peek'); map.openBlock(i, true); }, 'Auf der Karte zeigen');
    const remove = linkButton('Aufheben', () => {
      removeBlock(b);
      ($('#block-list').children[Math.min(i, state.blocks.length - 1)]?.querySelector('button') ?? $('#btn-add-block')).focus();
    });
    remove.setAttribute('aria-label', `Sperre aufheben: ${nameOf(b)}`);
    li.append(name, radiusSelect(b, nameOf(b)), remove);
    return li;
  }));
  syncUi(); // Anzahl in der Überschrift von „Mehr Optionen“
}

/** Hinweis im Ergebnis, wenn die Route trotzdem durch eine Sperre führt (Gründe: js/routing/blocks.js). */
function renderHint() {
  const r = state.route;
  const hit = r ? blocksOnRoute(r.coords, state.blocks) : [];
  const box = $('#block-hint');
  box.hidden = !hit.length;
  if (!hit.length) return;
  const inside = hit.some(b => r.waypoints.some(p => !p.anchor && blocksOnRoute([[p.lat, p.lon], [p.lat, p.lon]], [b]).length));
  const why = inside ? 'Start, Ziel oder ein Stopp liegt darin.'
    : r.track || r.origin?.track || r.base?.track ? 'Eine importierte Strecke wird nicht umgeleitet.'
      : 'Neu berechnen oder die Größe der Sperre anpassen.';
  box.replaceChildren(span('', `Führt durch ${hit.length === 1 ? `eine gesperrte Stelle (${nameOf(hit[0])})` : `${hit.length} gesperrte Stellen`}: ${why}`));
}

on('route', renderHint);
render();
