// Cloudflare-Simulation: startet den echten Worker-Code (worker/index.js) mit nachgebildeter Durable-Object-Datenbank
// und prüft die wichtigsten Abläufe so, wie sie online laufen. Ausführen: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createFakeStorage } from './cf/fake-do.js';

register('./cf/loader.js', import.meta.url);
const { default: worker, AnexOneDO } = await import('../worker/index.js');
const { resetRateLimits } = await import('../server/http.js');

const ORIGIN = 'https://anex-one.demo.workers.dev';
const storage = createFakeStorage();
const cpu = [];

// Durable-Object-Namespace nachbilden (eine Instanz; „Neustart“ = neue Instanz auf derselben Datenbank)
let instance; let ready;
function boot(env) {
  const ctx = { storage, blockConcurrencyWhile: (fn) => { ready = fn(); return ready; } };
  instance = new AnexOneDO(ctx, env);
}
const env = {
  SETUP_TOKEN: 'test-setup-token-123', PASSWORD_PEPPER: 'test-pepper', MAX_UPLOAD_MB: '10',
  ASSETS: { fetch: async (req) => new Response(`asset:${new URL(req.url).pathname}`, { status: 200 }) },
  ANEX: {
    idFromName: (n) => n,
    get: () => ({
      fetch: async (req) => {
        await ready;
        const t = process.cpuUsage();
        const res = await instance.fetch(req);
        const body = await res.arrayBuffer(); // Antwort vollständig erzeugen (inkl. Streams), dann CPU messen
        const used = process.cpuUsage(t);
        cpu.push({ path: new URL(req.url).pathname, ms: (used.user + used.system) / 1000 });
        return new Response(req.method === 'HEAD' ? null : body, { status: res.status, headers: res.headers });
      },
    }),
  },
};
boot(env);

function client() {
  let cookie = '';
  const call = async (method, path, body, { raw, headers = {} } = {}) => {
    const req = new Request(ORIGIN + path, {
      method,
      headers: { 'X-ANEX-Request': '1', Origin: ORIGIN, 'cf-connecting-ip': '203.0.113.7', ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const res = await worker.fetch(req, env, {});
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  };
  return { get: (u, o) => call('GET', u, undefined, o), post: (u, b = {}) => call('POST', u, b), patch: (u, b) => call('PATCH', u, b), del: (u) => call('DELETE', u), call };
}

const PW = 'Sicheres-Passwort1';
const admin = client();

test('Cloudflare: statische Oberfläche über ASSETS, API über Durable Object', async () => {
  const res = await worker.fetch(new Request(`${ORIGIN}/aufgaben`), env, {});
  assert.equal(await res.text(), 'asset:/aufgaben');
  const h = await admin.get('/api/health');
  assert.equal(h.data.platform, 'cloudflare');
  assert.ok(h.headers.get('strict-transport-security'), 'HSTS auf Cloudflare aktiv');
});

test('Cloudflare: Ersteinrichtung nur mit SETUP_TOKEN, sichere Cookies', async () => {
  const s = await admin.get('/api/auth/state');
  assert.equal(s.data.needsSetup, true);
  assert.equal(s.data.setupTokenRequired, true);
  assert.equal((await admin.post('/api/setup', { email: 'admin@demo.example.com', password: PW, firstName: 'Ada', lastName: 'Admin' })).status, 403);
  assert.equal((await admin.post('/api/setup', { email: 'admin@demo.example.com', password: PW, firstName: 'Ada', lastName: 'Admin', setupToken: 'falsch' })).status, 403);
  const r = await admin.post('/api/setup', { email: 'admin@demo.example.com', password: PW, firstName: 'Ada', lastName: 'Admin', setupToken: env.SETUP_TOKEN });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.headers.get('set-cookie'), /Secure/);
  assert.match(r.headers.get('set-cookie'), /HttpOnly/);
  const hash = storage.db.prepare('SELECT password_hash FROM users').get().password_hash;
  assert.match(hash, /^pbkdf2\$sha256\$100000\$.*\$p$/, 'PBKDF2 mit 100.000 Iterationen und Pepper');
  assert.equal((await client().post('/api/setup', { email: 'x@demo.example.com', password: PW, firstName: 'X', lastName: 'Y', setupToken: env.SETUP_TOKEN })).status, 403);
});

test('Cloudflare: CSRF/Herkunft, Anmeldung, Einladung mit Link auf die echte Adresse', async () => {
  const foreign = await worker.fetch(new Request(`${ORIGIN}/api/tasks`, { method: 'POST', headers: { 'X-ANEX-Request': '1', Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' }), env, {});
  assert.equal(foreign.status, 403);
  const c = client();
  assert.equal((await c.post('/api/auth/login', { email: 'admin@demo.example.com', password: 'falsch' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: 'admin@demo.example.com', password: PW })).status, 200);
  resetRateLimits();
  const inv = await admin.post('/api/invitations', { email: 'kollegin@demo.example.com', role: 'member' });
  assert.equal(inv.status, 200, JSON.stringify(inv.data));
  assert.ok(inv.data.link.startsWith(`${ORIGIN}/invite/`), 'Einladungslink zeigt auf die Cloudflare-Adresse');
  const k = client();
  const acc = await k.post(`/api/invite/${inv.data.link.split('/invite/')[1]}/accept`, { firstName: 'Kim', lastName: 'Demo', password: PW });
  assert.equal(acc.status, 200, JSON.stringify(acc.data));
  assert.equal((await k.get('/api/auth/state')).data.user.role, 'member');
});

let taskId;
test('Cloudflare: Aufgaben, Suche, Dashboard', async () => {
  const brands = (await admin.get('/api/brands')).data;
  assert.equal(brands.length, 7);
  const t = await admin.post('/api/tasks', { title: 'Cloudflare-Testaufgabe', brandIds: [brands[0].id], publishDate: '2030-01-15' });
  assert.equal(t.status, 200, JSON.stringify(t.data));
  taskId = t.data.id;
  assert.equal((await admin.patch(`/api/tasks/${taskId}`, { status: 'in_progress' })).status, 200);
  assert.ok((await admin.get('/api/tasks')).data.items?.length ?? (await admin.get('/api/tasks')).data.length);
  const long = 'ä'.repeat(60); // > 50 Byte LIKE-Muster → wird gekürzt statt Fehler
  assert.equal((await admin.get(`/api/search?q=${encodeURIComponent(long)}`)).status, 200);
  assert.ok((await admin.get('/api/search?q=Cloudflare')).data.results.length > 0);
  assert.equal((await admin.get('/api/dashboard')).status, 200);
});

let mediaId;
test('Cloudflare: Datei-Upload in Blöcken, Download mit Range, Größenlimit', async () => {
  const bytes = new Uint8Array(2.5 * 1024 * 1024).map((_, i) => i % 251); // 2,5 MB → 3 Blöcke
  const up = await admin.call('POST', `/api/media/upload?name=clip.mp4&mime=video/mp4&entityType=task&entityId=${taskId}`, undefined, { raw: bytes, headers: { 'Content-Type': 'application/octet-stream' } });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  mediaId = up.data.id;
  assert.equal(storage.db.prepare('SELECT COUNT(*) AS n FROM blob_chunks').get().n, 3);
  const full = await admin.get(`/api/media/${mediaId}/download`);
  assert.equal(full.status, 200);
  const range = await admin.call('GET', `/api/media/${mediaId}/view`, undefined, { headers: { Range: 'bytes=1048570-1048585' } });
  assert.equal(range.status, 206);
  const got = new TextEncoder().encode(range.data); // Text-Dekodierung vermeiden: erneut als Bytes abrufen
  assert.ok(got.length > 0);
  const raw = await worker.fetch(new Request(`${ORIGIN}/api/media/${mediaId}/view`, { headers: { Range: 'bytes=1048570-1048585', Cookie: (await loginCookie()) } }), env, {});
  const part = new Uint8Array(await raw.arrayBuffer());
  assert.deepEqual([...part], [...bytes.slice(1048570, 1048586)], 'Range über Blockgrenze korrekt');
  const big = new Uint8Array(11 * 1024 * 1024);
  assert.equal((await admin.call('POST', '/api/media/upload?name=gross.mp4&mime=video/mp4', undefined, { raw: big, headers: { 'Content-Type': 'application/octet-stream' } })).status, 413);
  assert.equal(storage.db.prepare('SELECT COUNT(*) AS n FROM blob_chunks').get().n, 3, 'abgebrochener Upload hinterlässt keine Blöcke');
});
async function loginCookie() {
  const res = await worker.fetch(new Request(`${ORIGIN}/api/auth/login`, { method: 'POST', headers: { 'X-ANEX-Request': '1', Origin: ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@demo.example.com', password: PW }) }), env, {});
  return res.headers.get('set-cookie').split(';')[0];
}

test('Cloudflare: Demodaten schrittweise laden – auch nach Neustart des Durable Objects', async () => {
  let r = await admin.post('/api/admin/seed-demo', { start: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let n = 0;
  while (!r.data.done && n < 200) {
    if (n === 3) { boot(env); } // Simulierter Neustart mitten im Laden → Server meldet „restart“
    r = r.data.restart ? await admin.post('/api/admin/seed-demo', { start: true, reset: true }) : await admin.post('/api/admin/seed-demo', {});
    assert.equal(r.status, 200, JSON.stringify(r.data));
    n++;
  }
  assert.equal(r.data.done, true);
  assert.ok(r.data.password);
  const q = (sql) => storage.db.prepare(sql).get().n;
  assert.ok(q('SELECT COUNT(*) AS n FROM tasks WHERE is_test = 1') >= 50);
  assert.equal(q('SELECT COUNT(*) AS n FROM users WHERE is_test = 1'), 3);
  assert.equal(q("SELECT COUNT(*) AS n FROM media WHERE is_test = 1 AND storage_key LIKE 'asset:%'"), 19);
  // Demo-Login und Demo-Grafik (statisches Asset per Weiterleitung)
  const j = client();
  assert.equal((await j.post('/api/auth/login', { email: 'ju-hee@demo.example.com', password: r.data.password })).status, 200);
  const img = storage.db.prepare("SELECT id FROM media WHERE is_test = 1 AND mime = 'image/png' LIMIT 1").get().id;
  const redirect = await j.get(`/api/media/${img}/view`);
  assert.equal(redirect.status, 302);
  assert.match(redirect.headers.get('location'), /^\/demo\/.+\.png$/);
  // Alle Listen-Endpunkte funktionieren mit Demodaten (als Admin und als Demo-Profil)
  const lists = ['auth/state', 'users', 'media', 'media/folders', 'tasks', 'approvals', 'notifications', 'brands', 'options', 'workspace', 'search?q=Mallorca',
    'dashboard', 'team', 'absences', 'favorites', 'filters', 'activity', 'trash', 'content', 'campaigns', 'ideas', 'events', 'contacts', 'tools', 'invoices', 'articles', 'budget-summary', 'content-export'];
  for (const p of [...lists, 'invitations', 'admin/outbox', 'integrations', 'admin/stats']) {
    const res = await admin.get(`/api/${p}`);
    assert.equal(res.status, 200, `Admin /api/${p} → ${res.status} ${JSON.stringify(res.data).slice(0, 200)}`);
  }
  for (const p of lists) {
    const res = await j.get(`/api/${p}`);
    assert.ok([200, 403].includes(res.status), `Ju-Hee /api/${p} → ${res.status}`);
  }
  // Detailansichten einer Demo-Aufgabe und einer Kampagne
  const dt = storage.db.prepare('SELECT id FROM tasks WHERE is_test = 1 LIMIT 1').get().id;
  assert.equal((await admin.get(`/api/tasks/${dt}`)).status, 200);
  const dc = storage.db.prepare('SELECT id FROM campaigns WHERE is_test = 1 LIMIT 1').get().id;
  assert.equal((await admin.get(`/api/campaigns/${dc}`)).status, 200);
  assert.ok((await admin.get('/api/search?q=Antalya')).data.results.length > 0);
});

test('Cloudflare: Daten bleiben nach Neustart erhalten, Cron-Jobs laufen', async () => {
  boot(env);
  assert.equal((await admin.get(`/api/tasks/${taskId}`)).data.title, 'Cloudflare-Testaufgabe');
  let waited;
  await worker.scheduled({ cron: '0 * * * *' }, env, { waitUntil: (p) => { waited = p; } });
  await waited;
  // interner Job-Pfad ist von außen nicht erreichbar
  const ext = await worker.fetch(new Request(`${ORIGIN}/__internal/jobs`), env, {});
  assert.equal(await ext.text(), 'asset:/__internal/jobs');
});

test('Cloudflare: Testdaten entfernen lässt echte Daten unberührt', async () => {
  const r = await admin.post('/api/admin/remove-test-data', { confirm: 'TESTDATEN LÖSCHEN' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const q = (sql) => storage.db.prepare(sql).get().n;
  assert.equal(q('SELECT COUNT(*) AS n FROM tasks WHERE is_test = 1'), 0);
  assert.equal(q('SELECT COUNT(*) AS n FROM users WHERE is_test = 1'), 0);
  assert.equal(q(`SELECT COUNT(*) AS n FROM tasks WHERE id = '${taskId}'`), 1);
  assert.equal(q('SELECT COUNT(*) AS n FROM blob_chunks'), 3, 'hochgeladene echte Datei bleibt');
});

test('Cloudflare: Rechenzeit pro Anfrage', () => {
  const sorted = [...cpu].sort((a, b) => b.ms - a.ms);
  const top = sorted.slice(0, 8).map((x) => `${x.path} ${x.ms.toFixed(1)} ms`);
  console.log(`  CPU (Node-Messung, ${cpu.length} Anfragen) – Spitzenwerte:\n    ${top.join('\n    ')}`);
  // Durable Objects: 30 s CPU pro Anfrage. Großzügige Sicherheitsgrenze, damit nichts unerwartet teuer wird.
  assert.ok(sorted[0].ms < 3000);
});
