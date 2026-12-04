// Startpunkt (lokal / eigener Server): node server/index.js
import { config } from './config.js';
import { createApp } from './app.js';
import { startScheduler } from './jobs/scheduler.js';
import { get } from './db.js';

const server = createApp();
server.requestTimeout = 0; // große Video-Uploads erlauben
server.listen(config.port, config.host, () => {
  console.log(`\n  ANEX ONE läuft auf ${config.appUrl}  (lokal: http://${config.host}:${config.port})`);
  console.log(`  Datenbank: ${config.dbFile}`);
  if (!get('SELECT 1 FROM users LIMIT 1')) console.log(`  → Ersteinrichtung: ${config.appUrl}/setup${config.setupToken ? '  (SETUP_TOKEN erforderlich)' : ''}`);
  if (!config.smtp.host) console.log('  Hinweis: Kein SMTP konfiguriert – E-Mails werden im Postausgang (Verwaltung) protokolliert.');
});
startScheduler();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); process.exit(0); });
