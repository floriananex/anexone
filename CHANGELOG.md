# Changelog

## 0.3.0 – Online-Demo auf Cloudflare (04.12.2026)

- ANEX ONE läuft zusätzlich kostenlos auf Cloudflare Workers: statische Oberfläche über Workers Static Assets, API im Worker, Datenbank in einem SQLite-basierten Durable Object, stündlicher Cron-Trigger für Erinnerungen und wiederkehrende Aufgaben
- Plattformneutraler Kern auf Web-Standards (`Request`/`Response`, Web Crypto); Node.js-spezifischer Code in `server/node/`, Cloudflare-Code in `worker/`
- Passwort-Hashing auf PBKDF2-SHA-256 (Web Crypto) mit optionalem `PASSWORD_PEPPER` umgestellt; bestehende scrypt-Hashes funktionieren lokal weiter
- Ersteinrichtung auf Cloudflare nur mit Secret `SETUP_TOKEN`; Einladungslinks verwenden automatisch die aufgerufene Adresse
- Datei-Uploads auf Cloudflare in der Datenbank (1-MB-Blöcke, max. 10 MB pro Datei), Range-Requests für Videos
- Demodaten werden schrittweise mit Fortschrittsanzeige geladen; Demo-Grafiken und -PDFs als statische Dateien (`public/demo/`, `npm run build:demo-assets`)
- Testdaten-Entfernung mengenbasiert und unabhängig von Fremdschlüssel-Kaskaden
- Abfragen mit langen ID-Listen werden in Blöcken ausgeführt (Cloudflare: max. 100 Parameter pro Abfrage); Suchbegriffe werden für Cloudflare auf 44 Byte begrenzt
- Neu: `wrangler.jsonc`, `public/_headers`, `.dev.vars.example`, `docs/ANLEITUNG-CLOUDFLARE.md`, Cloudflare-Simulationstests (`tests/worker.test.js`), `npm run check:worker`
- Einrichtungstoken wird zeitkonstant verglichen

## 0.2.0 – Demodaten (04.12.2026)

- Neuer Demodaten-Generator (`server/demo.js`) mit den Profilen Ju-Hee, Florian und Serdar, über 50 Aufgaben, 8+ Wochen Redaktionskalender und verknüpften Inhalten in allen Modulen; alle Daten relativ zum aktuellen Datum
- Demodaten per Button in der Workspace-Verwaltung laden/ersetzen (zusätzlich `npm run seed`, `npm run seed -- --reset`)
- Hinweis „Demodaten aktiv“ in der Kopfzeile
- Beim Entfernen der Testdaten werden auch Demo-Dateien und zugehörige Freigabe-Protokolleinträge gelöscht
- Behoben: `npm run seed` lief unter Windows und bei Pfaden mit Leerzeichen nicht
- Behoben: Spaltenüberschrift der Budgetübersicht zeigte einen internen Schlüssel

## 0.1.0 – Grundversion (30.11.2026)

- Abhängigkeitsfreie Full-Stack-Architektur (Node.js 22, SQLite, Vanilla-JS-SPA) mit versionierten Migrationen
- Corporate Design mit Originallogo, Light/Dark Mode, DE/EN, responsive Oberfläche, Tastaturkürzel, PWA-Manifest
- Sichere Ersteinrichtung, Einladungen, Rollen (Admin, Teammitglied, Freigabeberechtigter, Gast), Rechte pro Marke und Modul, Passwort-Reset, Sitzungsverwaltung
- Hauptdashboard (konfigurierbar, Vorausschau 7–90 Tage) und sieben Marken-Workspaces
- Aufgabenmanagement mit Liste, Tabelle, Kanban, Kalender, Timeline, Detailpanel, Checklisten, Unteraufgaben, Abhängigkeiten, Wiederholungen, Erinnerungen, eigenen Feldern
- Redaktionskalender (Tag/Woche/Monat/Jahr) mit Later-Alternativ-Workflow (CSV-Export, Medien, Caption, Links)
- Kampagnen, Content-Ideen, Freigabecenter, Mediathek mit Versionen und Video-Zeitmarken-Kommentaren
- Events & Reisen, Kontakte, Tools & Abos, Budgets & Rechnungen, Wissensdatenbank, Team/Kapazität/Abwesenheiten
- Globale, rechtebasierte Suche; Benachrichtigungscenter; serverseitige Erinnerungen
- Workspace-Verwaltung, Integrationsübersicht, Aktivitäts- und Sicherheitsprotokoll, Archiv, Papierkorb
- Fiktive Testdaten (entfernbar), 17 automatisierte Integrationstests, Backup-Skript, Dockerfile
