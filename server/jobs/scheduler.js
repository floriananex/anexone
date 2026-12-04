// Serverseitige Hintergrundprozesse (laufen unabhängig davon, ob jemand die App geöffnet hat):
// - Deadline-Erinnerungen (90/60/30/14/7/3/1/0 Tage) für Produktionsstart, interne Deadline, Veröffentlichung
// - Überfällig-Meldungen
// - Event-Vorbereitung und Vertragsverlängerungen/Kündigungsfristen
// - Wiederkehrende Aufgaben
// - Papierkorb-Aufbewahrungsfrist
import { all, get, run } from '../db.js';
import { config } from '../config.js';
import { notify } from '../services.js';
import { createTask } from '../routes/tasks.js';
import { berlinToday, addDays, daysBetween, parseJson, now } from '../util.js';

const DATE_FIELDS = [['production_start', 'Produktionsstart'], ['internal_deadline', 'Interne Deadline'], ['publish_date', 'Veröffentlichung']];
const inDays = (n) => (n === 0 ? 'heute' : n === 1 ? 'morgen' : `in ${n} Tagen`);

export function runReminders(today = berlinToday()) {
  let sent = 0;
  const doneKeys = all("SELECT key FROM options WHERE kind = 'task_status' AND is_done = 1").map((o) => o.key);
  const tasks = all(`SELECT * FROM tasks WHERE deleted_at IS NULL AND archived_at IS NULL AND status NOT IN (${doneKeys.map(() => '?').join(',')})`, ...doneKeys);
  for (const t of tasks) {
    const offsets = parseJson(t.reminders_json, []);
    const recipients = [t.owner_id, ...all('SELECT user_id FROM task_members WHERE task_id = ?', t.id).map((m) => m.user_id)].filter(Boolean);
    if (!recipients.length) continue;
    for (const [col, label] of DATE_FIELDS) {
      if (!t[col]) continue;
      const diff = daysBetween(today, t[col].slice(0, 10));
      if (offsets.includes(diff)) {
        notify(recipients, { type: 'reminder', title: `${label} ${inDays(diff)}: ${t.title}`, body: `AX-${t.number}`, link: `/tasks/${t.id}`, dedupeKey: `rem:${t.id}:${col}:${t[col].slice(0, 10)}:${diff}` });
        sent++;
      }
      if (col === 'internal_deadline' && diff < 0) {
        notify(recipients, { type: 'overdue', title: `Überfällig: ${t.title}`, body: `Interne Deadline war am ${new Date(t[col].slice(0, 10)).toLocaleDateString('de-DE')}`, link: `/tasks/${t.id}`, dedupeKey: `overdue:${t.id}:${t[col].slice(0, 10)}` });
      }
    }
  }
  // Events: Vorbereitung 30/14/7/1 Tage vorher an Verantwortliche + Teilnehmende
  for (const e of all('SELECT * FROM events WHERE deleted_at IS NULL AND start_date >= ?', today)) {
    const diff = daysBetween(today, e.start_date.slice(0, 10));
    if (![30, 14, 7, 1].includes(diff)) continue;
    const who = [e.owner_id, ...all('SELECT user_id FROM event_participants WHERE event_id = ?', e.id).map((x) => x.user_id)];
    notify(who, { type: 'event', title: `Event ${inDays(diff)}: ${e.title}`, body: e.location, link: `/events/${e.id}`, dedupeKey: `event:${e.id}:${diff}` });
    sent++;
  }
  // Verträge: Kündigungsfrist und Verlängerung (90/60/30/14/7/1)
  for (const tool of all('SELECT * FROM tools WHERE deleted_at IS NULL AND archived_at IS NULL AND renewal_date IS NOT NULL')) {
    const admins = all("SELECT id FROM users WHERE role = 'admin' AND active = 1").map((u) => u.id);
    const who = tool.owner_id ? [tool.owner_id] : admins;
    const renewal = tool.renewal_date.slice(0, 10);
    const cancelBy = tool.notice_period_days != null ? addDays(renewal, -tool.notice_period_days) : null;
    for (const [date, label] of [[cancelBy, 'Kündigungsfrist'], [renewal, 'Vertragsverlängerung']]) {
      if (!date) continue;
      const diff = daysBetween(today, date);
      if ([90, 60, 30, 14, 7, 1, 0].includes(diff)) {
        notify(who, { type: 'contract', title: `${label} ${inDays(diff)}: ${tool.name}`, body: tool.auto_renew ? 'Verlängert sich automatisch' : 'Keine automatische Verlängerung', link: '/tools', dedupeKey: `contract:${tool.id}:${label}:${date}:${diff}` });
        sent++;
      }
    }
  }
  return sent;
}

// Wiederkehrende Aufgaben: Ist eine wiederkehrende Aufgabe erledigt (oder ihre Deadline erreicht), wird die nächste Instanz erzeugt.
export function runRecurrence(today = berlinToday()) {
  let created = 0;
  const step = { daily: 1, weekly: 7 };
  // Monatsende beibehalten (31.03. → 30.04.), kein Überlauf in den Folgemonat
  const addMonths = (d, n) => {
    const x = new Date(d + 'T12:00:00Z');
    const day = x.getUTCDate();
    x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n);
    const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
    x.setUTCDate(Math.min(day, last));
    return x.toISOString().slice(0, 10);
  };
  const next = (d, rec) => step[rec] ? addDays(d, step[rec]) : addMonths(d, { monthly: 1, quarterly: 3, yearly: 12 }[rec]);
  const doneKeys = all("SELECT key FROM options WHERE kind = 'task_status' AND is_done = 1").map((o) => o.key);
  for (const t of all('SELECT * FROM tasks WHERE recurrence IS NOT NULL AND recurrence_next_created = 0 AND deleted_at IS NULL AND internal_deadline IS NOT NULL')) {
    const due = t.internal_deadline.slice(0, 10);
    if (!(doneKeys.includes(t.status) || due <= today)) continue;
    const creator = get('SELECT * FROM users WHERE id = ? AND active = 1', t.created_by) || get("SELECT * FROM users WHERE role = 'admin' AND active = 1 LIMIT 1");
    if (!creator) continue;
    const shift = (d) => (d ? next(d.slice(0, 10), t.recurrence) : null);
    createTask(creator, {
      title: t.title, description: t.description, priority: t.priority, category: t.category, tags: parseJson(t.tags_json, []), ownerId: t.owner_id,
      brandIds: all('SELECT brand_id FROM task_brands WHERE task_id = ?', t.id).map((b) => b.brand_id), memberIds: all('SELECT user_id FROM task_members WHERE task_id = ?', t.id).map((b) => b.user_id),
      internalDeadline: shift(t.internal_deadline), productionStart: shift(t.production_start), publishDate: shift(t.publish_date), externalDeadline: shift(t.external_deadline),
      recurrence: t.recurrence, reminders: parseJson(t.reminders_json, []), estimateHours: t.estimate_hours, campaignId: t.campaign_id,
      checklist: all('SELECT text FROM task_checklist WHERE task_id = ? ORDER BY sort', t.id).map((c) => c.text), isTest: !!t.is_test,
    });
    run('UPDATE tasks SET recurrence_next_created = 1 WHERE id = ?', t.id);
    created++;
  }
  return created;
}

export function runRetention() {
  const cutoff = new Date(Date.now() - config.trashRetentionDays * 86400000).toISOString();
  // Endgültiges Löschen nach Aufbewahrungsfrist – nur für Aufgaben/Ideen/Content, Medien bleiben (Dateischutz) bis Admin bereinigt.
  let n = 0;
  for (const tbl of ['ideas', 'content_items']) n += run(`DELETE FROM ${tbl} WHERE deleted_at IS NOT NULL AND deleted_at < ?`, cutoff).changes;
  run('DELETE FROM sessions WHERE expires_at < ?', now());
  run('DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < ?', new Date(Date.now() - 90 * 86400000).toISOString());
  return n;
}

export function startScheduler() {
  let lastDay = null;
  const tick = () => {
    try {
      runReminders();
      runRecurrence();
      const d = berlinToday();
      if (d !== lastDay) { runRetention(); lastDay = d; }
    } catch (e) {
      console.error('[scheduler]', e);
    }
  };
  setTimeout(tick, 2000);
  return setInterval(tick, config.reminderIntervalMs);
}
