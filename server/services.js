// Querschnittsdienste: Aktivitätsprotokoll, Benachrichtigungen, @-Erwähnungen, Medienverknüpfungen.
import { run, all, get } from './db.js';
import { uuid, now, parseJson } from './util.js';

export function logActivity(actorId, action, entityType, entityId, summary, details = {}, security = false) {
  run('INSERT INTO activity(id, actor_id, action, entity_type, entity_id, summary, details_json, security, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    uuid(), actorId || null, action, entityType, entityId || null, summary, JSON.stringify(details), security ? 1 : 0, now());
}

// Standard-Benachrichtigungseinstellungen (pro Benutzer in settings_json.notify überschreibbar)
export const NOTIFY_TYPES = ['task_assigned', 'deadline_changed', 'urgent', 'overdue', 'comment', 'mention', 'approval_request', 'approval_decision', 'reminder', 'event', 'contract'];

function wants(userId, type) {
  const u = get('SELECT settings_json, active FROM users WHERE id = ?', userId);
  if (!u || !u.active) return false;
  const prefs = parseJson(u.settings_json, {}).notify || {};
  return prefs[type] !== false;
}

export function notify(userIds, { type, title, body = '', link = null, dedupeKey = null, exclude = null }) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean))].filter((id) => id !== exclude);
  for (const uid of ids) {
    if (!wants(uid, type)) continue;
    try {
      run('INSERT INTO notifications(id, user_id, type, title, body, link, dedupe_key, created_at) VALUES (?,?,?,?,?,?,?,?)',
        uuid(), uid, type, title, body.slice(0, 500), link, dedupeKey ? `${dedupeKey}:${uid}` : null, now());
    } catch (e) {
      if (!String(e.message).includes('UNIQUE')) throw e; // Duplikat → bereits benachrichtigt
    }
  }
}

// @Vorname oder @Vorname.Nachname → Benutzer-IDs
export function extractMentions(text) {
  const handles = [...String(text).matchAll(/@([\p{L}][\p{L}\-]*(?:[ .][\p{L}][\p{L}\-]*)?)/gu)].map((m) => m[1].toLowerCase());
  if (!handles.length) return [];
  const users = all('SELECT id, first_name, last_name FROM users WHERE active = 1');
  const ids = new Set();
  for (const h of handles) {
    for (const u of users) {
      const full = `${u.first_name} ${u.last_name}`.toLowerCase();
      const dotted = `${u.first_name}.${u.last_name}`.toLowerCase();
      if (h === full || h === dotted || h === u.first_name.toLowerCase() || h.startsWith(u.first_name.toLowerCase() + ' ')) ids.add(u.id);
    }
  }
  return [...ids];
}

export function linkedMedia(entityType, entityId) {
  return all(`SELECT m.id, m.name, m.mime, m.size, m.external_url, m.version, m.approval_status, m.created_at
              FROM media_links l JOIN media m ON m.id = l.media_id
              WHERE l.entity_type = ? AND l.entity_id = ? AND m.deleted_at IS NULL ORDER BY m.created_at DESC`, entityType, entityId);
}

export function commentsFor(entityType, entityId) {
  return all(`SELECT c.id, c.body, c.timecode, c.resolved_at, c.created_at, c.updated_at, c.author_id,
                     u.first_name || ' ' || u.last_name AS author_name, u.avatar_media_id AS author_avatar
              FROM comments c LEFT JOIN users u ON u.id = c.author_id
              WHERE c.entity_type = ? AND c.entity_id = ? AND c.deleted_at IS NULL ORDER BY COALESCE(c.timecode, -1), c.created_at`, entityType, entityId);
}

export function activityFor(entityType, entityId, limit = 50) {
  return all(`SELECT a.id, a.action, a.summary, a.created_at, u.first_name || ' ' || u.last_name AS actor_name
              FROM activity a LEFT JOIN users u ON u.id = a.actor_id
              WHERE a.entity_type = ? AND a.entity_id = ? ORDER BY a.created_at DESC LIMIT ?`, entityType, entityId, limit);
}
