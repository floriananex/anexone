// ANEX ONE auf Cloudflare (kostenloser Workers-Tarif)
//  • Statische Oberfläche (public/) → Workers Static Assets (wrangler.jsonc „assets“)
//  • /api/* → dieser Worker → ein einziges Durable Object „AnexOneDO“ mit eigener SQLite-Datenbank (dauerhafte Speicherung)
//  • Stündlicher Cron → Erinnerungen, wiederkehrende Aufgaben, Aufräumen
// Zugangsdaten (SETUP_TOKEN, PASSWORD_PEPPER) sind Cloudflare-Secrets und liegen nie im Repository.
import { DurableObject } from 'cloudflare:workers';
import { applyEnv, config } from '../server/config.js';
import { initDb } from '../server/db.js';
import { ensureDefaults } from '../server/defaults.js';
import { setStore } from '../server/storage.js';
import { setMailTransport } from '../server/mailer.js';
import { createHandler } from '../server/handler.js';
import { runReminders, runRecurrence, runRetention } from '../server/jobs/scheduler.js';
import { berlinToday } from '../server/util.js';
import { DoSqlDriver } from './do-sql.js';
import { createSqlBlobStore } from './sql-blob-store.js';

const OBJECT_NAME = 'anex-one';
const JOBS_PATH = '/__internal/jobs';

export class AnexOneDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      applyEnv({ ...env, PLATFORM: 'cloudflare' });
      const driver = new DoSqlDriver(ctx.storage);
      try { driver.run('PRAGMA foreign_keys = ON', []); } catch { /* von Cloudflare ggf. nicht erlaubt – Löschungen erfolgen zusätzlich explizit */ }
      initDb(driver);
      ensureDefaults();
      setStore(createSqlBlobStore(driver));
      setMailTransport(null); // Kein E-Mail-Versand in der Demo – Mails landen im Postausgang (Verwaltung)
      this.handle = createHandler();
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === JOBS_PATH) return Response.json(this.runJobs());
    // Ohne APP_URL-Variable gilt die tatsächlich aufgerufene Adresse (z. B. https://anex-one.<konto>.workers.dev) – u. a. für Einladungslinks
    if (!this.env.APP_URL) config.appUrl = url.origin;
    return this.handle(request, { ip: request.headers.get('cf-connecting-ip') });
  }

  runJobs() {
    const out = { reminders: runReminders(), recurrence: runRecurrence() };
    if (this.lastRetention !== berlinToday()) { out.retention = runRetention(); this.lastRetention = berlinToday(); }
    return out;
  }
}

const stub = (env) => env.ANEX.get(env.ANEX.idFromName(OBJECT_NAME));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return stub(env).fetch(request);
    // Alles andere liefert Cloudflare direkt aus public/ aus (SPA-Fallback auf index.html)
    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) {
    // Interner Pfad ist von außen nicht erreichbar: Der Worker leitet nur /api/* an das Durable Object weiter.
    ctx.waitUntil(stub(env).fetch(new Request(`https://internal${JOBS_PATH}`)).then((r) => r.text()));
  },
};

