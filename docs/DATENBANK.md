# ANEX ONE – Datenbankstruktur

SQLite – lokal über `node:sqlite`, auf Cloudflare in einem SQLite-basierten Durable Object. Schema in versionierten Migrationen unter `server/migrations/`. Angewendete Migrationen stehen in `schema_migrations`.

**Konventionen:** Primärschlüssel `id` als UUID (TEXT); Zeitstempel ISO 8601 (UTC); weiche Löschung über `deleted_at` (Papierkorb), Archivierung über `archived_at`; `is_test = 1` kennzeichnet entfernbare Testdaten; Fremdschlüssel sind aktiv (`PRAGMA foreign_keys = ON`). Konfigurierbare Werte (Status, Kategorien …) werden über einen stabilen `key` referenziert – Umbenennen ändert nur `label`, nie Daten.

## Benutzer & Zugriff

| Tabelle | Zweck | Wichtige Spalten / Beziehungen |
|---|---|---|
| `users` | Konten & Profile | `role` (admin/member/approver/guest), `password_hash` (scrypt), `settings_json` (persönlich: Dashboard, Benachrichtigungen), `modules_json` (nur Admin: z. B. Budgets), `deputy_user_id` → users |
| `sessions` | Anmeldesitzungen | `id` = SHA-256 des Tokens, `user_id` → users, `expires_at` |
| `invitations` | Einladungen | `token_hash`, `role`, `brand_ids_json`, `expires_at`, `accepted_at`, `revoked_at` |
| `password_resets` | Passwort-Reset | `token_hash`, 60 Min. gültig, einmalig |
| `user_brands` | Markenrechte | (`user_id`, `brand_id`), `access` view/edit, `responsible` |
| `mail_outbox` | E-Mail-Protokoll / Postausgang | `status` logged/sent/failed |

## Struktur & Konfiguration

| Tabelle | Zweck |
|---|---|
| `brands` | Marken inkl. Farbe, Logo (`logo_media_id`), Beschreibung, Zielgruppen, Richtlinien, Kanäle, Kategorien, Later-Social-Set |
| `options` | konfigurierbare Listen: `kind` ∈ task_status, priority, task_category, platform, format, event_category, invoice_category, contact_category, article_category |
| `app_settings` | Workspace-Konfiguration (Navigation, ausgeblendete Module, eigene Felder) |
| `integrations` | Status/Konfiguration der Integrationen (ohne Geheimnisse) |
| `counters` | fortlaufende Aufgabennummer (`AX-…`) |

## Arbeit & Inhalte

| Tabelle | Zweck | Beziehungen |
|---|---|---|
| `tasks` | Aufgaben (ein Datensatz, global) | `owner_id`, `created_by` → users; `campaign_id`, `event_id`, `content_id`, `parent_id` (Unteraufgaben) |
| `task_brands` | n:m Aufgabe ↔ Marke | ⇒ Markenansicht und globale Ansicht zeigen denselben Datensatz |
| `task_members`, `task_subscriptions` | Beteiligte, Abonnements | |
| `task_checklist`, `task_dependencies`, `task_links` | Checklisten, Abhängigkeiten, externe Links | |
| `content_items` | Redaktionskalender | `brand_id`, `campaign_id`, `owner_id`; Freigabe- & Veröffentlichungsstatus |
| `campaigns`, `campaign_brands`, `campaign_milestones` | Kampagnen | n:m zu Marken |
| `ideas` | Content-Ideen | `converted_to` = Ziel nach Umwandlung |
| `events`, `event_participants` | Events & Reisen | `brand_id`, `campaign_id` |
| `approvals`, `approval_reviewers` | Freigaben | polymorph über `entity_type`/`entity_id`; Entscheidung + Zeitpunkt je Prüfer |
| `comments` | Kommentare zu allen Objekten | polymorph; `timecode` für Video-Zeitmarken; `resolved_at` |
| `media`, `media_links` | Dateien & Links, n:m zu beliebigen Objekten | `sha256` + `storage_key` (Deduplizierung), Versionen über `previous_version_id`/`root_id` |
| `contacts`, `tools`, `invoices`, `articles` | Kontakte, Tools & Abos, Rechnungen, Wissen | jeweils optional `brand_id` |
| `absences` | Abwesenheiten & Vertretungen | |
| `notifications` | Benachrichtigungscenter | `dedupe_key` verhindert doppelte Erinnerungen |
| `activity` | Aktivitäts- & Sicherheitsprotokoll | `security = 1` für sicherheitsrelevante Ereignisse |
| `favorites`, `saved_filters` | persönliche Favoriten und Filter | |
| `reminder_log` | reserviert für Erinnerungsprotokolle | |

## Erweitern

Neue Migration als `server/migrations/004_<name>.js` (SQL-Text als `export default`) anlegen und in `server/migrations/index.js` eintragen – sie wird beim nächsten Start einmalig in einer Transaktion ausgeführt (Cloudflare: keine `BEGIN`/`COMMIT`-Anweisungen im SQL-Text verwenden).

Tabellen `blob_meta`/`blob_chunks` (Migration 003): Dateiablage auf Cloudflare in 1-MB-Blöcken; lokal ungenutzt. Bestehende Migrationen nie nachträglich ändern.
