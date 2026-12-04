// Querschnittsfunktionen: Kommentare, Freigaben, Benachrichtigungen, Marken, Konfiguration, Suche, Dashboard,
// Team/Kapazität, Abwesenheiten, Favoriten, Filter, Aktivitätsprotokoll, Papierkorb, Integrationen, Testdaten.
import { get, all, run, tx } from '../db.js';
import { getStore, isAssetKey } from '../storage.js';
import { config } from '../config.js';
import { requireUser, requireAdmin, requireWriter, brandAccess, canReadBrand, brandFilterSql, publicUser } from '../auth.js';
import { assertRead, assertWrite, canRead, hasModule } from '../access.js';
import { listTasks } from './tasks.js';
import { logActivity, notify, extractMentions } from '../services.js';
import { uuid, now, v, bad, forbidden, notFound, berlinToday, addDays, parseJson } from '../util.js';

const ENTITY_LINK = { task: (id) => `/tasks/${id}`, content: (id) => `/calendar?open=${id}`, campaign: (id) => `/campaigns/${id}`, event: (id) => `/events/${id}`, media: (id) => `/media/${id}`, idea: () => '/ideas', approval: () => '/approvals' };
const entityTitle = (type, row) => row.title || row.name || row.supplier || 'Eintrag';

export default function (r) {
  // ---------- Kommentare (inkl. Video-Zeitmarken, Erwähnungen) ----------
  r.post('/api/comments', (ctx) => {
    const user = requireUser(ctx);
    requireWriter(ctx);
    const { entityType, entityId } = ctx.body;
    const row = assertRead(user, entityType, entityId);
    const body = v.str(ctx.body.body, { max: 5000, required: true, field: 'Kommentar' });
    const timecode = ctx.body.timecode === undefined || ctx.body.timecode === null ? null : v.num(ctx.body.timecode, 'Zeitmarke');
    const id = uuid();
    run('INSERT INTO comments(id, entity_type, entity_id, author_id, body, timecode, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', id, entityType, entityId, user.id, body, timecode, now(), now());
    const title = entityTitle(entityType, row);
    logActivity(user.id, 'commented', entityType, entityId, `Kommentar zu „${title}“${timecode != null ? ` bei ${Math.floor(timecode / 60)}:${String(Math.floor(timecode % 60)).padStart(2, '0')}` : ''}`);
    const link = (ENTITY_LINK[entityType] || (() => null))(entityId);
    const mentioned = extractMentions(body).filter((uid) => { const u = get('SELECT * FROM users WHERE id = ?', uid); return u && canRead(u, entityType, row); });
    notify(mentioned, { type: 'mention', title: `${user.first_name} hat dich erwähnt`, body: `„${title}“: ${body.slice(0, 140)}`, link, exclude: user.id });
    const watchers = entityType === 'task'
      ? [row.owner_id, ...all('SELECT user_id FROM task_subscriptions WHERE task_id = ?', entityId).map((x) => x.user_id)]
      : [row.owner_id, row.created_by, row.uploaded_by];
    notify(watchers.filter((x) => !mentioned.includes(x)), { type: 'comment', title: `Neuer Kommentar: ${title}`, body: `${user.first_name}: ${body.slice(0, 140)}`, link, exclude: user.id });
    if (entityType === 'task') run('INSERT OR IGNORE INTO task_subscriptions(task_id, user_id) VALUES (?,?)', entityId, user.id);
    return { id };
  });

  r.patch('/api/comments/:id', (ctx) => {
    const user = requireUser(ctx);
    const c = get('SELECT * FROM comments WHERE id = ? AND deleted_at IS NULL', ctx.params.id);
    if (!c) throw notFound();
    assertRead(user, c.entity_type, c.entity_id);
    if (ctx.body.resolved !== undefined) {
      requireWriter(ctx);
      run('UPDATE comments SET resolved_at = ? WHERE id = ?', ctx.body.resolved ? now() : null, c.id);
    }
    if (ctx.body.body !== undefined) {
      if (c.author_id !== user.id) throw forbidden('Nur eigene Kommentare können bearbeitet werden.');
      run('UPDATE comments SET body = ?, updated_at = ? WHERE id = ?', v.str(ctx.body.body, { max: 5000, required: true }), now(), c.id);
    }
    return { ok: true };
  });
  r.delete('/api/comments/:id', (ctx) => {
    const user = requireUser(ctx);
    const c = get('SELECT * FROM comments WHERE id = ?', ctx.params.id);
    if (!c) throw notFound();
    if (c.author_id !== user.id && user.role !== 'admin') throw forbidden('Nur eigene Kommentare können gelöscht werden.');
    run('UPDATE comments SET deleted_at = ? WHERE id = ?', now(), c.id);
    return { ok: true };
  });

  // ---------- Freigabecenter ----------
  const APPROVAL_TABLE = { content: 'content_items', media: 'media', campaign: 'campaigns', task: 'tasks' };
  function approvalDetail(a) {
    return {
      ...a,
      reviewers: all(`SELECT ar.user_id, ar.decision, ar.decided_at, ar.comment, u.first_name || ' ' || u.last_name AS name FROM approval_reviewers ar JOIN users u ON u.id = ar.user_id WHERE ar.approval_id = ?`, a.id),
      requested_by_name: get("SELECT first_name || ' ' || last_name AS n FROM users WHERE id = ?", a.requested_by)?.n,
      history: all("SELECT summary, created_at, (SELECT first_name || ' ' || last_name FROM users WHERE id = actor_id) AS actor FROM activity WHERE entity_type = 'approval' AND entity_id = ? ORDER BY created_at", a.id),
    };
  }
  r.get('/api/approvals', (ctx) => {
    const user = requireUser(ctx);
    const rows = all('SELECT * FROM approvals ORDER BY updated_at DESC LIMIT 500').filter((a) => canRead(user, 'approval', a));
    let out = rows.map(approvalDetail);
    if (ctx.query.mine === '1') out = out.filter((a) => a.reviewers.some((x) => x.user_id === user.id && !x.decision) && ['submitted', 'in_review'].includes(a.status));
    if (ctx.query.status) out = out.filter((a) => a.status === ctx.query.status);
    if (ctx.query.entityType && ctx.query.entityId) out = out.filter((a) => a.entity_type === ctx.query.entityType && a.entity_id === ctx.query.entityId);
    return out;
  });

  r.post('/api/approvals', (ctx) => {
    const user = requireUser(ctx);
    requireWriter(ctx);
    const entityType = v.oneOf(ctx.body.entityType, Object.keys(APPROVAL_TABLE), 'Objekttyp');
    const target = assertWrite(user, entityType, ctx.body.entityId);
    const reviewers = v.ids(ctx.body.reviewerIds, 'Freigabeberechtigte');
    if (!reviewers?.length) throw bad('Bitte mindestens eine freigabeberechtigte Person wählen.');
    for (const rid of reviewers) {
      const ru = get('SELECT role, active FROM users WHERE id = ?', rid);
      if (!ru || !ru.active || !['admin', 'approver'].includes(ru.role)) throw bad('Nur Administratoren oder Freigabeberechtigte können prüfen.');
    }
    const prevCount = get('SELECT COUNT(*) AS n FROM approvals WHERE entity_type = ? AND entity_id = ?', entityType, target.id).n;
    const id = uuid();
    const title = entityTitle(entityType, target);
    tx(() => {
      run('INSERT INTO approvals(id, entity_type, entity_id, title, status, version_label, requested_by, due_date, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        id, entityType, target.id, title, 'submitted', target.version ? `v${target.version}` : `Runde ${prevCount + 1}`, user.id, v.date(ctx.body.dueDate) ?? null, v.str(ctx.body.note, { max: 2000 }) || '', now(), now());
      for (const rid of reviewers) run('INSERT INTO approval_reviewers(approval_id, user_id) VALUES (?,?)', id, rid);
      if (entityType === 'content') run("UPDATE content_items SET approval_status = 'submitted', updated_at = ? WHERE id = ?", now(), target.id);
      if (entityType === 'media') run("UPDATE media SET approval_status = 'submitted' WHERE id = ?", target.id);
      if (entityType === 'task') run("UPDATE tasks SET status = 'in_review', updated_at = ? WHERE id = ?", now(), target.id);
      logActivity(user.id, 'submitted', 'approval', id, `Zur Freigabe eingereicht${prevCount ? ' (erneute Freigabe)' : ''}`);
      logActivity(user.id, 'submitted', entityType, target.id, 'Zur Freigabe eingereicht');
    });
    notify(reviewers, { type: 'approval_request', title: `Freigabe angefragt: ${title}`, body: `von ${user.first_name} ${user.last_name}`, link: '/approvals', exclude: user.id });
    return approvalDetail(get('SELECT * FROM approvals WHERE id = ?', id));
  });

  r.post('/api/approvals/:id/decide', (ctx) => {
    const user = requireUser(ctx);
    const a = get('SELECT * FROM approvals WHERE id = ?', ctx.params.id);
    if (!a) throw notFound();
    const rev = get('SELECT * FROM approval_reviewers WHERE approval_id = ? AND user_id = ?', a.id, user.id);
    if (!rev && user.role !== 'admin') throw forbidden('Du bist für diese Freigabe nicht als Prüfer:in eingetragen.');
    if (!['admin', 'approver'].includes(user.role)) throw forbidden('Keine Freigabeberechtigung.');
    if (!['submitted', 'in_review'].includes(a.status)) throw bad('Diese Freigabe ist bereits abgeschlossen.');
    const decision = v.oneOf(ctx.body.decision, ['approved', 'changes_requested'], 'Entscheidung');
    const comment = v.str(ctx.body.comment, { max: 2000 }) || '';
    if (decision === 'changes_requested' && !comment) throw bad('Bitte beschreibe die gewünschten Änderungen.');
    tx(() => {
      if (rev) run('UPDATE approval_reviewers SET decision = ?, decided_at = ?, comment = ? WHERE approval_id = ? AND user_id = ?', decision, now(), comment, a.id, user.id);
      else run('INSERT INTO approval_reviewers(approval_id, user_id, decision, decided_at, comment) VALUES (?,?,?,?,?)', a.id, user.id, decision, now(), comment);
      const all_ = all('SELECT decision FROM approval_reviewers WHERE approval_id = ?', a.id);
      let status = 'in_review';
      if (decision === 'changes_requested') status = 'changes_requested';
      else if (all_.every((x) => x.decision === 'approved')) status = 'approved';
      run('UPDATE approvals SET status = ?, updated_at = ? WHERE id = ?', status, now(), a.id);
      const map = { approved: { content: 'approved', media: 'approved', task: 'approved' }, changes_requested: { content: 'changes_requested', media: 'changes_requested', task: 'rework' } }[status];
      if (map?.[a.entity_type]) {
        const col = a.entity_type === 'task' ? 'status' : 'approval_status';
        run(`UPDATE ${APPROVAL_TABLE[a.entity_type]} SET ${col} = ? WHERE id = ?`, map[a.entity_type], a.entity_id);
      }
      logActivity(user.id, decision, 'approval', a.id, `${decision === 'approved' ? 'Freigegeben' : 'Änderungen angefordert'} (${a.version_label})${comment ? `: ${comment}` : ''}`);
      logActivity(user.id, decision, a.entity_type, a.entity_id, decision === 'approved' ? `Freigegeben von ${user.first_name} ${user.last_name} (${a.version_label})` : 'Änderungen angefordert');
      if (comment) run('INSERT INTO comments(id, entity_type, entity_id, author_id, body, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', uuid(), a.entity_type, a.entity_id, user.id, `[Freigabe] ${comment}`, now(), now());
    });
    notify(a.requested_by, { type: 'approval_decision', title: decision === 'approved' ? `Freigegeben: ${a.title}` : `Änderungen angefordert: ${a.title}`, body: comment, link: '/approvals', exclude: user.id });
    return approvalDetail(get('SELECT * FROM approvals WHERE id = ?', a.id));
  });

  r.post('/api/approvals/:id/status', (ctx) => {
    const user = requireUser(ctx);
    const a = get('SELECT * FROM approvals WHERE id = ?', ctx.params.id);
    if (!a) throw notFound();
    assertWrite(user, a.entity_type, a.entity_id);
    const status = v.oneOf(ctx.body.status, ['ready', 'published'], 'Status');
    if (a.status !== 'approved' && a.status !== 'ready') throw bad('Nur freigegebene Inhalte können zur Veröffentlichung markiert werden.');
    run('UPDATE approvals SET status = ?, updated_at = ? WHERE id = ?', status, now(), a.id);
    if (a.entity_type === 'content') run('UPDATE content_items SET approval_status = ?, publish_status = ? WHERE id = ?', status, status === 'published' ? 'published' : 'scheduled', a.entity_id);
    logActivity(user.id, status, 'approval', a.id, status === 'ready' ? 'Zur Veröffentlichung bereit' : 'Als veröffentlicht markiert');
    return { ok: true };
  });

  // ---------- Benachrichtigungen ----------
  r.get('/api/notifications', (ctx) => {
    const user = requireUser(ctx);
    return {
      unread: get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', user.id).n,
      items: all('SELECT id, type, title, body, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100', user.id),
    };
  });
  r.post('/api/notifications/read', (ctx) => {
    const user = requireUser(ctx);
    if (ctx.body.all) run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now(), user.id);
    else for (const id of v.ids(ctx.body.ids || [], 'IDs')) run('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?', ctx.body.unread ? null : now(), id, user.id);
    return { ok: true };
  });

  // ---------- Marken ----------
  const brandApi = (b, user) => ({
    id: b.id, slug: b.slug, name: b.name, short: b.short, color: b.color, description: b.description, audiences: b.audiences, guidelines: b.guidelines,
    channels: parseJson(b.channels_json, []), categories: parseJson(b.categories_json, []), logoMediaId: b.logo_media_id, laterSocialSet: b.later_social_set,
    sort: b.sort, archivedAt: b.archived_at,
    canWrite: brandAccess(user).all || brandAccess(user).write.has(b.id),
    members: all(`SELECT u.id, u.first_name || ' ' || u.last_name AS name, ub.responsible, ub.access FROM user_brands ub JOIN users u ON u.id = ub.user_id WHERE ub.brand_id = ? AND u.active = 1`, b.id),
  });
  r.get('/api/brands', (ctx) => {
    const user = requireUser(ctx);
    const rows = all(`SELECT * FROM brands WHERE ${ctx.query.archived === '1' ? '1=1' : 'archived_at IS NULL'} ORDER BY sort, name`);
    // Mit ?all=1 erhalten alle Angemeldeten Name/Farbe/Kürzel sämtlicher Marken (zur Anzeige verknüpfter Aufgaben), ohne Details.
    if (ctx.query.all === '1') return rows.map((b) => (canReadBrand(user, b.id) ? { ...brandApi(b, user), canRead: true } : { id: b.id, slug: b.slug, name: b.name, short: b.short, color: b.color, logoMediaId: b.logo_media_id, canRead: false, canWrite: false }));
    return rows.filter((b) => canReadBrand(user, b.id)).map((b) => brandApi(b, user));
  });
  r.post('/api/brands', (ctx) => {
    requireAdmin(ctx);
    const name = v.str(ctx.body.name, { max: 80, required: true, field: 'Name' });
    const slug = name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || uuid().slice(0, 8);
    if (get('SELECT 1 FROM brands WHERE slug = ?', slug)) throw bad('Eine Marke mit diesem Namen existiert bereits.');
    const id = uuid();
    run('INSERT INTO brands(id, slug, name, short, color, sort, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', id, slug, name,
      v.str(ctx.body.short, { max: 4 }) || name.slice(0, 2).toUpperCase(), /^#[0-9a-f]{6}$/i.test(ctx.body.color || '') ? ctx.body.color : '#0B1F5C',
      (get('SELECT MAX(sort) AS m FROM brands').m ?? 0) + 1, now(), now());
    logActivity(ctx.user.id, 'created', 'brand', id, `Marke „${name}“ angelegt`, {}, true);
    return brandApi(get('SELECT * FROM brands WHERE id = ?', id), ctx.user);
  });
  r.patch('/api/brands/:id', (ctx) => {
    const user = requireUser(ctx);
    const b = get('SELECT * FROM brands WHERE id = ?', ctx.params.id);
    if (!b) throw notFound();
    const isAdmin = user.role === 'admin';
    if (!isAdmin && !brandAccess(user).write.has(b.id)) throw forbidden();
    const p = ctx.body;
    const patch = {};
    // Stammdaten (Name, Farbe, Logo, Reihenfolge, Archiv) nur Admin; Inhalte (Beschreibung, Richtlinien …) auch Markenverantwortliche
    if (isAdmin) {
      if (p.name !== undefined) patch.name = v.str(p.name, { max: 80, required: true, field: 'Name' });
      if (p.short !== undefined) patch.short = v.str(p.short, { max: 4 }) || '';
      if (p.color !== undefined) { if (!/^#[0-9a-f]{6}$/i.test(p.color)) throw bad('Farbe muss ein Hex-Wert sein.'); patch.color = p.color; }
      if (p.logoMediaId !== undefined) patch.logo_media_id = p.logoMediaId || null;
      if (p.sort !== undefined) patch.sort = v.num(p.sort);
      if (p.archived !== undefined) patch.archived_at = p.archived ? now() : null;
      if (p.laterSocialSet !== undefined) patch.later_social_set = v.str(p.laterSocialSet, { max: 120 }) || null;
    }
    if (p.description !== undefined) patch.description = v.str(p.description, { max: 5000 }) || '';
    if (p.audiences !== undefined) patch.audiences = v.str(p.audiences, { max: 5000 }) || '';
    if (p.guidelines !== undefined) patch.guidelines = v.str(p.guidelines, { max: 20000 }) || '';
    if (p.channels !== undefined) patch.channels_json = JSON.stringify((p.channels || []).slice(0, 20).map((c) => ({ platform: String(c.platform || '').slice(0, 40), handle: String(c.handle || '').slice(0, 120), url: String(c.url || '').slice(0, 500) })));
    if (p.categories !== undefined) patch.categories_json = JSON.stringify((p.categories || []).map((c) => String(c).slice(0, 60)).slice(0, 50));
    const keys = Object.keys(patch);
    if (keys.length) run(`UPDATE brands SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => patch[k]), now(), b.id);
    logActivity(user.id, 'updated', 'brand', b.id, `Marke „${b.name}“ bearbeitet`, { fields: keys }, isAdmin);
    return brandApi(get('SELECT * FROM brands WHERE id = ?', b.id), user);
  });
  r.get('/api/brands/:id/summary', (ctx) => {
    const user = requireUser(ctx);
    if (!canReadBrand(user, ctx.params.id)) throw notFound();
    const open = listTasks(user, { brand: ctx.params.id, open: '1' });
    const today = berlinToday();
    return {
      openTasks: open.length,
      overdue: open.filter((t) => (t.internalDeadline || t.externalDeadline || '').slice(0, 10) < today && (t.internalDeadline || t.externalDeadline)).length,
      urgent: open.filter((t) => t.priority === 'urgent').length,
      upcomingContent: get('SELECT COUNT(*) AS n FROM content_items WHERE brand_id = ? AND deleted_at IS NULL AND publish_date >= ?', ctx.params.id, today).n,
      activeCampaigns: get("SELECT COUNT(*) AS n FROM campaigns c JOIN campaign_brands cb ON cb.campaign_id = c.id WHERE cb.brand_id = ? AND c.deleted_at IS NULL AND c.archived_at IS NULL AND c.status = 'active'", ctx.params.id).n,
      upcomingEvents: get('SELECT COUNT(*) AS n FROM events WHERE brand_id = ? AND deleted_at IS NULL AND COALESCE(end_date, start_date) >= ?', ctx.params.id, today).n,
      media: get('SELECT COUNT(*) AS n FROM media WHERE brand_id = ? AND deleted_at IS NULL', ctx.params.id).n,
    };
  });

  // ---------- Konfigurierbare Listen ----------
  r.get('/api/options', (ctx) => {
    requireUser(ctx);
    const rows = all('SELECT * FROM options ORDER BY kind, sort, label');
    const out = {};
    for (const o of rows) (out[o.kind] ||= []).push({ id: o.id, key: o.key, label: o.label, labelEn: o.label_en, color: o.color, parentId: o.parent_id, isDone: !!o.is_done, archived: !!o.archived_at, sort: o.sort });
    return out;
  });
  r.post('/api/options', (ctx) => {
    requireAdmin(ctx);
    const kind = v.oneOf(ctx.body.kind, ['task_status', 'priority', 'task_category', 'platform', 'format', 'event_category', 'invoice_category', 'contact_category', 'article_category'], 'Liste');
    const label = v.str(ctx.body.label, { max: 60, required: true, field: 'Bezeichnung' });
    const key = (v.str(ctx.body.key, { max: 40 }) || label).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || uuid().slice(0, 8);
    if (get('SELECT 1 FROM options WHERE kind = ? AND key = ?', kind, key)) throw bad('Eintrag existiert bereits.');
    const id = uuid();
    run('INSERT INTO options(id, kind, key, label, label_en, color, parent_id, sort, is_done) VALUES (?,?,?,?,?,?,?,?,?)', id, kind, key, label, v.str(ctx.body.labelEn, { max: 60 }) || label,
      /^#[0-9a-f]{6}$/i.test(ctx.body.color || '') ? ctx.body.color : null, ctx.body.parentId || null, (get('SELECT MAX(sort) AS m FROM options WHERE kind = ?', kind).m ?? 0) + 1, ctx.body.isDone ? 1 : 0);
    logActivity(ctx.user.id, 'created', 'option', id, `Listeneintrag „${label}“ (${kind}) angelegt`, {}, true);
    return { id, key };
  });
  r.patch('/api/options/:id', (ctx) => {
    requireAdmin(ctx);
    const o = get('SELECT * FROM options WHERE id = ?', ctx.params.id);
    if (!o) throw notFound();
    // Der technische Schlüssel bleibt unverändert ⇒ Umbenennen/Verschieben/Archivieren zerstört keine bestehenden Daten.
    if (ctx.body.label !== undefined) run('UPDATE options SET label = ? WHERE id = ?', v.str(ctx.body.label, { max: 60, required: true }), o.id);
    if (ctx.body.labelEn !== undefined) run('UPDATE options SET label_en = ? WHERE id = ?', v.str(ctx.body.labelEn, { max: 60 }) || null, o.id);
    if (ctx.body.color !== undefined) run('UPDATE options SET color = ? WHERE id = ?', /^#[0-9a-f]{6}$/i.test(ctx.body.color || '') ? ctx.body.color : null, o.id);
    if (ctx.body.sort !== undefined) run('UPDATE options SET sort = ? WHERE id = ?', v.num(ctx.body.sort), o.id);
    if (ctx.body.archived !== undefined) run('UPDATE options SET archived_at = ? WHERE id = ?', ctx.body.archived ? now() : null, o.id);
    logActivity(ctx.user.id, 'updated', 'option', o.id, `Listeneintrag „${o.label}“ geändert`, {}, true);
    return { ok: true };
  });

  // Workspace-Einstellungen (Navigation, Module, eigene Felder)
  r.get('/api/workspace', (ctx) => {
    requireUser(ctx);
    const s = Object.fromEntries(all('SELECT key, value_json FROM app_settings').map((x) => [x.key, parseJson(x.value_json, null)]));
    return { navigation: s.navigation || null, hiddenModules: s.hiddenModules || [], customFields: s.customFields || [] };
  });
  r.patch('/api/workspace', (ctx) => {
    requireAdmin(ctx);
    for (const k of ['navigation', 'hiddenModules', 'customFields']) {
      if (ctx.body[k] === undefined) continue;
      const val = JSON.stringify(ctx.body[k]);
      if (val.length > 50000) throw bad('Konfiguration zu groß.');
      if (k === 'customFields') {
        for (const f of ctx.body[k]) if (!['text', 'number', 'date', 'select', 'multiselect', 'checkbox', 'link', 'user'].includes(f.type) || !f.key || !f.label) throw bad('Ungültiges Zusatzfeld.');
      }
      run('INSERT INTO app_settings(key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json', k, val);
    }
    logActivity(ctx.user.id, 'updated', 'workspace', null, 'Workspace-Konfiguration geändert', {}, true);
    return { ok: true };
  });

  // ---------- Globale Suche (berücksichtigt Zugriffsrechte) ----------
  r.get('/api/search', (ctx) => {
    const user = requireUser(ctx);
    const q = v.str(ctx.query.q, { max: 100 }) || '';
    if (q.length < 2) return { query: q, results: [] };
    const like = `%${q}%`;
    const types = ctx.query.types ? String(ctx.query.types).split(',') : null;
    const want = (t) => !types || types.includes(t);
    const brand = ctx.query.brand || null;
    const results = [];
    const push = (type, items) => results.push(...items.slice(0, 15).map((x) => ({ type, ...x })));
    if (want('brand')) push('brand', all('SELECT id, name AS title, description AS snippet, color FROM brands WHERE archived_at IS NULL AND (name LIKE ? OR description LIKE ?)', like, like).filter((b) => canReadBrand(user, b.id)));
    const statusLabel = Object.fromEntries(all("SELECT key, label FROM options WHERE kind = 'task_status'").map((o) => [o.key, o.label]));
    if (want('task')) push('task', listTasks(user, { q, brand: brand || undefined, limit: 30 }).map((t) => ({ id: t.id, title: t.title, snippet: `${t.ref} · ${statusLabel[t.status] || t.status}`, brandIds: t.brandIds, date: t.internalDeadline })));
    const generic = [
      ['content', 'content_items', 'title', ['title', 'caption', 'hashtags'], 'publish_date'],
      ['campaign', 'campaigns', 'name', ['name', 'description', 'goal'], 'start_date'],
      ['event', 'events', 'title', ['title', 'location', 'description', 'notes', 'program'], 'start_date'],
      ['contact', 'contacts', 'name', ['name', 'company', 'email', 'notes'], null],
      ['idea', 'ideas', 'title', ['title', 'body'], null],
      ['article', 'articles', 'title', ['title', 'body'], null],
      ['invoice', 'invoices', 'supplier', ['supplier', 'invoice_number', 'notes'], 'invoice_date'],
      ['tool', 'tools', 'name', ['name', 'vendor', 'notes'], 'renewal_date'],
      ['media', 'media', 'name', ['name', 'tags_json', 'folder'], 'created_at'],
    ];
    for (const [type, table, titleCol, cols, dateCol] of generic) {
      if (!want(type)) continue;
      if (type === 'invoice' && !hasModule(user, 'budgets')) continue;
      const hasBrand = !['campaigns'].includes(table);
      const rows = all(`SELECT * FROM ${table} WHERE deleted_at IS NULL AND (${cols.map((c) => `${c} LIKE ?`).join(' OR ')}) ${brand && hasBrand ? 'AND brand_id = ?' : ''} LIMIT 60`, ...cols.map(() => like), ...(brand && hasBrand ? [brand] : []));
      push(type, rows.filter((row) => canRead(user, type, row)).map((row) => ({ id: row.id, title: row[titleCol], snippet: String(row[cols[1]] || '').replace(/<[^>]+>/g, '').slice(0, 120), date: dateCol ? row[dateCol] : null, brandIds: row.brand_id ? [row.brand_id] : [] })));
    }
    if (want('comment')) {
      const rows = all('SELECT * FROM comments WHERE deleted_at IS NULL AND body LIKE ? ORDER BY created_at DESC LIMIT 60', like);
      push('comment', rows.filter((c) => { try { assertRead(user, c.entity_type, c.entity_id); return true; } catch { return false; } })
        .map((c) => ({ id: c.id, title: c.body.slice(0, 80), snippet: `Kommentar · ${c.entity_type}`, entityType: c.entity_type, entityId: c.entity_id, date: c.created_at })));
    }
    if (want('category')) push('category', all("SELECT id, label AS title, kind AS snippet, key FROM options WHERE label LIKE ? AND archived_at IS NULL", like));
    if (want('tag')) {
      const tags = new Set();
      for (const t of all("SELECT tags_json FROM tasks WHERE deleted_at IS NULL AND tags_json LIKE ?", like)) for (const tag of parseJson(t.tags_json, [])) if (tag.toLowerCase().includes(q.toLowerCase())) tags.add(tag);
      push('tag', [...tags].map((tg) => ({ id: tg, title: `#${tg}`, snippet: 'Tag' })));
    }
    return { query: q, results };
  });

  // ---------- Dashboard ----------
  r.get('/api/dashboard', (ctx) => {
    const user = requireUser(ctx);
    const today = berlinToday();
    const open = listTasks(user, { open: '1', topLevel: '0' });
    const deadline = (t) => (t.internalDeadline || t.externalDeadline || t.publishDate || '').slice(0, 10) || null;
    const mine = open.filter((t) => t.ownerId === user.id || t.memberIds.includes(user.id));
    const brands = all('SELECT id, name, short, color, logo_media_id FROM brands WHERE archived_at IS NULL ORDER BY sort').filter((b) => canReadBrand(user, b.id))
      .map((b) => ({ ...b, open: open.filter((t) => t.brandIds.includes(b.id)).length, overdue: open.filter((t) => t.brandIds.includes(b.id) && deadline(t) && deadline(t) < today).length }));
    const horizon = {};
    for (const d of [7, 14, 30, 60, 90]) {
      const end = addDays(today, d);
      horizon[d] = {
        tasks: open.filter((t) => deadline(t) && deadline(t) >= today && deadline(t) <= end).length,
        content: get('SELECT COUNT(*) AS n FROM content_items WHERE deleted_at IS NULL AND substr(publish_date,1,10) BETWEEN ? AND ?', today, end).n,
        events: get('SELECT COUNT(*) AS n FROM events WHERE deleted_at IS NULL AND start_date BETWEEN ? AND ?', today, end).n,
        renewals: get('SELECT COUNT(*) AS n FROM tools WHERE deleted_at IS NULL AND renewal_date BETWEEN ? AND ?', today, end).n,
      };
    }
    const contentF = brandFilterSql(user, 'brand_id');
    const eventsF = brandFilterSql(user, 'brand_id');
    return {
      today,
      brands,
      mine: mine.slice(0, 50),
      dueToday: mine.filter((t) => deadline(t) === today),
      dueWeek: mine.filter((t) => deadline(t) && deadline(t) >= today && deadline(t) <= addDays(today, 7)),
      urgent: open.filter((t) => t.priority === 'urgent').slice(0, 20),
      overdue: open.filter((t) => deadline(t) && deadline(t) < today).slice(0, 30),
      blocked: open.filter((t) => t.status === 'blocked').slice(0, 20),
      unassigned: open.filter((t) => !t.ownerId).slice(0, 20),
      approvals: all("SELECT a.id, a.title, a.status, a.entity_type, a.created_at FROM approvals a JOIN approval_reviewers ar ON ar.approval_id = a.id WHERE ar.user_id = ? AND ar.decision IS NULL AND a.status IN ('submitted','in_review') ORDER BY a.created_at", user.id),
      approvalsOpenTotal: all("SELECT * FROM approvals WHERE status IN ('submitted','in_review')").filter((a) => canRead(user, 'approval', a)).length,
      publications: all(`SELECT id, title, brand_id, platform, format, publish_date, publish_time, approval_status FROM content_items WHERE deleted_at IS NULL AND substr(publish_date,1,10) >= ? AND ${contentF.sql} ORDER BY publish_date, publish_time LIMIT 12`, today, ...contentF.params),
      campaigns: all("SELECT id, name, start_date, end_date, status FROM campaigns WHERE deleted_at IS NULL AND archived_at IS NULL AND status = 'active' ORDER BY end_date LIMIT 10").filter((c) => canRead(user, 'campaign', c)),
      events: all(`SELECT id, title, category, location, start_date, end_date, brand_id FROM events WHERE deleted_at IS NULL AND COALESCE(end_date, start_date) >= ? AND ${eventsF.sql} ORDER BY start_date LIMIT 8`, today, ...eventsF.params),
      team: all('SELECT * FROM users WHERE active = 1 ORDER BY first_name').map((u) => ({
        ...publicUser(u), open: open.filter((t) => t.ownerId === u.id).length,
        absent: get('SELECT kind, end_date FROM absences WHERE user_id = ? AND ? BETWEEN start_date AND end_date', u.id, today) || null,
      })),
      activity: all(`SELECT a.id, a.summary, a.entity_type, a.entity_id, a.created_at, u.first_name || ' ' || u.last_name AS actor FROM activity a LEFT JOIN users u ON u.id = a.actor_id WHERE a.security = 0 ORDER BY a.created_at DESC LIMIT 60`)
        .filter((a) => { if (!a.entity_id || !['task', 'content', 'campaign', 'event', 'media', 'idea', 'contact', 'article'].includes(a.entity_type)) return false; try { assertRead(user, a.entity_type, a.entity_id); return true; } catch { return false; } }).slice(0, 15),
      comments: all("SELECT c.id, c.body, c.entity_type, c.entity_id, c.created_at, u.first_name || ' ' || u.last_name AS author FROM comments c LEFT JOIN users u ON u.id = c.author_id WHERE c.deleted_at IS NULL ORDER BY c.created_at DESC LIMIT 40")
        .filter((c) => { try { assertRead(user, c.entity_type, c.entity_id); return true; } catch { return false; } }).slice(0, 8),
      renewals: all('SELECT id, name, renewal_date, notice_period_days, cost, currency, auto_renew FROM tools WHERE deleted_at IS NULL AND archived_at IS NULL AND renewal_date BETWEEN ? AND ? ORDER BY renewal_date', today, addDays(today, 90)),
      horizon,
    };
  });

  // ---------- Team & Kapazität ----------
  r.get('/api/team', (ctx) => {
    const user = requireUser(ctx);
    const today = berlinToday();
    const open = listTasks(user, { open: '1' });
    const weeks = Number(ctx.query.weeks) || 4;
    return all('SELECT * FROM users WHERE active = 1 ORDER BY first_name').map((u) => {
      const own = open.filter((t) => t.ownerId === u.id);
      const capacity = [];
      for (let w = 0; w < weeks; w++) {
        const from = addDays(today, w * 7); const to = addDays(from, 6);
        const hours = own.filter((t) => { const d = (t.internalDeadline || t.externalDeadline || '').slice(0, 10); return d && d >= from && d <= to; }).reduce((s, t) => s + (t.estimateHours || 0), 0);
        capacity.push({ from, to, hours });
      }
      return {
        ...publicUser(u),
        brands: all('SELECT b.id, b.name, b.color FROM user_brands ub JOIN brands b ON b.id = ub.brand_id WHERE ub.user_id = ?', u.id),
        open: own.length, inProgress: own.filter((t) => t.status === 'in_progress').length,
        nextDeadlines: own.filter((t) => t.internalDeadline && t.internalDeadline.slice(0, 10) >= today).slice(0, 3).map((t) => ({ id: t.id, title: t.title, date: t.internalDeadline })),
        campaigns: all("SELECT id, name FROM campaigns WHERE owner_id = ? AND deleted_at IS NULL AND archived_at IS NULL AND status IN ('planned','active')", u.id),
        absences: all('SELECT a.*, d.first_name || \' \' || d.last_name AS deputy_name FROM absences a LEFT JOIN users d ON d.id = a.deputy_user_id WHERE a.user_id = ? AND a.end_date >= ? ORDER BY a.start_date', u.id, today),
        capacity,
      };
    });
  });

  r.get('/api/absences', (ctx) => {
    requireUser(ctx);
    return all("SELECT a.*, u.first_name || ' ' || u.last_name AS user_name, d.first_name || ' ' || d.last_name AS deputy_name FROM absences a JOIN users u ON u.id = a.user_id LEFT JOIN users d ON d.id = a.deputy_user_id WHERE a.end_date >= ? ORDER BY a.start_date", addDays(berlinToday(), -30));
  });
  r.post('/api/absences', (ctx) => {
    const user = requireUser(ctx);
    const userId = ctx.body.userId && user.role === 'admin' ? ctx.body.userId : user.id;
    const start = v.dateOnly(ctx.body.startDate, 'Beginn'); const end = v.dateOnly(ctx.body.endDate, 'Ende');
    if (!start || !end || end < start) throw bad('Bitte gültigen Zeitraum angeben.');
    const id = uuid();
    run('INSERT INTO absences(id, user_id, start_date, end_date, kind, deputy_user_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)', id, userId, start, end,
      v.oneOf(ctx.body.kind || 'vacation', ['vacation', 'sick', 'travel', 'training', 'other'], 'Art'), ctx.body.deputyUserId || null, v.str(ctx.body.note, { max: 300 }) || '', now());
    logActivity(user.id, 'created', 'absence', id, 'Abwesenheit eingetragen');
    if (ctx.body.deputyUserId) notify(ctx.body.deputyUserId, { type: 'task_assigned', title: 'Du bist als Urlaubsvertretung eingetragen', body: `${start} – ${end}`, link: '/team/absences', exclude: user.id });
    return { id };
  });
  r.delete('/api/absences/:id', (ctx) => {
    const user = requireUser(ctx);
    const a = get('SELECT * FROM absences WHERE id = ?', ctx.params.id);
    if (!a) throw notFound();
    if (a.user_id !== user.id && user.role !== 'admin') throw forbidden();
    run('DELETE FROM absences WHERE id = ?', a.id);
    return { ok: true };
  });

  // ---------- Favoriten & gespeicherte Filter ----------
  r.get('/api/favorites', (ctx) => { const u = requireUser(ctx); return all('SELECT entity_type, entity_id, created_at FROM favorites WHERE user_id = ? ORDER BY created_at DESC', u.id); });
  r.post('/api/favorites', (ctx) => {
    const u = requireUser(ctx);
    const { entityType, entityId, on } = ctx.body;
    if (!/^[a-z_]{2,20}$/.test(entityType || '') || typeof entityId !== 'string') throw bad('Ungültig.');
    if (on) run('INSERT OR IGNORE INTO favorites(user_id, entity_type, entity_id, created_at) VALUES (?,?,?,?)', u.id, entityType, entityId, now());
    else run('DELETE FROM favorites WHERE user_id = ? AND entity_type = ? AND entity_id = ?', u.id, entityType, entityId);
    return { ok: true };
  });
  r.get('/api/filters', (ctx) => { const u = requireUser(ctx); return all('SELECT id, scope, name, query_json FROM saved_filters WHERE user_id = ? ORDER BY name', u.id).map((f) => ({ ...f, query: parseJson(f.query_json, {}) })); });
  r.post('/api/filters', (ctx) => {
    const u = requireUser(ctx);
    const id = uuid();
    run('INSERT INTO saved_filters(id, user_id, scope, name, query_json, created_at) VALUES (?,?,?,?,?,?)', id, u.id, v.str(ctx.body.scope, { max: 40, required: true }), v.str(ctx.body.name, { max: 80, required: true, field: 'Name' }), JSON.stringify(ctx.body.query || {}).slice(0, 4000), now());
    return { id };
  });
  r.delete('/api/filters/:id', (ctx) => { const u = requireUser(ctx); run('DELETE FROM saved_filters WHERE id = ? AND user_id = ?', ctx.params.id, u.id); return { ok: true }; });

  // ---------- Aktivitätsprotokoll ----------
  r.get('/api/activity', (ctx) => {
    const user = requireUser(ctx);
    const security = ctx.query.security === '1';
    if (security && user.role !== 'admin') throw forbidden();
    const rows = all(`SELECT a.*, u.first_name || ' ' || u.last_name AS actor FROM activity a LEFT JOIN users u ON u.id = a.actor_id WHERE a.security = ? ORDER BY a.created_at DESC LIMIT 300`, security ? 1 : 0);
    if (user.role === 'admin') return rows;
    return rows.filter((a) => { if (!a.entity_id) return false; try { assertRead(user, a.entity_type, a.entity_id); return true; } catch { return false; } });
  });

  // ---------- Papierkorb ----------
  const TRASH = [['task', 'tasks', 'title'], ['content', 'content_items', 'title'], ['campaign', 'campaigns', 'name'], ['event', 'events', 'title'], ['idea', 'ideas', 'title'],
    ['contact', 'contacts', 'name'], ['tool', 'tools', 'name'], ['invoice', 'invoices', 'supplier'], ['article', 'articles', 'title'], ['media', 'media', 'name']];
  r.get('/api/trash', (ctx) => {
    const user = requireUser(ctx);
    const out = [];
    for (const [type, table, col] of TRASH) {
      for (const row of all(`SELECT * FROM ${table} WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 200`)) {
        if (canRead(user, type, row)) out.push({ type, id: row.id, title: row[col], deletedAt: row.deleted_at, purgeAt: addDays(row.deleted_at.slice(0, 10), config.trashRetentionDays) });
      }
    }
    return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  });
  r.post('/api/trash/purge', (ctx) => {
    requireAdmin(ctx);
    const { type, id } = ctx.body;
    const def = TRASH.find((t) => t[0] === type);
    if (!def) throw bad('Unbekannter Typ.');
    const row = get(`SELECT * FROM ${def[1]} WHERE id = ? AND deleted_at IS NOT NULL`, id);
    if (!row) throw bad('Nur Einträge im Papierkorb können endgültig gelöscht werden.');
    tx(() => {
      run(`DELETE FROM media_links WHERE entity_type = ? AND entity_id = ?`, type, id);
      run(`DELETE FROM comments WHERE entity_type = ? AND entity_id = ?`, type, id);
      if (type === 'task') run('UPDATE tasks SET parent_id = NULL WHERE parent_id = ?', id);
      run(`DELETE FROM ${def[1]} WHERE id = ?`, id);
    });
    logActivity(ctx.user.id, 'purged', type, id, `„${row[def[2]]}“ endgültig gelöscht`, {}, true);
    return { ok: true };
  });

  // ---------- Integrationen (nur Status/Konfiguration; keine simulierten Verbindungen) ----------
  r.get('/api/integrations', (ctx) => {
    requireUser(ctx);
    return all('SELECT key, status, config_json, last_sync_at, last_error, updated_at FROM integrations ORDER BY key').map((i) => ({ ...i, config: parseJson(i.config_json, {}) }));
  });
  r.patch('/api/integrations/:key', (ctx) => {
    requireAdmin(ctx);
    const i = get('SELECT * FROM integrations WHERE key = ?', ctx.params.key);
    if (!i) throw notFound();
    const cfg = ctx.body.config || {};
    // Niemals Geheimnisse in der DB speichern: nur nicht-geheime Konfiguration (z. B. Zuordnungen, Mandanten-ID). Secrets → Umgebungsvariablen.
    for (const k of Object.keys(cfg)) if (/secret|password|token|key$/i.test(k)) throw bad('Geheime Zugangsdaten gehören in Umgebungsvariablen, nicht in die Datenbank.');
    run('UPDATE integrations SET config_json = ?, status = ?, updated_at = ? WHERE key = ?', JSON.stringify(cfg).slice(0, 20000), Object.keys(cfg).length ? 'configured_manual' : 'not_configured', now(), i.key);
    logActivity(ctx.user.id, 'updated', 'integration', null, `Integration ${i.key} konfiguriert`, {}, true);
    return { ok: true };
  });

  // ---------- Testdaten vollständig entfernen ----------
  r.post('/api/admin/remove-test-data', (ctx) => {
    requireAdmin(ctx);
    if (ctx.body.confirm !== 'TESTDATEN LÖSCHEN') throw bad('Bitte Bestätigungstext eingeben.');
    const counts = removeTestData(ctx.user.id);
    return { ok: true, counts };
  });

  // Demodaten laden (nur Admin). Erzeugt ausschließlich is_test-Datensätze; mit reset werden vorhandene Testdaten vorher ersetzt.
  // Demodaten laden (nur Admin). Läuft in Schritten, damit jede Anfrage unter der CPU-Grenze von Cloudflare Free bleibt:
  // Der Browser ruft den Endpunkt so lange auf, bis „done“ zurückkommt. Lokal (Node.js) ist alles in einem Aufruf erledigt.
  r.post('/api/admin/seed-demo', async (ctx) => {
    requireAdmin(ctx);
    const demo = await import('../demo.js');
    const r2 = await demo.seedStep({ start: !!ctx.body.start, reset: !!ctx.body.reset });
    if (r2.exists) throw bad('Es sind bereits Testdaten vorhanden. Bitte „Demodaten ersetzen“ wählen.');
    if (r2.done) logActivity(ctx.user.id, 'demo_seeded', 'workspace', null, 'Demodaten geladen', r2.counts, true);
    return r2;
  });

  r.get('/api/admin/stats', (ctx) => {
    requireAdmin(ctx);
    const t = (tbl) => get(`SELECT COUNT(*) AS n, SUM(is_test) AS test FROM ${tbl}`);
    return Object.fromEntries(['users', 'tasks', 'content_items', 'campaigns', 'events', 'media', 'ideas', 'contacts', 'tools', 'invoices', 'articles', 'comments', 'approvals'].map((x) => [x, t(x)]));
  });
}

export function removeTestData(actorId) {
  // Mengenbasierte Löschung (wenige Anweisungen) – schnell genug für die CPU-Grenze auf Cloudflare.
  const counts = {};
  const TEST = (tbl) => `(SELECT id FROM ${tbl} WHERE is_test = 1)`;
  const TU = TEST('users');
  const ENTITY = [['task', 'tasks'], ['content', 'content_items'], ['campaign', 'campaigns'], ['event', 'events'], ['idea', 'ideas'], ['contact', 'contacts'],
    ['tool', 'tools'], ['invoice', 'invoices'], ['article', 'articles'], ['media', 'media'], ['approval', 'approvals']];
  const testFiles = all('SELECT DISTINCT storage_key FROM media WHERE is_test = 1 AND storage_key IS NOT NULL').map((m) => m.storage_key);
  tx(() => {
    for (const [type, tbl] of ENTITY) {
      for (const t of ['media_links', 'comments', 'activity']) {
        const col = t === 'media_links' ? 'entity_id' : 'entity_id';
        run(`DELETE FROM ${t} WHERE entity_type = ? AND ${col} IN ${TEST(tbl)}`, type);
      }
    }
    run(`DELETE FROM media_links WHERE media_id IN ${TEST('media')}`);
    // Verweise echter Datensätze auf Testdaten lösen (keine echten Daten löschen)
    for (const [tbl, col, ref] of [['tasks', 'campaign_id', 'campaigns'], ['tasks', 'event_id', 'events'], ['content_items', 'campaign_id', 'campaigns'], ['events', 'campaign_id', 'campaigns'],
      ['invoices', 'campaign_id', 'campaigns'], ['invoices', 'event_id', 'events'], ['ideas', 'campaign_id', 'campaigns'], ['tasks', 'parent_id', 'tasks']]) {
      run(`UPDATE ${tbl} SET ${col} = NULL WHERE is_test = 0 AND ${col} IN ${TEST(ref)}`);
    }
    run(`DELETE FROM approval_reviewers WHERE approval_id IN ${TEST('approvals')}`);
    run('DELETE FROM approvals WHERE is_test = 1');
    // Kindtabellen explizit leeren (unabhängig davon, ob die Plattform Fremdschlüssel-Kaskaden ausführt)
    for (const [t, col, ref] of [['task_brands', 'task_id', 'tasks'], ['task_members', 'task_id', 'tasks'], ['task_checklist', 'task_id', 'tasks'], ['task_links', 'task_id', 'tasks'],
      ['task_subscriptions', 'task_id', 'tasks'], ['campaign_brands', 'campaign_id', 'campaigns'], ['campaign_milestones', 'campaign_id', 'campaigns'], ['event_participants', 'event_id', 'events']]) {
      run(`DELETE FROM ${t} WHERE ${col} IN ${TEST(ref)}`);
    }
    run(`DELETE FROM task_dependencies WHERE task_id IN ${TEST('tasks')} OR depends_on_id IN ${TEST('tasks')}`);
    run(`UPDATE tasks SET parent_id = NULL WHERE parent_id IN ${TEST('tasks')}`);
    for (const tbl of ['comments', 'tasks', 'content_items', 'ideas', 'invoices', 'events', 'campaigns', 'contacts', 'tools', 'articles', 'absences']) counts[tbl] = run(`DELETE FROM ${tbl} WHERE is_test = 1`).changes;
    run(`UPDATE media SET previous_version_id = NULL, root_id = NULL WHERE previous_version_id IN ${TEST('media')} OR root_id IN ${TEST('media')}`);
    counts.media = run('DELETE FROM media WHERE is_test = 1').changes;
    // Testbenutzer: Verweise in echten Daten lösen, dann löschen
    for (const tbl of ['tasks', 'content_items', 'campaigns', 'events', 'tools', 'invoices']) run(`UPDATE ${tbl} SET owner_id = NULL WHERE owner_id IN ${TU}`);
    for (const tbl of ['tasks', 'content_items', 'campaigns', 'events', 'ideas', 'contacts', 'tools', 'invoices', 'articles']) run(`UPDATE ${tbl} SET created_by = NULL WHERE created_by IN ${TU}`);
    run(`UPDATE media SET uploaded_by = NULL WHERE uploaded_by IN ${TU}`);
    run(`UPDATE comments SET author_id = NULL WHERE author_id IN ${TU}`);
    run(`UPDATE activity SET actor_id = NULL WHERE actor_id IN ${TU}`);
    run(`UPDATE users SET deputy_user_id = NULL WHERE deputy_user_id IN ${TU}`);
    run(`UPDATE absences SET deputy_user_id = NULL WHERE deputy_user_id IN ${TU}`);
    run(`UPDATE invitations SET invited_by = NULL WHERE invited_by IN ${TU}`);
    run(`UPDATE approvals SET requested_by = NULL WHERE requested_by IN ${TU}`);
    for (const t of ['approval_reviewers', 'task_members', 'task_subscriptions', 'event_participants', 'user_brands', 'sessions', 'notifications', 'saved_filters', 'favorites', 'password_resets']) {
      run(`DELETE FROM ${t} WHERE user_id IN ${TU}`);
    }
    run(`DELETE FROM absences WHERE user_id IN ${TU}`);
    counts.users = run('DELETE FROM users WHERE is_test = 1').changes;
    logActivity(actorId, 'test_data_removed', 'workspace', null, 'Alle Testdaten entfernt', counts, true);
  });
  // Gespeicherte Dateien nur löschen, wenn kein verbleibender (echter) Datensatz dieselbe Datei nutzt. Demo-Assets bleiben.
  for (const key of testFiles) {
    if (isAssetKey(key) || get('SELECT 1 FROM media WHERE storage_key = ?', key)) continue;
    try { getStore().deleteSync(key); } catch (e) { console.error('[testdata] Datei konnte nicht gelöscht werden', key, e.message); }
  }
  return counts;
}
