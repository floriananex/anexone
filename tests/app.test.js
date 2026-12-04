// Integrationstests: echter HTTP-Server + echte SQLite-Datenbank in einem temporären Verzeichnis.
// Ausführen: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anex-test-'));
process.env.DATA_DIR = dir;
process.env.ANEX_SKIP_DOTENV = '1';
process.env.ANEX_QUIET = '1';
process.env.SETUP_TOKEN = '';

const { createApp } = await import('../server/app.js');
const { closeDb, get, run } = await import('../server/db.js');
const { openDb } = await import('../server/node/sqlite.js');
const { config } = await import('../server/config.js');
const { runReminders, runRecurrence } = await import('../server/jobs/scheduler.js');
const { resetRateLimits } = await import('../server/http.js');

let server; let base;
before(async () => {
  server = createApp();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); closeDb(); fs.rmSync(dir, { recursive: true, force: true }); });

// Kleiner Client mit Cookie-Jar pro Benutzer
function client() {
  let cookie = '';
  const call = async (method, url, body, { raw, headers = {} } = {}) => {
    const res = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { 'X-ANEX-Request': '1', ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), patch: (u, b) => call('PATCH', u, b), del: (u) => call('DELETE', u), call, get cookie() { return cookie; } };
}

const PW = 'Sicheres-Passwort1';
const admin = client();
const users = {};
let brands;

async function inviteAndAccept(email, role, brandIds, first) {
  const inv = await admin.post('/api/invitations', { email, role, brandIds });
  assert.equal(inv.status, 200, JSON.stringify(inv.data));
  const token = inv.data.link.split('/invite/')[1];
  const c = client();
  const acc = await c.post(`/api/invite/${token}/accept`, { firstName: first, lastName: 'Test', password: PW });
  assert.equal(acc.status, 200, JSON.stringify(acc.data));
  return { c, token };
}

test('Ersteinrichtung: Admin anlegen, danach gesperrt', async () => {
  let s = await admin.get('/api/auth/state');
  assert.equal(s.data.needsSetup, true);
  const weak = await admin.post('/api/setup', { email: 'admin@test.local', password: 'kurz', firstName: 'A', lastName: 'B' });
  assert.equal(weak.status, 400);
  const r = await admin.post('/api/setup', { email: 'admin@test.local', password: PW, firstName: 'Ada', lastName: 'Admin' });
  assert.equal(r.status, 200);
  s = await admin.get('/api/auth/state');
  assert.equal(s.data.needsSetup, false);
  assert.equal(s.data.user.role, 'admin');
  const again = await client().post('/api/setup', { email: 'evil@test.local', password: PW, firstName: 'E', lastName: 'V' });
  assert.equal(again.status, 403);
  brands = (await admin.get('/api/brands')).data;
  assert.equal(brands.length, 7, 'sieben Marken vorhanden');
});

test('CSRF-Schutz: schreibende Anfragen ohne Header werden abgelehnt', async () => {
  const res = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie }, body: '{"title":"x"}' });
  assert.equal(res.status, 403);
});

test('Anmeldung: falsches Passwort, Rate-Limit, Abmeldung', async () => {
  const c = client();
  const bad = await c.post('/api/auth/login', { email: 'admin@test.local', password: 'falsch' });
  assert.equal(bad.status, 401);
  const ok = await c.post('/api/auth/login', { email: 'admin@test.local', password: PW });
  assert.equal(ok.status, 200);
  assert.equal((await c.get('/api/auth/state')).data.user.email, 'admin@test.local');
  await c.post('/api/auth/logout');
  assert.equal((await c.get('/api/auth/state')).data.user, null);
  assert.equal((await c.get('/api/tasks')).status, 401);
  for (let i = 0; i < 9; i++) await client().post('/api/auth/login', { email: 'ratelimit@test.local', password: 'x' });
  assert.equal((await client().post('/api/auth/login', { email: 'ratelimit@test.local', password: 'x' })).status, 429);
  resetRateLimits();
});

test('Einladungsprozess: Einladen, Annehmen, Widerrufen, kein Doppel-Annehmen', async () => {
  const at = brands.find((b) => b.slug === 'anex-tour').id;
  const nr = brands.find((b) => b.slug === 'neckermann-reisen').id;
  const m = await inviteAndAccept('member@test.local', 'member', [at], 'Mia');
  users.member = m.c;
  const reuse = await client().post(`/api/invite/${m.token}/accept`, { firstName: 'X', lastName: 'Y', password: PW });
  assert.equal(reuse.status, 400, 'Einladung nur einmal nutzbar');
  users.approver = (await inviteAndAccept('approver@test.local', 'approver', [at, nr], 'Paul')).c;
  users.guest = (await inviteAndAccept('guest@test.local', 'guest', [at], 'Gina')).c;
  users.other = (await inviteAndAccept('other@test.local', 'member', [nr], 'Otto')).c;
  const inv = await admin.post('/api/invitations', { email: 'revoked@test.local', role: 'member' });
  await admin.del(`/api/invitations/${inv.data.id}`);
  const t = inv.data.link.split('/invite/')[1];
  assert.equal((await client().get(`/api/invite/${t}`)).status, 400, 'widerrufene Einladung ungültig');
  // Mail wurde protokolliert (kein SMTP)
  assert.ok(get("SELECT COUNT(*) AS n FROM mail_outbox WHERE to_email = 'member@test.local'").n >= 1);
  // Nicht-Admins dürfen nicht einladen
  assert.equal((await users.member.post('/api/invitations', { email: 'x@test.local' })).status, 403);
});

let taskId;
test('Aufgaben: Anlage in Marke erscheint global, beim Verantwortlichen und ohne Duplikat', async () => {
  const at = brands.find((b) => b.slug === 'anex-tour').id;
  const memberId = (await users.member.get('/api/auth/state')).data.user.id;
  const r = await users.approver.post('/api/tasks', { title: 'ITB 2027 Reel', brandIds: [at], ownerId: memberId, priority: 'urgent', internalDeadline: '2030-01-10', tags: ['ITB 2027'] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  taskId = r.data.id;
  assert.match(r.data.ref, /^AX-\d+$/);
  const brandList = (await admin.get(`/api/tasks?brand=${at}`)).data;
  const global = (await admin.get('/api/tasks')).data;
  const mine = (await users.member.get('/api/tasks?scope=mine')).data;
  assert.ok(brandList.some((t) => t.id === taskId));
  assert.equal(global.filter((t) => t.id === taskId).length, 1, 'genau ein Datensatz');
  assert.ok(mine.some((t) => t.id === taskId), 'erscheint bei Verantwortlicher');
  assert.equal(get('SELECT COUNT(*) AS n FROM tasks WHERE title = ?', 'ITB 2027 Reel').n, 1);
  // Benachrichtigung für die Verantwortliche
  const n = (await users.member.get('/api/notifications')).data;
  assert.ok(n.items.some((x) => x.type === 'task_assigned'));
});

test('Aufgaben bearbeiten: Status, Checkliste, Abhängigkeit, Duplizieren, Papierkorb', async () => {
  const up = await users.member.patch(`/api/tasks/${taskId}`, { status: 'in_progress', description: '<p>Hallo <script>alert(1)</script><b>Welt</b></p>' });
  assert.equal(up.status, 200);
  assert.equal(up.data.status, 'in_progress');
  assert.ok(!up.data.description.includes('<script'), 'HTML wird bereinigt');
  const ci = await users.member.post(`/api/tasks/${taskId}/checklist`, { text: 'Untertitel' });
  await users.member.patch(`/api/checklist/${ci.data.id}`, { done: true });
  const other = await users.member.post('/api/tasks', { title: 'Vorarbeit', brandIds: [] });
  assert.equal((await users.member.post(`/api/tasks/${taskId}/dependencies`, { dependsOn: other.data.ref })).status, 200);
  assert.equal((await users.member.post(`/api/tasks/${other.data.id}/dependencies`, { dependsOn: taskId })).status, 400, 'keine Zirkelbezüge');
  const detail = (await users.member.get(`/api/tasks/${taskId}`)).data;
  assert.equal(detail.checklistItems[0].done, 1);
  assert.equal(detail.dependencies.length, 1);
  assert.ok(detail.activity.length >= 2, 'Aktivitätsverlauf');
  const dup = await users.member.post(`/api/tasks/${taskId}/duplicate`);
  assert.equal(dup.status, 200);
  assert.equal(dup.data.checklistItems.length, 1);
  await users.member.post('/api/tasks/bulk', { ids: [dup.data.id], action: 'delete' });
  assert.ok(!(await admin.get('/api/tasks')).data.some((t) => t.id === dup.data.id));
  assert.ok((await admin.get('/api/trash')).data.some((t) => t.id === dup.data.id));
  await users.member.post('/api/tasks/bulk', { ids: [dup.data.id], action: 'restore' });
  assert.ok((await admin.get('/api/tasks')).data.some((t) => t.id === dup.data.id));
});

test('Zugriffsrechte werden serverseitig durchgesetzt', async () => {
  // Otto (nur Neckermann) sieht ANEX-Tour-Aufgabe nicht
  assert.equal((await users.other.get(`/api/tasks/${taskId}`)).status, 404);
  assert.ok(!(await users.other.get('/api/tasks')).data.some((t) => t.id === taskId));
  assert.equal((await users.other.patch(`/api/tasks/${taskId}`, { title: 'gehackt' })).status, 404);
  // Gast darf lesen, aber nicht schreiben
  assert.equal((await users.guest.get(`/api/tasks/${taskId}`)).status, 200);
  assert.equal((await users.guest.patch(`/api/tasks/${taskId}`, { title: 'x' })).status, 403);
  assert.equal((await users.guest.post('/api/tasks', { title: 'x' })).status, 403);
  // Keine Aufgabe in fremder Marke anlegen
  const nr = brands.find((b) => b.slug === 'neckermann-reisen').id;
  assert.equal((await users.member.post('/api/tasks', { title: 'x', brandIds: [nr] })).status, 403);
  // Budgets nur mit Modulrecht
  assert.equal((await users.member.get('/api/invoices')).status, 403);
  const memberId = (await users.member.get('/api/auth/state')).data.user.id;
  await admin.patch(`/api/users/${memberId}`, { modules: { budgets: true } });
  assert.equal((await users.member.get('/api/invoices')).status, 200);
  // Eigene Modulrechte kann man nicht selbst setzen
  await users.other.patch('/api/me', { settings: { modules: { budgets: true } }, modules: { budgets: true } });
  assert.equal((await users.other.get('/api/invoices')).status, 403);
  // Admin-Endpunkte
  assert.equal((await users.member.get('/api/admin/outbox')).status, 403);
  assert.equal((await users.member.patch(`/api/users/${memberId}`, { role: 'admin' })).status, 403);
  // Marken-Liste gefiltert
  assert.equal((await users.other.get('/api/brands')).data.length, 1);
});

test('Globale Suche findet markenübergreifend und berücksichtigt Rechte', async () => {
  const s = (await admin.get('/api/search?q=ITB%202027')).data.results;
  assert.ok(s.some((r) => r.type === 'task' && r.id === taskId));
  assert.ok(s.some((r) => r.type === 'tag'));
  const o = (await users.other.get('/api/search?q=ITB%202027')).data.results;
  assert.ok(!o.some((r) => r.id === taskId), 'keine Treffer ohne Berechtigung');
});

let mediaId;
test('Datei-Upload: privat, Deduplizierung, Versionen, Range-Requests', async () => {
  const bytes = Buffer.from('FAKE-MP4-CONTENT-'.repeat(1000));
  const up = await users.member.call('POST', `/api/media/upload?name=reel.mp4&mime=video/mp4&entityType=task&entityId=${taskId}`, undefined, { raw: bytes, headers: { 'Content-Type': 'application/octet-stream' } });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  mediaId = up.data.id;
  assert.equal(up.data.size, bytes.length);
  const again = await users.member.call('POST', '/api/media/upload?name=kopie.mp4&mime=video/mp4', undefined, { raw: bytes, headers: { 'Content-Type': 'application/octet-stream' } });
  assert.equal(again.data.duplicateContent, true);
  const files = fs.readdirSync(path.join(config.storageDir), { recursive: true }).filter((f) => !String(f).startsWith('tmp') && fs.statSync(path.join(config.storageDir, f)).isFile());
  assert.equal(files.length, 1, 'identische Datei nur einmal gespeichert');
  // ohne Anmeldung kein Zugriff
  assert.equal((await fetch(`${base}/api/media/${mediaId}/download`)).status, 401);
  // Download mit Range
  const res = await fetch(`${base}/api/media/${mediaId}/view`, { headers: { Cookie: users.member.cookie, Range: 'bytes=0-9' } });
  assert.equal(res.status, 206);
  assert.equal((await res.text()).length, 10);
  // Aufgabe zeigt Anhang
  assert.equal((await users.member.get(`/api/tasks/${taskId}`)).data.media.length, 1);
  // neue Version übernimmt Verknüpfung
  const v2 = await users.member.call('POST', `/api/media/upload?name=reel.mp4&mime=video/mp4&previousVersionId=${mediaId}`, undefined, { raw: Buffer.from('V2'), headers: { 'Content-Type': 'application/octet-stream' } });
  assert.equal(v2.data.version, 2);
  assert.ok((await users.member.get(`/api/tasks/${taskId}`)).data.media.some((m) => m.id === v2.data.id));
  // Nutzer ohne Markenrecht – aber Datei ohne Marke ist Aufgabe-intern? Datei hat keine Marke ⇒ lesbar; Datei mit fremder Marke nicht
  const at = brands.find((b) => b.slug === 'anex-tour').id;
  const branded = await users.member.call('POST', `/api/media/upload?name=logo.png&mime=image/png&brandId=${at}`, undefined, { raw: Buffer.from('PNG'), headers: { 'Content-Type': 'application/octet-stream' } });
  assert.equal((await fetch(`${base}/api/media/${branded.data.id}/download`, { headers: { Cookie: users.other.cookie } })).status, 404);
});

test('Kommentare mit Video-Zeitmarke und @Erwähnung', async () => {
  const c = await users.approver.post('/api/comments', { entityType: 'media', entityId: mediaId, body: '@Mia Textstörer bei Sekunde 15 ändern', timecode: 15 });
  assert.equal(c.status, 200);
  const m = (await users.member.get(`/api/media/${mediaId}`)).data;
  assert.equal(m.comments[0].timecode, 15);
  const n = (await users.member.get('/api/notifications')).data.items;
  assert.ok(n.some((x) => x.type === 'mention'), 'Erwähnung benachrichtigt');
  await users.member.patch(`/api/comments/${c.data.id}`, { resolved: true });
  assert.ok((await users.member.get(`/api/media/${mediaId}`)).data.comments[0].resolved_at);
});

test('Freigabeprozess: einreichen, Änderungen, erneut, freigeben, dokumentiert', async () => {
  const at = brands.find((b) => b.slug === 'anex-tour').id;
  const content = await users.member.post('/api/content', { title: 'Sommer-Reel', brandId: at, platform: 'instagram', format: 'reel', publishDate: '2030-02-01' });
  assert.equal(content.status, 200, JSON.stringify(content.data));
  const approverId = (await users.approver.get('/api/auth/state')).data.user.id;
  const memberId = (await users.member.get('/api/auth/state')).data.user.id;
  assert.equal((await users.member.post('/api/approvals', { entityType: 'content', entityId: content.data.id, reviewerIds: [memberId] })).status, 400, 'nur Freigabeberechtigte');
  const a = await users.member.post('/api/approvals', { entityType: 'content', entityId: content.data.id, reviewerIds: [approverId] });
  assert.equal(a.status, 200);
  assert.equal((await users.member.post(`/api/approvals/${a.data.id}/decide`, { decision: 'approved' })).status, 403, 'Einreichende kann nicht selbst freigeben');
  assert.equal((await users.approver.post(`/api/approvals/${a.data.id}/decide`, { decision: 'changes_requested' })).status, 400, 'Begründung nötig');
  await users.approver.post(`/api/approvals/${a.data.id}/decide`, { decision: 'changes_requested', comment: 'Logo größer' });
  assert.equal((await users.member.get(`/api/content/${content.data.id}`)).data.approvalStatus, 'changes_requested');
  const a2 = await users.member.post('/api/approvals', { entityType: 'content', entityId: content.data.id, reviewerIds: [approverId] });
  assert.equal(a2.data.version_label, 'Runde 2');
  const d = await users.approver.post(`/api/approvals/${a2.data.id}/decide`, { decision: 'approved' });
  assert.equal(d.data.status, 'approved');
  assert.ok(d.data.reviewers[0].decided_at, 'Zeitpunkt dokumentiert');
  assert.equal((await users.member.get(`/api/content/${content.data.id}`)).data.approvalStatus, 'approved');
  assert.equal((await users.member.post(`/api/approvals/${a2.data.id}/status`, { status: 'ready' })).status, 200);
  const csv = await fetch(`${base}/api/content-export?format=csv&ids=${content.data.id}`, { headers: { Cookie: users.member.cookie } });
  assert.match(await csv.text(), /Sommer-Reel/);
});

test('Erinnerungen werden serverseitig erzeugt (ohne geöffnete App) und nicht doppelt', async () => {
  const memberId = (await users.member.get('/api/auth/state')).data.user.id;
  const r = await admin.post('/api/tasks', { title: 'Erinnerungstest', ownerId: memberId, internalDeadline: '2031-05-08', reminders: [7, 1] });
  const before = get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = ?', memberId, 'reminder').n;
  runReminders('2031-05-01');
  runReminders('2031-05-01');
  const after1 = get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = ?', memberId, 'reminder').n;
  assert.equal(after1, before + 1, 'genau eine Erinnerung 7 Tage vorher');
  runReminders('2031-05-09');
  assert.ok(get("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'overdue' AND title LIKE '%Erinnerungstest%'", memberId));
  // Opt-out respektieren
  await users.member.patch('/api/me', { settings: { notify: { reminder: false } } });
  runReminders('2031-05-07');
  assert.equal(get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = ?', memberId, 'reminder').n, after1);
  assert.ok(r.data.id);
});

test('Wiederkehrende Aufgaben erzeugen die nächste Instanz', async () => {
  const r = await admin.post('/api/tasks', { title: 'Monatsreport', internalDeadline: '2030-03-31', recurrence: 'monthly' });
  await admin.patch(`/api/tasks/${r.data.id}`, { status: 'done' });
  assert.equal(runRecurrence('2030-03-15'), 1);
  assert.equal(runRecurrence('2030-03-15'), 0, 'nur einmal');
  const next = get("SELECT internal_deadline FROM tasks WHERE title = 'Monatsreport' AND id != ?", r.data.id);
  assert.equal(next.internal_deadline.slice(0, 10), '2030-04-30');
});

test('Konfiguration: Status umbenennen zerstört keine Daten', async () => {
  const opts = (await admin.get('/api/options')).data.task_status;
  const ip = opts.find((o) => o.key === 'in_progress');
  await admin.patch(`/api/options/${ip.id}`, { label: 'Läuft' });
  assert.equal((await admin.get(`/api/tasks/${taskId}`)).data.status, 'in_progress');
  assert.equal((await users.member.patch(`/api/options/${ip.id}`, { label: 'x' })).status, 403);
});

test('Dauerhafte Speicherung: Daten überstehen Neustart der Datenbank', async () => {
  closeDb();
  openDb(config.dbFile);
  assert.equal(get('SELECT title FROM tasks WHERE id = ?', taskId).title, 'ITB 2027 Reel');
  assert.equal((await admin.get(`/api/tasks/${taskId}`)).status, 200, 'Sitzung bleibt gültig');
});

test('Testdaten lassen sich vollständig entfernen, echte Daten bleiben', async () => {
  const { seed } = await import('../scripts/seed.js');
  const realNotifs = get('SELECT COUNT(*) AS n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.is_test = 0').n;
  const mails = get('SELECT COUNT(*) AS n FROM mail_outbox').n;
  await seed({ quiet: true, password: PW });
  assert.ok(get('SELECT COUNT(*) AS n FROM tasks WHERE is_test = 1').n >= 50, 'mindestens 50 Demo-Aufgaben');
  assert.deepEqual(get("SELECT GROUP_CONCAT(first_name) AS n FROM (SELECT first_name FROM users WHERE is_test = 1 ORDER BY first_name)").n, 'Florian,Ju-Hee,Serdar');
  const range = get('SELECT MIN(publish_date) AS a, MAX(publish_date) AS b FROM content_items WHERE is_test = 1');
  assert.ok((Date.parse(range.b) - Date.parse(range.a)) / 86400000 >= 56, 'Redaktionskalender über mindestens 8 Wochen');
  assert.equal(get('SELECT COUNT(DISTINCT brand_id) AS n FROM content_items WHERE is_test = 1').n, 7, 'alle sieben Marken');
  for (const t of ['campaigns', 'events', 'ideas', 'tools', 'contacts', 'invoices', 'articles', 'approvals', 'media', 'absences']) assert.ok(get(`SELECT COUNT(*) AS n FROM ${t} WHERE is_test = 1`).n > 0, `Demodaten in ${t}`);
  assert.equal(get('SELECT COUNT(*) AS n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.is_test = 0').n, realNotifs, 'keine Benachrichtigungen an echte Benutzer');
  assert.equal(get('SELECT COUNT(*) AS n FROM mail_outbox').n, mails, 'keine E-Mails');
  assert.equal(get('SELECT COUNT(*) AS n FROM approvals a JOIN approval_reviewers r ON r.approval_id = a.id WHERE r.user_id = a.requested_by').n, 0, 'keine Selbstfreigaben');
  assert.equal((await seed({ quiet: true, password: PW })), null, 'kein doppeltes Anlegen');
  // Dashboard und Suche funktionieren mit Demodaten
  assert.equal((await admin.get('/api/dashboard')).status, 200);
  assert.ok((await admin.get('/api/search?q=Antalya')).data.results.length > 0);
  const r = await admin.post('/api/admin/remove-test-data', { confirm: 'TESTDATEN LÖSCHEN' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(get('SELECT COUNT(*) AS n FROM tasks WHERE is_test = 1').n, 0);
  assert.equal(get('SELECT COUNT(*) AS n FROM users WHERE is_test = 1').n, 0);
  assert.ok(get('SELECT 1 FROM tasks WHERE id = ?', taskId), 'echte Aufgabe bleibt');
  assert.equal(get('SELECT COUNT(*) AS n FROM media WHERE is_test = 1').n, 0);
  assert.equal(get("SELECT COUNT(*) AS n FROM activity WHERE entity_type = 'approval' AND entity_id NOT IN (SELECT id FROM approvals)").n, 0, 'keine verwaisten Protokolleinträge');
});

test('Letzter Administrator kann nicht herabgestuft werden', async () => {
  const me = (await admin.get('/api/auth/state')).data.user;
  assert.equal((await admin.patch(`/api/users/${me.id}`, { role: 'member' })).status, 400);
  assert.equal((await admin.patch(`/api/users/${me.id}`, { active: false })).status, 400);
  run('SELECT 1');
});
