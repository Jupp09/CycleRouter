/**
 * Einstieg der App. Die eigentliche Logik liegt in js/app/:
 *
 *   state.js          Zustand, abgeleitete Werte, Ereignisse ('route', 'start', 'stages', 'account')
 *   dom.js            Elementzugriff, Statuszeile, Rückfrage-Dialog
 *   mapView.js        Karte, Höhenprofil, Routenlinie, Marker
 *   pipeline.js       Berechnungsablauf (Grundroute → Mehrtagestour → Verpflegungsstopps)
 *   controls.js       Fahrrad, Modus, Dienst, Distanz …
 *   waypoints.js      Start/Ziel, Zwischenstopps, Kartenklick, Marker verschieben
 *   blocksView.js     gesperrte Stellen (Baustellen …), um die die Route herumführt
 *   resultsView.js    Kennzahlen, Tageslicht, Untergrund/Wegtyp, Routenname
 *   weatherView.js    Wetter und Wind entlang der Route
 *   supplyView.js     Verpflegungsstopps, Regionen, Feiertage
 *   alongView.js      „Entlang der Route finden“
 *   stagesView.js     Mehrtagestouren (dazu stageDialog.js, nightView.js, staySettings.js)
 *   exportView.js     GPX teilen/herunterladen
 *   alternativesView.js  andere Strecken zum selben Ziel (A→B)
 *   roadbookView.js   Roadbook drucken
 *   importView.js     GPX-Datei öffnen
 *   history.js        Rückgängig und Wiederholen
 *   routesView.js     gespeicherte Routen, „Meine Routen“, Teilen-Links
 *   linkView.js       Route als Link in der Adresse (#v=1&…), ohne Konto
 *   planView.js       Eingaben nach dem Berechnen zu einer Zeile einklappen
 *   sheetView.js      Handy: Panel als Blatt über der Karte (drei Stufen)
 *   accountView.js    Anmelden, Passwort, Konto löschen, Einstellungs-Abgleich
 *   homeView.js       Heimatadresse und Vorrat auf dem Server
 *   settingsDialog.js Einstellungsdialog
 *   rideView.js       „Losfahren“: Navigation im Browser (js/navigation.js)
 *
 * Die Module hängen beim Laden nur ihre Ereignis-Handler an; Aufrufe zwischen ihnen passieren erst in
 * diesen Handlern. Deshalb sind die gegenseitigen Importe (z. B. pipeline ↔ waypoints) unproblematisch.
 */
import './errorReport.js'; // zuerst: meldet auch Fehler, die die übrigen Module beim Start werfen
import { syncUi } from './app/controls.js';
import './app/waypoints.js';
import './app/blocksView.js';
import './app/resultsView.js';
import './app/weatherView.js';
import './app/supplyView.js';
import './app/alongView.js';
import './app/stagesView.js';
import './app/exportView.js';
import './app/alternativesView.js';
import './app/roadbookView.js';
import './app/importView.js';
import './app/history.js';
import './app/routesView.js';
import './app/planView.js';
import './app/sheetView.js';
import { openLinkFromUrl } from './app/linkView.js';
import { initAccount } from './app/accountView.js';
import { initHome } from './app/homeView.js';
import './app/settingsDialog.js';
import './app/feedbackView.js';
import './app/feedbackAdminView.js';
import './app/statusView.js';
import './app/rideView.js';

syncUi();

// Offline-Start: Service Worker (sw.js) anmelden – der Browser erlaubt das nur über HTTPS oder auf localhost.
// Beim ersten Besuch hat die Seite ihre Dateien geladen, bevor er zuständig war: Dann bekommt er einmal die
// Liste der geladenen Dateien, damit schon der nächste Start ohne Netz gelingt.
if ('serviceWorker' in navigator) {
  const first = !navigator.serviceWorker.controller;
  window.addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url));
      if (!first) return;
      const { active } = await navigator.serviceWorker.ready;
      const urls = [location.origin + '/', new URL('../manifest.webmanifest', import.meta.url).href,
        ...performance.getEntriesByType('resource').map(e => e.name)];
      active?.postMessage({ type: 'precache', urls: [...new Set(urls)] });
    } catch { /* ohne Service Worker läuft die App wie bisher, nur nicht offline */ }
  });
}
initHome();   // Heimatadresse als Standard-Startort
openLinkFromUrl(); // Route aus der Adresse (#v=1&…) – nach initHome, damit der Link den Start überschreibt
initAccount(); // Konto, Einstellungs-Abgleich, geteilter Link (?route=…)
