# CycloRouter

Routenplaner für **Rennrad**, **Gravelbike**, **Trekkingrad** und **E-Bike** auf Basis von OpenStreetMap. Läuft im Browser unter <https://cyclorouter.de>, auch als installierbare App.

## Funktionen

- **Planen:** von A nach B, nach Wunschdistanz oder als Rundkurs (nach Länge oder Fahrzeit), mit Zwischenstopps, anderen Strecken im Vergleich und gesperrten Stellen (z. B. Baustellen), um die alle Routen herumführen
- **Auswerten:** Höhenprofil, Anstiege, Untergrund, Wegtyp, Fahrzeit, Tageslicht, Wetter und Wind
- **Verpflegung:** Stopps, die bei der Ankunft geöffnet haben, dazu Trinkwasser, Cafés, Fahrradläden und Bahnhöfe an der Route
- **Mehrtagestouren:** Tagesetappen mit Unterkünften und geschätzten Preisen
- **Losfahren:** Navigation mit Ansagen im Handy-Browser, solange die Seite offen und der Bildschirm an ist
- **Mitnehmen:** GPX-Import und -Export, FIT-Kurs für Radcomputer, Roadbook zum Drucken, Route als Link
- **Konto (optional):** Routen speichern, Einstellungen zwischen Geräten abgleichen, gemerkte Routen offline öffnen
- **Barrierefrei:** per Tastatur und Screenreader bedienbar

## Starten

Braucht Node.js ab 20.12, keinen Build-Schritt:

```sh
git clone https://github.com/Jupp09/CycleRouter.git
cd CycleRouter
npm start
```

Danach <http://localhost:8000> öffnen (anderer Port: `PORT=8080`).

Jeder andere statische Webserver im Projektordner geht auch, dann aber ohne Konten, Server-Cache und eigenen BRouter.

## Server einrichten

Alle Einstellungen stehen mit Erklärung in [.env.example](.env.example): nach `.env` kopieren und anpassen.

### Konten

Konten brauchen **MariaDB ab 10.5** oder **MySQL ab 8.0.16**:

```sql
CREATE DATABASE cyclerouter CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'cyclerouter'@'localhost' IDENTIFIED BY 'ein-sicheres-passwort';
-- Nur die Rechte, die der Server braucht – kein ALL, kein FILE
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON cyclerouter.* TO 'cyclerouter'@'localhost';
```

Dann die `DB_*`-Werte in der `.env` eintragen, `npm install` und `npm start` ausführen. Die Tabellen legt der Server selbst an.

### Betrieb im Internet

- **HTTPS ist Pflicht**, z. B. über Caddy oder nginx. Dazu `PUBLIC_URL=https://…` setzen.
- Hinter einem Proxy einmal mit `DEBUG_IP=1` prüfen, ob die echten Nutzer-IPs ankommen. Alle Begrenzungen hängen daran.
- Konten für `ADMIN_USERS` **zuerst anlegen**, dann eintragen. Sonst kann sich jeder unter dem Namen registrieren und bekommt die Verwaltungsrechte.
- Angaben für Impressum und Datenschutzerklärung (`IMPRESSUM_*`, `HOSTER_LOG_DAYS`) eintragen.
- Nach jedem Deploy `npm run check:live` ausführen.

### Orte und Öffnungszeiten

Der Server lädt alle 12 Stunden den aktuellen Europa-Auszug, falls es einen neuen gibt. Ein [GitHub-Workflow](.github/workflows/poi-extract.yml) baut ihn jeden Montag. Gegenden außerhalb fragt der Server bei Overpass ab und speichert sie in `cache/`.

## Routing

| Dienst | Einsatz |
| --- | --- |
| **BRouter** | Standard, ohne Key |
| **Valhalla** | springt ein, wenn BRouter ausgelastet ist |
| **OpenRouteService** | wählbar, braucht einen kostenlosen [API-Key](https://openrouteservice.org/dev/#/signup) |

### Eigener BRouter-Server

`BROUTER_URL` in der `.env` setzen, `BROUTER_PARALLEL` auf die Thread-Zahl des BRouters. Er braucht die Profile aus [profiles/](profiles/) und eine passende `lookups.dat`. Fällt er aus, rechnet die App mit brouter.de.

### Mehrere eigene BRouter-Server

Adressen und Thread-Zahlen durch Kommas trennen, in derselben Reihenfolge. Zweiter Server als VM bei netcup eos:

1. VM (Debian 13) mit [scripts/eos-brouter-cloud-init.yaml](scripts/eos-brouter-cloud-init.yaml) anlegen, vorher die Platzhalter ersetzen.
2. DNS-Eintrag setzen. In der Netz-ACL 80/443 freigeben, SSH nur von der eigenen Adresse.
3. BRouter (ab 1.7.11), Profile, `lookups.dat` und `segments4` per `rsync` vom ersten Server kopieren. Updates auf beiden gleich takten, sonst weichen die Routen voneinander ab.
4. `BROUTER_URL` und `BROUTER_PARALLEL` ergänzen, App neu starten.
5. `BROUTER_LONG` nur setzen, wenn der neue Server lange Strecken messbar schneller rechnet.

## Befehle

| Befehl | Zweck |
| --- | --- |
| `npm run check` | Typprüfung und Unit-Tests, wenige Sekunden (nach `npm install`) |
| `npm test` | Browser-Tests mit Edge oder Chrome, einige Minuten, braucht Internet |
| `npm run check:live` | Installation von außen prüfen |
| `npm run warm -- 53.07 8.80 60` | Orte im Umkreis (km) vorab laden |
| `npm run extract:update` | Europa-Auszug sofort aktualisieren |
| `npm run feedback` | Offenes Feedback anzeigen |
| `npm run mail:test` | Test-Mail senden |
| `npm run nav:replay -- route.gpx fahrt.gpx` | Navigation mit einer aufgezeichneten Fahrt testen |

Aufbau des Codes, Module und Konventionen: [CLAUDE.md](CLAUDE.md) (englisch).

## Datenquellen

Kartendaten © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende · Kartenstil [CyclOSM](https://www.cyclosm.org), [OpenTopoMap](https://opentopomap.org), Esri World Imagery · Radrouten-Overlay [Waymarked Trails](https://cycling.waymarkedtrails.org) · Routing [BRouter](https://brouter.de), [OpenRouteService](https://openrouteservice.org), [Valhalla](https://valhalla1.openstreetmap.de) · Suche [Photon](https://photon.komoot.io) · Wetter [Open-Meteo](https://open-meteo.com/) · Europa-Auszug [Geofabrik](https://download.geofabrik.de/europe.html)

Die öffentlichen Dienste haben Nutzungsbeschränkungen und eignen sich für den privaten Gebrauch, nicht für hohe Last.
