// Entfernt alle mit is_test = 1 gekennzeichneten Datensätze. Echte Daten bleiben unberührt.
import { openLocal } from './lib/open.js';
import { removeTestData } from '../server/routes/core.js';

openLocal();
console.log('Entfernte Testdaten:', removeTestData(null));
