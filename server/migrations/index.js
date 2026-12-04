// Reihenfolge der Migrationen. Neue Migrationen hier anhängen, bestehende nie ändern.
import m001 from './001_init.js';
import m002 from './002_organisation.js';
import m003 from './003_blobs.js';

export const MIGRATIONS = [
  ['001_init.sql', m001],          // Namen wie in früheren Versionen, damit bestehende Datenbanken nichts doppelt ausführen
  ['002_organisation.sql', m002],
  ['003_blobs', m003],
];
