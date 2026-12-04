// Nur Node.js: Datenbanktreiber über das integrierte Modul node:sqlite (Datei unter DATA_DIR).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initDb } from '../db.js';

export class NodeSqliteDriver {
  constructor(file) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.cache = new Map();
  }
  stmt(sql) {
    let s = this.cache.get(sql);
    if (!s) { s = this.db.prepare(sql); if (this.cache.size > 500) this.cache.clear(); this.cache.set(sql, s); }
    return s;
  }
  all(sql, p = []) { return this.stmt(sql).all(...p); }
  get(sql, p = []) { return this.stmt(sql).get(...p); }
  run(sql, p = []) { const r = this.stmt(sql).run(...p); return { changes: Number(r.changes) }; }
  exec(sql) { this.db.exec(sql); }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  close() { this.cache.clear(); this.db.close(); }
}

export function openDb(file) {
  return initDb(new NodeSqliteDriver(file));
}
