// Konsistentes Online-Backup der lokalen Datenbank (VACUUM INTO) + Hinweis auf Dateispeicher.
// Aufruf: npm run backup   → data/backups/anex-one-JJJJ-MM-TT-HHMM.sqlite
// (Auf Cloudflare: Export über „Verwaltung“ bzw. Durable-Object-Point-in-Time-Recovery, siehe Anleitung.)
import fs from 'node:fs';
import path from 'node:path';
import { openLocal } from './lib/open.js';

const { config, driver } = openLocal();
const dir = path.join(config.dataDir, 'backups');
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const file = path.join(dir, `anex-one-${stamp}.sqlite`);
driver.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
console.log(`Datenbank-Backup: ${file}`);
console.log(`Dateispeicher zusätzlich sichern: ${config.storageDir} (z. B. per rsync/Restic/Azure Backup)`);
