// Dateiablage – plattformneutrale Schnittstelle.
//  • Node.js: Dateisystem, inhaltsadressiert (server/node/fs-store.js)
//  • Cloudflare: Durable-Object-SQLite in Blöcken < 2 MB (worker/sql-blob-store.js)
// Schnittstelle:
//   put(readableStream, { maxBytes }) → Promise<{ key, size, sha256|null }>
//   open(key) → { size, stream(start, end) → ReadableStream } | null
//   deleteSync(key)
// Schlüssel mit Präfix „asset:“ verweisen auf statische Demo-Dateien unter /public und werden nie gelöscht.
let store = null;
export const setStore = (s) => { store = s; };
export function getStore() {
  if (!store) throw new Error('Dateiablage nicht initialisiert');
  return store;
}
export const isAssetKey = (key) => typeof key === 'string' && key.startsWith('asset:');
