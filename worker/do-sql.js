// Datenbanktreiber für die SQLite-Datenbank eines Cloudflare Durable Objects (synchron, gleiche SQL-Syntax wie lokal).
// Doku: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
const bind = (v) => {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'bigint') return Number(v);
  if (v instanceof Uint8Array) return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
  return v;
};
const WRITE = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;

export class DoSqlDriver {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
  }
  all(sql, p = []) { return this.sql.exec(sql, ...p.map(bind)).toArray(); }
  get(sql, p = []) { return this.sql.exec(sql, ...p.map(bind)).toArray()[0]; }
  run(sql, p = []) {
    const cursor = this.sql.exec(sql, ...p.map(bind));
    cursor.toArray();
    if (!WRITE.test(sql)) return { changes: 0 };
    // changes() liefert exakt die Anzahl geänderter Zeilen (rowsWritten würde Index-Schreibvorgänge mitzählen)
    return { changes: Number(this.sql.exec('SELECT changes() AS c').toArray()[0]?.c ?? cursor.rowsWritten ?? 0) };
  }
  transaction(fn) { return this.storage.transactionSync(fn); }
  close() {}
}
