// Migration 003: Dateiablage in der Datenbank (wird auf Cloudflare genutzt; lokal liegen Dateien im Dateisystem)
export default `
CREATE TABLE blob_meta (
  key TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  chunk_size INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE blob_chunks (
  key TEXT NOT NULL,
  idx INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (key, idx)
);
`;
