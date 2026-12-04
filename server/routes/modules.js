// Fachmodule: Redaktionskalender, Kampagnen, Ideen, Events, Kontakte, Tools, Rechnungen, Wissen.
import { get, all, run } from '../db.js';
import { requireUser } from '../auth.js';
import { assertRead, assertWrite, hasModule } from '../access.js';
import { crud } from '../crud.js';
import { createTask, listTasks } from './tasks.js';
import { logActivity } from '../services.js';
import { uuid, now, v, bad } from '../util.js';

const opt = (kind) => () => all('SELECT key FROM options WHERE kind = ?', kind).map((o) => o.key);
const APPROVAL = ['draft', 'in_progress', 'submitted', 'in_review', 'changes_requested', 'approved', 'ready', 'published'];

export const CONTENT_FIELDS = [
  { col: 'title', type: 'str', required: true, label: 'Titel' },
  { col: 'brand_id', type: 'fk' }, { col: 'platform', type: 'enum', values: opt('platform') }, { col: 'format', type: 'enum', values: opt('format') },
  { col: 'caption', type: 'text', max: 5000 }, { col: 'hashtags', type: 'text', max: 2000 }, { col: 'owner_id', type: 'fk' },
  { col: 'production_start', type: 'date' }, { col: 'internal_deadline', type: 'date' }, { col: 'publish_date', type: 'date' },
  { col: 'publish_time', type: 'str', max: 5, nullable: true }, { col: 'campaign_id', type: 'fk' },
  { col: 'approval_status', type: 'enum', values: APPROVAL, default: 'draft' }, { col: 'publish_status', type: 'enum', values: ['planned', 'scheduled', 'published'], default: 'planned' },
  { col: 'later_url', type: 'url', nullable: true }, { col: 'links_json', key: 'links', type: 'json', default: [] },
];

export const CAMPAIGN_FIELDS = [
  { col: 'name', type: 'str', required: true, label: 'Name' }, { col: 'description', type: 'text' }, { col: 'goal', type: 'text', max: 2000 },
  { col: 'audience', type: 'text', max: 2000 }, { col: 'start_date', type: 'date' }, { col: 'end_date', type: 'date' },
  { col: 'status', type: 'enum', values: ['planned', 'active', 'paused', 'completed'], default: 'planned' },
  { col: 'budget_planned', type: 'num' }, { col: 'kpis', type: 'text', max: 5000 }, { col: 'results', type: 'text', max: 10000 }, { col: 'owner_id', type: 'fk' },
];

export const EVENT_FIELDS = [
  { col: 'title', type: 'str', required: true, label: 'Titel' }, { col: 'category', type: 'enum', values: opt('event_category'), default: 'event' },
  { col: 'brand_id', type: 'fk' }, { col: 'location', type: 'str', max: 300 }, { col: 'start_date', type: 'date' }, { col: 'end_date', type: 'date' },
  { col: 'description', type: 'text' }, { col: 'travel_info', type: 'text' }, { col: 'program', type: 'text' }, { col: 'notes', type: 'text' },
  { col: 'budget_planned', type: 'num' }, { col: 'owner_id', type: 'fk' }, { col: 'campaign_id', type: 'fk' },
];

export default function (r) {
  // ---------- Redaktionskalender ----------
  crud(r, {
    type: 'content', table: 'content_items', path: 'content', label: 'Content-Eintrag', fields: CONTENT_FIELDS,
    searchCols: ['title', 'caption', 'hashtags'], orderBy: "COALESCE(x.publish_date, '9999'), x.publish_time",
    filters: { platform: 'platform', campaign: 'campaign_id', owner: 'owner_id', approval: 'approval_status' },
    extraWhere: (q, w, p) => { if (q.from && q.to) { w.push('substr(x.publish_date,1,10) BETWEEN ? AND ?'); p.push(q.from, q.to); } },
    detailExtra: (row, user) => ({ tasks: listTasks(user, { content: row.id }), approvals: all("SELECT id, status, version_label, created_at FROM approvals WHERE entity_type = 'content' AND entity_id = ? ORDER BY created_at DESC", row.id) }),
  });

  // Later-Alternativ-Workflow: strukturierter Export (keine offizielle öffentliche Later-API verifiziert)
  r.get('/api/content-export', (ctx) => {
    const user = requireUser(ctx);
    const ids = String(ctx.query.ids || '').split(',').filter(Boolean).slice(0, 200);
    const rows = ids.map((id) => assertRead(user, 'content', id));
    const brand = (id) => get('SELECT name, later_social_set FROM brands WHERE id = ?', id) || {};
    const data = rows.map((c) => ({
      title: c.title, brand: brand(c.brand_id).name || '', laterSocialSet: brand(c.brand_id).later_social_set || '', platform: c.platform || '', format: c.format || '',
      date: c.publish_date ? c.publish_date.slice(0, 10) : '', time: c.publish_time || '', caption: c.caption, hashtags: c.hashtags,
      media: all("SELECT m.id, m.name FROM media_links l JOIN media m ON m.id = l.media_id WHERE l.entity_type = 'content' AND l.entity_id = ? AND m.deleted_at IS NULL", c.id)
        .map((m) => ({ name: m.name, downloadUrl: `/api/media/${m.id}/download` })),
      approvalStatus: c.approval_status,
    }));
    if (ctx.query.format === 'csv') {
      const head = ['Titel', 'Marke', 'Later Social Set', 'Plattform', 'Format', 'Datum', 'Uhrzeit', 'Caption', 'Hashtags', 'Medien', 'Freigabestatus'];
      const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
      const lines = data.map((d) => [d.title, d.brand, d.laterSocialSet, d.platform, d.format, d.date, d.time, d.caption, d.hashtags, d.media.map((m) => m.name).join(' | '), d.approvalStatus].map(esc).join(';'));
      return new Response('﻿' + [head.map(esc).join(';'), ...lines].join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="anex-one-content-export.csv"' } });
    }
    return data;
  });

  // ---------- Kampagnen ----------
  crud(r, {
    type: 'campaign', table: 'campaigns', path: 'campaigns', label: 'Kampagne', fields: CAMPAIGN_FIELDS, titleCol: 'name',
    searchCols: ['name', 'description', 'goal'], orderBy: "COALESCE(x.start_date, '9999')", filters: { status: 'status', owner: 'owner_id' },
    visibleSql: (user) => user.role === 'admin' ? { sql: '1=1', params: [] } : {
      sql: `(NOT EXISTS (SELECT 1 FROM campaign_brands cb WHERE cb.campaign_id = x.id) OR EXISTS (SELECT 1 FROM campaign_brands cb JOIN user_brands ub ON ub.brand_id = cb.brand_id AND ub.user_id = ? WHERE cb.campaign_id = x.id) OR x.owner_id = ?)`,
      params: [user.id, user.id],
    },
    extraWhere: (q, w, p) => { if (q.brand) { w.push('EXISTS (SELECT 1 FROM campaign_brands cb WHERE cb.campaign_id = x.id AND cb.brand_id = ?)'); p.push(q.brand); } },
    afterSave: (id, b) => {
      if (b.brandIds !== undefined) {
        run('DELETE FROM campaign_brands WHERE campaign_id = ?', id);
        for (const bid of v.ids(b.brandIds, 'Marken')) run('INSERT INTO campaign_brands(campaign_id, brand_id) VALUES (?,?)', id, bid);
      }
    },
    listExtra: (row) => {
      const tasks = get("SELECT COUNT(*) AS total, SUM(CASE WHEN status IN (SELECT key FROM options WHERE kind='task_status' AND is_done=1) THEN 1 ELSE 0 END) AS done FROM tasks WHERE campaign_id = ? AND deleted_at IS NULL", row.id);
      return { brandIds: all('SELECT brand_id FROM campaign_brands WHERE campaign_id = ?', row.id).map((x) => x.brand_id), taskTotal: tasks.total, taskDone: tasks.done || 0 };
    },
    detailExtra: (row, user) => ({
      tasks: listTasks(user, { campaign: row.id }),
      milestones: all('SELECT id, title, due_date, done FROM campaign_milestones WHERE campaign_id = ? ORDER BY due_date, sort', row.id),
      content: all('SELECT id, title, platform, format, publish_date, approval_status, brand_id FROM content_items WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY publish_date', row.id),
      events: all('SELECT id, title, start_date, location FROM events WHERE campaign_id = ? AND deleted_at IS NULL', row.id),
      invoices: hasModule(user, 'budgets') ? all('SELECT id, supplier, invoice_number, gross_amount, currency, payment_status FROM invoices WHERE campaign_id = ? AND deleted_at IS NULL', row.id) : null,
      approvals: all("SELECT id, title, status, created_at FROM approvals WHERE entity_type = 'campaign' AND entity_id = ?", row.id),
    }),
  });
  r.post('/api/campaigns/:id/milestones', (ctx) => {
    requireUser(ctx); assertWrite(ctx.user, 'campaign', ctx.params.id);
    const id = uuid();
    run('INSERT INTO campaign_milestones(id, campaign_id, title, due_date) VALUES (?,?,?,?)', id, ctx.params.id, v.str(ctx.body.title, { required: true, max: 200, field: 'Meilenstein' }), v.date(ctx.body.dueDate) ?? null);
    return { id };
  });
  r.patch('/api/milestones/:id', (ctx) => {
    requireUser(ctx);
    const m = get('SELECT * FROM campaign_milestones WHERE id = ?', ctx.params.id);
    if (!m) throw bad('Meilenstein nicht gefunden.');
    assertWrite(ctx.user, 'campaign', m.campaign_id);
    if (ctx.body.done !== undefined) run('UPDATE campaign_milestones SET done = ? WHERE id = ?', ctx.body.done ? 1 : 0, m.id);
    if (ctx.body.delete) run('DELETE FROM campaign_milestones WHERE id = ?', m.id);
    return { ok: true };
  });

  // ---------- Content-Ideen ----------
  crud(r, {
    type: 'idea', table: 'ideas', path: 'ideas', label: 'Idee', archivable: false,
    fields: [
      { col: 'title', type: 'str', required: true, label: 'Titel' }, { col: 'body', type: 'text' },
      { col: 'kind', type: 'enum', values: ['idea', 'trend', 'reference', 'inspiration', 'hook', 'caption', 'script', 'prompt', 'format', 'seasonal'], default: 'idea' },
      { col: 'brand_id', type: 'fk' }, { col: 'platform', type: 'enum', values: opt('platform') }, { col: 'campaign_id', type: 'fk' },
      { col: 'url', type: 'url', nullable: true }, { col: 'favorite', type: 'bool' }, { col: 'converted_to', type: 'str', readonly: true },
    ],
    searchCols: ['title', 'body'], orderBy: 'x.favorite DESC, x.created_at DESC', filters: { kind: 'kind' },
  });
  r.post('/api/ideas/:id/convert', (ctx) => {
    const user = requireUser(ctx);
    const idea = assertWrite(user, 'idea', ctx.params.id);
    const to = v.oneOf(ctx.body.to, ['task', 'content', 'campaign'], 'Ziel');
    let target;
    if (to === 'task') {
      target = { type: 'task', id: createTask(user, { title: idea.title, description: `<p>${idea.body.replace(/[<>&]/g, '')}</p>`, brandIds: idea.brand_id ? [idea.brand_id] : [], campaignId: idea.campaign_id, platform: idea.platform, ownerId: user.id }) };
    } else if (to === 'content') {
      const id = uuid();
      run('INSERT INTO content_items(id, title, brand_id, platform, caption, campaign_id, owner_id, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        id, idea.title, idea.brand_id, idea.platform, idea.body, idea.campaign_id, user.id, user.id, now(), now());
      target = { type: 'content', id };
    } else {
      const id = uuid();
      run('INSERT INTO campaigns(id, name, description, owner_id, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', id, idea.title, idea.body, user.id, user.id, now(), now());
      if (idea.brand_id) run('INSERT INTO campaign_brands(campaign_id, brand_id) VALUES (?,?)', id, idea.brand_id);
      target = { type: 'campaign', id };
    }
    run('UPDATE ideas SET converted_to = ?, updated_at = ? WHERE id = ?', `${target.type}:${target.id}`, now(), idea.id);
    logActivity(user.id, 'converted', 'idea', idea.id, `Idee umgewandelt in ${target.type}`);
    return target;
  });

  // ---------- Events & Reisen ----------
  crud(r, {
    type: 'event', table: 'events', path: 'events', label: 'Event', fields: EVENT_FIELDS,
    searchCols: ['title', 'location', 'description', 'notes'], orderBy: "COALESCE(x.start_date, '9999')", filters: { category: 'category', campaign: 'campaign_id' },
    extraWhere: (q, w, p) => { if (q.upcoming === '1') { w.push('COALESCE(x.end_date, x.start_date) >= ?'); p.push(new Date().toISOString().slice(0, 10)); } },
    afterSave: (id, b) => {
      if (b.participantIds !== undefined) {
        run('DELETE FROM event_participants WHERE event_id = ?', id);
        for (const uid of v.ids(b.participantIds, 'Teilnehmer')) run('INSERT OR IGNORE INTO event_participants(event_id, user_id) VALUES (?,?)', id, uid);
      }
    },
    listExtra: (row) => ({ participantIds: all('SELECT user_id FROM event_participants WHERE event_id = ?', row.id).map((x) => x.user_id) }),
    detailExtra: (row, user) => ({
      tasks: listTasks(user, { event: row.id }),
      invoices: hasModule(user, 'budgets') ? all('SELECT id, supplier, invoice_number, gross_amount, currency, payment_status FROM invoices WHERE event_id = ? AND deleted_at IS NULL', row.id) : null,
    }),
  });

  // ---------- Kontakte & Partner ----------
  crud(r, {
    type: 'contact', table: 'contacts', path: 'contacts', label: 'Kontakt', titleCol: 'name',
    fields: [
      { col: 'name', type: 'str', required: true, label: 'Name' }, { col: 'company', type: 'str' }, { col: 'category', type: 'enum', values: opt('contact_category'), default: 'partner' },
      { col: 'email', type: 'str', max: 254 }, { col: 'phone', type: 'str', max: 60 }, { col: 'website', type: 'url' }, { col: 'brand_id', type: 'fk' }, { col: 'notes', type: 'text' },
    ],
    searchCols: ['name', 'company', 'email', 'notes'], orderBy: 'x.name COLLATE NOCASE', filters: { category: 'category' },
  });

  // ---------- Tools & Abonnements ----------
  crud(r, {
    type: 'tool', table: 'tools', path: 'tools', label: 'Tool', titleCol: 'name',
    fields: [
      { col: 'name', type: 'str', required: true, label: 'Name' }, { col: 'vendor', type: 'str' }, { col: 'plan', type: 'str' }, { col: 'cost', type: 'num' },
      { col: 'currency', type: 'str', max: 3, default: 'EUR' }, { col: 'billing_interval', type: 'enum', values: ['monthly', 'quarterly', 'yearly', 'once'], default: 'monthly' },
      { col: 'contract_start', type: 'date' }, { col: 'contract_end', type: 'date' }, { col: 'renewal_date', type: 'date' }, { col: 'notice_period_days', type: 'num' },
      { col: 'auto_renew', type: 'bool', default: 1 }, { col: 'owner_id', type: 'fk' }, { col: 'brand_id', type: 'fk' }, { col: 'url', type: 'url' }, { col: 'notes', type: 'text', max: 5000 },
    ],
    searchCols: ['name', 'vendor', 'notes'], orderBy: "COALESCE(x.renewal_date, '9999')",
    listExtra: (row) => ({ cancelBy: row.renewal_date && row.notice_period_days != null ? new Date(Date.parse(row.renewal_date.slice(0, 10)) - row.notice_period_days * 86400000).toISOString().slice(0, 10) : null }),
  });

  // ---------- Budgets & Rechnungen (nur mit Modulrecht „budgets“) ----------
  crud(r, {
    type: 'invoice', table: 'invoices', path: 'invoices', label: 'Rechnung', module: 'budgets', titleCol: 'supplier',
    fields: [
      { col: 'invoice_number', type: 'str', max: 80 }, { col: 'supplier', type: 'str', required: true, label: 'Lieferant' }, { col: 'invoice_date', type: 'date' }, { col: 'due_date', type: 'date' },
      { col: 'net_amount', type: 'num' }, { col: 'tax_amount', type: 'num' }, { col: 'gross_amount', type: 'num' }, { col: 'currency', type: 'str', max: 3, default: 'EUR' },
      { col: 'brand_id', type: 'fk' }, { col: 'campaign_id', type: 'fk' }, { col: 'event_id', type: 'fk' }, { col: 'cost_center', type: 'str', max: 60 },
      { col: 'category', type: 'enum', values: opt('invoice_category'), default: 'other' }, { col: 'owner_id', type: 'fk' },
      { col: 'approval_status', type: 'enum', values: ['open', 'approved', 'rejected'], default: 'open' }, { col: 'payment_status', type: 'enum', values: ['unpaid', 'paid', 'partial'], default: 'unpaid' },
      { col: 'kind', type: 'enum', values: ['planned', 'committed', 'actual'], default: 'actual' }, { col: 'notes', type: 'text', max: 5000 },
    ],
    searchCols: ['supplier', 'invoice_number', 'notes', 'cost_center'], orderBy: "COALESCE(x.invoice_date, x.created_at) DESC",
    filters: { category: 'category', campaign: 'campaign_id', event: 'event_id', kind: 'kind', payment: 'payment_status' },
  });
  r.get('/api/budget-summary', (ctx) => {
    const user = requireUser(ctx);
    if (!hasModule(user, 'budgets')) return { forbidden: true };
    const groupBy = v.oneOf(ctx.query.by || 'brand', ['brand', 'month', 'quarter', 'year', 'campaign', 'category'], 'Gruppierung');
    const expr = {
      brand: "COALESCE((SELECT name FROM brands WHERE id = i.brand_id), 'Ohne Marke')",
      month: "COALESCE(substr(i.invoice_date,1,7), 'ohne Datum')",
      quarter: "COALESCE(substr(i.invoice_date,1,4) || '-Q' || ((CAST(substr(i.invoice_date,6,2) AS INTEGER)+2)/3), 'ohne Datum')",
      year: "COALESCE(substr(i.invoice_date,1,4), 'ohne Datum')",
      campaign: "COALESCE((SELECT name FROM campaigns WHERE id = i.campaign_id), 'Ohne Kampagne')",
      category: "COALESCE((SELECT label FROM options WHERE kind='invoice_category' AND key = i.category), i.category)",
    }[groupBy];
    return all(`SELECT ${expr} AS label, SUM(CASE WHEN kind='planned' THEN gross_amount ELSE 0 END) AS planned,
                       SUM(CASE WHEN kind='committed' THEN gross_amount ELSE 0 END) AS committed, SUM(CASE WHEN kind='actual' THEN gross_amount ELSE 0 END) AS actual
                FROM invoices i WHERE i.deleted_at IS NULL GROUP BY label ORDER BY label`);
  });

  // ---------- Wissensdatenbank ----------
  crud(r, {
    type: 'article', table: 'articles', path: 'articles', label: 'Wissensartikel',
    fields: [{ col: 'title', type: 'str', required: true, label: 'Titel' }, { col: 'category', type: 'enum', values: opt('article_category'), default: 'guide' }, { col: 'brand_id', type: 'fk' }, { col: 'body', type: 'html' }],
    searchCols: ['title', 'body'], orderBy: 'x.updated_at DESC', filters: { category: 'category' },
  });
}
