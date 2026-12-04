// Nur Node.js: .env laden (bereits gesetzte Variablen haben Vorrang) und Konfiguration übernehmen.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.js';
import { config, applyEnv } from '../config.js';

function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const val = m[2].replace(/^["']|["']$/g, '');
    if (process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
}

export function loadNodeConfig() {
  if (!process.env.ANEX_SKIP_DOTENV) loadDotEnv();
  applyEnv({ ...process.env, PLATFORM: 'node' });
  config.dataDir = path.resolve(ROOT, process.env.DATA_DIR || 'data');
  return config;
}
