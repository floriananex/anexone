// Aufgabenmanagement: ein Datensatz pro Aufgabe, Marken über task_brands verknüpft
// ⇒ Aufgaben aus Marken-Workspaces erscheinen automatisch global und beim Verantwortlichen (keine Duplikate).
import { get, all, run, tx } from '../db.js';
import { requireUser, requireWriter, assertBrandsWritable, canReadBrand } from '../auth.js';
import { taskVisibleSql, assertRead, assertWrite } from '../access.js';
import { logActivity, notify, linkedMedia, commentsFor, activityFor } from '../services.js';
import { uuid, now, v, bad, sanitizeHtml, parseJson, berlinToday, addDays } from '../util.js';

const optionKeys = (kind) => all('SELECT key FROM options WHERE kind = ? AND archived_at IS NULL', kind).map((o) => o.key);
const doneKeys = () => all("SELECT key FROM options WHERE kind = 'task_status' AND is_done = 1").map((o) => o.key);
const RECURRENCE = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
const REMINDER_OFFSETS = [90, 60, 30, 14, 7, 3, 1, 0];

export function taskRef(n) { return `AX-${n}`; }

function nextNumber() {
  run("UPDATE counters SET value = value + 1 WHERE name = 'task_number'");
  return get("SELECT value FROM counters WHERE name = 'task_number'").value;
}

function validateTask(b, partial) {
  const out = {};
  if (!partial || b.title !== undefined) out.title = v.str(b.title, { max: 300, required: true, field: 'Titel' });
  if (b.description !== undefined) out.description = sanitizeHtml(b.description);
  if (b.status !== undefined) out.status = v.oneOf(b.status, optionKeys('task_status'), 'Status');
  if (b.priority !== undefined) out.priority = v.oneOf(b.priority, optionKeys('priority'), 'Priorität');
  if (b.category !== undefined) out.category = b.category ? v.oneOf(b.category, optionKeys('task_category'), 'Kategorie') : null;
  if (b.subcategory !== undefined) out.subcategory = v.str(b.subcategory, { max: 120 }) || null;
  if (b.tags !== undefined) {
    if (!Array.isArray(b.tags)) throw bad('Tags ungültig.');
    out.tags_json = JSON.stringify([...new Set(b.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))].slice(0, 30));
  }
  if (b.ownerId !== undefined) {
    if (b.ownerId && !get('SELECT 1 FROM users WHERE id = ? AND active = 1', b.ownerId)) throw bad('Verantwortliche Person nicht gefunden.');
    out.owner_id = b.ownerId || null;
  }
  for (const [k, col] of [['productionStart', 'production_start'], ['internalDeadline', 'internal_deadline'], ['externalDeadline', 'external_deadline'], ['publishDate', 'publish_date']]) {
    if (b[k] !== undefined) out[col] = v.date(b[k]);
  }
  if (b.estimateHours !== undefined) out.estimate_hours = v.num(b.estimateHours, 'Aufwand');
  if (b.campaignId !== undefined) out.campaign_id = b.campaignId || null;
  if (b.eventId !== undefined) out.event_id = b.eventId || null;
  if (b.contentId !== undefined) out.content_id = b.contentId || null;
  if (b.parentId !== undefined) out.parent_id = b.parentId || null;
  if (b.platform !== undefined) out.platform = b.platform || null;
  if (b.format !== undefined) out.format = b.format || null;
  if (b.recurrence !== undefined) out.recurrence = b.recurrence ? v.oneOf(b.recurrence, RECURRENCE, 'Wiederholung') : null;
  if (b.reminders !== undefined) {
    if (!Array.isArray(b.reminders) || b.reminders.some((x) => !REMINDER_OFFSETS.includes(x))) throw bad('Erinnerungen ungültig.');
    out.reminders_json = JSON.stringify([...new Set(b.reminders)]);
  }
  if (b.custom !== undefined) {
    if (typeof b.custom !== 'object' || JSON.stringify(b.custom).length > 10000) throw bad('Zusatzfelder ungültig.');
    out.custom_json = JSON.stringify(b.custom);
  }
  if (b.sort !== undefined) out.sort = v.num(b.sort, 'Sortierung');
  return out;
}

// IN-Listen in Blöcken abfragen (Cloudflare Durable Objects erlauben max. 100 Parameter pro Abfrage)
function allIn(sqlWithPh, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    out.push(...all(sqlWithPh.replace('%IN%', part.map(() => '?').join(',')), ...part));
  }
  return out;
}

function hydrate(rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const brands = allIn('SELECT task_id, brand_id FROM task_brands WHERE task_id IN (%IN%)', ids);
  const members = allIn('SELECT task_id, user_id FROM task_members WHERE task_id IN (%IN%)', ids);
  const checks = allIn('SELECT task_id, COUNT(*) AS total, SUM(done) AS done FROM task_checklist WHERE task_id IN (%IN%) GROUP BY task_id', ids);
  const comments = allIn("SELECT entity_id, COUNT(*) AS n FROM comments WHERE entity_type = 'task' AND deleted_at IS NULL AND entity_id IN (%IN%) GROUP BY entity_id", ids);
  const subs = allIn('SELECT parent_id, COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL AND parent_id IN (%IN%) GROUP BY parent_id', ids);
  const by = (list, key) => list.reduce((m, x) => ((m[x[key]] ||= []).push(x), m), {});
  const bB = by(brands, 'task_id'); const bM = by(members, 'task_id');
  const cM = Object.fromEntries(checks.map((c) => [c.task_id, c]));
  const coM = Object.fromEntries(comments.map((c) => [c.entity_id, c.n]));
  const sM = Object.fromEntries(subs.map((c) => [c.parent_id, c.n]));
  return rows.map((t) => ({
    id: t.id, number: t.number, ref: taskRef(t.number), title: t.title, status: t.status, priority: t.priority,
    category: t.category, subcategory: t.subcategory, tags: parseJson(t.tags_json, []), ownerId: t.owner_id, createdBy: t.created_by,
    productionStart: t.production_start, internalDeadline: t.internal_deadline, externalDeadline: t.external_deadline, publishDate: t.publish_date,
    estimateHours: t.estimate_hours, campaignId: t.campaign_id, eventId: t.event_id, contentId: t.content_id, parentId: t.parent_id,
    platform: t.platform, format: t.format, recurrence: t.recurrence, reminders: parseJson(t.reminders_json, []), custom: parseJson(t.custom_json, {}),
    sort: t.sort, completedAt: t.completed_at, archivedAt: t.archived_at, deletedAt: t.deleted_at, isTest: !!t.is_test, createdAt: t.created_at, updatedAt: t.updated_at,
    brandIds: (bB[t.id] || []).map((x) => x.brand_id), memberIds: (bM[t.id] || []).map((x) => x.user_id),
    checklist: cM[t.id] ? { total: cM[t.id].total, done: cM[t.id].done || 0 } : null, commentCount: coM[t.id] || 0, subtaskCount: sM[t.id] || 0,
    campaignName: t.campaign_name || null, eventTitle: t.event_title || null,
  }));
}

export function listTasks(user, q = {}) {
  const vis = taskVisibleSql(user);
  const where = [vis.sql];
  const params = [...vis.params];
  if (q.trash === '1') where.push('t.deleted_at IS NOT NULL'); else where.push('t.deleted_at IS NULL');
  if (q.archived === '1') where.push('t.archived_at IS NOT NULL');
  else if (q.trash !== '1') where.push('t.archived_at IS NULL');
  const done = doneKeys();
  if (q.open === '1') { where.push(`t.status NOT IN (${done.map(() => '?').join(',')})`); params.push(...done); }
  if (q.scope === 'mine') { where.push('(t.owner_id = ? OR EXISTS (SELECT 1 FROM task_members m WHERE m.task_id = t.id AND m.user_id = ?))'); params.push(user.id, user.id); }
  if (q.scope === 'inbox') where.push("(t.owner_id IS NULL OR t.category IS NULL OR NOT EXISTS (SELECT 1 FROM task_brands b WHERE b.task_id = t.id))");
  if (q.brand) { where.push('EXISTS (SELECT 1 FROM task_brands b WHERE b.task_id = t.id AND b.brand_id = ?)'); params.push(q.brand); }
  for (const [k, col] of [['status', 't.status'], ['priority', 't.priority'], ['category', 't.category'], ['campaign', 't.campaign_id'], ['event', 't.event_id'], ['platform', 't.platform'], ['content', 't.content_id'], ['parent', 't.parent_id']]) {
    if (q[k]) {
      const vals = String(q[k]).split(',').slice(0, 20);
      where.push(`${col} IN (${vals.map(() => '?').join(',')})`); params.push(...vals);
    }
  }
  if (q.owner === 'none') where.push('t.owner_id IS NULL');
  else if (q.owner) { where.push('t.owner_id = ?'); params.push(q.owner); }
  if (q.q) { where.push("(t.title LIKE ? OR t.description LIKE ? OR t.tags_json LIKE ? OR ('AX-' || t.number) = ?)"); const like = `%${q.q}%`; params.push(like, like, like, String(q.q).toUpperCase()); }
  const today = berlinToday();
  const dl = "COALESCE(t.internal_deadline, t.external_deadline, t.publish_date)";
  if (q.due === 'today') { where.push(`substr(${dl},1,10) = ?`); params.push(today); }
  if (q.due === 'week') { where.push(`substr(${dl},1,10) BETWEEN ? AND ?`); params.push(today, addDays(today, 7)); }
  if (q.due === 'overdue') { where.push(`substr(${dl},1,10) < ?`); params.push(today); where.push(`t.status NOT IN (${done.map(() => '?').join(',')})`); params.push(...done); }
  if (q.from && q.to) { where.push(`substr(${dl},1,10) BETWEEN ? AND ?`); params.push(q.from, q.to); }
  if (q.topLevel === '1') where.push('t.parent_id IS NULL');
  const order = {
    deadline: `CASE WHEN ${dl} IS NULL THEN 1 ELSE 0 END, ${dl}`,
    priority: "CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END",
    created: 't.created_at DESC', updated: 't.updated_at DESC', manual: 't.sort, t.created_at', title: 't.title COLLATE NOCASE',
  }[q.sort] || `CASE WHEN ${dl} IS NULL THEN 1 ELSE 0 END, ${dl}, t.created_at DESC`;
  const limit = Math.min(Number(q.limit) || 500, 2000);
  const rows = all(`SELECT t.*, c.name AS campaign_name, e.title AS event_title FROM tasks t
                    LEFT JOIN campaigns c ON c.id = t.campaign_id LEFT JOIN events e ON e.id = t.event_id
                    WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${limit}`, ...params);
  return hydrate(rows);
}

export function getTask(user, id) {
  const t = assertRead(user, 'task', id);
  const [base] = hydrate([{ ...t, campaign_name: get('SELECT name FROM campaigns WHERE id = ?', t.campaign_id)?.name, event_title: get('SELECT title FROM events WHERE id = ?', t.event_id)?.title }]);
  return {
    ...base,
    description: t.description,
    checklistItems: all('SELECT id, text, done, sort FROM task_checklist WHERE task_id = ? ORDER BY sort, rowid', id),
    subtasks: listTasks(user, { parent: id }),
    dependencies: all(`SELECT t2.id, t2.number, t2.title, t2.status FROM task_dependencies d JOIN tasks t2 ON t2.id = d.depends_on_id WHERE d.task_id = ? AND t2.deleted_at IS NULL`, id)
      .map((d) => ({ ...d, ref: taskRef(d.number) })),
    blocking: all(`SELECT t2.id, t2.number, t2.title, t2.status FROM task_dependencies d JOIN tasks t2 ON t2.id = d.task_id WHERE d.depends_on_id = ? AND t2.deleted_at IS NULL`, id)
      .map((d) => ({ ...d, ref: taskRef(d.number) })),
    links: all('SELECT id, url, label FROM task_links WHERE task_id = ?', id),
    media: linkedMedia('task', id),
    comments: commentsFor('task', id),
    activity: activityFor('task', id),
    subscribed: !!get('SELECT 1 FROM task_subscriptions WHERE task_id = ? AND user_id = ?', id, user.id),
    approvals: all("SELECT id, status, title, created_at FROM approvals WHERE entity_type = 'task' AND entity_id = ? ORDER BY created_at DESC", id),
  };
}

function setBrands(taskId, brandIds) {
  run('DELETE FROM task_brands WHERE task_id = ?', taskId);
  for (const b of brandIds) {
    if (!get('SELECT 1 FROM brands WHERE id = ?', b)) throw bad('Marke nicht gefunden.');
    run('INSERT INTO task_brands(task_id, brand_id) VALUES (?,?)', taskId, b);
  }
}
function setMembers(taskId, ids) {
  run('DELETE FROM task_members WHERE task_id = ?', taskId);
  for (const u of ids) if (get('SELECT 1 FROM users WHERE id = ?', u)) run('INSERT INTO task_members(task_id, user_id) VALUES (?,?)', taskId, u);
}

export function createTask(user, body, { silent = false } = {}) {
  requireWriter({ user });
  const data = validateTask(body, false);
  const brandIds = v.ids(body.brandIds || [], 'Marken');
  assertBrandsWritable(user, brandIds);
  const memberIds = v.ids(body.memberIds || [], 'Beteiligte');
  const id = uuid();
  tx(() => {
    const number = nextNumber();
    const t = now();
    const row = {
      id, number, title: data.title, description: data.description || '', status: data.status || 'new', priority: data.priority || 'normal',
      category: data.category ?? null, subcategory: data.subcategory ?? null, tags_json: data.tags_json || '[]', owner_id: data.owner_id ?? null,
      created_by: user.id, production_start: data.production_start ?? null, internal_deadline: data.internal_deadline ?? null,
      external_deadline: data.external_deadline ?? null, publish_date: data.publish_date ?? null, estimate_hours: data.estimate_hours ?? null,
      campaign_id: data.campaign_id ?? null, event_id: data.event_id ?? null, content_id: data.content_id ?? null, parent_id: data.parent_id ?? null,
      platform: data.platform ?? null, format: data.format ?? null, recurrence: data.recurrence ?? null, reminders_json: data.reminders_json || '[7,1,0]',
      custom_json: data.custom_json || '{}', sort: data.sort ?? Date.now(), is_test: body.isTest ? 1 : 0, created_at: t, updated_at: t,
    };
    const cols = Object.keys(row);
    run(`INSERT INTO tasks(${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map((c) => row[c]));
    setBrands(id, brandIds);
    setMembers(id, memberIds);
    if (Array.isArray(body.checklist)) body.checklist.slice(0, 100).forEach((text, i) => run('INSERT INTO task_checklist(id, task_id, text, sort) VALUES (?,?,?,?)', uuid(), id, String(text).slice(0, 300), i));
    run('INSERT OR IGNORE INTO task_subscriptions(task_id, user_id) VALUES (?,?)', id, user.id);
    logActivity(user.id, 'created', 'task', id, `Aufgabe ${taskRef(number)} „${row.title}“ erstellt`);
    if (!silent) {
      const link = `/tasks/${id}`;
      if (row.owner_id) notify(row.owner_id, { type: 'task_assigned', title: `Neue Aufgabe für dich: ${row.title}`, body: `${taskRef(number)} · von ${user.first_name}`, link, exclude: user.id });
      notify(memberIds, { type: 'task_assigned', title: `Du bist beteiligt: ${row.title}`, body: taskRef(number), link, exclude: user.id });
      if (row.priority === 'urgent') notify([row.owner_id, ...memberIds], { type: 'urgent', title: `Dringend: ${row.title}`, link, exclude: user.id });
    }
  });
  return id;
}

export function updateTask(user, id, body) {
  const before = assertWrite(user, 'task', id);
  const data = validateTask(body, true);
  const changes = [];
  tx(() => {
    if (body.brandIds !== undefined) {
      const ids = v.ids(body.brandIds, 'Marken');
      assertBrandsWritable(user, ids);
      setBrands(id, ids);
      changes.push('Marken');
    }
    if (body.memberIds !== undefined) {
      const prev = new Set(all('SELECT user_id FROM task_members WHERE task_id = ?', id).map((r) => r.user_id));
      const ids = v.ids(body.memberIds, 'Beteiligte');
      setMembers(id, ids);
      notify(ids.filter((x) => !prev.has(x)), { type: 'task_assigned', title: `Du bist beteiligt: ${before.title}`, body: taskRef(before.number), link: `/tasks/${id}`, exclude: user.id });
      changes.push('Beteiligte');
    }
    if (data.status !== undefined && data.status !== before.status) {
      data.completed_at = doneKeys().includes(data.status) ? now() : null;
      if (data.status === 'archived') data.archived_at = now();
    }
    const keys = Object.keys(data).filter((k) => data[k] !== before[k]);
    if (keys.length) {
      run(`UPDATE tasks SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => data[k]), now(), id);
      changes.push(...keys);
    } else if (changes.length) run('UPDATE tasks SET updated_at = ? WHERE id = ?', now(), id);
    if (!changes.length) return;
    const LABEL = { title: 'Titel', description: 'Beschreibung', status: 'Status', priority: 'Priorität', owner_id: 'Verantwortlich', internal_deadline: 'Interne Deadline', external_deadline: 'Externe Deadline', publish_date: 'Veröffentlichung', production_start: 'Produktionsstart', category: 'Kategorie', tags_json: 'Tags', estimate_hours: 'Aufwand', campaign_id: 'Kampagne', event_id: 'Event', sort: null, completed_at: null, archived_at: null };
    const readable = [...new Set(changes.map((k) => (k in LABEL ? LABEL[k] : k)).filter(Boolean))];
    if (readable.length) logActivity(user.id, 'updated', 'task', id, `${readable.join(', ')} geändert`, { fields: changes, status: data.status });
    const link = `/tasks/${id}`;
    const subscribers = all('SELECT user_id FROM task_subscriptions WHERE task_id = ?', id).map((r) => r.user_id);
    if (data.owner_id && data.owner_id !== before.owner_id) {
      notify(data.owner_id, { type: 'task_assigned', title: `Dir zugewiesen: ${data.title || before.title}`, body: `${taskRef(before.number)} · von ${user.first_name}`, link, exclude: user.id });
    }
    if (['internal_deadline', 'external_deadline', 'publish_date'].some((k) => keys.includes(k))) {
      notify([before.owner_id, data.owner_id, ...subscribers], { type: 'deadline_changed', title: `Deadline geändert: ${before.title}`, body: taskRef(before.number), link, exclude: user.id });
    }
    if (data.priority === 'urgent' && before.priority !== 'urgent') notify([before.owner_id, ...subscribers], { type: 'urgent', title: `Dringend: ${before.title}`, link, exclude: user.id });
    if (data.status && data.status !== before.status) {
      notify([before.owner_id, before.created_by, ...subscribers], { type: 'task_assigned', title: `Status „${get("SELECT label FROM options WHERE kind='task_status' AND key=?", data.status)?.label}“: ${before.title}`, link, exclude: user.id });
    }
  });
  return getTask(user, id);
}

export default function (r) {
  r.get('/api/tasks', (ctx) => { requireUser(ctx); return listTasks(ctx.user, ctx.query); });
  r.get('/api/tasks/:id', (ctx) => { requireUser(ctx); return getTask(ctx.user, ctx.params.id); });
  r.post('/api/tasks', (ctx) => { requireUser(ctx); const id = createTask(ctx.user, ctx.body); return getTask(ctx.user, id); });
  r.patch('/api/tasks/:id', (ctx) => { requireUser(ctx); return updateTask(ctx.user, ctx.params.id, ctx.body); });

  // Mehrfachaktionen: Status/Priorität/Verantwortlich setzen, archivieren, löschen, wiederherstellen
  r.post('/api/tasks/bulk', (ctx) => {
    requireWriter(ctx);
    const ids = v.ids(ctx.body.ids, 'Auswahl');
    if (!ids?.length || ids.length > 500) throw bad('Bitte Aufgaben auswählen.');
    const action = ctx.body.action;
    tx(() => {
      for (const id of ids) {
        assertWrite(ctx.user, 'task', id);
        if (action === 'update') updateTask(ctx.user, id, ctx.body.patch || {});
        else if (action === 'archive') { run('UPDATE tasks SET archived_at = ?, updated_at = ? WHERE id = ?', now(), now(), id); logActivity(ctx.user.id, 'archived', 'task', id, 'Archiviert'); }
        else if (action === 'unarchive') { run("UPDATE tasks SET archived_at = NULL, status = CASE WHEN status = 'archived' THEN 'done' ELSE status END, updated_at = ? WHERE id = ?", now(), id); logActivity(ctx.user.id, 'restored', 'task', id, 'Aus Archiv wiederhergestellt'); }
        else if (action === 'delete') { run('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?', now(), now(), id); logActivity(ctx.user.id, 'deleted', 'task', id, 'In den Papierkorb verschoben'); }
        else if (action === 'restore') { run('UPDATE tasks SET deleted_at = NULL, updated_at = ? WHERE id = ?', now(), id); logActivity(ctx.user.id, 'restored', 'task', id, 'Aus Papierkorb wiederhergestellt'); }
        else throw bad('Unbekannte Aktion.');
      }
    });
    return { ok: true, count: ids.length };
  });

  r.post('/api/tasks/:id/duplicate', (ctx) => {
    requireWriter(ctx);
    const src = getTask(ctx.user, ctx.params.id);
    const id = createTask(ctx.user, {
      title: `${src.title} (Kopie)`, description: src.description, status: 'new', priority: src.priority, category: src.category, tags: src.tags,
      ownerId: src.ownerId, brandIds: src.brandIds, memberIds: src.memberIds, campaignId: src.campaignId, eventId: src.eventId,
      platform: src.platform, format: src.format, estimateHours: src.estimateHours, checklist: src.checklistItems.map((c) => c.text), reminders: src.reminders,
    });
    return getTask(ctx.user, id);
  });

  // Checklisten
  r.post('/api/tasks/:id/checklist', (ctx) => {
    requireUser(ctx);
    assertWrite(ctx.user, 'task', ctx.params.id);
    const text = v.str(ctx.body.text, { max: 300, required: true, field: 'Eintrag' });
    const sort = (get('SELECT MAX(sort) AS m FROM task_checklist WHERE task_id = ?', ctx.params.id)?.m ?? -1) + 1;
    const id = uuid();
    run('INSERT INTO task_checklist(id, task_id, text, sort) VALUES (?,?,?,?)', id, ctx.params.id, text, sort);
    return { id, text, done: 0, sort };
  });
  r.patch('/api/checklist/:id', (ctx) => {
    requireUser(ctx);
    const item = get('SELECT * FROM task_checklist WHERE id = ?', ctx.params.id);
    if (!item) throw bad('Eintrag nicht gefunden.');
    assertWrite(ctx.user, 'task', item.task_id);
    if (ctx.body.done !== undefined) run('UPDATE task_checklist SET done = ? WHERE id = ?', ctx.body.done ? 1 : 0, item.id);
    if (ctx.body.text !== undefined) run('UPDATE task_checklist SET text = ? WHERE id = ?', v.str(ctx.body.text, { max: 300, required: true }), item.id);
    return { ok: true };
  });
  r.delete('/api/checklist/:id', (ctx) => {
    requireUser(ctx);
    const item = get('SELECT * FROM task_checklist WHERE id = ?', ctx.params.id);
    if (!item) throw bad('Eintrag nicht gefunden.');
    assertWrite(ctx.user, 'task', item.task_id);
    run('DELETE FROM task_checklist WHERE id = ?', item.id);
    return { ok: true };
  });

  // Abhängigkeiten
  r.post('/api/tasks/:id/dependencies', (ctx) => {
    requireUser(ctx);
    assertWrite(ctx.user, 'task', ctx.params.id);
    const dep = String(ctx.body.dependsOn || '');
    let depRow = get('SELECT id FROM tasks WHERE id = ?', dep) || get("SELECT id FROM tasks WHERE ('AX-' || number) = ?", dep.toUpperCase());
    if (!depRow) throw bad('Aufgabe für Abhängigkeit nicht gefunden.');
    assertRead(ctx.user, 'task', depRow.id);
    if (depRow.id === ctx.params.id) throw bad('Eine Aufgabe kann nicht von sich selbst abhängen.');
    if (get('SELECT 1 FROM task_dependencies WHERE task_id = ? AND depends_on_id = ?', depRow.id, ctx.params.id)) throw bad('Zirkuläre Abhängigkeit.');
    run('INSERT OR IGNORE INTO task_dependencies(task_id, depends_on_id) VALUES (?,?)', ctx.params.id, depRow.id);
    logActivity(ctx.user.id, 'updated', 'task', ctx.params.id, 'Abhängigkeit hinzugefügt');
    return { ok: true };
  });
  r.delete('/api/tasks/:id/dependencies/:dep', (ctx) => {
    requireUser(ctx);
    assertWrite(ctx.user, 'task', ctx.params.id);
    run('DELETE FROM task_dependencies WHERE task_id = ? AND depends_on_id = ?', ctx.params.id, ctx.params.dep);
    return { ok: true };
  });

  // Externe Links
  r.post('/api/tasks/:id/links', (ctx) => {
    requireUser(ctx);
    assertWrite(ctx.user, 'task', ctx.params.id);
    const url = v.url(ctx.body.url);
    if (!url) throw bad('Link ist erforderlich.');
    const id = uuid();
    run('INSERT INTO task_links(id, task_id, url, label) VALUES (?,?,?,?)', id, ctx.params.id, url, v.str(ctx.body.label, { max: 120 }) || '');
    return { id };
  });
  r.delete('/api/task-links/:id', (ctx) => {
    requireUser(ctx);
    const l = get('SELECT * FROM task_links WHERE id = ?', ctx.params.id);
    if (!l) throw bad('Link nicht gefunden.');
    assertWrite(ctx.user, 'task', l.task_id);
    run('DELETE FROM task_links WHERE id = ?', l.id);
    return { ok: true };
  });

  // Aufgabe abonnieren
  r.post('/api/tasks/:id/subscribe', (ctx) => {
    requireUser(ctx);
    assertRead(ctx.user, 'task', ctx.params.id);
    if (ctx.body.subscribed) run('INSERT OR IGNORE INTO task_subscriptions(task_id, user_id) VALUES (?,?)', ctx.params.id, ctx.user.id);
    else run('DELETE FROM task_subscriptions WHERE task_id = ? AND user_id = ?', ctx.params.id, ctx.user.id);
    return { ok: true };
  });
}

export { canReadBrand };
