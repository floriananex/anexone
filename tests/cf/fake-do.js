// Nachbildung der Durable-Object-Speicher-API (ctx.storage.sql / transactionSync) auf Basis von node:sqlite.
// Bildet die dokumentierten Einschränkungen nach, die für ANEX ONE relevant sind:
//  • keine BEGIN/COMMIT/SAVEPOINT-Anweisungen in exec()  • max. 100 Parameter pro Abfrage
//  • LIKE-Muster max. 50 Byte  • Zeilen/Strings/BLOBs max. 2 MB (strenger als die aktuellen 8 MB)  • Anweisungen max. 100 KB
//  • nur string | number | null | ArrayBuffer als Parameter; BLOBs kommen als ArrayBuffer zurück
import { DatabaseSync } from 'node:sqlite';

const MB2 = 2 * 1024 * 1024;
export function createFakeStorage() {
  const db = new DatabaseSync(':memory:');
  let inTx = false;
  const stats = { statements: 0 };
  const exec = (sql, ...bindings) => {
    stats.statements++;
    if (/^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(sql)) throw new Error('DO: Transaktionsanweisungen in exec() nicht erlaubt');
    if (process.env.FAKE_DO_REJECT_PRAGMA && /^\s*PRAGMA/i.test(sql)) throw new Error('DO: PRAGMA nicht erlaubt'); // Variante: Fremdschlüssel aus
    if (Buffer.byteLength(sql) > 100 * 1024) throw new Error('DO: SQL-Anweisung zu lang');
    if (bindings.length > 100) throw new Error(`DO: zu viele Parameter (${bindings.length})`);
    const params = bindings.map((b) => {
      if (b === null || typeof b === 'string' || typeof b === 'number') {
        if (typeof b === 'string' && Buffer.byteLength(b) > MB2) throw new Error('DO: String zu groß');
        return b;
      }
      if (b instanceof ArrayBuffer) { if (b.byteLength > MB2) throw new Error('DO: BLOB zu groß'); return new Uint8Array(b); }
      throw new Error(`DO: nicht unterstützter Parametertyp ${Object.prototype.toString.call(b)}`);
    });
    // LIKE-Musterlänge prüfen (Parameter, die in LIKE-Ausdrücken verwendet werden)
    if (/\bLIKE\s+\?/i.test(sql)) for (const p of params) if (typeof p === 'string' && p.includes('%') && Buffer.byteLength(p) > 50) throw new Error('DO: LIKE-Muster zu lang');
    const stmt = db.prepare(sql);
    let rows; let changes = 0;
    if (stmt.columns().length) rows = stmt.all(...params);
    else { const r = stmt.run(...params); rows = []; changes = Number(r.changes); }
    rows = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v])));
    return { toArray: () => rows, one: () => { if (rows.length !== 1) throw new Error('one(): nicht genau eine Zeile'); return rows[0]; }, rowsWritten: changes, rowsRead: rows.length };
  };
  return {
    stats, db,
    sql: { exec },
    transactionSync(fn) {
      if (inTx) throw new Error('DO: verschachtelte transactionSync');
      inTx = true;
      db.exec('BEGIN');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { inTx = false; }
    },
  };
}
