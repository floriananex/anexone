// Migration 002_organisation (als JS-Modul, damit sie in Node.js und im Cloudflare-Bundle gleichermaßen verfügbar ist)
export default `
-- Organisatorische Module: Kontakte, Tools & Abos, Rechnungen, Wissensdatenbank

CREATE TABLE contacts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'partner',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  brand_id TEXT REFERENCES brands(id),
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  archived_at TEXT,
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE tools (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  vendor TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT '',
  cost REAL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  billing_interval TEXT NOT NULL DEFAULT 'monthly',
  contract_start TEXT,
  contract_end TEXT,
  renewal_date TEXT,
  notice_period_days INTEGER,
  auto_renew INTEGER NOT NULL DEFAULT 1,
  owner_id TEXT REFERENCES users(id),
  brand_id TEXT REFERENCES brands(id),
  url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  archived_at TEXT,
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL DEFAULT '',
  supplier TEXT NOT NULL DEFAULT '',
  invoice_date TEXT,
  due_date TEXT,
  net_amount REAL,
  tax_amount REAL,
  gross_amount REAL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  brand_id TEXT REFERENCES brands(id),
  campaign_id TEXT REFERENCES campaigns(id),
  event_id TEXT REFERENCES events(id),
  cost_center TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other',
  owner_id TEXT REFERENCES users(id),
  approval_status TEXT NOT NULL DEFAULT 'open',
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  kind TEXT NOT NULL DEFAULT 'actual',   -- planned | committed | actual
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  archived_at TEXT,
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE articles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'guide',
  brand_id TEXT REFERENCES brands(id),
  body TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  archived_at TEXT,
  deleted_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Persönliche Erinnerungsprotokolle (verhindert doppelte Erinnerungen)
CREATE TABLE reminder_log (
  key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
`;
