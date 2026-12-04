// Dateiablage auf Cloudflare: Dateien werden in Blöcken (je 1 MB) in der SQLite-Datenbank des Durable Objects gespeichert.
// Kostenlos nutzbar (kein R2 nötig). Größenlimit pro Datei über MAX_UPLOAD_MB (Standard auf Cloudflare: 10 MB).
import { uuid } from '../server/util.js';
import { HttpError } from '../server/util.js';

const CHUNK = 1024 * 1024;

export function createSqlBlobStore(driver) {
  const deleteSync = (key) => {
    driver.run('DELETE FROM blob_chunks WHERE key = ?', [key]);
    driver.run('DELETE FROM blob_meta WHERE key = ?', [key]);
  };
  return {
    async put(stream, { maxBytes }) {
      const key = `blob:${uuid()}`;
      let size = 0; let idx = 0;
      let buf = new Uint8Array(CHUNK); let fill = 0;
      const flush = () => {
        if (!fill) return;
        driver.run('INSERT INTO blob_chunks(key, idx, data) VALUES (?,?,?)', [key, idx++, buf.slice(0, fill)]);
        fill = 0;
      };
      try {
        if (stream) {
          const reader = stream.getReader();
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
            size += bytes.length;
            if (size > maxBytes) { reader.cancel().catch(() => {}); throw new HttpError(413, `Datei zu groß (max. ${Math.round(maxBytes / 1048576)} MB).`); }
            let off = 0;
            while (off < bytes.length) {
              const n = Math.min(CHUNK - fill, bytes.length - off);
              buf.set(bytes.subarray(off, off + n), fill);
              fill += n; off += n;
              if (fill === CHUNK) flush();
            }
          }
        }
        flush();
      } catch (e) {
        deleteSync(key);
        throw e;
      }
      if (!size) { deleteSync(key); return { key: null, size: 0, sha256: null }; }
      driver.run('INSERT INTO blob_meta(key, size, chunk_size, created_at) VALUES (?,?,?,?)', [key, size, CHUNK, new Date().toISOString()]);
      return { key, size, sha256: null };
    },
    open(key) {
      const meta = driver.get('SELECT size, chunk_size FROM blob_meta WHERE key = ?', [key]);
      if (!meta) return null;
      const { size, chunk_size: cs } = meta;
      return {
        size,
        stream(start = 0, end = size - 1) {
          let idx = Math.floor(start / cs);
          const last = Math.floor(end / cs);
          return new ReadableStream({
            pull(controller) {
              if (idx > last) return controller.close();
              const row = driver.get('SELECT data FROM blob_chunks WHERE key = ? AND idx = ?', [key, idx]);
              if (!row) return controller.error(new Error('Dateiblock fehlt'));
              let bytes = new Uint8Array(row.data);
              const base = idx * cs;
              const from = Math.max(0, start - base);
              const to = Math.min(bytes.length, end - base + 1);
              bytes = bytes.subarray(from, to);
              idx++;
              controller.enqueue(bytes);
            },
          });
        },
      };
    },
    deleteSync,
  };
}
