# DESIGN.md

Gestaltung von CycloRouter: Farben, Schrift, Abstände, Bausteine und die Regeln dahinter. Für alle, die an der Oberfläche arbeiten – Menschen wie KI-Assistenten.

**Maßgeblich ist der Code.** Die Werte stehen in [css/style.css](css/style.css), die Datenfarben in [js/surfaces.js](js/surfaces.js). Wer dort etwas ändert, zieht diese Datei nach. Aufbau und Verhalten der Ansichten beschreibt [CLAUDE.md](CLAUDE.md).

## Grundsätze

1. **Die Karte und die Route sind die Hauptsache.** Die Oberfläche ist hell oder dunkel neutral mit einer einzigen Akzentfarbe. Kräftige Farben gehören der Route, den Markern und der Aufschlüsselung.
2. **Eine Hauptaktion je Zustand.** Es gibt höchstens einen `button.primary` im sichtbaren Bereich. Alles andere ist ein normaler Knopf oder ein Textlink.
3. **Das Wichtigste zuerst.** Nach dem Berechnen klappt das Formular ein. Kennzahlen kommen zuerst, dann die Frage, ob die Strecke an einem Tag zu schaffen ist, dann der Export.
4. **Farbe trägt nie allein die Information.** Dazu kommt immer Form, Muster, Symbol oder Text.
5. **Am Handy mit einer Hand, am Lenker auf Armlänge.** Große Tippflächen, während der Fahrt große Schrift.
6. **Schlicht im Bau.** Systemschrift, reines CSS, keine Icon-Bibliothek, kein UI-Framework.

## Farben

### Oberfläche

Immer die Variable verwenden, nie den Hexwert.

| Variable | Hell | Dunkel | Wofür |
| --- | --- | --- | --- |
| `--bg` | `#f4f4f7` | `#121117` | Seitenhintergrund |
| `--panel` | `#ffffff` | `#1b1a22` | Panel, Dialoge, Menüs |
| `--surface` | `#f1f0f5` | `#25232e` | Kacheln, Listenzeilen, Felder, normale Knöpfe |
| `--text` | `#1c1b22` | `#ecebf2` | Text |
| `--muted` | `#6b6878` | `#9e9aae` | Nebentext, kleine Beschriftungen |
| `--border` | `#e2e0ea` | `#312e3c` | Trennlinien, Rahmen ohne Bedeutung |
| `--field-border` | `#8b8798` | `#75708a` | Rahmen von Eingabefeldern und Auswahl-Chips |
| `--accent` | `#6d28d9` | `#7c3aed` | Fläche mit weißer Schrift: Hauptknopf, gewählter Tag |
| `--accent-hover` | `#5b21b6` | `#6d28d9` | Hauptknopf unter der Maus |
| `--accent-soft` | `#ede9fe` | `#2e2546` | Gewählt oder unter der Maus, Statuszeile |
| `--accent-text` | `#6d28d9` | `#a78bfa` | Textlinks, Fokusrahmen |
| `--on-accent` | `#ffffff` | `#ffffff` | Schrift auf `--accent` |
| `--error-bg` / `--error-text` | `#fef2f2` / `#991b1b` | `#3b1518` / `#fca5a5` | Fehler, Löschen |
| `--warn-bg` / `--warn-text` | `#fef3c7` / `#9c4a08` | `#3a2a0c` / `#fbbf24` | Warnungen: Dunkelheit, Feiertag, Budget |
| `--route` | `#7c3aed` | `#7c3aed` | Zwischenstopps, Unterkünfte, Linie im Höhenprofil |

- **`--accent` ist für Flächen, `--accent-text` für Schrift und Linien.** Im Dunkeln sind das zwei verschiedene Farben, weil `--accent` als Text zu wenig Kontrast hätte.
- Das dunkle Schema steht **zweimal** in style.css: in der Media Query für die Systemeinstellung und unter `[data-theme="dark"]` für die Wahl in der App. Beide Blöcke gleich halten.
- `impressum.html` und `datenschutz.html` haben eine eigene, kleinere Palette in [css/legal.css](css/legal.css) und folgen nur der Systemeinstellung. Dort heißt die Kartenfläche `--surface`, nicht `--panel`.

**Kontraste** (berechnet aus den Werten oben):

| Paar | Hell | Dunkel | Mindestens |
| --- | --- | --- | --- |
| `--text` auf `--panel` | 17,1 | 14,6 | 4,5 |
| `--muted` auf `--panel` | 5,4 | 6,3 | 4,5 |
| `--muted` auf `--surface` | 4,8 | 5,7 | 4,5 |
| `--accent-text` auf `--panel` | 7,1 | 6,3 | 4,5 |
| `--on-accent` auf `--accent` | 7,1 | 5,7 | 4,5 |
| `--warn-text` auf `--warn-bg` | 5,6 | 8,3 | 4,5 |
| `--error-text` auf `--error-bg` | 7,6 | 8,5 | 4,5 |
| `--field-border` auf `--panel` | 3,5 | 3,7 | 3 |

`--muted` auf `--surface` ist im hellen Schema am knappsten: `--muted` nicht aufhellen.

### Karte

Auf der Karte gelten **feste Farben**, weil sie auch im dunklen Schema hell bleibt.

| Element | Farbe | Form |
| --- | --- | --- |
| Route einfarbig | `#e6007e` (Magenta, kommt in den Kartenstilen praktisch nicht vor) | 6 px, darunter weißer Halo 9 px und dunkle Kontur 12 px |
| Start | weiß mit Ring `#1c1b22` | Ring |
| Ziel | `#1c1b22` | Kreis mit weißer Flagge |
| Zwischenstopp | `--route` | Kreis mit Nummer |
| Verpflegung | weiß mit Rand `#111827` | Kreis mit Emoji |
| Trinkwasser | weiß mit Rand `#0072b2` | kleiner Kreis mit Emoji |
| Unterkunft | weiß mit Rand `--route` | abgerundetes Quadrat |
| Suchtreffer | weiß mit Rand `#6b7280` | gestrichelter Kreis |
| Öffnung unklar | `#b45309` | gestrichelter Rand und „?“ |
| Mehrere Orte | `#1c1b22` | dunkler Kreis mit Anzahl |
| Gesperrte Stelle | `#b3261e` | wie „Einfahrt verboten“, mit weißem Balken |
| Eigene Position | `#1d4ed8` | Punkt mit weißem Rand |
| Andere Strecke | `#111827` auf Weiß | gestrichelte Linie |

Standard ist der Kartenstil „CyclOSM ruhig“: dieselben Kacheln, per CSS blasser (`saturate(.45) brightness(1.06)`), damit die Route heraussticht.

### Daten (Aufschlüsselung)

Grundlage ist die Okabe-Ito-Palette. Sie bleibt bei Rot-Grün-Schwäche unterscheidbar. Balken, Kartenlinie, Höhenprofil und Legende nutzen dieselben Farben aus `CATEGORIES`.

| Untergrund | Farbe | Linie |
| --- | --- | --- |
| Asphalt/Beton | `#64748b` | durchgezogen |
| Pflaster | `#882255` | durchgezogen |
| Feiner Schotter | `#e6c300` | gestrichelt |
| Schotter | `#d55e00` | gestrichelt |
| Naturweg | `#009e73` | gestrichelt |
| Unbekannt | `#cbd5e1` | durchgezogen |

| Wegtyp | Farbe | Linie |
| --- | --- | --- |
| Radweg | `#0072b2` | durchgezogen |
| Straße mit Radspur | `#56b4e9` | durchgezogen |
| Hauptstraße | `#d55e00` | durchgezogen |
| Nebenstraße | `#f0e442` | durchgezogen |
| Wohn-/Anliegerstraße | `#94a3b8` | durchgezogen |
| Wirtschafts-/Feldweg | `#8c5a2b` | gestrichelt |
| Pfad/Fußweg | `#009e73` | gestrichelt |
| Fähre | `#882255` | gepunktet |
| Sonstiges | `#cbd5e1` | durchgezogen |

| Steigung | Farbe | Linie | Schraffur im Höhenprofil |
| --- | --- | --- | --- |
| Bergab (über 3 %) | `#56b4e9` | durchgezogen | – |
| Flach (bis 3 %) | `#cbd5e1` | durchgezogen | – |
| 3–6 % | `#f0e442` | durchgezogen | weit |
| 6–10 % | `#d55e00` | gestrichelt | mittel |
| über 10 % | `#882255` | gepunktet | dicht |

Eine neue Kategorie braucht genug Abstand zu allen anderen Farben **derselben** Einteilung, geprüft mit simulierter Protanopie und Deuteranopie. Unbefestigtes bekommt immer eine Strichelung.

## Schrift

`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` – keine Webfonts. Grundgröße 0,875 rem, Zeilenhöhe 1,45.

| Größe | Gewicht | Wofür |
| --- | --- | --- |
| 2 rem | 800 | Entfernung bis zum Abbiegen (Losfahren) |
| 1,25 rem | 700 | App-Name, Kopf der Einstellungen, Fahranweisung |
| 1,125 rem | 700 | Überschrift im Dialog, App-Name am Handy |
| 1,0625 rem | 700 | Kennzahlen |
| 1 rem | 700 | Abschnitte in den Einstellungen |
| 0,875 rem | 400 | Fließtext; mit 600 als Feldname im Formular |
| 0,8125 rem | 400–600 | Listen, Legende, Textlinks |
| 0,75 rem | 400–600 | Hinweise, Nebenzeilen, kleine Beschriftungen |

- Größen in `rem`, **nie unter 0,75 rem**. Ausnahme sind Emojis und Ziffern in Kartenmarkern (feste Pixelmaße) und der Druck (`pt`).
- Zahlen, die sich ändern oder untereinander stehen: `font-variant-numeric: tabular-nums`.
- Auf Touch-Geräten haben Eingabefelder mindestens 16 px, sonst zoomt iOS beim Antippen.

## Abstände und Aufbau

- **Schritte:** 4, 6, 8, 10, 12, 14, 16 und 20 px. Üblich sind 4–6 px in Listen, 8 px zwischen Knöpfen, 10–14 px zwischen Gruppen, 16 px Panelrand und 20 px Dialogrand.
- **Rechner:** links das Panel mit 22,5 rem, rechts die Karte, darunter das Höhenprofil (160 px).
- **Handy (bis 800 px, der einzige Layout-Umbruch):** Die Karte füllt den Bildschirm, das Panel liegt als Blatt darüber. Es hat drei Stufen: Kurz, Halb und Voll. Die Hauptaktionen kleben am unteren Rand. Notch und Home-Leiste über `env(safe-area-inset-*)` freihalten.
- **Touch** (`pointer: coarse`) ist getrennt vom Layout geregelt: größere Tippflächen auch auf dem Tablet.
- Ergebnisbereiche trennt eine Linie (`1px solid var(--border)`) mit 12 px Luft, keine Karte in der Karte.

## Formen und Tiefe

| Radius | Wofür |
| --- | --- |
| 6 px | kleine Teile im Inneren: Vorschläge, Balken, Tooltip |
| 8 px | Standard: Knöpfe, Felder, Kacheln, Listenzeilen, Statuszeile |
| `--radius` (10 px) | Blöcke mit eigenem Hintergrund: Warnblock, Fahrtafel |
| 12 px | Dialoge, Gefahrenbereich |
| 16 px | obere Ecken des Handy-Blatts |
| 999 px | Chips, Badges |

Schatten sind sparsam: `--shadow` für alles, was über dem Panel liegt (Vorschläge, Menüs, Dialoge, gewählter Umschalter). Marker und Tafeln auf der Karte haben eigene, kräftigere Schatten, weil der Untergrund unruhig ist.

## Bausteine

| Baustein | Klasse | Regeln |
| --- | --- | --- |
| Hauptknopf | `button.primary` | Akzentfläche, einer je Zustand |
| Knopf | `button` | `--surface` mit Rahmen, unter der Maus Akzentrahmen |
| Textlink | `.link-btn` | Nebenaktionen („Ändern“, „+ Zwischenstopp“) |
| Gefährlich | `button.danger`, `.link-btn.danger-link` | Löschen nie gleichrangig neben Speichern |
| Symbolknopf | `.icon-btn` | 38 px, bei Touch 44 px; braucht `aria-label` |
| Umschalter | `.segmented` | 2–4 gleichrangige Möglichkeiten, eine gilt |
| Umschalter mit Häkchen | `.segmented.checked` | in den Einstellungen |
| Auswahl-Chips | `.segmented.chips` | Fahrradtyp: eine gilt, mit „✓“ und Akzentrand |
| Filter-Chips | `.chips` | an/aus (`aria-pressed`), z. B. „Entlang der Route finden“ |
| Kennzahl | `.stats > div` | Beschriftung klein oben, Wert fett darunter |
| Listenzeile | `button.row` in `li` | ganze Zeile anklickbar, unter der Maus `--accent-soft` |
| Hinweiszeile | `ul.facts > li` | Emoji links per CSS, Text rechts |
| Badge | `.badge`, `.badge.warn` | kurze Hinweise an einem Tag |
| Statuszeile | `.status`, `.loading`, `.error` | was gerade läuft oder schiefging |
| Dialog | `<dialog>` | höchstens 420 px, Einstellungen 480 px mit festem Kopf und Fuß |

Vorhandene Bausteine wiederverwenden, bevor eine neue Klasse entsteht. Die Helfer dafür stehen in [js/app/dom.js](js/app/dom.js).

### Zustände

- **Maus darüber:** Akzentrahmen bei Knöpfen, `--accent-soft` bei Zeilen.
- **Tastaturfokus:** 2 px `--accent-text` mit 2 px Abstand, auf der Karte 3 px. Nie entfernen, ohne ihn zu ersetzen.
- **Gewählt:** Fläche **und** ein zweites Merkmal (Häkchen, Schatten oder fetter Text).
- **Gesperrt:** Deckkraft etwa 0,5; der Grund steht möglichst als Hinweis daneben.
- **Laden:** Kreisel in der Statuszeile, dazu was gerade passiert. Die Route bleibt schon benutzbar, während Stopps noch gesucht werden.

## Symbole und Logo

- **Bedienung:** Inline-SVG im 24er-Raster, nur Linien (`stroke: currentColor`, Stärke 2, runde Enden), 18 px groß.
- **Inhalte:** Emoji für Orte und Hinweise (☕ 🛒 🚆 🌙). In Hinweiszeilen kommen sie aus dem CSS mit leerem Alternativtext (`content: "🚲" / ""`), damit Screenreader sie nicht vorlesen.
- **Logo:** Fahrrad als Linienzeichnung in `--accent`. Das App-Icon zeigt es weiß auf einem Verlauf von `#7c3aed` nach `#5b21b6`. Das ist der einzige Verlauf im ganzen Auftritt.

## Bewegung

Kaum und nur mit Zweck: Blatt und Kartenleiste 0,25 s, Aufklapp-Pfeil 0,15 s, Ladekreisel 0,8 s je Umdrehung. Mit `prefers-reduced-motion` entfallen die Übergänge, der Kreisel dreht langsam (3 s). Neue Kartensprünge bekommen `motion()` aus map.js.

## Sprache

- Deutsch, geduzt, kurz: „Setze einen oder mehrere Zwischenstopps“.
- Knöpfe sagen, was passiert: „GPX exportieren“, „Route löschen“, nicht „OK“.
- Fehlermeldungen nennen den **wahrscheinlichen Grund** und den **nächsten Schritt**, keine Fachbegriffe ohne Erklärung.
- Anführungszeichen „so“, Gedankenstrich mit Leerzeichen – so, Auslassung mit „…“.
- Zahlen im deutschen Format über die Helfer in utils.js: „1.137 m“, „19,4 km“, „17 h 14 min“.

## Barrierefreiheit

Ziel: keine Verstöße in axe-core, hell und dunkel, und alles mit der Tastatur bedienbar.

- Text mindestens 4,5 : 1, Rahmen von Feldern und Fokus mindestens 3 : 1.
- Ziele mindestens 24 px, auf Touch-Geräten 44 px für die wichtigen Knöpfe. Kleine Marker haben eine größere, unsichtbare Trefferfläche.
- Anklickbares ist ein `<button>` oder ein Link, nie ein `<div>` oder `<li>`.
- Der Windows-Kontrastmodus (`forced-colors`) hat eigene Regeln am Ende von style.css. Neue gewählte Zustände und Farbflächen mit Bedeutung dort ergänzen.

## Druck (Roadbook)

Schwarz auf Weiß, Schrift in `pt`, 15 mm Rand. Tage und Tabellenzeilen werden nicht über Seiten getrennt. Die Schraffur macht die Steigung auch ohne Farbe lesbar.

## Checkliste für Änderungen

- [ ] Nur Variablen verwendet; feste Farben nur auf der Karte, bei Daten und im Druck
- [ ] Hell **und** dunkel angesehen, neue Variable in **beiden** dunklen Blöcken ergänzt
- [ ] Bei 390 px und am Rechner angesehen, im Blatt alle drei Stufen
- [ ] Mit Tastatur bedient, Fokus sichtbar
- [ ] Ohne Farbe verständlich
- [ ] Höchstens eine Hauptaktion sichtbar
- [ ] `npm run check` und `npm test -- a11y keyboard`

## Offene Punkte

Kleine Uneinheitlichkeiten im heutigen Stand. Beim nächsten Anfassen angleichen, nicht nachahmen:

- Radien von 9 px (Umschalter, Formularzeile) und fest eingetragene 10 px neben `--radius`.
- Zwei fast gleiche Dunkeltöne auf der Karte: `#1c1b22` und `#111827`.
- Das Violett der Route steht als `--route`, die Linie auf der Karte ist aber Magenta (`ROUTE_COLOR` in map.js). Der Name `--route` führt deshalb leicht in die Irre.
