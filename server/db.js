// Datenbankzugriff – plattformneutral über einen „Treiber“:
//  • Node.js: SQLite über node:sqlite (server/node/sqlite.js)
//  • Cloudflare: SQLite eines Durable Objects (worker/do-sql.js)
// Beide arbeiten synchron und mit derselben SQL-Syntax. Alle Abfragen nutzen Platzhalter (?) – keine String-Verkettung von Nutzereingaben.
import { MIGRATIONS } from './migrations/index.js';

let driver = null;

export function initDb(d) {
  driver = d;
  migrate();
  return driver;
}
export function getDriver() {
  if (!driver) throw new Error('Datenbank nicht geöffnet');
  return driver;
}
export function closeDb() {
  if (driver) { driver.close?.(); driver = null; }
}

// SQL-Text in einzelne Anweisungen zerlegen (Kommentare entfernen) – Cloudflare erlaubt keine BEGIN/COMMIT-Blöcke
export function splitSql(sql) {
  return sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n')
    .split(/;\s*(?:\n|$)/).map((s) => s.trim()).filter(Boolean);
}

function migrate() {
  driver.run('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)', []);
  const applied = new Set(driver.all('SELECT name FROM schema_migrations', []).map((r) => r.name));
  for (const [name, sql] of MIGRATIONS) {
    if (applied.has(name)) continue;
    tx(() => {
      for (const stmt of splitSql(sql)) driver.run(stmt, []);
      driver.run('INSERT INTO schema_migrations(name, applied_at) VALUES (?, ?)', [name, new Date().toISOString()]);
    });
  }
}

// Kleine Helfer
export const all = (sql, ...p) => getDriver().all(sql, p);
export const get = (sql, ...p) => getDriver().get(sql, p);
export const run = (sql, ...p) => getDriver().run(sql, p);

let depth = 0;
export function tx(fn) {
  if (depth > 0) return fn();
  depth++;
  try {
    return getDriver().transaction(fn);
  } finally {
    depth--;
  }
}

// Generisches UPDATE nur für erlaubte Spalten
export function updateRow(table, id, patch, allowed) {
  const keys = Object.keys(patch).filter((k) => allowed.includes(k));
  if (!keys.length) return 0;
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  return run(`UPDATE ${table} SET ${sets} WHERE id = ?`, ...keys.map((k) => patch[k]), id).changes;
}
