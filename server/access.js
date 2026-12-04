// Objektbezogene Zugriffsprüfung (Lesen/Schreiben) für alle Module – serverseitig.
import { get, all } from './db.js';
import { brandAccess } from './auth.js';
import { forbidden, notFound } from './util.js';

// Aufgaben: sichtbar, wenn Admin, eine verknüpfte Marke lesbar ist, keine Marke verknüpft ist oder persönlich beteiligt.
export function taskVisibleSql(user, alias = 't') {
  if (user.role === 'admin') return { sql: '1=1', params: [] };
  return {
    sql: `(NOT EXISTS (SELECT 1 FROM task_brands tb WHERE tb.task_id = ${alias}.id)
          OR EXISTS (SELECT 1 FROM task_brands tb JOIN user_brands ub ON ub.brand_id = tb.brand_id AND ub.user_id = ? WHERE tb.task_id = ${alias}.id)
          OR ${alias}.owner_id = ? OR ${alias}.created_by = ?
          OR EXISTS (SELECT 1 FROM task_members tm WHERE tm.task_id = ${alias}.id AND tm.user_id = ?))`,
    params: [user.id, user.id, user.id, user.id],
  };
}

function involvedInTask(user, t) {
  return t.owner_id === user.id || t.created_by === user.id || !!get('SELECT 1 FROM task_members WHERE task_id = ? AND user_id = ?', t.id, user.id);
}

const TABLE = {
  task: 'tasks', content: 'content_items', campaign: 'campaigns', event: 'events', media: 'media', idea: 'ideas',
  approval: 'approvals', contact: 'contacts', tool: 'tools', invoice: 'invoices', article: 'articles',
};

function brandsOf(type, row) {
  if (type === 'task') return all('SELECT brand_id FROM task_brands WHERE task_id = ?', row.id).map((r) => r.brand_id);
  if (type === 'campaign') return all('SELECT brand_id FROM campaign_brands WHERE campaign_id = ?', row.id).map((r) => r.brand_id);
  if (type === 'approval') {
    const target = get(`SELECT * FROM ${TABLE[row.entity_type]} WHERE id = ?`, row.entity_id);
    return target ? brandsOf(row.entity_type, target) : [];
  }
  return row.brand_id ? [row.brand_id] : [];
}

export function loadEntity(type, id) {
  const table = TABLE[type];
  if (!table) throw notFound('Unbekannter Objekttyp.');
  const row = get(`SELECT * FROM ${table} WHERE id = ?`, id);
  if (!row) throw notFound();
  return row;
}

export function canRead(user, type, row) {
  if (user.role === 'admin') return true;
  if (type === 'invoice' && !hasModule(user, 'budgets')) return false;
  const a = brandAccess(user);
  const brands = brandsOf(type, row);
  if (!brands.length || brands.some((b) => a.read.has(b))) return true;
  if (type === 'task' && involvedInTask(user, row)) return true;
  if (type === 'approval' && get('SELECT 1 FROM approval_reviewers WHERE approval_id = ? AND user_id = ?', row.id, user.id)) return true;
  return row.owner_id === user.id || row.created_by === user.id || row.uploaded_by === user.id;
}

export function canWrite(user, type, row) {
  if (user.role === 'admin') return true;
  if (user.role === 'guest') return false;
  if (type === 'invoice' && !hasModule(user, 'budgets')) return false;
  const a = brandAccess(user);
  const brands = brandsOf(type, row);
  if (!brands.length || brands.some((b) => a.write.has(b))) return true;
  if (type === 'task' && involvedInTask(user, row)) return true;
  return row.owner_id === user.id || row.created_by === user.id || row.uploaded_by === user.id;
}

export function assertRead(user, type, id) {
  const row = loadEntity(type, id);
  if (!canRead(user, type, row)) throw notFound(); // keine Existenz verraten
  return row;
}
export function assertWrite(user, type, id) {
  const row = loadEntity(type, id);
  if (!canRead(user, type, row)) throw notFound();
  if (!canWrite(user, type, row)) throw forbidden();
  return row;
}

// Modulrechte: Budgets & Rechnungen standardmäßig nur Admin + explizit freigeschaltete Personen (modules_json.budgets = true).
// modules_json kann ausschließlich von Administratoren geändert werden.
export function hasModule(user, mod) {
  if (user.role === 'admin') return true;
  let s = {};
  try { s = JSON.parse(user.modules_json || '{}'); } catch { /* leer */ }
  const granted = s[mod];
  if (mod === 'budgets') return granted === true;
  return granted !== false;
}
