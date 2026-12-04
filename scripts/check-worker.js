// Prüft, ob der Cloudflare-Worker (worker/index.js) ohne Node.js-Module auskommt.
// Folgt allen relativen Imports und meldet „node:“-Importe oder unbekannte Pakete. Aufruf: npm run check:worker
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/node/paths.js';

const ALLOWED = new Set(['cloudflare:workers']);
const seen = new Set();
const problems = [];
const IMPORT = /(?:^|[\s;])(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm;

function walk(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(IMPORT)) {
    const spec = m[1] || m[2] || m[3];
    if (spec.startsWith('.')) walk(path.resolve(path.dirname(file), spec));
    else if (!ALLOWED.has(spec)) problems.push(`${path.relative(ROOT, file)} → ${spec}`);
  }
}
walk(path.join(ROOT, 'worker', 'index.js'));
console.log(`${seen.size} Module geprüft.`);
if (problems.length) {
  console.error('Nicht Cloudflare-kompatible Importe:\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log('OK – keine Node.js-spezifischen Importe im Worker.');
