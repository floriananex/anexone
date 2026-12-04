# ANEX ONE

**Seven brands. One team. One workspace.**

Interner Social-Media- und Marketing-Workspace der ANEX Gruppe – Version 0.3 (lokal **und** als kostenlose Online-Demo auf Cloudflare lauffähig).
Echte Anwendung mit Backend, Datenbank, Benutzerverwaltung und dauerhaft gespeicherten Daten. Keine Design-Demo.

---

## Inhalt

1. [Schnellstart (lokal)](#1-schnellstart-lokal)
2. [Architektur & Technologieentscheidung](#2-architektur--technologieentscheidung)
3. [Einrichtung des ersten Administrators](#3-einrichtung-des-ersten-administrators)
4. [E-Mail-Einladungen](#4-e-mail-einladungen)
5. [Umgebungsvariablen](#5-umgebungsvariablen)
6. [Dateispeicherung](#6-dateispeicherung)
7. [Hosting & Deployment](#7-hosting--deployment)
8. [Backups & Wiederherstellung](#8-backups--wiederherstellung)
9. [Updates](#9-updates)
10. [Testdaten](#10-testdaten)
11. [Tests](#11-tests)
12. [Funktionsumfang der Grundversion](#12-funktionsumfang-der-grundversion)
13. [Integrationen (Later, Microsoft 365, Power BI, Meta)](#13-integrationen)
14. [Sicherheit & Datenschutz](#14-sicherheit--datenschutz)
15. [Bekannte Grenzen & nächste Schritte](#15-bekannte-grenzen--nächste-schritte)

**Online-Demo über GitHub + Cloudflare (kostenlos):** Schritt-für-Schritt-Anleitung in [`docs/ANLEITUNG-CLOUDFLARE.md`](docs/ANLEITUNG-CLOUDFLARE.md).

Weitere Dokumente: [`docs/DATENBANK.md`](docs/DATENBANK.md) · [`docs/API.md`](docs/API.md) · [`CHANGELOG.md`](CHANGELOG.md)

---

## 1. Schnellstart (lokal)

Voraussetzung: **Node.js ≥ 22.13** (enthält die eingebaute SQLite-Datenbank `node:sqlite`). Es müssen **keine Pakete installiert** werden.

```bash
cd anex-one
cp .env.example .env          # optional anpassen
npm start                     # startet http://localhost:3000
```

Beim ersten Start zeigt die Konsole den Link zur **Ersteinrichtung** (`/setup`). Optional fiktive Testdaten laden:

```bash
SEED_PASSWORD='Test-Passwort-123' npm run seed
```

## 2. Architektur & Technologieentscheidung

Gewünscht war Next.js + Supabase. In der Entwicklungsumgebung, in der diese Version entstanden ist, war **kein Paket-Download möglich** (kein Zugriff auf npm) und kein Supabase-Projekt vorhanden. Statt Code auszuliefern, der nie gebaut oder getestet werden konnte, ist ANEX ONE deshalb bewusst als **abhängigkeitsfreie Node.js-Anwendung** umgesetzt – vollständig lauffähig, getestet und ohne Installationsschritte:

| Schicht | Umsetzung | Begründung |
|---|---|---|
| Server | Node.js 22 (`node:http`), modularer Router | keine Fremdpakete ⇒ keine Supply-Chain-Risiken, sofort lauffähig |
| Datenbank | SQLite über `node:sqlite`, versionierte SQL-Migrationen | dauerhafte, transaktionssichere Speicherung; ideal für Team-Größe 3–30 |
| Auth | eigene Implementierung: PBKDF2-SHA-256 (Web Crypto, optional mit geheimem „Pepper“), HttpOnly-Session-Cookies, Einladungstokens (nur Hash gespeichert); ältere scrypt-Hashes werden lokal weiter akzeptiert | kein Fremdanbieter nötig, Entra ID vorbereitet, läuft identisch auf Node.js und Cloudflare |
| Dateien | privater, inhaltsadressierter Speicher (`data/storage`), Auslieferung nur nach Rechteprüfung | Deduplizierung + Zugriffsschutz |
| Frontend | Vanilla-JS-SPA (ES-Module, kein Build), eigenes Designsystem (CSS-Variablen, Light/Dark) | schnell, barrierearm, ohne Build-Kette |
| Hintergrundjobs | serverseitiger Scheduler (Erinnerungen, Wiederholungen, Aufbewahrung) | läuft auch, wenn niemand die App geöffnet hat |
| Plattformen | gemeinsamer Kern auf Web-Standards (`Request`/`Response`, Web Crypto) in `server/`; Adapter für Node.js (`server/node/`, `server/app.js`) und Cloudflare (`worker/`) | eine Codebasis für lokalen Betrieb, eigenen Server und kostenlose Online-Demo |

**Cloudflare-Variante (v0.3):** Statische Oberfläche über Workers Static Assets, API in einem Worker, der alle Anfragen an **ein** SQLite-basiertes Durable Object weiterleitet (gleiches SQL-Schema, synchrone Abfragen wie lokal). Uploads liegen dort in 1-MB-Blöcken (Tabellen `blob_meta`/`blob_chunks`), Hintergrundjobs laufen per stündlichem Cron-Trigger. Konfiguration: `wrangler.jsonc`; Secrets `SETUP_TOKEN` und `PASSWORD_PEPPER` nur im Cloudflare-Dashboard. Die fiktiven Demo-Grafiken/PDFs liegen als statische Dateien unter `public/demo/` (neu erzeugen mit `npm run build:demo-assets`).

**Migrationspfad zu PostgreSQL/Supabase:** Das Schema in `server/migrations/` (SQL-Text in `.js`-Modulen, damit es auch auf Cloudflare gebündelt wird) ist bewusst portabel gehalten (TEXT-IDs/UUIDs, ISO-Zeitstempel, keine SQLite-Spezialitäten außer `COLLATE NOCASE`). Für einen Umzug wird `server/db.js` gegen einen PostgreSQL-Adapter (z. B. `pg`) getauscht; Fachlogik und API bleiben unverändert. Supabase Storage kann als weitere Implementierung der Dateiablage-Schnittstelle (`server/storage.js`) angebunden werden. Ebenso kann das Frontend schrittweise nach Next.js/React überführt werden – die REST-API bleibt die Schnittstelle.

```
anex-one/
├── server/
│   ├── index.js            Startpunkt
│   ├── app.js              lokaler HTTP-Server (Node.js-Adapter)
│   ├── handler.js          plattformneutraler API-Handler, CSRF, Fehlerbehandlung
│   ├── storage.js          Schnittstelle Dateiablage
│   ├── config.js           Umgebungsvariablen
│   ├── db.js               Datenbank + Migrationen
│   ├── auth.js / access.js Authentifizierung, Rollen, Objektrechte
│   ├── crud.js             validierte CRUD-Fabrik für Module
│   ├── services.js         Aktivitätsprotokoll, Benachrichtigungen, Erwähnungen
│   ├── mailer.js           E-Mail (SMTP oder Postausgang)
│   ├── jobs/scheduler.js   Erinnerungen, wiederkehrende Aufgaben, Aufbewahrung
│   ├── routes/             auth, tasks, modules, media, core
│   ├── node/               nur Node.js: SQLite-Treiber, Dateiablage, SMTP, .env
│   └── migrations/         SQL-Migrationen (versioniert, als JS-Module)
├── worker/                 Cloudflare: Worker, Durable Object, DB-Treiber, Dateiablage
├── wrangler.jsonc          Cloudflare-Konfiguration (ohne Secrets)
├── public/                 Frontend (index.html, css/, js/, assets/, demo/, _headers)
├── scripts/                seed, remove-test-data, backup, build-demo-assets, check-worker
├── tests/                  Integrationstests (lokal + Cloudflare-Simulation)
└── docs/                   Datenbank- und API-Dokumentation
```

## 3. Einrichtung des ersten Administrators

Es gibt **keine fest hinterlegten Zugangsdaten**. Solange kein Konto existiert, ist ausschließlich `/setup` erreichbar. Nach Anlage des ersten Admins ist die Seite dauerhaft gesperrt.

Für den Betrieb auf einem öffentlich erreichbaren Server **unbedingt `SETUP_TOKEN` setzen** – dann kann nur einrichten, wer diesen Token kennt:

```bash
SETUP_TOKEN=$(openssl rand -hex 24) npm start
```

## 4. E-Mail-Einladungen

- Öffentliche Registrierung ist deaktiviert. Admins laden unter **Verwaltung → Benutzerverwaltung** ein (Rolle + Marken).
- Einladungslinks sind persönlich, standardmäßig 7 Tage gültig (`INVITE_DAYS`), einmalig nutzbar und widerrufbar. In der DB liegt nur ein SHA-256-Hash.
- **Ohne SMTP** werden alle Mails im *Postausgang* (Benutzerverwaltung) protokolliert und der Einladungslink wird dem Admin einmalig angezeigt.
- **Mit SMTP** (`SMTP_HOST`, `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`) werden Einladungen und Passwort-Resets automatisch verschickt. Der eingebaute Client unterstützt implizites TLS (Port 465) + AUTH LOGIN (z. B. Microsoft 365 SMTP-Relay oder ein Mail-Gateway). *Hinweis: gegen einen echten Mailserver noch nicht getestet – bitte bei Inbetriebnahme prüfen.*
- Wer eine Einladung annimmt, gilt als E-Mail-verifiziert (der Link wurde an diese Adresse geschickt).

## 5. Umgebungsvariablen

Siehe [`.env.example`](.env.example). Geheimnisse gehören **nie** in den Quellcode oder ins Frontend.

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` / `HOST` | `3000` / `127.0.0.1` | Server-Adresse (hinter Reverse Proxy so belassen) |
| `APP_URL` | `http://localhost:3000` | Öffentliche URL (für Links in E-Mails, Secure-Cookies bei `https://`) |
| `NODE_ENV` | – | `production` aktiviert HSTS und Secure-Cookies |
| `DATA_DIR` | `./data` | Datenbank + Dateispeicher + Backups |
| `SETUP_TOKEN` | – | Token für die Ersteinrichtung |
| `SESSION_DAYS` | `14` | Gültigkeit einer Sitzung |
| `INVITE_DAYS` | `7` | Gültigkeit von Einladungen |
| `MAX_UPLOAD_MB` | `500` | max. Dateigröße pro Upload |
| `TRASH_RETENTION_DAYS` | `30` | Aufbewahrung im Papierkorb (Ideen/Content) |
| `TRUST_PROXY` | – | `1`, wenn hinter Reverse Proxy (korrekte Client-IP fürs Rate-Limiting) |
| `SMTP_*`, `MAIL_FROM` | – | E-Mail-Versand |

## 6. Dateispeicherung

- Uploads landen außerhalb des öffentlichen Ordners in `DATA_DIR/storage/<xx>/<sha256>`. Identische Dateien werden **nur einmal** gespeichert, aber beliebig oft verknüpft (`media_links`).
- Auslieferung ausschließlich über `/api/media/:id/view|download` nach Anmelde- und Markenprüfung; Videos unterstützen Range-Requests (Spulen im Player).
- Neue Versionen übernehmen alle Verknüpfungen der Vorversion.
- Große Videos werden gestreamt (kein Zwischenspeichern im RAM). Limit über `MAX_UPLOAD_MB`.

## 7. Hosting & Deployment

> **Kostenlose Online-Demo:** siehe [`docs/ANLEITUNG-CLOUDFLARE.md`](docs/ANLEITUNG-CLOUDFLARE.md) (GitHub + Cloudflare Workers, Durable Object als Datenbank). Für den produktiven Einsatz mit echten Daten weiterhin den folgenden Weg (eigener Server in Abstimmung mit der IT) wählen.

Eine reine Vorschau ist für die Teamnutzung nicht ausreichend – ANEX ONE braucht einen Server, den alle Mitarbeitenden über **eine geschützte Webadresse** erreichen. Empfehlung (in Abstimmung mit der IT):

1. **Server**: kleine Linux-VM (z. B. Azure, Hetzner, IONOS; 2 vCPU, 4 GB RAM, Speicher nach Medienvolumen) oder Container-Plattform mit **persistentem Volume** für `DATA_DIR`. Rechenzentrum in der EU.
2. **Node.js 22 LTS** installieren, Projekt nach `/opt/anex-one` kopieren.
3. `.env` mit `NODE_ENV=production`, `APP_URL=https://one.example.de`, `SETUP_TOKEN`, `TRUST_PROXY=1`, SMTP.
4. Als Dienst starten (systemd):

   ```ini
   [Unit]
   Description=ANEX ONE
   After=network.target
   [Service]
   WorkingDirectory=/opt/anex-one
   ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning server/index.js
   Restart=always
   User=anexone
   EnvironmentFile=/opt/anex-one/.env
   [Install]
   WantedBy=multi-user.target
   ```

5. **HTTPS-Reverse-Proxy** (Caddy/nginx) davor, z. B. Caddy: `one.example.de { reverse_proxy 127.0.0.1:3000 }`. Für große Video-Uploads `client_max_body_size` (nginx) entsprechend erhöhen.
6. Optional zusätzlich Zugriff nur aus dem Firmennetz/VPN bzw. später über Entra ID.

Alternativ liegt ein `Dockerfile` bei (`docker build -t anex-one . && docker run -p 3000:3000 -v anex-data:/app/data --env-file .env anex-one`).

> Die Anwendung läuft als **eine** Instanz (SQLite, In-Memory-Rate-Limiting). Für Hochverfügbarkeit/mehrere Instanzen ist der Umstieg auf PostgreSQL vorgesehen (siehe Abschnitt 2).

## 8. Backups & Wiederherstellung

- **Datenbank**: `npm run backup` erzeugt ein konsistentes Online-Backup (`VACUUM INTO`) unter `data/backups/`. Per Cron täglich ausführen, z. B. `0 2 * * * cd /opt/anex-one && npm run backup`.
- **Dateien**: `data/storage/` zusätzlich sichern (rsync, Restic, Azure Backup …). Backups verschlüsselt und getrennt vom Server aufbewahren; Aufbewahrung nach interner Richtlinie (z. B. 30 Tage täglich, 12 Monate monatlich).
- **Wiederherstellung**: Dienst stoppen → `data/anex-one.sqlite` durch Backup ersetzen (WAL-Dateien `-wal`/`-shm` löschen) → `data/storage` zurückspielen → Dienst starten. Wiederherstellung regelmäßig testen.
- **Papierkorb & Archiv** verhindern versehentlichen Datenverlust: Löschen verschiebt in den Papierkorb; endgültiges Löschen nur durch Admins.

## 9. Updates

1. Backup erstellen. 2. Neuen Code einspielen (`git pull`). 3. Dienst neu starten – neue SQL-Migrationen in `server/migrations/` werden beim Start automatisch und transaktional angewendet (`schema_migrations`). 4. `npm test` vorab in einer Staging-Kopie ausführen.

## 10. Testdaten / Demodaten

Für Tests und Präsentationen lassen sich alle Module mit fiktiven, miteinander verknüpften Demoinhalten füllen:

- **Ohne Terminal:** *Verwaltung → Workspace-Verwaltung → Daten & Testdaten → „Demodaten laden“* (bzw. „Demodaten ersetzen“). Das Passwort der Demo-Profile wird einmalig angezeigt.
- **Per Terminal:** `npm run seed` (vorhandene Demodaten ersetzen: `npm run seed -- --reset`; festes Passwort optional über `SEED_PASSWORD`). Funktioniert unter macOS, Linux und Windows.

Inhalt (alle Datumsangaben relativ zum aktuellen Tag, damit die Demo immer aktuell wirkt):

- Drei Demo-Profile **Ju-Hee** (Head of Social Media, Freigabeberechtigte), **Florian** (Content Creator & Video) und **Serdar** (Social Media & Event Manager) mit fiktiven Adressen `…@demo.example.com`
- ca. 65 Aufgaben über alle sieben Marken mit allen Status und Prioritäten, Checklisten, Unteraufgaben, Abhängigkeiten, Wiederholungen, Posteingang, Archiv und Papierkorb
- ca. 95 Content-Einträge im Redaktionskalender (2 Wochen zurück, 8 Wochen voraus) mit Captions, Hashtags, Plattformen, Formaten und Uhrzeiten
- 8 Kampagnen (u. a. Frühbucher, Sommer, Hotelpromotion, Wintersonne, saisonale Café-Nec-Aktion), 10 Events & Reisen (u. a. ITB Berlin, Inforeisen, Partnerabend, Content-Produktion)
- Freigaben mit Korrekturschleifen, Kommentare mit @Erwähnungen, Content-Ideen, Tools & Abos, Kontakte, Rechnungen & Budgets, Wissensartikel, Abwesenheiten, fiktive Grafiken und PDFs

Garantien: Alle Datensätze tragen `is_test = 1` (in der Oberfläche „Testdaten“ bzw. „Demodaten aktiv“). Echte Daten und die Marken-Stammdaten werden nicht verändert. Es werden keine E-Mails verschickt und keine Benachrichtigungen an echte Benutzer erzeugt (nur In-App-Benachrichtigungen für die Demo-Profile). Vollständig entfernen: *Workspace-Verwaltung → Daten & Testdaten → „Alle Testdaten entfernen“* oder `npm run remove-test-data` – inklusive der Demo-Dateien im Speicher.

## 11. Tests

```bash
npm test
```

17 Integrationstests gegen einen echten Server und eine echte Datenbank: Ersteinrichtung, CSRF, Anmeldung & Rate-Limit, Einladungsprozess, Aufgabenanlage & markenübergreifende Synchronisierung ohne Duplikate, Bearbeitung/Checklisten/Abhängigkeiten/Papierkorb, serverseitige Zugriffsrechte (Marken, Gäste, Module, Admin), Suche mit Rechteprüfung, Datei-Upload (privat, Deduplizierung, Versionen, Range), Video-Zeitmarken-Kommentare & Erwähnungen, kompletter Freigabeprozess, serverseitige Erinnerungen, wiederkehrende Aufgaben, Konfigurationsänderungen ohne Datenverlust, Persistenz nach Neustart, Entfernen der Testdaten. 

Zusätzlich 9 Tests der **Cloudflare-Variante** (`tests/worker.test.js`): Der echte Worker-Code läuft gegen eine Nachbildung der Durable-Object-Datenbank (inkl. der Cloudflare-Einschränkungen: keine `BEGIN`-Anweisungen, max. 100 Parameter, LIKE-Muster ≤ 50 Byte, Blockgrößen). Geprüft werden Ersteinrichtung mit Token, sichere Cookies, Herkunftsprüfung, Einladungslinks, Aufgaben, Suche, Uploads in Blöcken mit Range über Blockgrenzen, schrittweises Laden der Demodaten inkl. Neustart des Durable Objects, alle Listen-Endpunkte mit Demodaten, Cron-Jobs, Persistenz und das Entfernen der Testdaten. Mit `FAKE_DO_REJECT_PRAGMA=1` laufen dieselben Tests ohne Fremdschlüssel-Prüfung.

Die Oberfläche wurde zusätzlich per Browser-Automatisierung auf Desktop (1440 px) und Smartphone (390 px) geprüft.

## 12. Funktionsumfang der Grundversion

✅ = funktionsfähig · 🟡 = teilweise / vereinfacht · ⏳ = vorbereitet bzw. in der App als „In Vorbereitung“ gekennzeichnet

| Bereich | Status | Details |
|---|---|---|
| Corporate Design, Light/Dark, DE/EN, responsiv | ✅ | Originallogo unverändert eingebunden; Sprachumschaltung für Navigation & Kernbegriffe, Fachtexte überwiegend Deutsch 🟡 |
| Sidebar (einklappbar), Topbar, Detailpanel, Tastaturkürzel | ✅ | `⌘/Strg+K` Suche, `Q` Schnellanlage, `G`+Taste Navigation, `?` Hilfe |
| Hauptdashboard | ✅ | alle geforderten Module, Vorausschau 7/14/30/60/90 Tage, individuell konfigurierbar |
| 7 Marken-Workspaces | ✅ | Marken-Dashboard + alle Module gefiltert; gleiche Datensätze wie global |
| Benutzerverwaltung & Auth | ✅ | Ersteinrichtung, Einladungen, Rollen, Markenrechte, Deaktivierung, Passwort-Reset, Sitzungen; 2FA ⏳, Entra ID ⏳ |
| Aufgabenmanagement | ✅ | Liste, Tabelle, Kanban, Kalender, Timeline; Drag & Drop, Filter, gespeicherte Filter, Gruppierung, Mehrfachauswahl, Duplizieren, Archiv, Papierkorb, Checklisten, Unteraufgaben, Abhängigkeiten, Wiederholungen, Erinnerungen, eigene Felder, Rich Text |
| Quick Add & Posteingang | ✅ | Aufgaben, Content, Ideen, Kontakte, Rechnungen, Notizen; Kampagnen/Events/Medien führen in den jeweiligen Bereich |
| Redaktionskalender | ✅ | Tag/Woche/Monat/Jahr, Drag & Drop, Markenfarben, Filter, Vorschau, verknüpfte Aufgaben & Medien |
| Later | 🟡 | keine offizielle API verifiziert ⇒ Alternativ-Workflow (CSV-Export, Medien-Download, Caption kopieren, Later-Links, Social-Set-Zuordnung) |
| Kampagnen | ✅ | Briefing, Marken, Ziele, Meilensteine, Timeline, Aufgaben, Content, Assets, Budget, KPIs, Abschlussreport, Vorlagen |
| Content-Ideen | ✅ | alle Ideentypen, Favoriten, Umwandlung in Aufgabe/Kalender/Kampagne |
| Mediathek & Medienprüfung | ✅ | Uploads mit Fortschritt, Deduplizierung, Versionen & Vergleich, Video-Zeitmarken-Kommentare, Freigabe, externe Links (Canva, CapCut, OneDrive …) |
| Freigabecenter | ✅ | mehrstufiger Workflow, mehrere Prüfer, Versionen/Runden, Dokumentation wer/wann, erneute Freigabe |
| Events & Reisen | ✅ | Kategorien, Liste/Kalender/Timeline, Teilnehmende, Aufgaben, Medien, Budget, Erinnerungen |
| Budgets & Rechnungen | ✅ | eigenes Modulrecht, geplant/gebunden/dokumentiert, Übersichten nach Marke/Monat/Quartal/Jahr/Kampagne/Kategorie, CSV (Excel) |
| Tools & Abos | ✅ | Kosten, Fristen, automatische Erinnerungen vor Kündigungsfrist/Verlängerung |
| Kontakte, Wissensdatenbank | ✅ | inkl. Anhänge, Kommentare, Markenzuordnung |
| Team, Kapazität, Abwesenheiten, Teamkalender | ✅ | ohne Überwachung/Leistungsbewertung |
| Benachrichtigungen & Erinnerungen | ✅ | serverseitig, Benachrichtigungscenter, individuelle Einstellungen; E-Mail-/Teams-Zustellung ⏳ |
| Globale Suche | ✅ | alle Objekttypen inkl. Kommentare, Kategorien, Tags; Filter Marke/Inhaltstyp; rechtebasiert |
| Workspace-Verwaltung | ✅ | Marken, Status/Prioritäten/Kategorien, Navigation (umbenennen, ausblenden, sortieren), eigene Felder |
| Archiv, Papierkorb, Aktivitätsprotokoll | ✅ | inkl. Sicherheitsprotokoll |
| Analytics & Reporting | ⏳ | bewusst ohne Fake-Daten; manuelle Erfassung/CSV-Import als nächster Schritt |
| Vorlagen-Center | ⏳ | Kampagnenvorlagen & Duplizieren bereits nutzbar |
| PWA | 🟡 | Manifest + Service Worker (installierbar), Offline-Modus nur für die App-Hülle |

## 13. Integrationen

Alle Integrationen sind modular unter **Verwaltung → Integrationen** vorbereitet (Status, nicht-geheime Konfiguration, Zeitpunkt der letzten Synchronisierung, Fehlermeldung). Es werden **keine Verbindungen simuliert**; Geheimnisse gehören in Umgebungsvariablen.

**Later:** Bei der Prüfung (November 2026) war keine offizielle, öffentlich dokumentierte Later-API auffindbar; Drittanbieter-Quellen widersprechen sich (teils „keine öffentliche API“, teils Hinweise auf Zugang nur in höheren Tarifen). Umgesetzt ist daher der Alternativ-Workflow. **Nächster Schritt:** beim Later-Account-Manager klären, ob für euren Tarif eine offizielle API (inkl. Scopes für Social Sets, geplante Posts, Medien-Upload) freigeschaltet werden kann. Dann wird `later` als eigenes Modul an die bestehende Struktur angeschlossen.

**Microsoft 365 (OneDrive/SharePoint, Outlook, Teams, Entra ID) & Power BI:** Benötigt eine App-Registrierung im Entra-Mandanten durch die IT mit u. a. `openid profile email` (SSO), `Files.Read.All`/`Sites.Read.All` (Dateien), `Calendars.ReadWrite` (Outlook), Teams-Workflow/Graph für Benachrichtigungen sowie einen Power-BI-Embed-Workspace. Nach Freigabe werden Client-ID/Tenant in der Integrationsseite, das Client-Secret als Umgebungsvariable hinterlegt.

**Meta:** Insights über die offizielle Graph-API erfordern Business-Verifizierung und App-Review.

## 14. Sicherheit & Datenschutz

- Passwörter: scrypt (N=16384) mit Salt; Mindestlänge 10; Rate-Limiting für Login, Reset, Einladungen, Ersteinrichtung.
- Sitzungen: zufällige 256-Bit-Tokens, in der DB nur als SHA-256-Hash; HttpOnly, SameSite=Lax, Secure bei HTTPS; Abmelden auf allen Geräten; Passwortänderung beendet andere Sitzungen.
- CSRF: Pflicht-Header + Origin-Prüfung für alle schreibenden Anfragen. Strenge Content-Security-Policy, HSTS (Produktion), `X-Frame-Options: DENY`.
- Rechte: Rollen + Rechte pro Marke + Modulrechte, **serverseitig** bei jedem Zugriff inkl. Suche, Dashboard, Dateien, Kommentare, Aktivitäten.
- Validierung: serverseitig für alle Eingaben; Rich-Text per Allowlist bereinigt; nur parametrisierte SQL-Abfragen.
- Protokollierung sicherheitsrelevanter Änderungen (Anmeldungen, Rollen, Einladungen, Markenrechte, Testdatenlöschung).
- DSGVO: Datensparsamkeit (keine Überwachung, keine automatische Leistungsbewertung, freiwilliger Verfügbarkeitsstatus), Export (CSV), Löschkonzept (Papierkorb → Aufbewahrungsfrist → endgültige Löschung), Hosting in der EU empfohlen. Vor Produktivbetrieb mit echten Daten: Freigabe durch IT & Datenschutz (Verzeichnis von Verarbeitungstätigkeiten, ggf. AV-Vertrag mit Hoster).

## 15. Bekannte Grenzen & nächste Schritte

- Zwei-Faktor-Authentifizierung (TOTP) und Entra-ID-SSO
- Analytics: manuelle KPI-Erfassung, CSV-Import, Diagramme
- Vorlagen-Center (Aufgaben-, Event-, Reporting-, Freigabevorlagen)
- E-Mail-/Teams-Zustellung von Benachrichtigungen (In-App-Benachrichtigungen sind fertig)
- Echtzeit-Aktualisierung (derzeit Abruf alle 30 s bzw. beim Öffnen; gleichzeitige Bearbeitung wird zuletzt-gespeichert-gewinnt behandelt)
- Vollständige englische Übersetzung aller Fachtexte
- Optional: Umzug auf PostgreSQL/Supabase und Next.js, sobald die Infrastruktur steht
