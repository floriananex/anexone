// Lädt fiktive Demodaten (is_test = 1) für alle Module. Entfernen: npm run remove-test-data
// Aufruf:  npm run seed                 → legt Demodaten an (abbruch, falls bereits vorhanden)
//          npm run seed -- --reset      → ersetzt vorhandene Demodaten durch neue
// Optional: Umgebungsvariable SEED_PASSWORD legt das Passwort der drei Demo-Profile fest.
import { pathToFileURL } from 'node:url';
import { openLocal } from './lib/open.js';
import { seedDemo, DEMO_USERS } from '../server/demo.js';

// Rückwärtskompatibel für Tests und ältere Aufrufe
export async function seed({ quiet = false, password = process.env.SEED_PASSWORD, reset = false } = {}) {
  const r = await seedDemo({ password, reset });
  if (r.exists) { if (!quiet) console.log('Demodaten existieren bereits. Zum Ersetzen: npm run seed -- --reset'); return null; }
  if (!quiet) {
    console.log('\nDemodaten angelegt (alle mit is_test = 1 gekennzeichnet):');
    for (const [k, v] of Object.entries(r.counts)) console.log(`  ${k.padEnd(14)} ${v}`);
    console.log('\nDemo-Profile:');
    for (const u of DEMO_USERS) console.log(`  ${u.first.padEnd(8)} ${u.email}  (${u.position})`);
    console.log(`Passwort für alle Demo-Profile: ${r.password}\n`);
  }
  return r;
}

// Direkter Aufruf (funktioniert unter macOS, Linux und Windows sowie mit Leerzeichen im Pfad)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  openLocal();
  await seed({ reset: process.argv.includes('--reset') });
}
