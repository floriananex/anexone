# ANEX ONE – REST-API

Alle Endpunkte liegen unter `/api`, sprechen JSON und verlangen eine gültige Sitzung (Cookie `anex_session`), außer: `GET /api/auth/state`, `POST /api/setup`, `POST /api/auth/login|forgot|reset`, `GET /api/invite/:token`, `POST /api/invite/:token/accept`, `GET /api/health`.

**Konventionen**

- Schreibende Anfragen (POST/PATCH/PUT/DELETE) benötigen den Header `X-ANEX-Request: 1` (CSRF-Schutz).
- Fehler: HTTP-Status + `{ "error": "Meldung auf Deutsch" }` (400 Validierung, 401 nicht angemeldet, 403 keine Berechtigung, 404 nicht gefunden bzw. kein Lesezugriff, 413 zu groß, 429 Rate-Limit).
- Rechte werden bei jedem Endpunkt serverseitig geprüft (Rolle, Marke, Modul, Beteiligung).
- Datumsfelder: ISO 8601 (`JJJJ-MM-TT` bzw. mit Uhrzeit), Zeitzone der Darstellung: Europe/Berlin.
- Listen-Endpunkte der Module unterstützen u. a. `q` (Suche), `brand`, `archived=1`, `trash=1` sowie modulspezifische Filter.
- Lebenszyklus generischer Module: `POST /api/<modul>/:id/archive|unarchive|delete|restore`.
- Datei-Upload: `POST /api/media/upload?name=…&mime=…[&brandId|folder|entityType&entityId|previousVersionId]` mit der Datei als rohem Request-Body (`application/octet-stream`).

## `auth`

| Methode | Pfad |
|---|---|
| GET | `/api/auth/state` |
| POST | `/api/auth/login` |
| POST | `/api/auth/logout` |
| POST | `/api/auth/logout-all` |
| POST | `/api/auth/forgot` |
| POST | `/api/auth/reset` |

## `setup`

| Methode | Pfad |
|---|---|
| POST | `/api/setup` |

## `invitations`

| Methode | Pfad |
|---|---|
| GET | `/api/invitations` |
| POST | `/api/invitations` |
| DELETE | `/api/invitations/:id` |

## `invite`

| Methode | Pfad |
|---|---|
| GET | `/api/invite/:token` |
| POST | `/api/invite/:token/accept` |

## `me`

| Methode | Pfad |
|---|---|
| PATCH | `/api/me` |
| POST | `/api/me/password` |

## `users`

| Methode | Pfad |
|---|---|
| GET | `/api/users` |
| PATCH | `/api/users/:id` |

## `admin`

| Methode | Pfad |
|---|---|
| GET | `/api/admin/outbox` |
| POST | `/api/admin/remove-test-data` |
| GET | `/api/admin/stats` |

## `tasks`

| Methode | Pfad |
|---|---|
| GET | `/api/tasks` |
| GET | `/api/tasks/:id` |
| POST | `/api/tasks` |
| PATCH | `/api/tasks/:id` |
| POST | `/api/tasks/bulk` |
| POST | `/api/tasks/:id/duplicate` |
| POST | `/api/tasks/:id/checklist` |
| POST | `/api/tasks/:id/dependencies` |
| DELETE | `/api/tasks/:id/dependencies/:dep` |
| POST | `/api/tasks/:id/links` |
| POST | `/api/tasks/:id/subscribe` |

## `checklist`

| Methode | Pfad |
|---|---|
| PATCH | `/api/checklist/:id` |
| DELETE | `/api/checklist/:id` |

## `task-links`

| Methode | Pfad |
|---|---|
| DELETE | `/api/task-links/:id` |

## `content`

| Methode | Pfad |
|---|---|
| GET | `/api/content` |
| GET | `/api/content/:id` |
| POST | `/api/content` |
| PATCH | `/api/content/:id` |
| POST | `/api/content/:id/archive` |
| POST | `/api/content/:id/unarchive` |
| POST | `/api/content/:id/delete` |
| POST | `/api/content/:id/restore` |

## `content-export`

| Methode | Pfad |
|---|---|
| GET | `/api/content-export` |

## `campaigns`

| Methode | Pfad |
|---|---|
| GET | `/api/campaigns` |
| GET | `/api/campaigns/:id` |
| POST | `/api/campaigns` |
| PATCH | `/api/campaigns/:id` |
| POST | `/api/campaigns/:id/archive` |
| POST | `/api/campaigns/:id/unarchive` |
| POST | `/api/campaigns/:id/delete` |
| POST | `/api/campaigns/:id/restore` |
| POST | `/api/campaigns/:id/milestones` |

## `milestones`

| Methode | Pfad |
|---|---|
| PATCH | `/api/milestones/:id` |

## `ideas`

| Methode | Pfad |
|---|---|
| GET | `/api/ideas` |
| GET | `/api/ideas/:id` |
| POST | `/api/ideas` |
| PATCH | `/api/ideas/:id` |
| POST | `/api/ideas/:id/archive` |
| POST | `/api/ideas/:id/unarchive` |
| POST | `/api/ideas/:id/delete` |
| POST | `/api/ideas/:id/restore` |
| POST | `/api/ideas/:id/convert` |

## `events`

| Methode | Pfad |
|---|---|
| GET | `/api/events` |
| GET | `/api/events/:id` |
| POST | `/api/events` |
| PATCH | `/api/events/:id` |
| POST | `/api/events/:id/archive` |
| POST | `/api/events/:id/unarchive` |
| POST | `/api/events/:id/delete` |
| POST | `/api/events/:id/restore` |

## `contacts`

| Methode | Pfad |
|---|---|
| GET | `/api/contacts` |
| GET | `/api/contacts/:id` |
| POST | `/api/contacts` |
| PATCH | `/api/contacts/:id` |
| POST | `/api/contacts/:id/archive` |
| POST | `/api/contacts/:id/unarchive` |
| POST | `/api/contacts/:id/delete` |
| POST | `/api/contacts/:id/restore` |

## `tools`

| Methode | Pfad |
|---|---|
| GET | `/api/tools` |
| GET | `/api/tools/:id` |
| POST | `/api/tools` |
| PATCH | `/api/tools/:id` |
| POST | `/api/tools/:id/archive` |
| POST | `/api/tools/:id/unarchive` |
| POST | `/api/tools/:id/delete` |
| POST | `/api/tools/:id/restore` |

## `invoices`

| Methode | Pfad |
|---|---|
| GET | `/api/invoices` |
| GET | `/api/invoices/:id` |
| POST | `/api/invoices` |
| PATCH | `/api/invoices/:id` |
| POST | `/api/invoices/:id/archive` |
| POST | `/api/invoices/:id/unarchive` |
| POST | `/api/invoices/:id/delete` |
| POST | `/api/invoices/:id/restore` |

## `budget-summary`

| Methode | Pfad |
|---|---|
| GET | `/api/budget-summary` |

## `articles`

| Methode | Pfad |
|---|---|
| GET | `/api/articles` |
| GET | `/api/articles/:id` |
| POST | `/api/articles` |
| PATCH | `/api/articles/:id` |
| POST | `/api/articles/:id/archive` |
| POST | `/api/articles/:id/unarchive` |
| POST | `/api/articles/:id/delete` |
| POST | `/api/articles/:id/restore` |

## `media`

| Methode | Pfad |
|---|---|
| GET | `/api/media` |
| GET | `/api/media/folders` |
| POST | `/api/media/upload` |
| POST | `/api/media/link` |
| GET | `/api/media/:id` |
| PATCH | `/api/media/:id` |
| POST | `/api/media/:id/links` |
| DELETE | `/api/media/:id/links/:type/:entityId` |
| POST | `/api/media/:id/delete` |
| POST | `/api/media/:id/restore` |
| GET | `/api/media/:id/download` |
| GET | `/api/media/:id/view` |

## `comments`

| Methode | Pfad |
|---|---|
| POST | `/api/comments` |
| PATCH | `/api/comments/:id` |
| DELETE | `/api/comments/:id` |

## `approvals`

| Methode | Pfad |
|---|---|
| GET | `/api/approvals` |
| POST | `/api/approvals` |
| POST | `/api/approvals/:id/decide` |
| POST | `/api/approvals/:id/status` |

## `notifications`

| Methode | Pfad |
|---|---|
| GET | `/api/notifications` |
| POST | `/api/notifications/read` |

## `brands`

| Methode | Pfad |
|---|---|
| GET | `/api/brands` |
| POST | `/api/brands` |
| PATCH | `/api/brands/:id` |
| GET | `/api/brands/:id/summary` |

## `options`

| Methode | Pfad |
|---|---|
| GET | `/api/options` |
| POST | `/api/options` |
| PATCH | `/api/options/:id` |

## `workspace`

| Methode | Pfad |
|---|---|
| GET | `/api/workspace` |
| PATCH | `/api/workspace` |

## `search`

| Methode | Pfad |
|---|---|
| GET | `/api/search` |

## `dashboard`

| Methode | Pfad |
|---|---|
| GET | `/api/dashboard` |

## `team`

| Methode | Pfad |
|---|---|
| GET | `/api/team` |

## `absences`

| Methode | Pfad |
|---|---|
| GET | `/api/absences` |
| POST | `/api/absences` |
| DELETE | `/api/absences/:id` |

## `favorites`

| Methode | Pfad |
|---|---|
| GET | `/api/favorites` |
| POST | `/api/favorites` |

## `filters`

| Methode | Pfad |
|---|---|
| GET | `/api/filters` |
| POST | `/api/filters` |
| DELETE | `/api/filters/:id` |

## `activity`

| Methode | Pfad |
|---|---|
| GET | `/api/activity` |

## `trash`

| Methode | Pfad |
|---|---|
| GET | `/api/trash` |
| POST | `/api/trash/purge` |

## `integrations`

| Methode | Pfad |
|---|---|
| GET | `/api/integrations` |
| PATCH | `/api/integrations/:key` |
