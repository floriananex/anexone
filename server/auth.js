// Authentifizierung: Passwort-Hashing (scrypt), Sitzungen, Rollen- und Markenrechte.
import { get, all, run } from './db.js';
import { config } from './config.js';
import { now, token, sha256, HttpError, forbidden, bad, randomBytes, b64, fromB64, safeEqual } from './util.js';

// Passwort-Hashing: PBKDF2-SHA-256 über Web Crypto (Node.js und Cloudflare) mit optionalem „Pepper“
// (geheimer Zusatzwert aus der Umgebungsvariable PASSWORD_PEPPER, liegt nicht in der Datenbank).
// Iterationen: lokal 310.000, auf Cloudflare 20.000 (10-ms-CPU-Grenze im kostenlosen Tarif) – siehe Dokumentation.
async function pbkdf2(pw, salt, iterations, pepper) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${pw}\u0000${pepper}`), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, 256));
}

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const it = config.pbkdf2Iterations;
  const key = await pbkdf2(pw, salt, it, config.passwordPepper);
  return `pbkdf2$sha256$${it}$${b64(salt)}$${b64(key)}$${config.passwordPepper ? 'p' : 'n'}`;
}

// Ältere lokale Installationen nutzten scrypt – Prüfung wird vom Node.js-Adapter bereitgestellt.
let legacyVerify = null;
export const setLegacyVerify = (fn) => { legacyVerify = fn; };

export async function verifyPassword(pw, stored) {
  if (!stored) return false;
  if (stored.startsWith('scrypt$')) return legacyVerify ? legacyVerify(pw, stored) : false;
  if (!stored.startsWith('pbkdf2$')) return false;
  const [, , it, saltB64, keyB64] = stored.split('$');
  const expected = fromB64(keyB64);
  const key = await pbkdf2(pw, fromB64(saltB64), Number(it), config.passwordPepper);
  return safeEqual(key, expected);
}

let dummyHash = null;
// Gleiche Rechenzeit für unbekannte Konten (verhindert das Erraten existierender E-Mail-Adressen)
export async function dummyVerify(pw) {
  if (!dummyHash) dummyHash = await hashPassword('dummy-password-0');
  await verifyPassword(pw, dummyHash);
  return false;
}

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10) throw bad('Das Passwort muss mindestens 10 Zeichen lang sein.');
  if (pw.length > 200) throw bad('Das Passwort ist zu lang.');
  if (!/[A-Za-zÄÖÜäöüß]/.test(pw) || !/[0-9\W_]/.test(pw)) throw bad('Das Passwort muss Buchstaben und mindestens eine Zahl oder ein Sonderzeichen enthalten.');
  return pw;
}

export const SESSION_COOKIE = 'anex_session';

export function createSession(userId, ctx) {
  const raw = token(32);
  const t = now();
  const expires = new Date(Date.now() + config.sessionDays * 86400000).toISOString();
  run('INSERT INTO sessions(id, user_id, created_at, expires_at, last_seen_at, user_agent, ip) VALUES (?,?,?,?,?,?,?)',
    sha256(raw), userId, t, expires, t, String(ctx.header('user-agent') || '').slice(0, 300), ctx.ip || null);
  return { raw, expires };
}

export function sessionCookie(raw, expires, secure = config.production) {
  const parts = [`${SESSION_COOKIE}=${raw}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  parts.push(raw ? `Expires=${new Date(expires).toUTCString()}` : 'Max-Age=0');
  return parts.join('; ');
}

export function loadSession(raw) {
  if (!raw) return null;
  const s = get(`SELECT s.id AS sid, s.expires_at, s.last_seen_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`, sha256(raw));
  if (!s) return null;
  if (s.expires_at < now() || !s.active) { run('DELETE FROM sessions WHERE id = ?', s.sid); return null; }
  // Gleitende Aktualisierung höchstens alle 5 Minuten
  if (Date.now() - Date.parse(s.last_seen_at) > 300_000) run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', now(), s.sid);
  return s;
}

export function destroySession(raw) {
  if (raw) run('DELETE FROM sessions WHERE id = ?', sha256(raw));
}

// Client-IP wird vom Plattform-Adapter ermittelt (Node: Socket bzw. X-Forwarded-For bei TRUST_PROXY, Cloudflare: CF-Connecting-IP)
export function clientIp(ctx) {
  return ctx.ip || 'unknown';
}

// ---- Rechte ----
// Rollen: admin (alles), member (bearbeiten in zugewiesenen Marken), approver (wie member + Freigaben),
// guest (nur lesen in zugewiesenen Marken). Durchsetzung ausschließlich serverseitig.
export const ROLES = ['admin', 'member', 'approver', 'guest'];

export function requireUser(ctx) {
  if (!ctx.user) throw new HttpError(401, 'Bitte melde dich an.');
  return ctx.user;
}
export function requireAdmin(ctx) {
  requireUser(ctx);
  if (ctx.user.role !== 'admin') throw forbidden('Nur Administratoren dürfen diese Aktion ausführen.');
}
export function requireWriter(ctx) {
  requireUser(ctx);
  if (ctx.user.role === 'guest') throw forbidden('Gäste haben nur Leserechte.');
}

// Liefert { all: true } für Admins, sonst Sets der lesbaren bzw. bearbeitbaren Marken-IDs.
export function brandAccess(user) {
  if (user.role === 'admin') return { all: true, read: null, write: null };
  const rows = all('SELECT brand_id, access FROM user_brands WHERE user_id = ?', user.id);
  const read = new Set(rows.map((r) => r.brand_id));
  const write = new Set(user.role === 'guest' ? [] : rows.filter((r) => r.access === 'edit').map((r) => r.brand_id));
  return { all: false, read, write };
}

export function canReadBrand(user, brandId) {
  const a = brandAccess(user);
  return a.all || a.read.has(brandId);
}
export function canWriteBrand(user, brandId) {
  const a = brandAccess(user);
  return a.all || a.write.has(brandId);
}

// SQL-Fragment: Datensatz mit Marken-Verknüpfung ist lesbar, wenn Admin, Marke freigegeben, keine Marke, oder persönlich beteiligt.
export function brandFilterSql(user, brandColumn) {
  if (user.role === 'admin') return { sql: '1=1', params: [] };
  return {
    sql: `(${brandColumn} IS NULL OR ${brandColumn} IN (SELECT brand_id FROM user_brands WHERE user_id = ?))`,
    params: [user.id],
  };
}

export function assertBrandsWritable(user, brandIds = []) {
  for (const b of brandIds) if (!canWriteBrand(user, b)) throw forbidden('Keine Schreibrechte für mindestens eine der gewählten Marken.');
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, email: u.email, firstName: u.first_name, lastName: u.last_name, name: `${u.first_name} ${u.last_name}`.trim() || u.email,
    position: u.position, department: u.department, role: u.role, avatarMediaId: u.avatar_media_id, locale: u.locale, theme: u.theme,
    availability: u.availability, deputyUserId: u.deputy_user_id, active: !!u.active, isTest: !!u.is_test,
    modules: (() => { try { return JSON.parse(u.modules_json || '{}'); } catch { return {}; } })(),
  };
}
