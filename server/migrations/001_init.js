// Migration 001_init (als JS-Modul, damit sie in Node.js und im Cloudflare-Bundle gleichermaßen verfügbar ist)
export default `
-- ANEX ONE – Initiales Datenbankschema
-- Konventionen: id = TEXT (UUID) bzw. INTEGER für fortlaufende Aufgaben-Nummern,
-- Zeitstempel als ISO-8601 (UTC), weiche Löschung über deleted_at, Archivierung über archived_at,
-- is_test = 1 kennzeichnet entfernbare Testdaten.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member','approver','guest')),
  avatar_media_id TEXT,
  locale TEXT NOT NULL DEFAULT 'de',
  theme TEXT NOT NULL DEFAULT 'system',
  availability TEXT,
  deputy_user_id TEXT REFERENCES users(id),
  email_verified_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  settings_json TEXT NOT NULL DEFAULT '{}',
  modules_json TEXT NOT NULL DEFAULT '{}',   -- Modulrechte, nur durch Admins änderbar (z. B. {"budgets": true})
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,              -- SHA-256 des Session-Tokens (Token selbst nur im Cookie)
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  user_agent TEXT,
  ip TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'member',
  brand_ids_json TEXT NOT NULL DEFAULT '[]',
  invited_by TEXT REFERENCES users(id),
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

-- Ausgehende E-Mails (Protokoll + Entwicklungs-Postausgang, solange kein SMTP konfiguriert ist)
CREATE TABLE mail_outbox (
  id TEXT PRIMARY KEY,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',   -- queued | sent | logged | failed
  error TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE brands (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#C8102E',
  description TEXT NOT NULL DEFAULT '',
  audiences TEXT NOT NULL DEFAULT '',
  guidelines TEXT NOT NULL DEFAULT '',
  channels_json TEXT NOT NULL DEFAULT '[]',
  categories_json TEXT NOT NULL DEFAULT '[]',
  logo_media_id TEXT,
  later_social_set TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Markenzuordnung + Zugriffsrecht pro Marke
CREATE TABLE user_brands (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  access TEXT NOT NULL DEFAULT 'edit' CHECK (access IN ('view','edit')),
  responsible INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, brand_id)
);

-- Konfigurierbare Listen (Status, Prioritäten, Kategorien, Plattformen, Formate, Event-Kategorien, Rechnungskategorien)
CREATE TABLE options (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  label_en TEXT,
  color TEXT,
  parent_id TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  is_done INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  UNIQUE(kind, key)
);

CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  goal TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT '',
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'planned',
  budget_planned REAL,
  kpis TEXT NOT NULL DEFAULT '',
  results TEXT NOT NULL DEFAULT '',
  owner_id TEXT REFERENCES users(id),
  created_by TEXT REFERENCES users(id),
  archived_at TEXT,
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE campaign_brands (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  PRIMARY KEY (campaign_id, brand_id)
);
CREATE TABLE campaign_milestones (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_date TEXT,
  done INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'event',
  brand_id TEXT REFERENCES brands(id),
  location TEXT NOT NULL DEFAULT '',
  start_date TEXT,
  end_date TEXT,
  description TEXT NOT NULL DEFAULT '',
  travel_info TEXT NOT NULL DEFAULT '',
  program TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  budget_planned REAL,
  owner_id TEXT REFERENCES users(id),
  campaign_id TEXT REFERENCES campaigns(id),
  created_by TEXT REFERENCES users(id),
  archived_at TEXT,
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE event_participants (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,        -- automatische, lesbare Aufgaben-ID (z. B. AX-128)
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',  -- bereinigtes HTML aus dem Rich-Text-Editor
  status TEXT NOT NULL DEFAULT 'new',
  priority TEXT NOT NULL DEFAULT 'normal',
  category TEXT,
  subcategory TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  owner_id TEXT REFERENCES users(id),
  created_by TEXT REFERENCES users(id),
  production_start TEXT,
  internal_deadline TEXT,
  external_deadline TEXT,
  publish_date TEXT,
  estimate_hours REAL,
  campaign_id TEXT REFERENCES campaigns(id),
  event_id TEXT REFERENCES events(id),
  content_id TEXT,
  parent_id TEXT REFERENCES tasks(id),
  platform TEXT,
  format TEXT,
  reminders_json TEXT NOT NULL DEFAULT '[7,1,0]',
  recurrence TEXT,                        -- daily | weekly | monthly | quarterly | yearly
  recurrence_next_created INTEGER NOT NULL DEFAULT 0,
  custom_json TEXT NOT NULL DEFAULT '{}',
  sort REAL NOT NULL DEFAULT 0,
  completed_at TEXT,
  archived_at TEXT,
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_tasks_owner ON tasks(owner_id);
CREATE INDEX idx_tasks_status ON tasks(status);
CREATE INDEX idx_tasks_deadline ON tasks(internal_deadline);

CREATE TABLE task_brands (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, brand_id)
);
CREATE TABLE task_members (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, user_id)
);
CREATE TABLE task_checklist (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE task_dependencies (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, depends_on_id)
);
CREATE TABLE task_links (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT ''
);
CREATE TABLE task_subscriptions (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, user_id)
);

-- Redaktionskalender
CREATE TABLE content_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  brand_id TEXT REFERENCES brands(id),
  platform TEXT,
  format TEXT,
  caption TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '',
  owner_id TEXT REFERENCES users(id),
  production_start TEXT,
  internal_deadline TEXT,
  publish_date TEXT,
  publish_time TEXT,
  campaign_id TEXT REFERENCES campaigns(id),
  approval_status TEXT NOT NULL DEFAULT 'draft',
  publish_status TEXT NOT NULL DEFAULT 'planned',  -- planned | scheduled | published
  later_url TEXT,
  links_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT REFERENCES users(id),
  archived_at TEXT,
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE ideas (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'idea',   -- idea | trend | reference | hook | caption | script | prompt | seasonal
  brand_id TEXT REFERENCES brands(id),
  platform TEXT,
  campaign_id TEXT REFERENCES campaigns(id),
  url TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  converted_to TEXT,
  created_by TEXT REFERENCES users(id),
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Mediathek: Datei einmal gespeichert, beliebig oft verknüpft (media_links)
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'application/octet-stream',
  size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT,
  storage_key TEXT,                   -- relativer Pfad im privaten Speicher; NULL bei externen Links
  external_url TEXT,
  brand_id TEXT REFERENCES brands(id),
  folder TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  approval_status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  previous_version_id TEXT REFERENCES media(id),
  root_id TEXT,
  uploaded_by TEXT REFERENCES users(id),
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_media_sha ON media(sha256);
CREATE TABLE media_links (
  media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  PRIMARY KEY (media_id, entity_type, entity_id)
);

-- Kommentare für alle Objekttypen; timecode für Videokommentare (Sekunden)
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  author_id TEXT REFERENCES users(id),
  body TEXT NOT NULL,
  timecode REAL,
  resolved_at TEXT,
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_comments_entity ON comments(entity_type, entity_id);

-- Freigaben
CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,     -- content | media | campaign | task
  entity_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted', -- submitted | in_review | changes_requested | approved | ready | published
  version_label TEXT NOT NULL DEFAULT 'v1',
  requested_by TEXT REFERENCES users(id),
  due_date TEXT,
  note TEXT NOT NULL DEFAULT '',
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE approval_reviewers (
  approval_id TEXT NOT NULL REFERENCES approvals(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  decision TEXT,                 -- approved | changes_requested
  decided_at TEXT,
  comment TEXT,
  PRIMARY KEY (approval_id, user_id)
);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT,
  read_at TEXT,
  dedupe_key TEXT UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, read_at);

CREATE TABLE activity (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  summary TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  security INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_activity_entity ON activity(entity_type, entity_id);
CREATE INDEX idx_activity_created ON activity(created_at);

CREATE TABLE absences (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'vacation',
  deputy_user_id TEXT REFERENCES users(id),
  note TEXT NOT NULL DEFAULT '',
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE saved_filters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  name TEXT NOT NULL,
  query_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE favorites (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, entity_type, entity_id)
);

CREATE TABLE integrations (
  key TEXT PRIMARY KEY,           -- later | m365_onedrive | m365_outlook | m365_teams | entra_id | powerbi | meta
  status TEXT NOT NULL DEFAULT 'not_configured',
  config_json TEXT NOT NULL DEFAULT '{}',
  last_sync_at TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);

CREATE TABLE counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
INSERT INTO counters(name, value) VALUES ('task_number', 0);
`;
