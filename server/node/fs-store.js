// Nur Node.js: Dateiablage im Dateisystem (inhaltsadressiert nach SHA-256 → identische Dateien nur einmal gespeichert).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { HttpError } from '../util.js';

export function createFsStore(dir) {
  const resolve = (key) => {
    const file = path.resolve(dir, key);
    return file.startsWith(path.resolve(dir) + path.sep) ? file : null;
  };
  return {
    async put(stream, { maxBytes }) {
      fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
      const tmp = path.join(dir, 'tmp', crypto.randomUUID());
      const out = fs.createWriteStream(tmp, { flags: 'wx' });
      const hash = crypto.createHash('sha256');
      let size = 0;
      try {
        if (stream) {
          for await (const chunk of Readable.fromWeb(stream)) {
            size += chunk.length;
            if (size > maxBytes) throw new HttpError(413, `Datei zu groß (max. ${Math.round(maxBytes / 1048576)} MB).`);
            hash.update(chunk);
            if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
          }
        }
        await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
      } catch (e) {
        out.destroy(); fs.rmSync(tmp, { force: true });
        throw e;
      }
      if (!size) { fs.rmSync(tmp, { force: true }); return { key: null, size: 0, sha256: null }; }
      const sha256 = hash.digest('hex');
      const key = path.join(sha256.slice(0, 2), sha256);
      const dest = path.join(dir, key);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (fs.existsSync(dest)) fs.rmSync(tmp); else fs.renameSync(tmp, dest);
      return { key, size, sha256 };
    },
    open(key) {
      const file = resolve(key);
      if (!file || !fs.existsSync(file)) return null;
      const size = fs.statSync(file).size;
      return { size, stream: (start = 0, end = size - 1) => Readable.toWeb(fs.createReadStream(file, { start, end })) };
    },
    deleteSync(key) {
      const file = resolve(key);
      if (file) fs.rmSync(file, { force: true });
    },
  };
}
