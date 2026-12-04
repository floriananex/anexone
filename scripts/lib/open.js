// Gemeinsamer Start für Kommandozeilen-Skripte (nur Node.js)
import { loadNodeConfig } from '../../server/node/env.js';
import { openDb } from '../../server/node/sqlite.js';
import { createFsStore } from '../../server/node/fs-store.js';
import { setStore } from '../../server/storage.js';
import { ensureDefaults } from '../../server/defaults.js';

export function openLocal() {
  const config = loadNodeConfig();
  const driver = openDb(config.dbFile);
  ensureDefaults();
  setStore(createFsStore(config.storageDir));
  return { config, driver };
}
