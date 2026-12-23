# CycloRouter

Routenplaner für **Rennrad**, **Gravelbike**, **Trekking** (Trekking-, Touren- und Alltagsrad) und **E-Bike** (Pedelec bis 25 km/h) auf Basis von OpenStreetMap. In den Einstellungen lässt sich festlegen, welche Fahrradtypen und Routenarten die Umschalter zeigen.

- **A → B** – Route zwischen Start und Ziel
- **Distanz** – Start + Wunschdistanz, das Ziel wird automatisch gewählt
- **Rundkurs** – Schleife mit Wunschdistanz zurück zum Start; mit der Einstellung „Rundkurs nach: Fahrzeit“ stattdessen mit Wunschfahrzeit (z. B. 2 h reine Fahrzeit – die Länge ergibt sich aus Tempo und Anstiegen)
- **Losfahren (am Handy):** Navigation direkt im Browser – nächster Hinweis groß mit Entfernung (bei Valhalla und OpenRouteService mit Straßenname), Rest und Ankunft, Ansagen „In 200 Metern links abbiegen“ (nur mit einer Stimme, die auf dem Gerät läuft, sonst über den Screenreader), Hinweis beim Verlassen der Route mit gestrichelter Linie zurück und „Neu berechnen“ (Weg vom Standort zurück auf die Route, etwas weiter vorn; nach 20 s neben der Route einmal von selbst; die geplante Route mit Stopps und Unterkünften bleibt, wie sie ist), falsche Richtung, Stopps und Wasser. Der Standort bleibt im Browser – nur zum Neuberechnen geht die aktuelle Position als Startpunkt an den Routing-Dienst. Läuft, solange die Seite offen und der Bildschirm an ist (die App hält ihn wach, wo der Browser das erlaubt) – Navigation bei gesperrtem Bildschirm braucht später eine eigene App
- **GPX-Export** inkl. Höhendaten
- **Route als Link, ohne Konto:** Die Adresse enthält die Route (hinter „#“, wird nie an den Server geschickt). „Link teilen“ kopiert sie bzw. öffnet am Handy das Teilen-Menü; wer den Link öffnet, bekommt dieselbe Route – auch denselben Rundkurs. Neuladen und Lesezeichen behalten die Route. Angemeldet erzeugt „Link teilen“ wie bisher den zurückziehbaren Konto-Link, der auch importierte GPX-Strecken kann
- **Offline-Start:** Die installierte App startet auch ohne Netz. Angemeldet zeigt „Meine Routen“ den zuletzt geladenen Stand; öffnen lassen sich die auf dem Gerät schon geöffneten Routen und die 20 zuletzt geänderten – mit Höhenprofil, Steigungen und Roadbook. Neue Routen, Ortssuche, Stopps, Wetter und der Kartenhintergrund brauchen Netz. Beim Abmelden wird das Gemerkte gelöscht
- **Karte:** Standard ist ein blasser CyclOSM-Stil („CyclOSM ruhig“), auf dem die Route deutlich heraussticht; CyclOSM in voller Farbe, OpenStreetMap, OpenTopoMap und Satellit bleiben wählbar. Eine neue Route füllt die Karte; Marker nennen im Tooltip, dass man sie ziehen kann
- **Aufgeräumtes Panel:** Oben ein Satz, worum es geht (bis zur ersten Route). Nach dem Berechnen klappen die Eingaben zu einer Zeile („A → B · Köln → Bonn · Trekking · Ändern“) zusammen, das Ergebnis steht oben. „Stopps unterwegs“ bündelt Verpflegungsstopps, Trinkwasser und „Entlang der Route finden“. Rückgängig, Wiederholen und „GPX“ (Datei öffnen) in der Kopfzeile; im Formular erst wohin, dann Fahrrad (als Auswahl mit eigener Überschrift), optional die Abfahrt – dann zeigt das Ergebnis gleich Ankunft und Tageslicht –, bei Distanz und Rundkurs zuletzt „Route erstellen“; Verkehr, EuroVelo, „Fähren meiden“ und Routing-Dienst unter „Mehr Optionen“; unter „GPX exportieren“ der FIT-Kurs für Radcomputer (Garmin, Wahoo, Hammerhead): Verpflegung, Wasser, Übernachtungen, Zwischenstopps und Abbiegungen (von BRouter, Valhalla und OpenRouteService, bei den beiden letzten mit Straßenname) kommen als Kurspunkte mit, die das Gerät unterwegs ansagt; bei Mehrtagestouren auch je Tag (zugeklappt zeigt die Überschrift, was vom Standard abweicht)
- **Handy-Layout:** Die Karte füllt den Bildschirm, das Panel liegt als Blatt darüber (Stufen Kurz / Halb / Voll; am Griff ziehen oder ihn antippen). Halb offen sind Start und Ziel ohne Scrollen sichtbar; bei Distanz und Rundkurs bleibt „Route erstellen“ unten im Blatt stehen, auch wenn das Formular weiter reicht; nach dem Berechnen fährt das Blatt von selbst auf „Kurz“ (Distanz, Höhenmeter und Fahrzeit, bei zu wenig Tageslicht ein kurzer Hinweis, darüber das Höhenprofil), die Route liegt frei auf der Karte; „GPX“ und – solange angeboten – „Mehrtagestour planen“ stehen fest am unteren Rand des Blatts; „Details“ und „Ändern“ öffnen das Blatt ganz
- **Übersichtliches Ergebnis:** Distanz, Höhenmeter und reine Fahrzeit auf einen Blick, mit festgelegter Abfahrt auch die Ankunft (inkl. Pausen, bei späterem Tag mit Wochentag); direkt darunter, ob die Route an einem Tag zu schaffen ist – reicht das Tageslicht nicht, erscheint der Hinweis hervorgehoben zusammen mit „Als Mehrtagestour planen“; darunter die übrigen Hinweise (Radfernwege, Bahnhof am Ziel, Wetter, Wind) als Liste mit Symbolen, bei passendem Wind ein Knopf „Rundkurs gegen den Wind starten“; die Aufschlüsselung lässt Zeilen unter 50 m weg; „GPX exportieren“ direkt darunter; Roadbook, Teilen, Speichern und Löschen gebündelt unter „Route weiterverwenden“. Das Höhenprofil passt seine Achse an die Daten an (flache Strecken 0–20 m)
- **Feedback geben:** Fehler melden, Vorschläge machen oder Kritik äußern – am Ende des Panels und in den Einstellungen (nur mit Server-Datenbank). Freiwillig dazu: eine E-Mail für Rückfragen, technische Angaben (Browser, Bildschirm, letzte Fehlermeldungen ohne Ortsangaben) und der Link zur geplanten Route; „Was wird gesendet?“ zeigt vorher genau, was mitgeht. Antworten kommen in der App an („Neue Antwort auf dein Feedback“ oben im Panel) – angemeldet über das Konto, sonst im selben Browser. Verwalten (lesen, antworten, als erledigt markieren, löschen) können Konten in `ADMIN_USERS` (.env) unter Einstellungen → Verwaltung → „Feedback verwalten“. Auf Wunsch kommt bei jeder neuen Rückmeldung eine E-Mail (nur Nummer und Art, kein Inhalt, mit Link direkt in die Verwaltung): SMTP-Zugang und Empfänger in der `.env` (siehe `.env.example`), prüfen mit `npm run mail:test`. Impressum und Datenschutzerklärung (`impressum.html`, `datenschutz.html`, verlinkt am Ende des Panels): Name, Anschrift und Kontakt kommen aus der `.env` (`IMPRESSUM_*`, `HOSTER_LOG_DAYS`, siehe `.env.example`), damit sie nicht im öffentlichen Repo stehen; `npm run check:live` meldet fehlende Angaben. Erledigtes Feedback wird 12 Monate nach dem Erledigen gelöscht, mit einem Konto sofort. Daneben zeigt „Serverstatus“ den Betrieb: Stand des Europa-Auszugs, Antwortzeiten und Abbrüche des eigenen BRouters, mit welchem Dienst die Routen berechnet wurden (Anteil der Ausweichrouten über Valhalla, zu lange Strecken) und die Browserfehler – bisher stand das nur im Server-Log. Die Zahlen reichen 7 Tage zurück und überstehen Neustarts (`cache/status.json`); die Browser melden dafür je Route nur den Dienst und die Dauer, keine Orte. Gespeichert wird in der Datenbank (Tabelle `feedback`); auf dem Server auch mit `npm run feedback` (`-- --all` auch erledigte, `-- --done 12` als erledigt markieren, `-- --delete 12` löschen). Höchstens 5 Meldungen je Anschluss und Stunde
- **Roadbook drucken:** eine Übersicht zum Ausdrucken oder als PDF – je Tag Länge, Anstieg, Abfahrt und Ankunft, Tageslicht, das Höhenprofil des Tages (nach Steigung gefärbt und schraffiert, also auch schwarz-weiß lesbar), größte Anstiege, eine Tabelle der Verpflegungsstopps, Zwischenstopps und Trinkwasserstellen mit Ankunftszeit und Öffnungszeiten sowie die Unterkunft mit Preis, Telefon und Webseite. Die installierte App auf iPhone und iPad hat keinen Druckdialog; dort zeigt „Roadbook anzeigen“ die Übersicht am Bildschirm, gedruckt wird in Safari
- **GPX-Import:** eine vorhandene Strecke öffnen („GPX-Datei öffnen“ oder Datei auf die Karte ziehen) und Verpflegungsstopps, Trinkwasser, Unterkünfte und Wetter entlang davon planen. Die Datei wird im Browser gelesen und verlässt das Gerät nicht. Der importierte Weg bleibt erhalten: Nur die kurzen Abstecher zu Stopps, Unterkünften und Zwischenstopps werden berechnet. Untergrund und Wegtyp sind für den importierten Weg unbekannt; wer Start oder Ziel verschiebt und danach neu berechnet, bekommt eine gewöhnliche Route
- Höhenprofil, Höhenmeter, geschätzte Fahrzeit – Maus über die Routenlinie (am Handy: antippen) zeigt die Stelle im Höhenprofil mit km, Höhe, Untergrund und Steigung, und umgekehrt
- **Steigungen:** Aufschlüsselung nach Steigungsklassen (bergab, flach, 3–6 %, 6–10 %, über 10 %) – im Höhenprofil farbig und schraffiert, auf Wunsch auch auf der Routenlinie – und die Liste der größten Anstiege mit Höhenmetern, Länge und Steigung; ein Klick zeigt den Anstieg auf der Karte ([js/climbs.js](js/climbs.js))
- **Entlang der Route finden:** Café, Restaurant, Bäckerei, Supermarkt, Tankstelle, dazu **Fahrradladen, Reparaturstation, Luftpumpe** und **Bahnhöfe** (bis 3 km, als Ausstieg) – fürs E-Bike auch **Ladestationen**. Bei A → B nennt die App den nächsten Bahnhof am Ziel für die Rückfahrt
- **Tageslicht:** Sonnenauf- und -untergang am Start und Ziel, lokal berechnet ([js/sun.js](js/sun.js)). Mit festgelegter Abfahrt (Verpflegungsstopps oder Mehrtagestour) warnt die App, wenn ein Teil der Fahrt im Dunkeln liegt – geht die Fahrt über Nacht, mit Ankunftstag und den Dunkelstunden aller Nächte zusammen; bei Mehrtagestouren je Tag; sonst zeigt sie den hellen Tag heute
- **Wetter und Wind** entlang der Route zur geschätzten Ankunftszeit ([js/weather.js](js/weather.js), Daten von [Open-Meteo](https://open-meteo.com/)): Temperatur, Regenwahrscheinlichkeit und ob der Wind von vorn oder hinten kommt – als Zusammenfassung (bei Mehrtagestouren je Tag) und je Abschnitt von etwa 10 km. Ohne festgelegte Abfahrt gilt „jetzt“; die Vorhersage reicht 16 Tage. Bei Rundkurs und Distanz schlägt die App vor, die Route günstiger in den Wind zu legen (Rundkurs dorthin, woher der Wind kommt: Rückenwind auf dem Rückweg). Der Wind ändert die geschätzte Fahrzeit nicht. An Open-Meteo gehen nur auf 0,1° gerundete Orte
- Aufschlüsselung nach **Untergrund** (Asphalt, Pflaster, Schotter …) und **Wegtyp** (Radweg, Hauptstraße, Wirtschaftsweg …) mit km und %, optional als Einfärbung der Route und als Farbband im Höhenprofil ([js/surfaces.js](js/surfaces.js))
- Marker verschiebbar – die Route wird neu berechnet
- **Route ziehen** (Maus): Die Linie an einer Stelle packen und woanders hinziehen – dort entsteht ein Zwischenstopp im gepackten Teilstück, und die Route wird darüber neu berechnet (wie bei brouter-web). Eine gestrichelte Vorschau zeigt den neuen Verlauf, Escape bricht ab. Mit dem Finger verschiebt die Linie weiter die Karte; Zwischenstopps gehen dort per Antippen der Karte oder „+ Zwischenstopp“
- **Rückgängig und Wiederholen** (Knöpfe oder Strg+Z / Strg+Umschalt+Z) für Änderungen an Start, Ziel, Zwischenstopps und Markern, für „Löschen“, „Neu würfeln“ und das Öffnen einer Route – der vorige Stand kommt exakt und ohne Neuberechnung zurück
- **Mehrtagestouren** auf Knopfdruck (sobald die Route länger als die eingestellten km pro Tag ist): Tagesetappen, je Nacht wählbare Unterkunft (Hotel, Pension, Hostel, Zeltplatz aus OpenStreetMap; auf Wunsch auch Shelter – in den Einstellungen unter Unterkunftsarten zuschalten, nur in Dänemark, Schweden und Norwegen, wo man darin übernachten darf; mehrere Shelter eines Platzes zählen einmal, dazu Plätze, Feuerstelle, ob gebucht werden muss und „Infos & Buchung“, in Dänemark oft udinaturen.dk) mit geschätztem Preis gegen das Budget pro Nacht und „Preis prüfen“-Link mit Datum ([js/stays.js](js/stays.js)). Die Länge jedes Tages außer dem letzten lässt sich unter „Länge ändern“ in einem eigenen Fenster mit Schieberegler einstellen; beim Ziehen zeigt es Fahrzeit, Höhenmeter, Ankunft und ob das Tageslicht reicht. Der Tag und die Tage davor bleiben dann fest („Länge freigeben“ im selben Fenster hebt das auf), die Tage danach teilen sich den Rest gleichmäßig – reicht das nicht mit den eingestellten km pro Tag, kommt ein Tag dazu, bleibt deutlich weniger, fällt einer weg. Gespeicherte Routen behalten die Aufteilung. Über der Etappenliste wählt eine Leiste „Alle | Tag 1 … n“ einen Tag (Tage mit Hinweis tragen einen Punkt): Kennzahlen, Aufschlüsselung, Steigungen, Stopps, Wasser und Wetter gelten dann nur für diesen Tag, die Karte zoomt darauf und blendet die anderen Tage blass, das Höhenprofil ebenso; auf dem Handy blättern ‹ › in der Kurzansicht durch die Tage. Jeder Tag ist eine zugeklappte Zeile (km, Höhenmeter, Zeit, Unterkunft, ⚠ bei Hinweisen); aufgeklappt zeigt sie Tageslicht, Hinweise als Abzeichen, die Unterkunftswahl mit „Preis prüfen“ und „Auf der Karte“, Seltenes (Webseite, Fehler melden, Ausblenden) im Menü „⋯“, und die Tagesaktionen. Über der Liste stehen alle Hinweise der Tour gebündelt („3 Hinweise zur Tour“, ein Eintrag springt zu seinem Tag). Exportieren: „GPX exportieren“ für die ganze Route, alles Weitere (FIT-Kurs, Roadbook, ein Tag oder alle Tage einzeln) im Fenster „Weitere Formate“ bzw. „Exportieren …“ am Tag. Die Abfahrt gibt es nur noch an einer Stelle, im Formular; die eingeklappte Planungszeile zeigt sie, „Stopps unterwegs“ hat einen Verweis „Abfahrt ändern“. Jeder Tag lässt sich einzeln als GPX exportieren (Track von Unterkunft zu Unterkunft, mit den Wegpunkten dieses Tages), auf dem Handy alle Tage auf einmal über das Teilen-Menü
- **Verpflegung unterwegs** ([js/stops.js](js/stops.js)):
  - Alle *x* km ein Stopp mit Essen (Supermarkt, Kiosk, Bäckerei, Café, Restaurant, Tankstelle), der bei der geschätzten Ankunft geöffnet hat – mit Feiertagen am Ort und typischen Öffnungszeiten von Ketten. Die Route führt durch die Stopps.
  - **Pausenstil** in den Einstellungen: *Zügig* (Supermarkt und Tankstelle, 10 min je Stopp) oder *Gemütlich* (Café, Bäckerei, Restaurant, keine Tankstellen, 30 min je Stopp).
  - Öffentliche, kostenlose **Trinkwasserstellen** bis 400 m neben der Route werden immer angezeigt (Karte, Liste, GPX), aber nicht angefahren. Strecken über 50 km ohne Wasser werden gemeldet.
  - **Popups** zeigen die Öffnungszeiten aus OpenStreetMap (bzw. die typischen der Kette) und verlinken auf den OSM-Eintrag: *In OSM ansehen*, *Bearbeiten* (Editor auf openstreetmap.org, OSM-Konto nötig – z. B. um fehlende Öffnungszeiten nachzutragen) und *Fehler melden* (Hinweis ohne Konto).
  - **In die Route aufnehmen:** Wasserstellen und Orte aus „Entlang der Route finden“ lassen sich per Knopf als Zwischenstopp hinzufügen. Ein geplanter Verpflegungsstopp lässt sich mit 📌 als *festen* Zwischenstopp übernehmen. Er bleibt beim Neuplanen in der Route und zählt weiter als Stopp, damit nicht gleich daneben ein weiterer geplant wird.
- **Andere Strecken** (A→B mit BRouter, ohne Zwischenstopps): „Andere Strecken zeigen“ berechnet bis zu zwei weitere Wege zum selben Ziel und vergleicht Länge, Höhenmeter, Fahrzeit und wie viel anders verläuft; übernehmen in der Liste oder mit einem Klick auf die gestrichelte Linie; „Auswahl behalten, andere ausblenden“ räumt Liste und Karte wieder auf. Verpflegung, Etappen, Link und gespeicherte Routen folgen der gewählten Strecke
- „Neu würfeln" erzeugt eine andere Variante, optional mit Wunschrichtung
- **Barrierefrei bedienbar:** komplett per Tastatur (Pfeiltasten in den Umschaltern, Ortssuche mit Vorschlagsliste, alle Listen), Ansagen für Screenreader (Ergebnis, Statusmeldungen, Anzahl der Vorschläge), Höhenprofil mit Textzusammenfassung und per Pfeiltasten abfahrbar, deutlicher Fokusrahmen, ausreichende Kontraste in Hell und Dunkel; Schrift folgt der Grundschriftgröße des Browsers, Farben auch bei Rot-Grün-Schwäche unterscheidbar (unbefestigte Wege zusätzlich gestrichelt; Start als heller Ring, Ziel dunkel mit Zielflagge statt grün und rot; Stopps mit unklaren Öffnungszeiten gestrichelt und mit „?“; aufklappbare Legende der Kartensymbole; nahe Stopps, Wasserstellen und Suchtreffer bei kleinem Maßstab zu einem Marker mit Anzahl zusammengefasst), Windows-Kontrastmodus und „Bewegung reduzieren“ werden berücksichtigt; geprüft mit axe-core

## Starten

Reine statische Seite ohne Build-Schritt. Sie muss über einen lokalen Webserver laufen (ES-Module funktionieren nicht über `file://`):

```sh
git clone https://github.com/Jupp09/CycleRouter.git
cd CycleRouter
npm start
```

Danach <http://localhost:8000> öffnen. Der Server ([server.mjs](server.mjs)) liefert immer den Projektordner aus. Ein anderer Port geht mit `PORT=8080`.

Alternativ geht jeder statische Server, er muss aber **im Projektordner** gestartet werden, sonst erscheint nur eine Dateiliste: `py -m http.server 8000`.

### Schneller Start

Der Server liefert die App-Dateien mit `ETag` aus. Ein wiederkehrender Browser fragt nur nach, ob sich etwas geändert hat, und bekommt meist ein leeres `304`; ein Update wirkt trotzdem sofort. In `index.html` setzt er `modulepreload`-Links für alle Module, damit der Browser sie gleichzeitig lädt statt Ebene für Ebene. Mit einem anderen statischen Server läuft die App weiter, nur ohne diese beiden Beschleuniger.

Wie lange die Schritte einer Berechnung dauern, steht nach jeder Route in der Browser-Konsole (`Berechnung: Grundroute … · Orte laden … · … · gesamt …`).

### Server-Cache für Verpflegungsstellen

Über `npm start` liefert der Server zusätzlich `POST /api/pois`: Supermärkte, Tankstellen und Trinkwasserstellen inkl. Öffnungszeiten werden je Kachel (≈ 11 × 7 km) im Ordner `cache/pois/` gespeichert. Gültigkeit 30 Tage (änderbar mit `POI_TTL_DAYS`). Danach wird der alte Stand sofort ausgeliefert und im Hintergrund erneuert. Overpass wird nur noch für noch nie geladene Gegenden abgefragt.

**Heimatregion auf Vorrat:** Speichert jemand in den Einstellungen eine Heimatadresse, lädt der Server alle Kacheln im Umkreis von 200 km (≈ 1.900 Kacheln) in den gemeinsamen Cache – sie stehen danach allen Nutzern des Servers zur Verfügung ([server/warmQueue.mjs](server/warmQueue.mjs)). Übermittelt werden nur auf ~10 km gerundete Koordinaten, nie die Adresse. Der Abruf läuft im Hintergrund nacheinander mit Pausen (Routenanfragen haben Vorrang), nahe Kacheln zuerst, und dauert je nach Overpass-Last etwa 30–90 Minuten. Die Warteschlange (`cache/warm-queue.json`) überlebt Neustarts. Schutz: höchstens 3 neue Regionen je Nutzer und Tag, 20 wartende Regionen insgesamt, nahe beieinander liegende Heimatorte (≤ 30 km) zählen als eine Region. Den Fortschritt zeigt der Einstellungsdialog.

**Vorrat entlang der Route:** Nach jeder berechneten Route meldet die App deren Kacheln an `POST /api/warm-route`. Der Server lädt dann im Hintergrund alle Datenebenen (Versorgung, Gastronomie, Unterkünfte, Fahrrad-Service und Bahnhöfe), die dort noch fehlen. So haben Verpflegungsstopps, „Entlang der Route finden“ und Mehrtagestouren beim nächsten Mal sofort Daten. Routen kommen in der Warteschlange vor Heimatregionen. Mehrere fehlende Ebenen derselben Kacheln fragt der Server mit einer einzigen Overpass-Abfrage ab.

**Schnelle Verpflegungsstopps:** Die Stopps warten nur auf Trinkwasser, Supermärkte und Tankstellen. Bäckereien, Cafés und Restaurants nimmt die App, soweit sie schon im Cache liegen; den Rest lädt der Server nach, und ein Hinweis weist darauf hin. Die Feiertagsprüfung (Länder und Bundesländer über Nominatim, höchstens eine Anfrage pro Sekunde) läuft im Hintergrund. Der Server merkt sich jeden abgefragten Punkt dauerhaft für alle Nutzer (`cache/regions.json`, [server/regions.mjs](server/regions.mjs)). Auf schon einmal befahrenen Strecken dauert die Prüfung damit Millisekunden statt Sekunden. Nur wenn an einem Fahrtag tatsächlich ein Feiertag gilt, werden die Stopps danach angepasst.

**Datenauszug Europa:** Für ganz Europa muss der Server Overpass gar nicht mehr fragen. Ein GitHub-Workflow ([.github/workflows/poi-extract.yml](.github/workflows/poi-extract.yml)) lädt jeden Montag den OpenStreetMap-Auszug Europa von [Geofabrik](https://download.geofabrik.de/europe.html) in einem Stück, gut 35 GB (Geofabrik leitet ihn auf den schnellen Spiegel ftp.gwdg.de um; die Länder einzeln kommen nur noch mit etwa 1 MB/s und dauerten länger als die 6 Stunden, die ein Lauf darf). Er filtert mit `osmium` die benötigten Orte heraus (Versorgung, Gastronomie, Unterkünfte) und veröffentlicht das Ergebnis als Release `poi-data`. Der Server lädt dieses Paket kurz nach dem Start und danach alle 12 Stunden, sobald es einen neuen Stand gibt. Er prüft die Prüfsumme und legt es in `cache/extract/` ab. Einstellbar ist das über `POI_EXTRACT_URL` (`off` = abschalten); sofort aktualisieren geht mit `npm run extract:update`. Gegenden außerhalb des Auszugs (z. B. am Rand Europas) lädt der Server weiter bei Overpass. Lokal bauen lässt sich das Paket mit `npm run extract:build` (Linux/macOS mit `curl` und `osmium-tool`).

Eine beliebige Region lässt sich auch manuell vorab laden, z. B. 60 km um einen Ort:

```sh
npm run warm -- 53.07 8.80 60
```

Ohne diesen Server (statisch gehostet) fragt der Browser direkt bei Overpass an. Bäckereien und Cafés lädt er dann selbst im Hintergrund nach.

### Konten, gespeicherte Routen und Teilen-Links (optional, MariaDB oder MySQL)

Mit einer Datenbank – **MariaDB ab 10.5** oder **MySQL ab 8.0.16**, beide getestet (MariaDB 11.4, MySQL 8.4) – bietet der Server Benutzerkonten (Benutzername + Passwort). Damit lassen sich:

- **Routen speichern** („Meine Routen“) und auf jedem Gerät exakt so wieder öffnen, wie sie gespeichert wurden,
- **Teilen-Links** erzeugen – wer den Link öffnet, sieht die Route auch ohne Konto; Links lassen sich zurückziehen,
- **Einstellungen** (Heimatadresse, Fahrradtyp, Geschwindigkeit, Verpflegung …) zwischen Geräten abgleichen. Der ORS-API-Key bleibt nur auf dem jeweiligen Gerät.

Einrichtung:

```sql
CREATE DATABASE cyclerouter CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'cyclerouter'@'localhost' IDENTIFIED BY 'ein-sicheres-passwort';
-- Nur die Rechte, die der Server braucht (Tabellen anlegen, lesen, schreiben) – kein ALL, kein FILE
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON cyclerouter.* TO 'cyclerouter'@'localhost';
```

Dann `.env.example` nach `.env` kopieren, die Zugangsdaten eintragen und `npm install` sowie `npm start` ausführen. Die Tabellen legt der Server beim Start selbst an ([server/db.mjs](server/db.mjs)). Ohne `DB_HOST` läuft CycloRouter wie gewohnt ohne Konten.

MySQL 8 meldet Benutzer standardmäßig per `caching_sha2_password` an. Läuft die Datenbank auf demselben Rechner, funktioniert das automatisch. Bei einer Datenbank auf einem anderen Rechner `DB_SSL=true` (oder `skip-verify` bei selbst signiertem Zertifikat) setzen. Bei Verbindungsproblemen nennt die Startmeldung des Servers die Ursache und die passende Einstellung.

Sicherheit: Passwörter werden mit scrypt gehasht (verbreitete Passwörter werden abgelehnt), Sitzungen laufen über ein HttpOnly-Cookie (in der Datenbank nur als Hash), ändernde Anfragen müssen JSON sein und von derselben Seite kommen, fehlgeschlagene Anmeldungen werden je IP und je Benutzername begrenzt. „Passwort ändern“ und „Auf allen anderen Geräten abmelden“ beenden fremde Sitzungen. Gespeicherte Routen dürfen je Konto zusammen höchstens 50 MB belegen. Der Server sendet eine Content-Security-Policy und weitere Sicherheits-Header, Leaflet wird mit Integritätsprüfung (SRI) geladen.

Für den Betrieb im Internet ist **HTTPS Pflicht** (z. B. über einen Reverse-Proxy wie Caddy oder nginx). Dann `PUBLIC_URL=https://…` setzen: Das Cookie ist damit immer `Secure`, und der Server sendet HSTS. Hinter einem Proxy (z. B. Plesk/Passenger) einmal mit `DEBUG_IP=1` starten und im Log prüfen, ob die echten Nutzer-IPs erkannt werden – alle Begrenzungen hängen daran (siehe [.env.example](.env.example)).

### Tests

`npm test` startet einen eigenen Testserver (Port 8765, ohne Datenbank) und Edge oder Chrome ohne Fenster und prüft die App im Browser: Routen, Verpflegung, Popups, Einstellungen, Mehrtagestouren, Tageslicht, Wetter, GPX-Import, Fahrrad-Service und Bahnhöfe, Steigungen, Rückgängig, andere Strecken, Roadbook, Offline-Start, Grenzfälle der Fachlogik (Zeitumstellung, Öffnungszeiten, Zeitlimits), Zoomgrenzen der Kartenstile, Konten (mit einer Konto-Attrappe im Speicher), Tastaturbedienung und Barrierefreiheit (axe-core, hell und dunkel). `npm test -- keyboard a11y` führt nur einzelne Tests aus, `--shots` legt Screenshots in `tests/out/` ab. Nach jedem Lauf zeigt `tests/out/bericht.html` die Ergebnisse grafisch: je Test Dauer, Prüfungen, Screenshots und der Verlauf der letzten Läufe. Die Tests nutzen die echten Routing- und Kartendienste, brauchen also Internet und dauern einige Minuten.

`npm run check` ist die schnelle Prüfung ohne Browser und ohne Netz (wenige Sekunden): `npm run typecheck` prüft die Typen über die JSDoc-Angaben im Code ([jsconfig.json](jsconfig.json), TypeScript nur als Prüfwerkzeug – ausgeliefert werden weiter dieselben Dateien, ohne Build-Schritt), `npm run test:unit` führt die Unit-Tests in `tests/unit/` aus (Öffnungszeiten, Anstiege, Kacheln, Begrenzungen, BRouter-Weiterleitung, Konto-Eingaben …). Beides läuft bei jedem Push in GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)).

Die Navigation ([js/navigation.js](js/navigation.js)) lässt sich an einer eigenen aufgezeichneten Fahrt ausprobieren: `npm run nav:replay -- route.gpx fahrt.gpx` spielt die Fahrt (GPX mit Zeitstempeln, z. B. aus Strava oder vom Radcomputer) gegen die Route (GPX aus CycloRouter) ab und zeigt jede Ansage mit Uhrzeit und Stelle. Die Dateien bleiben auf dem Rechner. Die Unit-Tests fahren dafür echte BRouter-Routen in Bonn mit simuliertem GPS ab (Rauschen, Ausreißer, Umweg, Abkürzung, Wenden, Rundkurs mit Wendeschleife).

Nach einem Deploy prüft `npm run check:live` die Installation von außen (Standard: https://cyclorouter.de, sonst Adresse angeben, z. B. `npm run check:live -- http://localhost:8000`): private Dateien wie `.env` gesperrt, `index.html` kommt von Node (CSP, ein `modulepreload` je Modul wie lokal – sonst fehlt ein Deploy oder Neustart), genau ein HSTS-Header, Schnittstellen erreichbar, Anfragen fremder Seiten abgelehnt, Weiterleitung von http://.

### Fehlerberichte

Ungefangene Fehler im Browser meldet die App an den eigenen Server (`POST /api/client-error`, [js/errorReport.js](js/errorReport.js)); er schreibt sie ins Server-Log (Zeile „Browserfehler: …“, bei Plesk im Log der Node-App) und speichert nichts weiter, auch keine IP. Gesendet werden nur Meldung, Stack, Fundstelle, ob die installierte App läuft, und – vom Server – grob Browser und System. Adressen werden ohne Abfrage und #-Teil gemeldet (darin stehen die Routenpunkte), Zahlen mit drei oder mehr Nachkommastellen (Koordinaten) werden durch „…“ ersetzt. Höchstens 5 Berichte je Seitenaufruf, gleiche Fehler stehen je Stunde einmal im Log. Ohne den Node-Server (statischer Server) sendet die App nichts.

## Routing

| Dienst | Rennrad | Gravel | Trekking (Touren/Alltag) | E-Bike | Hinweise |
| --- | --- | --- | --- | --- | --- |
| **BRouter** (Standard) | `fastbike`, `fastbike-lowtraffic`, `fastbike-verylowtraffic` | `gravel` | `trekking` | `trekking` ohne Höhenmeter-Scheu (`profile:consider_elevation=0`) | kein Key nötig |
| **OpenRouteService** | `cycling-road` | `cycling-regular` | `cycling-regular` | `cycling-electric` | kostenloser API-Key ([Registrierung](https://openrouteservice.org/dev/#/signup)), Eingabe über das Zahnrad; Rundkurse nativ über `round_trip` |

**Wenn BRouter ausgelastet ist:** Die App versucht es nach 2 und 5 Sekunden erneut und zeigt das in der Statuszeile. Klappt es dann noch nicht, rechnet sie mit [Valhalla](https://valhalla1.openstreetmap.de) (öffentlicher Server der FOSSGIS, ohne Key) und weist im Ergebnis darauf hin – Valhalla bewertet Wege etwas anders und kennt keine EuroVelo-Bevorzugung. Routen werden Teilstück für Teilstück (zwischen zwei Wegpunkten) berechnet und für die Sitzung gemerkt; kommen Verpflegungsstopps oder Übernachtungen hinzu, werden nur die geänderten Teilstücke neu angefragt. Sehr lange Teilstücke (mehrere hundert Kilometer am Stück) können daran scheitern, dass BRouter zu lange rechnet und Valhalla höchstens 150 km schafft – dann rät die Meldung zu Zwischenstopps, mit denen die Route in Teilen berechnet wird.

**Fähren:** Enthält eine Route eine Fähre, sagt das Ergebnis es in einer eigenen Zeile (Länge, ab welchem Kilometer). „Fähren meiden“ unter „Mehr Optionen“ sperrt sie bei BRouter und OpenRouteService (liegt ein Punkt auf einer Insel, sagt die Meldung das), Valhalla meidet sie nur. Die Einstellung wird mit dem Konto abgeglichen und steckt im Routen-Link. Das Gravel-Profil von BRouter bewertet Fähren billiger als Straßen (Triest → Durrës wurde fast ganz zur Fähre); die App lädt es deshalb mit dem Fähren-Faktor des Trekking-Profils hoch, kurze Überfahrten wie die Elbfähre bleiben.

**Eigener BRouter-Server:** Mit `BROUTER_URL` in der `.env` (z. B. `https://brouter.example.org`) rechnet die App zuerst dort. BRouter selbst spricht nur `http://`; für eine verschlüsselte Verbindung kommt davor ein Reverse-Proxy mit Zertifikat (z. B. Caddy mit Let's Encrypt), und BRouter lauscht nur auf `localhost`. Der Browser fragt nicht direkt an, sondern über den CycloRouter-Server (`/api/brouter`, [server/brouterProxy.mjs](server/brouterProxy.mjs)) – so geht auch ein BRouter, der nur `http://` spricht, und der Rechner muss nur für den CycloRouter-Server erreichbar sein. `BROUTER_PARALLEL` gibt an, wie viele Anfragen gleichzeitig zu ihm gehen (Standard 1) – höchstens so viele, wie BRouter Threads hat, sonst bricht er überzählige nach 2 Sekunden ab. Ist der eigene Server weg, ausgelastet oder fehlen ihm Kartendaten oder ein Profil, rechnet die App mit brouter.de, danach wie oben mit Valhalla. Unter der Route steht, welcher Server gerechnet hat (bei beiden mit Anteilen nach Strecke). Beim eigenen Server sucht BRouter in einem statt zwei Durchgängen (`pass1coefficient=1.2`, `pass2coefficient=-1`): etwa doppelt so schnell, die Routen bleiben praktisch gleich (Kosten +0 bis 0,2 %). Auf dem eigenen Server müssen die Profile aus [profiles/](profiles/) liegen und eine `lookups.dat`, die zu ihnen passt.

**Mehrere eigene BRouter-Server (z. B. eine VM bei netcup eos):** `BROUTER_URL` darf mehrere Adressen enthalten, durch Kommas getrennt, `BROUTER_PARALLEL` die Thread-Zahlen in derselben Reihenfolge. Der CycloRouter-Server verteilt die Teilstücke auf den Server, der gerade einen Platz frei hat, und reiht sie sonst in eine gemeinsame Warteschlange; ist ein Server nicht erreichbar, rechnen die anderen. Im Browser ändert sich nichts. BRouter rechnet ein Teilstück immer auf einem Kern: Mehr Server helfen, wenn viele Teilstücke gleichzeitig anstehen (mehrere Nutzer, Routen mit Stopps), eine einzelne lange Strecke wird nur durch schnellere Kerne schneller. Deshalb gehen Teilstücke ab 100 km Luftlinie zuerst an Server in `BROUTER_LONG`. Hochgeladene Profile (EuroVelo, Fähren meiden, Gravel) lädt der Server auf alle BRouter hoch und setzt je Server dessen Profil-ID ein. Einrichten einer zweiten VM:

1. Bei netcup eos mit `eosctl compute product vm list` ein rechenoptimiertes Produkt (Block „c“) wählen, z. B. 8 vCPU und 16–32 GB, mit Ubuntu LTS. In der Friends-&-Family-Phase sind je Organisation 20 vCPU und 64 GB frei.
2. Dieselbe BRouter-Version wie auf dem ersten Server installieren (mindestens 1.7.11), dazu die Profile aus [profiles/](profiles/) samt passender `lookups.dat`. Die Kartendaten (`segments4`) vom ersten Server per `rsync` kopieren statt erneut von brouter.de zu laden, und das Update auf beiden Servern gleich takten – sonst weichen Teilstücke je Server leicht voneinander ab.
3. BRouter als systemd-Dienst starten, Threads = vCPUs, `-Xmx` passend zum Arbeitsspeicher. Das übernimmt [scripts/eos-brouter-cloud-init.yaml](scripts/eos-brouter-cloud-init.yaml) beim Anlegen der VM (Image Debian 13; Platzhalter für SSH-Schlüssel, Subdomain und die Adressen des Webhostings ersetzen, dann `eosctl compute vm create … --user-data @datei.yaml`): Java, Caddy, rsync, Verwalter-Konto `cyclo`, Dienst `brouter` nur auf localhost. Der Dienst startet, sobald `/opt/brouter/brouter.jar` da ist. In der Netz-ACL von eos 80/443 freigeben (Caddy braucht das für das Zertifikat und lässt den BRouter nur für das Webhosting durch) und SSH nur von der eigenen Adresse.
4. Caddy mit HTTPS davor (eigene Subdomain, DNS-Eintrag auf die öffentliche IP der VM); Zugriff nur von der IP des Webhostings erlauben, in der Firewall von eos und in Caddy.
5. In der `.env` z. B. `BROUTER_URL=https://brouter.example.org,https://brouter2.example.org` und `BROUTER_PARALLEL=2,8` setzen und die App neu starten. Die Statusseite zeigt danach beide Server mit Belegung und Anfragen.
6. Dieselbe lange Strecke (z. B. Bremen → München, trekking) direkt auf beiden Servern rechnen lassen und die Zeiten vergleichen. Nur wenn die VM deutlich schneller ist, `BROUTER_LONG=https://brouter2.example.org` setzen.

Rundkurse und Distanz-Routen mit BRouter werden in [js/generators.js](js/generators.js) erzeugt: Wegpunkte auf einem Kreis bzw. ein Ziel in passender Luftlinie. Danach wird iterativ skaliert, bis die Länge höchstens 6 % von der Wunschdistanz abweicht – beim Rundkurs nach Fahrzeit die geschätzte reine Fahrzeit (Tempo plus Anstiege) von der Wunschzeit. Nach 5 Versuchen gilt der beste; vereinzelt liegt er dann weiter daneben.

## Aufbau

```text
index.html             Oberfläche
impressum.html         Impressum (Name und Anschrift setzt der Server aus .env ein)
datenschutz.html       Datenschutzerklärung
manifest.webmanifest   Installierbare App (PWA)
sw.js                  Service Worker: App-Dateien für den Offline-Start merken
css/style.css          Layout (hell/dunkel, mobil); Darstellung wählbar: System, Hell, Dunkel
css/legal.css          Impressum und Datenschutz
profiles/              BRouter-Profile (.brf) zum Hochladen (EuroVelo-Vorzug, Fähren meiden)
js/main.js             Einstieg: lädt und startet die Module in js/app/

js/app/                Oberfläche und Ablauf
  state.js             App-Zustand, abgeleitete Werte, Ereignisse ('route', 'start', 'stages')
  dom.js               Elementzugriff, Statuszeile, Rückfrage-Dialog
  mapView.js           Karte, Höhenprofil, Routenlinie, Marker
  pipeline.js          Berechnung: Grundroute → Mehrtagestour → Verpflegungsstopps
  controls.js          Fahrrad, Modus, Dienst, Richtung, Distanz
  waypoints.js         Start/Ziel, Zwischenstopps, Kartenklick, Marker verschieben, Route ziehen
  resultsView.js       Kennzahlen, Tageslicht, Untergrund/Wegtyp/Steigung, Anstiege, Bahnhof am Ziel, Routenname
  weatherView.js       Wetter und Wind entlang der Route
  supplyView.js        Verpflegungsstopps, Trinkwasser, Regionen, Feiertage
  alongView.js         „Entlang der Route finden“
  stagesView.js        Mehrtagestouren: Knopf, Tagesauswahl, Tagesliste
  stageDialog.js       Fenster „Länge ändern“ eines Tages
  nightView.js         Unterkunft je Nacht: Auswahl, Preis, Links, Marker
  staySettings.js      Einstellungen für Mehrtagestouren (Zahnrad-Dialog)
  exportView.js        GPX und FIT teilen/herunterladen
  alternativesView.js  Andere Strecken zum selben Ziel vergleichen und übernehmen
  roadbookView.js      Roadbook drucken (installierte App auf iPhone/iPad: anzeigen)
  importView.js        GPX-Datei öffnen
  history.js           Rückgängig und Wiederholen
  routesView.js        Gespeicherte Routen, „Meine Routen“, Teilen-Links
  linkView.js          Route als Link in der Adresse (ohne Konto)
  planView.js          Eingaben nach dem Berechnen einklappen
  sheetView.js         Handy: Panel als Blatt über der Karte
  accountView.js       Anmelden, Passwort, Konto löschen, Einstellungs-Abgleich
  homeView.js          Heimatadresse, Vorrat der Heimatregion auf dem Server
  settingsDialog.js    Einstellungsdialog
  feedbackView.js      Feedback geben, Antworten lesen
  feedbackAdminView.js Feedback verwalten (nur Verwaltungskonten)
  statusView.js        Serverstatus (nur Verwaltungskonten)
  rideView.js          „Losfahren“: Navigation im Browser (Position, Ansagen, Bildschirm an)
  theme.js             Darstellung: System (Standard), Hell oder Dunkel – nur auf diesem Gerät

js/map.js              Leaflet-Karte, Layer, Marker, Legende
js/mapPois.js          Orte mit Popup, nahe Marker zusammenfassen
js/mapRouteDrag.js     Routenlinie mit der Maus ziehen
js/mapUtil.js          Kleine Helfer für die Karte
js/geocode.js          Ortssuche (Photon, Nominatim als Ausweich)
js/routing/            BRouter-, ORS- und Valhalla-Anbindung (Valhalla als Ausweich), Teilstück-Cache, Abbiegehinweise
js/generators.js       Rundkurs- und Distanz-Generator
js/elevation.js        Höhenprofil (SVG)
js/gpx.js              GPX-Erzeugung, Teilen und Einlesen
js/fit.js              FIT-Kurs für Radcomputer (Kurspunkte, Abbiegehinweise)
js/navigation.js       Navigation entlang einer Route: Position, Abbiegehinweise, Ansagen, Ankunft (ohne Browser, auch für eine spätere App)
js/surfaces.js         Untergrund- und Wegtyp-Kategorien
js/stops.js            Verpflegungsstopps planen, Trinkwasser an der Route
js/stays.js            Etappen und Unterkünfte für Mehrtagestouren
js/placeSearch.js      Orte entlang der Route (Kachel-Cache, sonst Photon)
js/poiTiles.js         Kachel-Cache im Browser (Speicher, IndexedDB, Server, Overpass)
js/poiSource.js        Overpass-Abfragen und Datenebenen (auch vom Server genutzt)
js/chainHours.js       Typische Öffnungszeiten von Ketten
js/timeline.js         Ankunftszeiten und Tagesetappen
js/sun.js              Sonnenauf- und -untergang, Tageslicht-Hinweise
js/cluster.js          Nahe Kartenmarker zusammenfassen (ohne Leaflet, testbar)
js/climbs.js           Steigungsklassen und größte Anstiege
js/weather.js          Wetter und Wind entlang der Route (Open-Meteo)
js/routeGeometry.js    Positionen auf/neben der Route, Wegpunkte einfügen, Abbiegungen aus der Form eines Tracks
js/openingHours.js     opening_hours-Auswertung
js/holidays.js         Feiertage (date.nager.at)
js/regions.js          Land/Bundesland entlang der Route (Nominatim)
js/account.js          Konto-Schnittstelle (Client)
js/offlineStore.js     Datenbank im Browser: Kachel-Cache und Offline-Speicher fürs Konto
js/shared.js           Gemeinsame Konstanten und Helfer für Browser und Server
js/errorReport.js      Fehlerberichte an den eigenen Server (ohne Ortsangaben)
js/announce.js         Ansagen für Screenreader (Live-Region)
js/utils.js            Helfer: Entfernungen, Zahlen- und Datumsformate (de-DE), Speicher im Browser

server.mjs             Server: App ausliefern, /api/pois, /api/warm, /api/brouter, /api/regions, /api/client-error, /api/feedback, Status, Konten
server/                POI-Cache, Datenauszug Europa, Vorrat-Warteschlange, BRouter-Weiterleitung (mehrere Server),
                       Regionen, Fehlerberichte, Feedback samt Mail-Benachrichtigung, Serverstatus, Datenbank,
                       Anmeldung, Sicherheits-Header, Begrenzungen, HTTP-Helfer
scripts/               Datenauszug Europa bauen (läuft wöchentlich in GitHub Actions), Prüfung einer Installation
                       von außen, Navigation an einer aufgezeichneten Fahrt nachspielen, Vorlage für den zweiten
                       BRouter auf netcup eos (cloud-init)
tests/                 Browser-Tests (tests/*.test.mjs) und Unit-Tests (tests/unit/)
types/                 Typen für die Typprüfung (Routenobjekt, Leaflet als globale Variable) – werden nicht ausgeliefert
```

## Datenquellen

Kartendaten © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende · Kartenstil [CyclOSM](https://www.cyclosm.org), [OpenTopoMap](https://opentopomap.org), Esri World Imagery · Radrouten-Overlay [Waymarked Trails](https://cycling.waymarkedtrails.org) · Routing [BRouter](https://brouter.de), [OpenRouteService](https://openrouteservice.org) · Suche [Photon](https://photon.komoot.io)

Alle Dienste sind öffentliche, kostenlose Server mit Nutzungsbeschränkungen. Sie eignen sich für den privaten Gebrauch, nicht für hohe Last.
