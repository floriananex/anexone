// Zentrale Konfiguration – plattformneutral. Werte kommen aus Umgebungsvariablen:
// Node.js: .env / process.env (server/node/env.js), Cloudflare: wrangler.jsonc „vars“ + Secrets (worker/index.js).
export const config = {
  platform: 'node',               // node | cloudflare
  port: 3000,
  host: '127.0.0.1',
  appUrl: 'http://localhost:3000',
  production: false,
  dataDir: 'data',
  dbFileName: 'anex-one.sqlite',
  get dbFile() { return `${this.dataDir}/${this.dbFileName}`; },
  get storageDir() { return `${this.dataDir}/storage`; },
  sessionDays: 14,
  inviteDays: 7,
  maxUploadMb: 500,
  setupToken: '',
  passwordPepper: '',
  pbkdf2Iterations: 310000,
  smtp: { host: '', port: 465, user: '', pass: '', from: 'ANEX ONE <no-reply@example.com>' },
  timezone: 'Europe/Berlin',
  reminderIntervalMs: 60_000,
  trashRetentionDays: 30,
  trustProxy: false,
  quiet: false,
  // Wie viele Arbeitsschritte der Demodaten-Generator pro Anfrage ausführt (Cloudflare: in mehreren kurzen Anfragen mit Fortschrittsanzeige)
  seedStepsPerRequest: Infinity,
};

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

export function applyEnv(env = {}) {
  const e = (k) => (env[k] === undefined || env[k] === null ? undefined : String(env[k]));
  if (e('PLATFORM')) config.platform = e('PLATFORM');
  config.port = num(e('PORT'), config.port);
  if (e('HOST')) config.host = e('HOST');
  config.appUrl = (e('APP_URL') || `http://localhost:${config.port}`).replace(/\/$/, '');
  config.production = e('NODE_ENV') === 'production' || config.platform === 'cloudflare';
  if (e('DATA_DIR')) config.dataDir = e('DATA_DIR');
  if (e('DB_FILE')) config.dbFileName = e('DB_FILE');
  config.sessionDays = num(e('SESSION_DAYS'), config.sessionDays);
  config.inviteDays = num(e('INVITE_DAYS'), config.inviteDays);
  config.maxUploadMb = num(e('MAX_UPLOAD_MB'), config.maxUploadMb);
  config.setupToken = e('SETUP_TOKEN') || '';
  config.passwordPepper = e('PASSWORD_PEPPER') || '';
  config.pbkdf2Iterations = num(e('PBKDF2_ITERATIONS'), config.platform === 'cloudflare' ? 100000 : config.pbkdf2Iterations);
  // Cloudflare Workers unterstützen bei PBKDF2 höchstens 100.000 Iterationen
  if (config.platform === 'cloudflare') config.pbkdf2Iterations = Math.min(config.pbkdf2Iterations, 100000);
  config.smtp = {
    host: e('SMTP_HOST') || '', port: num(e('SMTP_PORT'), 465), user: e('SMTP_USER') || '', pass: e('SMTP_PASS') || '',
    from: e('MAIL_FROM') || 'ANEX ONE <no-reply@example.com>',
  };
  config.reminderIntervalMs = num(e('REMINDER_INTERVAL_MS'), config.reminderIntervalMs);
  config.trashRetentionDays = num(e('TRASH_RETENTION_DAYS'), config.trashRetentionDays);
  config.trustProxy = e('TRUST_PROXY') === '1';
  config.quiet = !!e('ANEX_QUIET');
  config.seedStepsPerRequest = num(e('SEED_STEPS_PER_REQUEST'), config.platform === 'cloudflare' ? 60 : Infinity);
  return config;
}
