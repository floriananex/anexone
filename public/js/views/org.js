// Kampagnen, Freigabecenter, Events & Reisen, Kontakte, Tools, Budgets, Wissensdatenbank.
import { api } from '../api.js';
import { optLabel } from '../i18n.js';
import {
  html, raw, $$, icon, store, toast, toastError, formModal, confirmDialog, brandById, userById, opt, optsOf, selectOptions, brandOptions, emptyState, todayStr, fmtDate, fmtDateTime, dateOnly,
  avatar, statusPill, brandBadges, testBadge, money, relTime, daysFromToday, modal,
} from '../ui.js';
import { recordPage, openRecord, loadLookups, formFields, collect } from './records.js';
import { attachmentsSection, bindAttachments, commentsSection, bindComments, activitySection, requestApproval, multiPicker, brandMulti, userMulti } from './common.js';
import { taskPage, quickAddTask, openTask } from './tasks.js';
import { CONTENT_CFG, approvalPill } from './content.js';
import { navigate } from '../app.js';

// ---------- Kampagnen ----------
const CAMPAIGN_STATUS = [['planned', 'Geplant'], ['active', 'Aktiv'], ['paused', 'Pausiert'], ['completed', 'Abgeschlossen']];
const CAMPAIGN_FIELDS = [
  { key: 'name', label: 'Name', required: true, full: true }, { key: 'status', label: 'Status', type: 'select', options: CAMPAIGN_STATUS },
  { key: 'ownerId', label: 'Verantwortlich', type: 'user' }, { key: 'startDate', label: 'Start', type: 'date' }, { key: 'endDate', label: 'Ende', type: 'date' },
  { key: 'budgetPlanned', label: 'Geplantes Budget (EUR)', type: 'number' }, { key: 'goal', label: 'Kampagnenziel', type: 'textarea', rows: 2 },
  { key: 'audience', label: 'Zielgruppe', type: 'textarea', rows: 2 }, { key: 'description', label: 'Beschreibung / Briefing', type: 'textarea', rows: 4 },
  { key: 'kpis', label: 'KPIs', type: 'textarea', rows: 2 }, { key: 'results', label: 'Ergebnisse / Abschlussreport', type: 'textarea', rows: 4 },
];
const CAMPAIGN_TEMPLATES = {
  '': { label: 'Leer', milestones: [] },
  social: { label: 'Social-Media-Kampagne', milestones: ['Briefing abgestimmt', 'Kreativkonzept final', 'Content produziert', 'Freigaben erteilt', 'Kampagnenstart', 'Abschlussreport'] },
  event: { label: 'Event-/Messekampagne', milestones: ['Kommunikationsplan', 'Teaser-Content', 'Vor-Ort-Content', 'Recap-Reel', 'Auswertung'] },
};

export async function campaigns(host, params, query, extra = {}) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  let list = await api.get('/api/campaigns', { brand: extra.brand });
  let status = '';
  const draw = () => {
    const rows = list.filter((c) => !status || c.status === status);
    el.innerHTML = String(html`${extra.embedded ? '' : html`<div class="page-head"><div><h1>Kampagnen</h1><p>Alle Kampagnen mit Aufgaben, Content, Assets, Budget und Ergebnissen an einem Ort.</p></div><div><button class="btn primary" data-new>${icon('plus', 'sm')} Kampagne</button></div></div>`}
      <div class="toolbar"><div class="btn-group">${[['', 'Alle'], ...CAMPAIGN_STATUS].map(([k, l]) => html`<button class="${status === k ? 'active' : ''}" data-s="${k}">${l}</button>`)}</div><span class="grow"></span>${extra.embedded ? html`<button class="btn primary sm" data-new>${icon('plus', 'sm')} Kampagne</button>` : ''}</div>
      ${rows.length ? html`<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${rows.map((c) => { const pct = c.taskTotal ? Math.round((c.taskDone / c.taskTotal) * 100) : 0; return html`
        <a class="card pad" href="/campaigns/${c.id}" style="display:block"><div class="row" style="justify-content:space-between"><span class="badge">${(CAMPAIGN_STATUS.find(([k]) => k === c.status) || [, c.status])[1]}</span>${testBadge(c.isTest)}</div>
        <h3 style="margin:10px 0 4px;font-size:15px">${c.name}</h3><div class="small muted">${c.startDate ? `${fmtDate(c.startDate)} – ${fmtDate(c.endDate)}` : 'Zeitraum offen'}</div>
        <div class="row wrap" style="margin:10px 0">${brandBadges(c.brandIds)}</div>
        <div class="row small"><span class="grow muted">${c.taskDone}/${c.taskTotal} Aufgaben erledigt</span>${avatar(c.ownerId, 'sm')}</div><div class="progress" style="margin-top:6px"><i style="width:${pct}%"></i></div></a>`; })}</div>` : emptyState('Noch keine Kampagnen.', 'flag')}`);
  };
  el.addEventListener('click', (e) => {
    const s = e.target.closest('[data-s]'); if (s) { status = s.dataset.s; draw(); }
    if (e.target.closest('[data-new]')) newCampaign(extra.brand);
  });
  draw();
}

function newCampaign(brandId) {
  formModal({
    title: 'Neue Kampagne', wide: true, submitLabel: 'Kampagne anlegen',
    fields: html`<label class="field full"><span>Vorlage</span><select class="input" name="template">${Object.entries(CAMPAIGN_TEMPLATES).map(([k, v]) => html`<option value="${k}">${v.label}</option>`)}</select></label>
      ${formFields(CAMPAIGN_FIELDS.slice(0, 7), { status: 'planned', ownerId: store.me.id })}
      <div class="field full"><span class="small" style="font-weight:600;color:var(--text-2)">Marken</span><div class="row wrap" style="margin-top:6px">${store.brands.map((b) => html`<label class="chip"><input type="checkbox" name="brandIds" data-multi value="${b.id}" ${b.id === brandId ? raw('checked') : ''}><i class="brand-dot" style="background:${b.color}"></i>${b.name}</label>`)}</div></div>`,
    onSubmit: async (d) => {
      const c = await api.post('/api/campaigns', { name: d.name, status: d.status, ownerId: d.ownerId || null, startDate: d.startDate || null, endDate: d.endDate || null, budgetPlanned: d.budgetPlanned, goal: d.goal, brandIds: d.brandIds });
      for (const m of CAMPAIGN_TEMPLATES[d.template]?.milestones || []) await api.post(`/api/campaigns/${c.id}/milestones`, { title: m });
      store._campaigns = null;
      navigate(`/campaigns/${c.id}`);
    },
  });
}

export async function campaign(host, [id]) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  let c; let tab = 'overview';
  const load = async () => { c = await api.get(`/api/campaigns/${id}`); draw(); };
  const canWrite = store.me.role !== 'guest';
  function draw() {
    const pct = c.taskTotal ? Math.round((c.taskDone / c.taskTotal) * 100) : 0;
    el.innerHTML = String(html`<div class="page-head"><div><a class="small muted" href="/campaigns">${icon('chevronLeft', 'sm')} Kampagnen</a><h1 style="margin-top:4px">${c.name} ${testBadge(c.isTest)}</h1>
      <p>${c.startDate ? `${fmtDate(c.startDate)} – ${fmtDate(c.endDate)}` : 'Zeitraum offen'} · ${(CAMPAIGN_STATUS.find(([k]) => k === c.status) || [, c.status])[1]} · ${brandBadges(c.brandIds)}</p></div>
      <div class="row">${canWrite ? html`<button class="btn" data-brands>${icon('layers', 'sm')} Marken</button><button class="btn" data-approve>${icon('shield', 'sm')} Freigabe</button><button class="btn" data-archive>${icon('archive', 'sm')} ${c.archivedAt ? 'Reaktivieren' : 'Archivieren'}</button>` : ''}</div></div>
      <div class="grid cols-4" style="margin-bottom:16px">
        <div class="stat"><span class="l">Fortschritt</span><span class="v">${pct} %</span><div class="progress"><i style="width:${pct}%"></i></div></div>
        <div class="stat"><span class="l">Aufgaben</span><span class="v">${c.taskDone}/${c.taskTotal}</span></div>
        <div class="stat"><span class="l">Content-Einträge</span><span class="v">${c.content.length}</span></div>
        <div class="stat"><span class="l">Budget geplant</span><span class="v">${money(c.budgetPlanned)}</span></div></div>
      <div class="tabs">${[['overview', 'Übersicht & Briefing'], ['tasks', 'Aufgaben'], ['timeline', 'Timeline & Meilensteine'], ['content', 'Content'], ['assets', 'Assets & Dateien'], ['budget', 'Budget & Rechnungen'], ['report', 'KPIs & Abschlussreport']]
        .map(([k, l]) => html`<button class="${tab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`)}</div>
      <div data-tab-body></div>`);
    const body = el.querySelector('[data-tab-body]');
    if (tab === 'overview' || tab === 'report') {
      const fields = tab === 'overview' ? CAMPAIGN_FIELDS.filter((f) => !['kpis', 'results'].includes(f.key)) : CAMPAIGN_FIELDS.filter((f) => ['kpis', 'results'].includes(f.key));
      body.innerHTML = String(html`<div class="grid cols-2"><form class="card pad form-grid" id="cf">${formFields(fields, c)}${canWrite ? html`<div class="full row" style="justify-content:flex-end"><button class="btn primary">Speichern</button></div>` : ''}</form>
        <div class="card pad"><div data-cw>${commentsSection(c.comments, { canWrite })}</div>${activitySection(c.activity)}</div></div>`);
      body.querySelector('#cf').addEventListener('submit', async (e) => { e.preventDefault(); try { await api.patch(`/api/campaigns/${id}`, collect(e.target, fields)); toast('Gespeichert.'); load(); } catch (er) { toastError(er); } });
      bindComments(body.querySelector('[data-cw]'), 'campaign', id, { onChange: load });
    } else if (tab === 'tasks') {
      taskPage(body, 'campaign-' + id, {}, { campaign: id, embedded: true, title: 'Aufgaben' });
    } else if (tab === 'timeline') {
      const s = dateOnly(c.startDate) || todayStr(); const e2 = dateOnly(c.endDate) || s;
      const span = Math.max(1, (Date.parse(e2) - Date.parse(s)) / 86400000);
      const pos = (d) => Math.max(0, Math.min(100, ((Date.parse(dateOnly(d)) - Date.parse(s)) / 86400000 / span) * 100));
      const items = [...c.milestones.map((m) => ({ kind: 'm', ...m, date: m.due_date })), ...c.tasks.filter((t) => t.internalDeadline).map((t) => ({ kind: 't', id: t.id, title: `${t.ref} ${t.title}`, date: t.internalDeadline, start: t.productionStart })), ...c.content.map((x) => ({ kind: 'c', id: x.id, title: x.title, date: x.publish_date }))].filter((x) => x.date).sort((a, b) => a.date.localeCompare(b.date));
      body.innerHTML = String(html`<div class="card pad"><div class="row" style="justify-content:space-between"><h3>Meilensteine</h3>${canWrite ? html`<button class="btn sm" data-ms-add>${icon('plus', 'sm')} Meilenstein</button>` : ''}</div>
        ${c.milestones.map((m) => html`<div class="check-item ${m.done ? 'done' : ''}"><input type="checkbox" data-ms="${m.id}" ${m.done ? raw('checked') : ''}><span class="grow">${m.title}</span><span class="small faint">${fmtDate(m.due_date)}</span><button class="btn ghost sm" data-ms-del="${m.id}">${icon('x', 'sm')}</button></div>`)}</div>
        <div class="timeline" style="margin-top:16px">${items.length ? items.map((x) => html`<div class="tl-row" ${x.kind === 't' ? raw(`data-task="${x.id}"`) : ''}><div class="tl-label">${icon({ m: 'flag', t: 'checkSquare', c: 'calendar' }[x.kind], 'sm')} ${x.title}</div><div class="tl-track"><span class="tl-today" style="left:${pos(todayStr())}%"></span>
          <span class="tl-bar" style="left:${x.start ? pos(x.start) : pos(x.date)}%;width:${x.start ? Math.max(1, pos(x.date) - pos(x.start)) : 1}%;background:${x.kind === 'm' ? 'var(--red)' : x.kind === 'c' ? '#8E4EC6' : 'var(--navy)'}" title="${fmtDate(x.date)}"></span></div></div>`) : emptyState('Noch keine terminierten Elemente.', 'timeline')}</div>`);
      body.querySelector('[data-ms-add]')?.addEventListener('click', () => formModal({ title: 'Meilenstein', fields: html`<label class="field full"><span>Titel</span><input class="input" name="title" required></label><label class="field"><span>Fällig</span><input class="input" type="date" name="dueDate"></label>`, onSubmit: async (d) => { await api.post(`/api/campaigns/${id}/milestones`, d); load(); } }));
      body.addEventListener('change', async (e) => { const m = e.target.closest('[data-ms]'); if (m) { await api.patch(`/api/milestones/${m.dataset.ms}`, { done: m.checked }); load(); } });
      body.addEventListener('click', async (e) => { const d = e.target.closest('[data-ms-del]'); if (d) { await api.patch(`/api/milestones/${d.dataset.msDel}`, { delete: true }); load(); } const t = e.target.closest('[data-task]'); if (t) openTask(t.dataset.task, { onChange: load }); });
    } else if (tab === 'content') {
      body.innerHTML = String(html`<div class="row" style="justify-content:flex-end;margin-bottom:10px">${canWrite ? html`<button class="btn primary sm" data-new-content>${icon('plus', 'sm')} Content-Eintrag</button>` : ''}</div>
        ${c.content.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Titel</th><th>Marke</th><th>Plattform</th><th>Format</th><th>Datum</th><th>Freigabe</th></tr></thead><tbody>${c.content.map((x) => html`<tr data-content="${x.id}"><td>${x.title}</td><td>${brandBadges([x.brand_id])}</td><td>${optLabel(opt('platform', x.platform))}</td><td>${optLabel(opt('format', x.format))}</td><td>${fmtDate(x.publish_date)}</td><td>${approvalPill(x.approval_status)}</td></tr>`)}</tbody></table></div>` : emptyState('Noch kein Content geplant.', 'calendar')}`);
      body.addEventListener('click', (e) => { const r = e.target.closest('[data-content]'); if (r) openRecord(CONTENT_CFG, r.dataset.content, load); if (e.target.closest('[data-new-content]')) openRecord({ ...CONTENT_CFG, defaults: { campaignId: id, brandId: c.brandIds[0], ownerId: store.me.id, approvalStatus: 'draft', publishStatus: 'planned' } }, null, load); });
    } else if (tab === 'assets') {
      body.innerHTML = String(html`<div class="card pad" data-attach>${attachmentsSection('campaign', id, c.media, { canWrite, brandId: c.brandIds[0] })}</div>`);
      bindAttachments(body.querySelector('[data-attach]'), 'campaign', id, { brandId: c.brandIds[0], onChange: load });
    } else if (tab === 'budget') {
      const sum = (c.invoices || []).reduce((s, i) => s + (i.gross_amount || 0), 0);
      body.innerHTML = String(c.invoices === null ? html`<div class="alert info">Für Budgets & Rechnungen benötigst du eine gesonderte Berechtigung (Administrator).</div>` : html`<div class="grid cols-3" style="margin-bottom:14px"><div class="stat"><span class="l">Geplant</span><span class="v">${money(c.budgetPlanned)}</span></div><div class="stat"><span class="l">Dokumentiert</span><span class="v">${money(sum)}</span></div><div class="stat"><span class="l">Verbleibend</span><span class="v">${money((c.budgetPlanned || 0) - sum)}</span></div></div>
        ${(c.invoices || []).length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Lieferant</th><th>Nr.</th><th>Betrag</th><th>Zahlung</th></tr></thead><tbody>${c.invoices.map((i) => html`<tr data-inv="${i.id}"><td>${i.supplier}</td><td>${i.invoice_number}</td><td>${money(i.gross_amount, i.currency)}</td><td>${i.payment_status}</td></tr>`)}</tbody></table></div>` : emptyState('Keine Rechnungen verknüpft.', 'wallet')}
        <div style="margin-top:10px"><a class="btn sm" href="/budgets">${icon('wallet', 'sm')} Zu Budgets & Rechnungen</a></div>`);
      body.addEventListener('click', (e) => { const r = e.target.closest('[data-inv]'); if (r) navigate(`/budgets?open=${r.dataset.inv}`); });
    }
  }
  el.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; draw(); }
    if (e.target.closest('[data-approve]')) requestApproval('campaign', id, load);
    if (e.target.closest('[data-archive]')) { await api.post(`/api/campaigns/${id}/${c.archivedAt ? 'unarchive' : 'archive'}`); toast('Gespeichert.'); load(); }
    const b = e.target.closest('[data-brands]'); if (b) multiPicker(b, brandMulti(), c.brandIds, async (ids) => { await api.patch(`/api/campaigns/${id}`, { brandIds: ids }); c.brandIds = ids; }, { title: 'Marken der Kampagne' });
  });
  await load();
}

// ---------- Freigabecenter ----------
const AP_LABEL = { submitted: 'Zur Freigabe eingereicht', in_review: 'In Prüfung', changes_requested: 'Änderungen erforderlich', approved: 'Freigegeben', ready: 'Zur Veröffentlichung bereit', published: 'Veröffentlicht' };
export async function approvals(host, params, query, extra = {}) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  let tab = 'mine'; let first = true;
  async function draw() {
    let list = await api.get('/api/approvals', tab === 'mine' ? { mine: '1' } : tab === 'all' ? {} : { status: tab });
    if (first && tab === 'mine' && !list.length) { tab = 'all'; list = await api.get('/api/approvals'); }
    first = false;
    const filtered = extra.brand ? list.filter(() => true) : list;
    el.innerHTML = String(html`${extra.embedded ? '' : html`<div class="page-head"><div><h1>Freigabecenter</h1><p>Entwurf → In Bearbeitung → Eingereicht → In Prüfung → Änderungen / Freigegeben → Bereit → Veröffentlicht. Jede Entscheidung wird mit Person, Version und Zeitpunkt dokumentiert.</p></div></div>`}
      <div class="tabs">${[['mine', 'Wartet auf mich'], ['all', 'Alle'], ['submitted', 'Eingereicht'], ['changes_requested', 'Änderungen erforderlich'], ['approved', 'Freigegeben'], ['ready', 'Bereit'], ['published', 'Veröffentlicht']].map(([k, l]) => html`<button class="${tab === k ? 'active' : ''}" data-t="${k}">${l}</button>`)}</div>
      ${filtered.length ? filtered.map((a) => html`<div class="card pad" style="margin-bottom:12px"><strong style="font-size:15px;display:block;margin-bottom:6px">${a.title}</strong><div class="row wrap"><span class="badge outline">${{ content: 'Content', media: 'Medium', campaign: 'Kampagne', task: 'Aufgabe' }[a.entity_type]}</span>${approvalPill(a.status)}<span class="badge">${a.version_label}</span>${testBadge(a.is_test)}</div>
        <div class="small muted" style="margin:6px 0">Eingereicht von ${a.requested_by_name || '–'} · ${fmtDateTime(a.created_at)}${a.due_date ? ` · gewünscht bis ${fmtDate(a.due_date)}` : ''}</div>${a.note ? html`<p style="margin:6px 0">${a.note}</p>` : ''}
        <div class="row wrap" style="gap:14px;margin:8px 0">${a.reviewers.map((r) => html`<span class="row small">${avatar(r.user_id, 'sm')} ${r.name}: <strong style="color:${r.decision === 'approved' ? 'var(--ok)' : r.decision ? 'var(--warn)' : 'var(--text-3)'}">${r.decision === 'approved' ? 'freigegeben' : r.decision === 'changes_requested' ? 'Änderungen' : 'offen'}</strong>${r.decided_at ? html`<span class="faint">${fmtDateTime(r.decided_at)}</span>` : ''}</span>`)}</div>
        ${a.reviewers.filter((r) => r.comment).map((r) => html`<div class="alert warn small" style="margin:4px 0">${r.name}: ${r.comment}</div>`)}
        <details><summary class="small muted" style="cursor:pointer">Verlauf (${a.history.length})</summary>${a.history.map((h) => html`<div class="activity-item">${icon('activity', 'sm')}<span class="grow">${h.actor || 'System'} · ${h.summary}</span><span class="faint">${fmtDateTime(h.created_at)}</span></div>`)}</details>
        <div class="row wrap" style="margin-top:10px"><button class="btn sm" data-open="${a.entity_type}:${a.entity_id}">${icon('eye', 'sm')} Ansehen</button>
          ${['submitted', 'in_review'].includes(a.status) && (a.reviewers.some((r) => r.user_id === store.me.id && !r.decision) || store.me.role === 'admin') && ['admin', 'approver'].includes(store.me.role) ? html`<button class="btn primary sm" data-decide="${a.id}" data-d="approved">${icon('check', 'sm')} Freigeben</button><button class="btn sm" data-decide="${a.id}" data-d="changes_requested">Änderungen anfordern</button>` : ''}
          ${a.status === 'approved' ? html`<button class="btn sm" data-st="${a.id}" data-v="ready">Zur Veröffentlichung bereit</button>` : ''}${a.status === 'ready' ? html`<button class="btn sm" data-st="${a.id}" data-v="published">Als veröffentlicht markieren</button>` : ''}
          ${a.status === 'changes_requested' || a.status === 'approved' ? html`<button class="btn ghost sm" data-resubmit="${a.entity_type}:${a.entity_id}">${icon('refresh', 'sm')} Erneut einreichen</button>` : ''}</div></div>`) : emptyState(tab === 'mine' ? 'Keine offenen Freigaben für dich.' : 'Keine Freigaben in dieser Ansicht.', 'shield')}`);
  }
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-t]'); if (t) { tab = t.dataset.t; return draw(); }
    const o = e.target.closest('[data-open]');
    if (o) { const [type, id] = o.dataset.open.split(':'); if (type === 'task') return openTask(id, { onChange: draw }); if (type === 'content') return openRecord(CONTENT_CFG, id, draw); return navigate(type === 'media' ? `/media/${id}` : `/campaigns/${id}`); }
    const d = e.target.closest('[data-decide]');
    if (d) {
      const decision = d.dataset.d;
      return formModal({
        title: decision === 'approved' ? 'Freigeben' : 'Änderungen anfordern', submitLabel: decision === 'approved' ? 'Freigeben' : 'Änderungen anfordern',
        fields: html`<label class="field full"><span>${decision === 'approved' ? 'Kommentar (optional)' : 'Welche Änderungen sind nötig? *'}</span><textarea class="input" name="comment" rows="4" ${decision === 'approved' ? '' : raw('required')}></textarea></label>`,
        onSubmit: async (f) => { await api.post(`/api/approvals/${d.dataset.decide}/decide`, { decision, comment: f.comment }); toast('Entscheidung gespeichert.'); draw(); },
      });
    }
    const st = e.target.closest('[data-st]'); if (st) { try { await api.post(`/api/approvals/${st.dataset.st}/status`, { status: st.dataset.v }); draw(); } catch (er) { toastError(er); } }
    const rs = e.target.closest('[data-resubmit]'); if (rs) { const [type, id] = rs.dataset.resubmit.split(':'); requestApproval(type, id, draw); }
  });
  await draw();
}

// ---------- Events & Reisen ----------
const EVENT_FIELDS = [
  { key: 'title', label: 'Titel', required: true, full: true }, { key: 'category', label: 'Kategorie', type: 'select', kind: 'event_category' }, { key: 'brandId', label: 'Marke', type: 'brand' },
  { key: 'location', label: 'Veranstaltungsort' }, { key: 'ownerId', label: 'Verantwortlich', type: 'user' }, { key: 'startDate', label: 'Beginn', type: 'date' }, { key: 'endDate', label: 'Ende', type: 'date' },
  { key: 'campaignId', label: 'Kampagne', type: 'campaign' }, { key: 'budgetPlanned', label: 'Budget geplant (EUR)', type: 'number' },
  { key: 'description', label: 'Beschreibung / Ansprechpartner', type: 'textarea', rows: 3 }, { key: 'travelInfo', label: 'Reiseinformationen (Anreise, Hotel …)', type: 'textarea', rows: 3 },
  { key: 'program', label: 'Programm', type: 'textarea', rows: 4 }, { key: 'notes', label: 'Notizen / Abschlussreport', type: 'textarea', rows: 4 },
];
export async function events(host, params, query, extra = {}) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  let view = 'list'; let cat = ''; let upcoming = true;
  async function draw() {
    const list = await api.get('/api/events', { brand: extra.brand, category: cat, upcoming: upcoming ? '1' : undefined });
    const body = view === 'timeline' ? timeline(list) : view === 'calendar' ? monthList(list) : list.length ? html`<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${list.map((e) => { const d = daysFromToday(e.startDate);
      return html`<a class="card pad" href="/events/${e.id}" style="display:block"><div class="row"><span class="badge">${optLabel(opt('event_category', e.category))}</span>${testBadge(e.isTest)}<span class="grow"></span>${d != null && d >= 0 ? html`<span class="small" style="font-weight:600;color:${d <= 7 ? 'var(--red)' : 'var(--text-2)'}">in ${d} Tagen</span>` : ''}</div>
      <h3 style="margin:10px 0 4px;font-size:15px">${e.title}</h3><div class="small muted">${icon('calendar', 'sm')} ${fmtDate(e.startDate)}${e.endDate && e.endDate !== e.startDate ? ` – ${fmtDate(e.endDate)}` : ''}</div>
      <div class="small muted">${e.location ? html`${icon('globe', 'sm')} ${e.location}` : ''}</div><div class="row" style="margin-top:10px">${brandBadges(e.brandId ? [e.brandId] : [])}<span class="grow"></span><span class="avatars">${e.participantIds.map((u) => avatar(u, 'sm'))}</span></div></a>`; })}</div>` : emptyState('Keine Events in dieser Ansicht.', 'plane');
    el.innerHTML = String(html`${extra.embedded ? '' : html`<div class="page-head"><div><h1>Events & Reisen</h1><p>Messen, Inforeisen, Roadshows, Pressereisen, Hotelbesichtigungen und interne Veranstaltungen.</p></div><button class="btn primary" data-new>${icon('plus', 'sm')} Event / Reise</button></div>`}
      <div class="toolbar"><div class="btn-group">${[['list', 'Liste'], ['calendar', 'Kalender'], ['timeline', 'Timeline']].map(([k, l]) => html`<button class="${view === k ? 'active' : ''}" data-v="${k}">${l}</button>`)}</div>
        <select class="input sm" data-cat><option value="">Alle Kategorien</option>${selectOptions(optsOf('event_category'), cat)}</select><label class="check small"><input type="checkbox" data-up ${upcoming ? raw('checked') : ''}> nur kommende</label><span class="grow"></span>${extra.embedded ? html`<button class="btn primary sm" data-new>${icon('plus', 'sm')} Event</button>` : ''}</div>${body}`);
  }
  const timeline = (list) => {
    const dated = list.filter((e) => e.startDate); if (!dated.length) return emptyState('Keine terminierten Events.', 'timeline');
    const s = Date.parse(dated[0].startDate); const e2 = Math.max(...dated.map((x) => Date.parse(x.endDate || x.startDate))) + 86400000; const span = e2 - s;
    const pos = (d) => ((Date.parse(d) - s) / span) * 100;
    return html`<div class="timeline">${dated.map((e) => html`<div class="tl-row"><a class="tl-label" href="/events/${e.id}">${e.title}</a><div class="tl-track"><span class="tl-bar" style="left:${pos(e.startDate)}%;width:${Math.max(1, pos(e.endDate || e.startDate) - pos(e.startDate) + 100 * 86400000 / span)}%;background:${brandById(e.brandId)?.color || 'var(--navy)'}" title="${fmtDate(e.startDate)}"></span></div></div>`)}</div>`;
  };
  const monthList = (list) => { const g = {}; list.forEach((e) => { const k = (e.startDate || 'ohne Datum').slice(0, 7); (g[k] ||= []).push(e); });
    return html`${Object.entries(g).map(([m, l]) => html`<div class="card" style="margin-bottom:12px"><div class="card-head"><h3>${m.length === 7 ? new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-15T12:00:00Z')) : m}</h3></div><div class="card-body">${l.map((e) => html`<a class="list-item" href="/events/${e.id}"><strong style="width:70px">${fmtDate(e.startDate, { short: true })}</strong><i class="brand-dot" style="background:${brandById(e.brandId)?.color || 'var(--navy)'}"></i><span class="grow">${e.title}</span><span class="small faint">${e.location}</span></a>`)}</div></div>`)}`; };
  el.addEventListener('click', (e) => {
    const v = e.target.closest('[data-v]'); if (v) { view = v.dataset.v; draw(); }
    if (e.target.closest('[data-new]')) formModal({ title: 'Neues Event / neue Reise', wide: true, submitLabel: 'Anlegen', fields: formFields(EVENT_FIELDS.slice(0, 7), { brandId: extra.brand, ownerId: store.me.id, category: 'event' }),
      onSubmit: async (d) => { const r = await api.post('/api/events', { ...collect($form(), EVENT_FIELDS.slice(0, 7)), participantIds: [store.me.id] }); store._events = null; navigate(`/events/${r.id}`); } });
  });
  el.addEventListener('change', (e) => { if (e.target.matches('[data-cat]')) { cat = e.target.value; draw(); } if (e.target.matches('[data-up]')) { upcoming = e.target.checked; draw(); } });
  await loadLookups();
  await draw();
}
const $form = () => document.querySelector('#modal-form');

export async function event(host, [id]) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  await loadLookups();
  let ev; let tab = 'details';
  const canWrite = store.me.role !== 'guest';
  const load = async () => { ev = await api.get(`/api/events/${id}`); draw(); };
  function draw() {
    el.innerHTML = String(html`<div class="page-head"><div><a class="small muted" href="/events">${icon('chevronLeft', 'sm')} Events & Reisen</a><h1 style="margin-top:4px">${ev.title} ${testBadge(ev.isTest)}</h1>
      <p>${optLabel(opt('event_category', ev.category))} · ${fmtDate(ev.startDate)}${ev.endDate && ev.endDate !== ev.startDate ? ` – ${fmtDate(ev.endDate)}` : ''} · ${ev.location || 'Ort offen'}</p></div>
      <div class="row">${canWrite ? html`<button class="btn" data-participants>${icon('users', 'sm')} Teilnehmende (${ev.participantIds.length})</button><button class="btn primary" data-task>${icon('plus', 'sm')} Aufgabe</button>` : ''}</div></div>
      <div class="tabs">${[['details', 'Details & Programm'], ['tasks', `Aufgaben & Checklisten (${ev.tasks.length})`], ['media', `Fotos, Videos & Dokumente (${ev.media.length})`], ['budget', 'Budget & Rechnungen'], ['comments', 'Notizen & Kommentare']].map(([k, l]) => html`<button class="${tab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`)}</div><div data-b></div>`);
    const b = el.querySelector('[data-b]');
    if (tab === 'details') {
      b.innerHTML = String(html`<div class="grid cols-2"><form class="card pad form-grid" id="ef">${formFields(EVENT_FIELDS, ev)}${canWrite ? html`<div class="full row" style="justify-content:flex-end"><button class="btn primary">Speichern</button></div>` : ''}</form>
        <div class="card pad"><h3>Teilnehmende</h3>${ev.participantIds.map((u) => html`<div class="list-item">${avatar(u, 'sm')} ${userById(u)?.name}</div>`)}${activitySection(ev.activity)}</div></div>`);
      b.querySelector('#ef').addEventListener('submit', async (e) => { e.preventDefault(); try { await api.patch(`/api/events/${id}`, collect(e.target, EVENT_FIELDS)); toast('Gespeichert.'); store._events = null; load(); } catch (er) { toastError(er); } });
    } else if (tab === 'tasks') {
      b.innerHTML = String(html`${ev.tasks.length ? html`<div class="card">${ev.tasks.map((t) => html`<div class="task-row" data-t="${t.id}"><span></span><div><span class="ref">${t.ref}</span> <strong>${t.title}</strong>${t.checklist ? html` <span class="small faint">${icon('checkSquare', 'sm')} ${t.checklist.done}/${t.checklist.total}</span>` : ''}</div><div class="row">${statusPill(t.status)}${avatar(t.ownerId, 'sm')}</div></div>`)}</div>` : emptyState('Noch keine Aufgaben – z. B. Packliste, Shootingplan, Teilnehmerliste.', 'checkSquare')}`);
      b.addEventListener('click', (e) => { const r = e.target.closest('[data-t]'); if (r) openTask(r.dataset.t, { onChange: load }); });
    } else if (tab === 'media') {
      b.innerHTML = String(html`<div class="card pad" data-attach>${attachmentsSection('event', id, ev.media, { canWrite, brandId: ev.brandId })}</div>`);
      bindAttachments(b.querySelector('[data-attach]'), 'event', id, { brandId: ev.brandId, onChange: load });
    } else if (tab === 'budget') {
      b.innerHTML = String(ev.invoices === null ? html`<div class="alert info">Keine Berechtigung für Budgets & Rechnungen.</div>` : html`<div class="grid cols-2" style="margin-bottom:12px"><div class="stat"><span class="l">Budget geplant</span><span class="v">${money(ev.budgetPlanned)}</span></div><div class="stat"><span class="l">Dokumentiert</span><span class="v">${money(ev.invoices.reduce((s, i) => s + (i.gross_amount || 0), 0))}</span></div></div>
        ${ev.invoices.map((i) => html`<a class="list-item" href="/budgets?open=${i.id}">${icon('wallet', 'sm')}<span class="grow">${i.supplier} ${i.invoice_number}</span>${money(i.gross_amount, i.currency)}</a>`)}`);
    } else {
      b.innerHTML = String(html`<div class="card pad" data-cw>${commentsSection(ev.comments, { canWrite })}</div>`);
      bindComments(b.querySelector('[data-cw]'), 'event', id, { onChange: load });
    }
  }
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; draw(); }
    if (e.target.closest('[data-task]')) quickAddTask({ eventId: id, brandId: ev.brandId, campaignId: ev.campaignId, onCreated: load });
    const p = e.target.closest('[data-participants]'); if (p) multiPicker(p, userMulti(), ev.participantIds, async (ids) => { await api.patch(`/api/events/${id}`, { participantIds: ids }); ev.participantIds = ids; }, { title: 'Teilnehmende' });
  });
  await load();
}

// ---------- Kontakte ----------
export const CONTACT_CFG = {
  title: 'Kontakte & Partner', singular: 'Kontakt', endpoint: 'contacts', type: 'contact', newLabel: 'Kontakt', icon: 'users',
  sub: 'Agenturen, Influencer, Creator, Fotografen, Hotels, Reisebüros und weitere Partner.',
  fields: [{ key: 'name', label: 'Name', required: true }, { key: 'company', label: 'Unternehmen' }, { key: 'category', label: 'Kategorie', type: 'select', kind: 'contact_category' }, { key: 'brandId', label: 'Marke', type: 'brand' },
    { key: 'email', label: 'E-Mail', type: 'email' }, { key: 'phone', label: 'Telefon', type: 'tel' }, { key: 'website', label: 'Website / Profil', type: 'url', full: true }, { key: 'notes', label: 'Notizen & bisherige Kooperationen', type: 'textarea', rows: 5 }],
  filters: [{ key: 'category', label: 'Alle Kategorien', kind: 'contact_category' }],
  columns: [['name', 'Name'], ['company', 'Unternehmen'], ['category', 'Kategorie'], ['brandId', 'Marke'], ['email', 'E-Mail'], ['phone', 'Telefon']],
};
export const contacts = (host, p, q) => recordPage(host, CONTACT_CFG, q);

// ---------- Tools & Abonnements ----------
export const TOOL_CFG = {
  title: 'Tools & Abonnements', singular: 'Tool', endpoint: 'tools', type: 'tool', newLabel: 'Tool', icon: 'box',
  sub: 'Software, Lizenzen und Verträge mit automatischen Erinnerungen vor Kündigungsfristen und Verlängerungen. Keine Passwörter oder API-Schlüssel hier speichern.',
  fields: [{ key: 'name', label: 'Name', required: true }, { key: 'vendor', label: 'Anbieter' }, { key: 'plan', label: 'Tarif' }, { key: 'cost', label: 'Kosten', type: 'number' },
    { key: 'currency', label: 'Währung', default: 'EUR' }, { key: 'billingInterval', label: 'Abrechnungsintervall', type: 'select', options: [['monthly', 'Monatlich'], ['quarterly', 'Quartalsweise'], ['yearly', 'Jährlich'], ['once', 'Einmalig']] },
    { key: 'contractStart', label: 'Vertragsbeginn', type: 'date' }, { key: 'contractEnd', label: 'Vertragsende', type: 'date' }, { key: 'renewalDate', label: 'Verlängerungsdatum', type: 'date' },
    { key: 'noticePeriodDays', label: 'Kündigungsfrist (Tage)', type: 'number' }, { key: 'autoRenew', label: 'Automatische Verlängerung', type: 'checkbox' }, { key: 'ownerId', label: 'Verantwortlich', type: 'user' },
    { key: 'brandId', label: 'Zugeordnete Marke', type: 'brand' }, { key: 'url', label: 'Anbieter-Link', type: 'url' }, { key: 'notes', label: 'Notizen', type: 'textarea', rows: 3, help: 'Keine Zugangsdaten eintragen.' }],
  columns: [['name', 'Tool'], ['plan', 'Tarif'], ['cost', 'Kosten', (r) => html`${money(r.cost, r.currency)} <span class="faint small">/ ${({ monthly: 'Monat', quarterly: 'Quartal', yearly: 'Jahr', once: 'einmalig' })[r.billingInterval]}</span>`],
    ['renewalDate', 'Verlängerung', (r) => (r.renewalDate ? html`${fmtDate(r.renewalDate)} ${daysFromToday(r.renewalDate) <= 30 && daysFromToday(r.renewalDate) >= 0 ? html`<span class="badge" style="color:var(--red)">in ${daysFromToday(r.renewalDate)} T</span>` : ''}` : '–')],
    ['cancelBy', 'Kündigen bis', (r) => (r.cancelBy ? fmtDate(r.cancelBy) : '–')], ['autoRenew', 'Auto-Verlängerung', (r) => (r.autoRenew ? 'Ja' : 'Nein')], ['ownerId', 'Verantwortlich'], ['url', '']],
  top: (rows) => { const monthly = rows.reduce((s, r) => s + (r.cost || 0) / ({ monthly: 1, quarterly: 3, yearly: 12, once: Infinity }[r.billingInterval] || 1), 0);
    return html`<div class="grid cols-3" style="margin-bottom:14px"><div class="stat"><span class="l">Aktive Tools</span><span class="v">${rows.length}</span></div><div class="stat"><span class="l">Laufende Kosten / Monat (ca.)</span><span class="v">${money(monthly)}</span></div><div class="stat"><span class="l">Verlängerungen in 30 Tagen</span><span class="v">${rows.filter((r) => r.renewalDate && daysFromToday(r.renewalDate) >= 0 && daysFromToday(r.renewalDate) <= 30).length}</span></div></div>`; },
};
export const tools = (host, p, q) => recordPage(host, TOOL_CFG, q);

// ---------- Budgets & Rechnungen ----------
export const INVOICE_CFG = {
  title: 'Budgets & Rechnungen', singular: 'Rechnung', endpoint: 'invoices', type: 'invoice', newLabel: 'Rechnung', icon: 'wallet',
  sub: 'Organisatorische Kostenübersicht (keine Buchhaltung): geplante, gebundene und dokumentierte Kosten.',
  fields: [{ key: 'supplier', label: 'Lieferant', required: true }, { key: 'invoiceNumber', label: 'Rechnungsnummer' }, { key: 'invoiceDate', label: 'Rechnungsdatum', type: 'date' }, { key: 'dueDate', label: 'Fälligkeitsdatum', type: 'date' },
    { key: 'netAmount', label: 'Nettobetrag', type: 'number' }, { key: 'taxAmount', label: 'Steuerbetrag', type: 'number' }, { key: 'grossAmount', label: 'Bruttobetrag', type: 'number' }, { key: 'currency', label: 'Währung', default: 'EUR' },
    { key: 'kind', label: 'Kostenart', type: 'select', options: [['planned', 'Geplant'], ['committed', 'Gebunden'], ['actual', 'Dokumentiert (Rechnung)']] },
    { key: 'category', label: 'Kategorie', type: 'select', kind: 'invoice_category' }, { key: 'brandId', label: 'Marke', type: 'brand' }, { key: 'campaignId', label: 'Kampagne', type: 'campaign' }, { key: 'eventId', label: 'Event', type: 'event' },
    { key: 'costCenter', label: 'Kostenstelle' }, { key: 'ownerId', label: 'Verantwortlich', type: 'user' }, { key: 'approvalStatus', label: 'Freigabestatus', type: 'select', options: [['open', 'Offen'], ['approved', 'Freigegeben'], ['rejected', 'Abgelehnt']] },
    { key: 'paymentStatus', label: 'Zahlungsstatus', type: 'select', options: [['unpaid', 'Offen'], ['partial', 'Teilweise bezahlt'], ['paid', 'Bezahlt']] }, { key: 'notes', label: 'Kommentar', type: 'textarea', rows: 3 }],
  beforeSave: (d) => { if (d.netAmount != null && d.taxAmount != null && d.grossAmount == null) d.grossAmount = Math.round((Number(d.netAmount) + Number(d.taxAmount)) * 100) / 100; },
  filters: [{ key: 'kind', label: 'Alle Kostenarten', options: [['planned', 'Geplant'], ['committed', 'Gebunden'], ['actual', 'Dokumentiert']] }, { key: 'category', label: 'Alle Kategorien', kind: 'invoice_category' }, { key: 'payment', label: 'Alle Zahlungsstatus', options: [['unpaid', 'Offen'], ['partial', 'Teilweise'], ['paid', 'Bezahlt']] }],
  columns: [['supplier', 'Lieferant'], ['invoiceNumber', 'Nr.'], ['invoiceDate', 'Datum'], ['grossAmount', 'Brutto', (r) => money(r.grossAmount, r.currency)], ['kind', 'Art'], ['category', 'Kategorie'], ['brandId', 'Marke'], ['paymentStatus', 'Zahlung']],
  headerExtra: () => html`<button class="btn" data-csv>${icon('download', 'sm')} CSV / Excel</button>`,
  top: () => html`<div class="card pad" style="margin-bottom:14px" data-summary><div class="row" style="justify-content:space-between"><h3>Budgetübersicht</h3><select class="input sm" data-by style="width:auto">${[['brand', 'nach Marke'], ['month', 'nach Monat'], ['quarter', 'nach Quartal'], ['year', 'nach Jahr'], ['campaign', 'nach Kampagne'], ['category', 'nach Kategorie']].map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select></div><div data-sum class="small muted">Laden …</div></div>`,
};
export async function budgets(host, p, q) {
  if (store.me.role !== 'admin' && !store.me.modules?.budgets) { host.innerHTML = String(html`<div class="page-head"><h1>Budgets & Rechnungen</h1></div><div class="alert info">Der Zugriff auf Budgets und Rechnungen ist auf berechtigte Personen beschränkt. Ein Administrator kann ihn in der Benutzerverwaltung freischalten.</div>`); return; }
  const page = await recordPage(host, INVOICE_CFG, q);
  const draw = async (by = 'brand') => {
    const sum = host.querySelector('[data-sum]'); if (!sum) return;
    const rows = await api.get('/api/budget-summary', { by });
    sum.innerHTML = String(rows.length ? html`<table class="table" style="margin-top:8px"><thead><tr><th>${{ brand: "Marke", month: "Monat", quarter: "Quartal", year: "Jahr", campaign: "Kampagne", category: "Kategorie" }[by]}</th><th>Geplant</th><th>Gebunden</th><th>Dokumentiert</th></tr></thead><tbody>${rows.map((r) => html`<tr><td>${r.label}</td><td>${money(r.planned)}</td><td>${money(r.committed)}</td><td>${money(r.actual)}</td></tr>`)}</tbody></table>` : html`<div class="faint">Noch keine Daten.</div>`);
  };
  host.addEventListener('change', (e) => { if (e.target.matches('[data-by]')) draw(e.target.value); });
  host.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-csv]')) return;
    const rows = await api.get('/api/invoices');
    const head = ['Rechnungsnummer', 'Lieferant', 'Rechnungsdatum', 'Fällig', 'Netto', 'Steuer', 'Brutto', 'Währung', 'Art', 'Kategorie', 'Marke', 'Kostenstelle', 'Zahlungsstatus'];
    const esc2 = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const num = (n) => (n == null ? '' : String(n).replace('.', ','));
    const csv = [head.map(esc2).join(';'), ...rows.map((r) => [r.invoiceNumber, r.supplier, r.invoiceDate, r.dueDate, num(r.netAmount), num(r.taxAmount), num(r.grossAmount), r.currency, r.kind, optLabel(opt('invoice_category', r.category)), brandById(r.brandId)?.name, r.costCenter, r.paymentStatus].map(esc2).join(';'))].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })); a.download = `anex-one-rechnungen-${todayStr()}.csv`; a.click();
  });
  const orig = page.reload; page.reload = async () => { await orig(); draw(); };
  draw();
}

// ---------- Wissensdatenbank ----------
export const ARTICLE_CFG = {
  title: 'Wissensdatenbank', singular: 'Wissensartikel', endpoint: 'articles', type: 'article', newLabel: 'Artikel', icon: 'book',
  sub: 'Markenrichtlinien, Tonalität, Guidelines, Protokolle, Briefings, Abläufe, Checklisten, KI-Prompts und Best Practices.',
  fields: [{ key: 'title', label: 'Titel', required: true, full: true }, { key: 'category', label: 'Kategorie', type: 'select', kind: 'article_category' }, { key: 'brandId', label: 'Marke', type: 'brand' }, { key: 'body', label: 'Inhalt', type: 'html' }],
  filters: [{ key: 'category', label: 'Alle Kategorien', kind: 'article_category' }],
  columns: [['title', 'Titel'], ['category', 'Kategorie'], ['brandId', 'Marke'], ['updatedAt', 'Aktualisiert', (r) => relTime(r.updatedAt)]],
};
export const knowledge = (host, p, q) => recordPage(host, ARTICLE_CFG, q);
export const guidelines = (host, p, q) => recordPage(host, { ...ARTICLE_CFG, title: 'Markenrichtlinien', sub: 'Markenrichtlinien, Corporate Design und Tonalität aller Marken.', initialFilter: { category: 'brand_guidelines' }, defaults: { category: 'brand_guidelines' } }, q);
