// Generische, validierte CRUD-Endpunkte für einfache Module (Feldspezifikation statt Copy-Paste).
import { get, all, run, tx } from './db.js';
import { requireUser, requireWriter, assertBrandsWritable, brandFilterSql } from './auth.js';
import { assertRead, assertWrite, hasModule } from './access.js';
import { logActivity, linkedMedia, commentsFor, activityFor } from './services.js';
import { uuid, now, v, bad, forbidden, sanitizeHtml } from './util.js';

const toCamel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

function coerce(f, val) {
  const label = f.label || f.col;
  switch (f.type) {
    case 'str': return v.str(val, { max: f.max || 300, required: f.required, field: label }) ?? (f.nullable ? null : '');
    case 'text': return v.str(val, { max: f.max || 20000, field: label }) ?? '';
    case 'html': return sanitizeHtml(val ?? '');
    case 'url': return val ? v.url(val, label) : (f.nullable ? null : '');
    case 'date': return v.date(val, label);
    case 'num': return v.num(val, label);
    case 'bool': return val ? 1 : 0;
    case 'fk': return val || null;
    case 'enum': return val ? v.oneOf(val, typeof f.values === 'function' ? f.values() : f.values, label) : (f.default ?? null);
    case 'json': if (val !== undefined && JSON.stringify(val).length > 20000) throw bad(`${label} zu groß.`); return JSON.stringify(val ?? f.default ?? null);
    default: return val;
  }
}

export function toApi(row, fields) {
  if (!row) return row;
  const out = { id: row.id, createdAt: row.created_at, updatedAt: row.updated_at, archivedAt: row.archived_at, deletedAt: row.deleted_at, isTest: !!row.is_test, createdBy: row.created_by };
  for (const f of fields) {
    const k = f.key || toCamel(f.col);
    out[k] = f.type === 'json' ? JSON.parse(row[f.col] ?? 'null') : f.type === 'bool' ? !!row[f.col] : row[f.col];
  }
  return out;
}

/**
 * @param r Router
 * @param o { type, table, path, fields, label, module, searchCols, orderBy, filters, extra(row,user), afterCreate, afterUpdate }
 */
export function crud(r, o) {
  const { type, table, path, fields, label } = o;
  const brandCol = fields.find((f) => f.col === 'brand_id') ? 'x.brand_id' : null;
  const checkModule = (user) => { if (o.module && !hasModule(user, o.module)) throw forbidden('Kein Zugriff auf dieses Modul.'); };

  r.get(`/api/${path}`, (ctx) => {
    const user = requireUser(ctx);
    checkModule(user);
    const q = ctx.query;
    const where = [];
    const params = [];
    if (brandCol) { const f = brandFilterSql(user, brandCol); where.push(f.sql); params.push(...f.params); }
    else if (o.visibleSql) { const f = o.visibleSql(user); where.push(f.sql); params.push(...f.params); }
    where.push(q.trash === '1' ? 'x.deleted_at IS NOT NULL' : 'x.deleted_at IS NULL');
    if (fields.some((f) => f.col === 'archived_at') || o.archivable !== false) {
      if (q.archived === '1') where.push('x.archived_at IS NOT NULL'); else if (q.trash !== '1') where.push('x.archived_at IS NULL');
    }
    if (q.brand && brandCol) { where.push('x.brand_id = ?'); params.push(q.brand); }
    for (const [qk, col] of Object.entries(o.filters || {})) {
      if (q[qk]) { where.push(`x.${col} = ?`); params.push(q[qk]); }
    }
    if (o.extraWhere) o.extraWhere(q, where, params);
    if (q.q && o.searchCols) { where.push(`(${o.searchCols.map((c) => `x.${c} LIKE ?`).join(' OR ')})`); params.push(...o.searchCols.map(() => `%${q.q}%`)); }
    const rows = all(`SELECT x.* FROM ${table} x WHERE ${where.join(' AND ')} ORDER BY ${o.orderBy || 'x.created_at DESC'} LIMIT 1000`, ...params);
    return rows.map((row) => ({ ...toApi(row, fields), ...(o.listExtra ? o.listExtra(row, user) : {}) }));
  });

  r.get(`/api/${path}/:id`, (ctx) => {
    const user = requireUser(ctx);
    checkModule(user);
    const row = assertRead(user, type, ctx.params.id);
    return { ...toApi(row, fields), ...(o.listExtra ? o.listExtra(row, user) : {}), ...(o.detailExtra ? o.detailExtra(row, user) : {}),
      media: linkedMedia(type, row.id), comments: commentsFor(type, row.id), activity: activityFor(type, row.id) };
  });

  r.post(`/api/${path}`, (ctx) => {
    const user = requireUser(ctx);
    requireWriter(ctx);
    checkModule(user);
    const b = ctx.body;
    const row = { id: uuid(), created_at: now(), updated_at: now(), is_test: b.isTest ? 1 : 0 };
    if (fields.some((f) => f.col === 'created_by') || o.hasCreatedBy !== false) row.created_by = user.id;
    for (const f of fields) {
      if (f.readonly) continue;
      const k = f.key || toCamel(f.col);
      if (b[k] === undefined && f.required) throw bad(`${f.label || k} ist erforderlich.`);
      const val = b[k] === undefined ? (f.default !== undefined ? (f.type === 'json' ? JSON.stringify(f.default) : f.default) : undefined) : coerce(f, b[k]);
      if (val !== undefined) row[f.col] = val;
    }
    if (row.brand_id) assertBrandsWritable(user, [row.brand_id]);
    tx(() => {
      const cols = Object.keys(row);
      run(`INSERT INTO ${table}(${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map((c) => row[c]));
      if (o.afterSave) o.afterSave(row.id, b, user, true);
      logActivity(user.id, 'created', type, row.id, `${label} „${row[o.titleCol || 'title'] || row.name || ''}“ erstellt`);
    });
    return { ...toApi(get(`SELECT * FROM ${table} WHERE id = ?`, row.id), fields), ...(o.listExtra ? o.listExtra(get(`SELECT * FROM ${table} WHERE id = ?`, row.id), user) : {}) };
  });

  r.patch(`/api/${path}/:id`, (ctx) => {
    const user = requireUser(ctx);
    checkModule(user);
    const before = assertWrite(user, type, ctx.params.id);
    const b = ctx.body;
    const patch = {};
    for (const f of fields) {
      if (f.readonly) continue;
      const k = f.key || toCamel(f.col);
      if (b[k] !== undefined) patch[f.col] = coerce(f, b[k]);
    }
    if (patch.brand_id) assertBrandsWritable(user, [patch.brand_id]);
    const keys = Object.keys(patch).filter((k) => patch[k] !== before[k]);
    tx(() => {
      if (keys.length) run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => patch[k]), now(), before.id);
      if (o.afterSave) o.afterSave(before.id, b, user, false, before);
      if (keys.length) logActivity(user.id, 'updated', type, before.id, `${label} aktualisiert`, { fields: keys });
    });
    const row = get(`SELECT * FROM ${table} WHERE id = ?`, before.id);
    return { ...toApi(row, fields), ...(o.listExtra ? o.listExtra(row, user) : {}) };
  });

  // Lebenszyklus: archive | unarchive | delete (Papierkorb) | restore
  for (const action of ['archive', 'unarchive', 'delete', 'restore']) {
    r.post(`/api/${path}/:id/${action}`, (ctx) => {
      const user = requireUser(ctx);
      checkModule(user);
      const row = assertWrite(user, type, ctx.params.id);
      const set = { archive: 'archived_at = ?', unarchive: 'archived_at = NULL', delete: 'deleted_at = ?', restore: 'deleted_at = NULL' }[action];
      const params = action === 'archive' || action === 'delete' ? [now()] : [];
      run(`UPDATE ${table} SET ${set}, updated_at = ? WHERE id = ?`, ...params, now(), row.id);
      logActivity(user.id, action, type, row.id, { archive: 'Archiviert', unarchive: 'Aus Archiv geholt', delete: 'In den Papierkorb verschoben', restore: 'Wiederhergestellt' }[action]);
      return { ok: true };
    });
  }
}
