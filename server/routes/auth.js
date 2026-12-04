// Ersteinrichtung, Anmeldung, Einladungen, Passwort-Reset, Profil und Benutzerverwaltung.
import { get, all, run, tx } from '../db.js';
import { config } from '../config.js';
import { rateLimit } from '../http.js';
import { sendMail, mailConfigured } from '../mailer.js';
import { logActivity } from '../services.js';
import {
  hashPassword, verifyPassword, dummyVerify, validatePassword, createSession, destroySession, sessionCookie, SESSION_COOKIE,
  requireUser, requireAdmin, publicUser, clientIp, ROLES,
} from '../auth.js';
import { uuid, now, token, sha256, v, bad, forbidden, notFound, HttpError, parseJson, safeEqualStr } from '../util.js';

const userCount = () => get('SELECT COUNT(*) AS n FROM users').n;

function userBrands(userId) {
  return all('SELECT brand_id AS brandId, access, responsible FROM user_brands WHERE user_id = ?', userId);
}

export default function (r) {
  // Status für das Frontend: Ersteinrichtung nötig? Wer ist angemeldet?
  r.get('/api/auth/state', (ctx) => ({
    needsSetup: userCount() === 0,
    setupTokenRequired: !!config.setupToken || config.platform === 'cloudflare',
    platform: config.platform,
    maxUploadMb: config.maxUploadMb,
    user: ctx.user ? { ...publicUser(ctx.user), settings: parseJson(ctx.user.settings_json, {}), brands: userBrands(ctx.user.id) } : null,
    mailConfigured: mailConfigured(),
    demoActive: ctx.user ? !!get('SELECT 1 FROM users WHERE is_test = 1 LIMIT 1') : undefined,
  }));

  // Sichere Ersteinrichtung: nur möglich, solange noch kein Benutzer existiert.
  r.post('/api/setup', async (ctx) => {
    rateLimit(`setup:${clientIp(ctx)}`, 10, 15 * 60_000);
    const b = ctx.body;
    if (config.platform === 'cloudflare' && !config.setupToken) throw forbidden('Ersteinrichtung gesperrt: Bitte zuerst das Secret SETUP_TOKEN in Cloudflare setzen (siehe Anleitung).');
    if (config.setupToken && !safeEqualStr(b.setupToken, config.setupToken)) throw forbidden('Einrichtungstoken ist ungültig.');
    const email = v.email(b.email);
    const firstName = v.str(b.firstName, { max: 80, required: true, field: 'Vorname' });
    const lastName = v.str(b.lastName, { max: 80, required: true, field: 'Nachname' });
    const hash = await hashPassword(validatePassword(b.password));
    const id = uuid();
    tx(() => {
      if (userCount() > 0) throw forbidden('Die Ersteinrichtung wurde bereits abgeschlossen.');
      run(`INSERT INTO users(id, email, password_hash, first_name, last_name, position, role, email_verified_at, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`, id, email, hash, firstName, lastName, v.str(b.position, { max: 120 }) || 'Administrator', 'admin', now(), now(), now());
      logActivity(id, 'setup', 'user', id, 'Ersteinrichtung abgeschlossen – Administrator angelegt', {}, true);
    });
    const s = createSession(id, ctx);
    ctx.setCookie(sessionCookie(s.raw, s.expires, ctx.secure));
    return { ok: true };
  });

  r.post('/api/auth/login', async (ctx) => {
    const ip = clientIp(ctx);
    rateLimit(`login-ip:${ip}`, 20, 15 * 60_000);
    const email = v.email(ctx.body.email);
    rateLimit(`login-user:${email}`, 8, 15 * 60_000);
    const u = get('SELECT * FROM users WHERE email = ?', email);
    // Gleiche Antwortzeit/Meldung für unbekannte Konten
    const ok = u?.password_hash ? await verifyPassword(String(ctx.body.password || ''), u.password_hash) : await dummyVerify(String(ctx.body.password || ''));
    if (!u || !ok || !u.active) {
      logActivity(u?.id, 'login_failed', 'user', u?.id, `Fehlgeschlagene Anmeldung für ${email}`, { ip }, true);
      throw new HttpError(401, 'E-Mail-Adresse oder Passwort ist falsch.');
    }
    const s = createSession(u.id, ctx);
    ctx.setCookie(sessionCookie(s.raw, s.expires, ctx.secure));
    logActivity(u.id, 'login', 'user', u.id, 'Anmeldung', { ip }, true);
    return { ok: true };
  });

  r.post('/api/auth/logout', (ctx) => {
    destroySession(ctx.cookies[SESSION_COOKIE]);
    ctx.setCookie(sessionCookie('', 0, ctx.secure));
    return { ok: true };
  });

  r.post('/api/auth/logout-all', (ctx) => {
    const u = requireUser(ctx);
    run('DELETE FROM sessions WHERE user_id = ?', u.id);
    ctx.setCookie(sessionCookie('', 0, ctx.secure));
    logActivity(u.id, 'logout_all', 'user', u.id, 'Von allen Geräten abgemeldet', {}, true);
    return { ok: true };
  });

  // Passwort vergessen – Antwort verrät nicht, ob ein Konto existiert.
  r.post('/api/auth/forgot', async (ctx) => {
    rateLimit(`forgot:${clientIp(ctx)}`, 5, 15 * 60_000);
    const email = v.email(ctx.body.email);
    const u = get('SELECT * FROM users WHERE email = ? AND active = 1', email);
    if (u) {
      const raw = token();
      run('INSERT INTO password_resets(id, user_id, token_hash, expires_at, created_at) VALUES (?,?,?,?,?)',
        uuid(), u.id, sha256(raw), new Date(Date.now() + 3600_000).toISOString(), now());
      await sendMail({
        to: u.email, subject: 'ANEX ONE – Passwort zurücksetzen',
        text: `Hallo ${u.first_name},\n\nüber folgenden Link kannst du innerhalb von 60 Minuten ein neues Passwort festlegen:\n${config.appUrl}/reset/${raw}\n\nFalls du das nicht angefordert hast, ignoriere diese E-Mail.`,
      });
      logActivity(u.id, 'password_reset_requested', 'user', u.id, 'Passwort-Reset angefordert', {}, true);
    }
    return { ok: true };
  });

  r.post('/api/auth/reset', async (ctx) => {
    rateLimit(`reset:${clientIp(ctx)}`, 10, 15 * 60_000);
    const pr = get('SELECT * FROM password_resets WHERE token_hash = ?', sha256(String(ctx.body.token || '')));
    if (!pr || pr.used_at || pr.expires_at < now()) throw bad('Der Link ist ungültig oder abgelaufen.');
    const hash = await hashPassword(validatePassword(ctx.body.password));
    tx(() => {
      run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hash, now(), pr.user_id);
      run('UPDATE password_resets SET used_at = ? WHERE id = ?', now(), pr.id);
      run('DELETE FROM sessions WHERE user_id = ?', pr.user_id);
    });
    logActivity(pr.user_id, 'password_reset', 'user', pr.user_id, 'Passwort zurückgesetzt', {}, true);
    return { ok: true };
  });

  // ---- Einladungen ----
  r.get('/api/invitations', (ctx) => {
    requireAdmin(ctx);
    return all(`SELECT i.id, i.email, i.role, i.brand_ids_json, i.expires_at, i.accepted_at, i.revoked_at, i.created_at,
                       u.first_name || ' ' || u.last_name AS invited_by_name
                FROM invitations i LEFT JOIN users u ON u.id = i.invited_by ORDER BY i.created_at DESC`)
      .map((i) => ({ ...i, brandIds: parseJson(i.brand_ids_json, []), status: i.accepted_at ? 'accepted' : i.revoked_at ? 'revoked' : i.expires_at < now() ? 'expired' : 'open' }));
  });

  r.post('/api/invitations', async (ctx) => {
    requireAdmin(ctx);
    const email = v.email(ctx.body.email);
    const role = v.oneOf(ctx.body.role || 'member', ROLES, 'Rolle');
    const brandIds = v.ids(ctx.body.brandIds || [], 'Marken');
    if (get('SELECT 1 FROM users WHERE email = ?', email)) throw bad('Für diese E-Mail-Adresse existiert bereits ein Konto.');
    run("UPDATE invitations SET revoked_at = ? WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL", now(), email);
    const raw = token();
    const id = uuid();
    const expires = new Date(Date.now() + config.inviteDays * 86400000).toISOString();
    run('INSERT INTO invitations(id, email, token_hash, role, brand_ids_json, invited_by, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
      id, email, sha256(raw), role, JSON.stringify(brandIds), ctx.user.id, expires, now());
    const link = `${config.appUrl}/invite/${raw}`;
    const mail = await sendMail({
      to: email, subject: 'Einladung zu ANEX ONE',
      text: `Hallo,\n\n${ctx.user.first_name} ${ctx.user.last_name} hat dich zu ANEX ONE eingeladen – dem internen Social-Media- und Marketing-Workspace der ANEX Gruppe.\n\nÜber diesen persönlichen Link legst du dein Passwort fest (gültig bis ${new Date(expires).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' })}):\n${link}\n\nSeven brands. One team. One workspace.`,
    });
    logActivity(ctx.user.id, 'invite', 'invitation', id, `Einladung an ${email} erstellt`, { role }, true);
    // Der Link wird nur einmalig an den Admin zurückgegeben (z. B. zum manuellen Weitergeben); gespeichert ist nur der Hash.
    return { id, link, expiresAt: expires, mailDelivered: mail.delivered };
  });

  r.delete('/api/invitations/:id', (ctx) => {
    requireAdmin(ctx);
    const n = run('UPDATE invitations SET revoked_at = ? WHERE id = ? AND accepted_at IS NULL', now(), ctx.params.id).changes;
    if (!n) throw notFound('Einladung nicht gefunden oder bereits angenommen.');
    logActivity(ctx.user.id, 'invite_revoked', 'invitation', ctx.params.id, 'Einladung widerrufen', {}, true);
    return { ok: true };
  });

  function openInvite(raw) {
    const i = get('SELECT * FROM invitations WHERE token_hash = ?', sha256(String(raw || '')));
    if (!i || i.accepted_at || i.revoked_at || i.expires_at < now()) throw bad('Diese Einladung ist ungültig, abgelaufen oder wurde widerrufen.');
    return i;
  }

  r.get('/api/invite/:token', (ctx) => {
    rateLimit(`invite-check:${clientIp(ctx)}`, 30, 15 * 60_000);
    const i = openInvite(ctx.params.token);
    return { email: i.email, role: i.role, expiresAt: i.expires_at };
  });

  r.post('/api/invite/:token/accept', async (ctx) => {
    rateLimit(`invite-accept:${clientIp(ctx)}`, 10, 15 * 60_000);
    const b = ctx.body;
    const firstName = v.str(b.firstName, { max: 80, required: true, field: 'Vorname' });
    const lastName = v.str(b.lastName, { max: 80, required: true, field: 'Nachname' });
    const hash = await hashPassword(validatePassword(b.password));
    const id = uuid();
    tx(() => {
      const i = openInvite(ctx.params.token);
      if (get('SELECT 1 FROM users WHERE email = ?', i.email)) throw bad('Für diese E-Mail-Adresse existiert bereits ein Konto.');
      // Einladung per E-Mail-Link ⇒ E-Mail-Adresse gilt als verifiziert
      run(`INSERT INTO users(id, email, password_hash, first_name, last_name, position, department, role, email_verified_at, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`, id, i.email, hash, firstName, lastName, v.str(b.position, { max: 120 }) || '', v.str(b.department, { max: 120 }) || '', i.role, now(), now(), now());
      for (const bid of parseJson(i.brand_ids_json, [])) {
        if (get('SELECT 1 FROM brands WHERE id = ?', bid)) run('INSERT OR IGNORE INTO user_brands(user_id, brand_id, access) VALUES (?,?,?)', id, bid, i.role === 'guest' ? 'view' : 'edit');
      }
      run('UPDATE invitations SET accepted_at = ? WHERE id = ?', now(), i.id);
      logActivity(id, 'invite_accepted', 'user', id, `${firstName} ${lastName} ist dem Workspace beigetreten`, {}, true);
    });
    const s = createSession(id, ctx);
    ctx.setCookie(sessionCookie(s.raw, s.expires, ctx.secure));
    return { ok: true };
  });

  // ---- Eigenes Profil ----
  r.patch('/api/me', (ctx) => {
    const u = requireUser(ctx);
    const b = ctx.body;
    const patch = {};
    if (b.firstName !== undefined) patch.first_name = v.str(b.firstName, { max: 80, required: true, field: 'Vorname' });
    if (b.lastName !== undefined) patch.last_name = v.str(b.lastName, { max: 80, required: true, field: 'Nachname' });
    if (b.position !== undefined) patch.position = v.str(b.position, { max: 120 }) ?? '';
    if (b.department !== undefined) patch.department = v.str(b.department, { max: 120 }) ?? '';
    if (b.locale !== undefined) patch.locale = v.oneOf(b.locale, ['de', 'en'], 'Sprache');
    if (b.theme !== undefined) patch.theme = v.oneOf(b.theme, ['light', 'dark', 'system'], 'Darstellung');
    if (b.availability !== undefined) patch.availability = v.str(b.availability, { max: 80 }) || null;
    if (b.deputyUserId !== undefined) patch.deputy_user_id = b.deputyUserId || null;
    if (b.avatarMediaId !== undefined) patch.avatar_media_id = b.avatarMediaId || null;
    if (b.settings !== undefined) {
      if (typeof b.settings !== 'object' || JSON.stringify(b.settings).length > 20000) throw bad('Einstellungen ungültig.');
      patch.settings_json = JSON.stringify({ ...parseJson(u.settings_json, {}), ...b.settings });
    }
    const keys = Object.keys(patch);
    if (keys.length) run(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => patch[k]), now(), u.id);
    return { ok: true };
  });

  r.post('/api/me/password', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`pw:${u.id}`, 5, 15 * 60_000);
    if (!(await verifyPassword(String(ctx.body.currentPassword || ''), u.password_hash))) throw bad('Das aktuelle Passwort ist falsch.');
    const hash = await hashPassword(validatePassword(ctx.body.newPassword));
    run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hash, now(), u.id);
    run('DELETE FROM sessions WHERE user_id = ? AND id != ?', u.id, sha256(ctx.cookies[SESSION_COOKIE]));
    logActivity(u.id, 'password_changed', 'user', u.id, 'Passwort geändert', {}, true);
    return { ok: true };
  });

  // ---- Team & Benutzerverwaltung ----
  r.get('/api/users', (ctx) => {
    requireUser(ctx);
    const isAdmin = ctx.user.role === 'admin';
    return all('SELECT * FROM users ORDER BY active DESC, first_name').filter((u) => isAdmin || u.active).map((u) => ({
      ...publicUser(u), brands: userBrands(u.id),
      ...(isAdmin ? { lastLogin: get("SELECT MAX(created_at) AS t FROM activity WHERE actor_id = ? AND action = 'login'", u.id)?.t || null } : {}),
    }));
  });

  r.patch('/api/users/:id', (ctx) => {
    requireAdmin(ctx);
    const target = get('SELECT * FROM users WHERE id = ?', ctx.params.id);
    if (!target) throw notFound('Benutzer nicht gefunden.');
    const b = ctx.body;
    tx(() => {
      if (b.role !== undefined) {
        const role = v.oneOf(b.role, ROLES, 'Rolle');
        if (target.role === 'admin' && role !== 'admin' && get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n <= 1) throw bad('Es muss mindestens ein aktiver Administrator bestehen bleiben.');
        run('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', role, now(), target.id);
        logActivity(ctx.user.id, 'role_changed', 'user', target.id, `Rolle von ${target.email} auf „${role}“ geändert`, {}, true);
      }
      if (b.active !== undefined) {
        if (target.id === ctx.user.id && !b.active) throw bad('Du kannst dein eigenes Konto nicht deaktivieren.');
        if (target.role === 'admin' && !b.active && get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n <= 1) throw bad('Der letzte Administrator kann nicht deaktiviert werden.');
        run('UPDATE users SET active = ?, updated_at = ? WHERE id = ?', b.active ? 1 : 0, now(), target.id);
        if (!b.active) run('DELETE FROM sessions WHERE user_id = ?', target.id);
        logActivity(ctx.user.id, b.active ? 'user_activated' : 'user_deactivated', 'user', target.id, `${target.email} ${b.active ? 'aktiviert' : 'deaktiviert'}`, {}, true);
      }
      for (const [k, col] of [['position', 'position'], ['department', 'department'], ['firstName', 'first_name'], ['lastName', 'last_name']]) {
        if (b[k] !== undefined) run(`UPDATE users SET ${col} = ?, updated_at = ? WHERE id = ?`, v.str(b[k], { max: 120 }) ?? '', now(), target.id);
      }
      if (b.modules !== undefined) {
        if (typeof b.modules !== 'object' || Array.isArray(b.modules)) throw bad('Modulrechte ungültig.');
        const clean = Object.fromEntries(Object.entries(b.modules).filter(([k]) => /^[a-z_]{2,30}$/.test(k)).map(([k, val]) => [k, !!val]));
        run('UPDATE users SET modules_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(clean), now(), target.id);
        logActivity(ctx.user.id, 'modules_changed', 'user', target.id, `Modulrechte von ${target.email} geändert`, clean, true);
      }
      if (b.brands !== undefined) {
        if (!Array.isArray(b.brands)) throw bad('Markenzuordnung ungültig.');
        run('DELETE FROM user_brands WHERE user_id = ?', target.id);
        for (const x of b.brands) {
          if (!get('SELECT 1 FROM brands WHERE id = ?', x.brandId)) continue;
          run('INSERT INTO user_brands(user_id, brand_id, access, responsible) VALUES (?,?,?,?)', target.id, x.brandId, x.access === 'view' ? 'view' : 'edit', x.responsible ? 1 : 0);
        }
        logActivity(ctx.user.id, 'brands_changed', 'user', target.id, `Markenrechte von ${target.email} geändert`, {}, true);
      }
    });
    return { ok: true };
  });

  r.get('/api/admin/outbox', (ctx) => {
    requireAdmin(ctx);
    return all('SELECT id, to_email, subject, body, status, error, created_at FROM mail_outbox ORDER BY created_at DESC LIMIT 100');
  });
}
