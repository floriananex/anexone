// Aufgabenmanagement: Liste, Tabelle, Kanban, Kalender, Timeline; seitliches Detailpanel; Schnellanlage.
import { api } from '../api.js';
import { t, optLabel } from '../i18n.js';
import {
  html, raw, $, $$, icon, store, toast, toastError, modal, formModal, confirmDialog, openDrawer, closeDrawer, avatar, brandById, userById, opt, optsOf,
  statusPill, prioBadge, dueBadge, brandBadges, testBadge, emptyState, selectOptions, userOptions, fmtDate, dateOnly, todayStr, daysFromToday, debounce, popover, closePopover,
} from '../ui.js';
import { navigate, route } from '../app.js';
import {
  multiPicker, rteHtml, bindRte, attachmentsSection, bindAttachments, commentsSection, bindComments, activitySection, requestApproval, brandMulti, userMulti,
} from './common.js';

const deadline = (tk) => tk.internalDeadline || tk.externalDeadline || tk.publishDate;
const isDone = (tk) => !!opt('task_status', tk.status)?.isDone;
const REMINDERS = [90, 60, 30, 14, 7, 3, 1, 0];
const RECUR = [['', 'Keine'], ['daily', 'Täglich'], ['weekly', 'Wöchentlich'], ['monthly', 'Monatlich'], ['quarterly', 'Quartalsweise'], ['yearly', 'Jährlich']];

// ---------- Schnellanlage ----------
export function quickAddTask(defaults = {}) {
  return formModal({
    title: 'Aufgabe schnell anlegen', submitLabel: 'Aufgabe anlegen',
    fields: html`<label class="field full"><span>Titel *</span><input class="input" name="title" required autofocus placeholder="Was ist zu tun?"></label>
      <label class="field"><span>Marke</span><select class="input" name="brandId">${selectOptions(store.brands.map((b) => ({ value: b.id, label: b.name })), defaults.brandId, { empty: '– Posteingang (später zuordnen) –' })}</select></label>
      <label class="field"><span>Verantwortlich</span><select class="input" name="ownerId">${userOptions(defaults.ownerId ?? '', '– noch offen –')}</select></label>
      <label class="field"><span>Priorität</span><select class="input" name="priority">${selectOptions(optsOf('priority'), defaults.priority || 'normal')}</select></label>
      <label class="field"><span>Deadline</span><input class="input" type="date" name="internalDeadline" value="${defaults.internalDeadline || ''}"></label>
      <div class="full help">Weitere Details (Beschreibung, Kategorie, Termine, Dateien …) kannst du jederzeit im Detailpanel ergänzen.</div>`,
    onSubmit: async (d) => {
      const tk = await api.post('/api/tasks', {
        title: d.title, brandIds: d.brandId ? [d.brandId] : [], ownerId: d.ownerId || null, priority: d.priority, internalDeadline: d.internalDeadline || null,
        campaignId: defaults.campaignId, eventId: defaults.eventId, contentId: defaults.contentId, parentId: defaults.parentId, status: defaults.status,
      });
      toast(`${tk.ref} angelegt.`);
      defaults.onCreated ? defaults.onCreated(tk) : route();
    },
  });
}

// ---------- Aufgabenseiten ----------
const PAGE_CFG = {
  mine: { title: 'Meine Aufgaben', sub: 'Alles, wofür du verantwortlich oder beteiligt bist.', q: { scope: 'mine' }, key: 'mine' },
  all: { title: 'Alle Aufgaben', sub: 'Markenübergreifendes Aufgabenmanagement.', q: {}, key: 'all' },
  inbox: { title: 'Posteingang', sub: 'Spontane, noch nicht zugeordnete oder nicht zugewiesene Aufgaben.', q: { scope: 'inbox' }, key: 'inbox' },
};

function prefs(key) { try { return JSON.parse(localStorage.getItem('anex-tasks-' + key) || '{}'); } catch { return {}; } }
function savePrefs(key, p) { localStorage.setItem('anex-tasks-' + key, JSON.stringify(p)); }

export async function taskPage(host, kind, query = {}, extra = {}) {
  // Eigener Container je Seitenaufruf ⇒ Event-Listener verschwinden mit der Seite
  const el = document.createElement('div');
  host.innerHTML = '';
  host.appendChild(el);
  const cfg = PAGE_CFG[kind] || { title: extra.title || 'Aufgaben', q: {}, key: kind };
  const p = { view: 'list', group: 'status', sort: 'deadline', open: '1', ...prefs(cfg.key), ...(query.view ? { view: query.view } : {}) };
  const filter = { brand: query.brand || extra.brand || '', status: query.status || '', priority: query.priority || '', owner: query.owner || '', category: query.category || '', due: query.due || '', q: query.q || '', campaign: extra.campaign || '', from: query.from || '', to: query.to || '' };
  const selected = new Set();
  let tasks = [];
  const saved = await api.get('/api/filters').catch(() => []);

  async function load() {
    tasks = await api.get('/api/tasks', { ...cfg.q, ...filter, sort: p.sort, open: p.open === '1' ? '1' : undefined, archived: p.archived ? '1' : undefined });
    draw();
  }

  function head() {
    if (extra.embedded) return '';
    return html`<div class="page-head"><div><h1>${t(cfg.title)}</h1><p>${cfg.sub || ''}</p></div>
      <div class="row"><button class="btn primary" data-new>${icon('plus', 'sm')} Aufgabe</button></div></div>`;
  }

  function toolbar() {
    const views = [['list', 'list', 'Liste'], ['table', 'table', 'Tabelle'], ['board', 'kanban', 'Board'], ['calendar', 'calendar', 'Kalender'], ['timeline', 'timeline', 'Timeline']];
    const scopeSaved = saved.filter((s) => s.scope === 'tasks');
    return html`<div class="toolbar">
      <div class="btn-group" role="tablist">${views.map(([k, ic, l]) => html`<button class="${p.view === k ? 'active' : ''}" data-view="${k}" title="${t(l)}">${icon(ic, 'sm')}<span class="hide-mobile">${t(l)}</span></button>`)}</div>
      <input class="input sm" data-f="q" placeholder="Filtern … (Titel, Tag, AX-Nr.)" value="${filter.q}" style="width:220px">
      ${extra.brand ? '' : html`<select class="input sm" data-f="brand"><option value="">Alle Marken</option>${selectOptions(store.brands.map((b) => ({ value: b.id, label: b.name })), filter.brand)}</select>`}
      <select class="input sm" data-f="status"><option value="">Alle Status</option>${selectOptions(optsOf('task_status'), filter.status)}</select>
      <select class="input sm" data-f="priority"><option value="">Alle Prioritäten</option>${selectOptions(optsOf('priority'), filter.priority)}</select>
      ${cfg.key === 'mine' ? '' : html`<select class="input sm" data-f="owner"><option value="">Alle Personen</option><option value="none" ${filter.owner === 'none' ? raw('selected') : ''}>Ohne Verantwortliche</option>${selectOptions(store.users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name })), filter.owner)}</select>`}
      <select class="input sm" data-f="due"><option value="">Alle Termine</option>${selectOptions([{ value: 'today', label: 'Fällig heute' }, { value: 'week', label: 'Nächste 7 Tage' }, { value: 'overdue', label: 'Überfällig' }], filter.due)}</select>
      <select class="input sm" data-p="group" title="${t('Gruppierung')}">${selectOptions([{ value: 'status', label: 'Gruppe: Status' }, { value: 'brand', label: 'Gruppe: Marke' }, { value: 'owner', label: 'Gruppe: Person' }, { value: 'priority', label: 'Gruppe: Priorität' }, { value: 'campaign', label: 'Gruppe: Kampagne' }, { value: 'none', label: 'Keine Gruppierung' }], p.group)}</select>
      <select class="input sm" data-p="sort" title="${t('Sortierung')}">${selectOptions([{ value: 'deadline', label: 'Sort.: Deadline' }, { value: 'priority', label: 'Sort.: Priorität' }, { value: 'created', label: 'Sort.: Neueste' }, { value: 'updated', label: 'Sort.: Zuletzt geändert' }, { value: 'title', label: 'Sort.: Titel' }, { value: 'manual', label: 'Sort.: Manuell (Drag & Drop)' }], p.sort)}</select>
      ${filter.from ? html`<span class="chip active" data-clear-range>${fmtDate(filter.from, { short: true })} – ${fmtDate(filter.to, { short: true })} ✕</span>` : ''}
      <label class="check small"><input type="checkbox" data-p="open" ${p.open === '1' ? raw('checked') : ''}> nur offene</label>
      <button class="btn ghost sm" data-save-filter title="Aktuellen Filter speichern">${icon('star', 'sm')} Filter speichern</button>
      ${scopeSaved.length ? html`<select class="input sm" data-load-filter><option value="">Gespeicherte Filter …</option>${scopeSaved.map((s) => html`<option value="${s.id}">${s.name}</option>`)}</select>` : ''}
    </div>
    <div class="toolbar" data-bulk ${selected.size ? '' : raw('hidden')} style="background:var(--navy-50);padding:8px 10px;border-radius:10px">
      <strong>${selected.size} ausgewählt</strong>
      <select class="input sm" data-bulk-status><option value="">Status setzen …</option>${selectOptions(optsOf('task_status'), '')}</select>
      <select class="input sm" data-bulk-owner><option value="">Zuweisen an …</option>${selectOptions(store.users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name })), '')}</select>
      <select class="input sm" data-bulk-prio><option value="">Priorität …</option>${selectOptions(optsOf('priority'), '')}</select>
      <button class="btn sm" data-bulk-act="archive">${icon('archive', 'sm')} Archivieren</button>
      <button class="btn sm danger" data-bulk-act="delete">${icon('trash', 'sm')} Löschen</button>
      <button class="btn ghost sm" data-bulk-clear>Auswahl aufheben</button></div>`;
  }

  function groupKey(tk) {
    switch (p.group) {
      case 'brand': return tk.brandIds[0] || '';
      case 'owner': return tk.ownerId || '';
      case 'priority': return tk.priority;
      case 'campaign': return tk.campaignId || '';
      case 'none': return 'all';
      default: return tk.status;
    }
  }
  function groupLabel(k) {
    if (p.group === 'brand') return k ? brandById(k)?.name || 'Marke' : 'Ohne Marke';
    if (p.group === 'owner') return k ? userById(k)?.name || 'Unbekannt' : 'Ohne Verantwortliche';
    if (p.group === 'priority') return optLabel(opt('priority', k));
    if (p.group === 'campaign') return k ? tasks.find((x) => x.campaignId === k)?.campaignName || 'Kampagne' : 'Ohne Kampagne';
    if (p.group === 'none') return '';
    return optLabel(opt('task_status', k)) || k;
  }
  function grouped() {
    const g = new Map();
    if (p.group === 'status') optsOf('task_status').forEach((o) => g.set(o.key, []));
    if (p.group === 'priority') optsOf('priority').forEach((o) => g.set(o.key, []));
    for (const tk of tasks) { const k = groupKey(tk); if (!g.has(k)) g.set(k, []); g.get(k).push(tk); }
    return [...g.entries()].filter(([, list]) => list.length || p.group === 'status');
  }

  const row = (tk) => html`<div class="task-row ${isDone(tk) ? 'done' : ''}" data-id="${tk.id}" draggable="${p.sort === 'manual' ? 'true' : 'false'}">
    <input type="checkbox" data-sel="${tk.id}" ${selected.has(tk.id) ? raw('checked') : ''} aria-label="Auswählen" style="accent-color:var(--navy)">
    <div style="min-width:0"><div class="row" style="gap:6px;min-width:0"><span class="ref">${tk.ref}</span><span class="title truncate">${tk.title}</span>${testBadge(tk.isTest)}${tk.recurrence ? icon('refresh', 'sm') : ''}</div>
      <div class="meta">${brandBadges(tk.brandIds)}${tk.campaignName ? html`<span>${icon('flag', 'sm')} ${tk.campaignName}</span>` : ''}${tk.checklist ? html`<span>${icon('checkSquare', 'sm')} ${tk.checklist.done}/${tk.checklist.total}</span>` : ''}${tk.commentCount ? html`<span>${icon('message', 'sm')} ${tk.commentCount}</span>` : ''}${tk.subtaskCount ? html`<span>${icon('list', 'sm')} ${tk.subtaskCount}</span>` : ''}</div></div>
    <div class="row" style="justify-content:flex-end;gap:12px">${prioBadge(tk.priority)}${p.group !== 'status' ? statusPill(tk.status) : ''}${dueBadge(deadline(tk), isDone(tk))}${avatar(tk.ownerId, 'sm')}</div></div>`;

  function listView() {
    if (!tasks.length) return emptyState(cfg.key === 'inbox' ? 'Der Posteingang ist leer – alles ist zugeordnet.' : 'Keine Aufgaben für diese Auswahl.', 'checkSquare');
    return html`${grouped().map(([k, list]) => html`<div class="card" style="margin-bottom:14px;overflow:hidden">
      ${p.group !== 'none' ? html`<div class="card-head" style="padding:10px 12px"><h3>${p.group === 'status' ? statusPill(k) : p.group === 'brand' && k ? html`<i class="brand-dot" style="background:${brandById(k)?.color}"></i>${groupLabel(k)}` : groupLabel(k)} <span class="faint">${list.length}</span></h3>
        <button class="btn ghost sm" data-new-in="${k}">${icon('plus', 'sm')}</button></div>` : ''}
      <div data-dropgroup="${k}">${list.map(row)}</div></div>`)}`;
  }

  function tableView() {
    if (!tasks.length) return emptyState('Keine Aufgaben für diese Auswahl.', 'checkSquare');
    const cols = [['ref', 'ID'], ['title', 'Titel'], ['brand', 'Marken'], ['status', 'Status'], ['priority', 'Priorität'], ['owner', 'Verantwortlich'], ['category', 'Kategorie'], ['prod', 'Produktionsstart'], ['int', 'Interne Deadline'], ['pub', 'Veröffentlichung'], ['est', 'Aufwand']];
    return html`<div class="table-wrap"><table class="table"><thead><tr><th style="width:30px"><input type="checkbox" data-sel-all aria-label="Alle auswählen"></th>${cols.map(([k, l]) => html`<th>${l}</th>`)}</tr></thead><tbody>
      ${grouped().map(([k, list]) => html`${p.group !== 'none' ? html`<tr class="group-row"><td colspan="${cols.length + 1}">${groupLabel(k)} · ${list.length}</td></tr>` : ''}${list.map((tk) => html`<tr data-id="${tk.id}" class="${selected.has(tk.id) ? 'selected' : ''}">
        <td><input type="checkbox" data-sel="${tk.id}" ${selected.has(tk.id) ? raw('checked') : ''}></td><td class="ref">${tk.ref}</td><td style="font-weight:550;max-width:320px" class="truncate">${tk.title} ${testBadge(tk.isTest)}</td>
        <td>${brandBadges(tk.brandIds)}</td><td>${statusPill(tk.status)}</td><td>${prioBadge(tk.priority)}</td><td>${tk.ownerId ? html`<span class="row">${avatar(tk.ownerId, 'sm')} ${userById(tk.ownerId)?.name}</span>` : html`<span class="faint">–</span>`}</td>
        <td>${optLabel(opt('task_category', tk.category)) || ''}</td><td>${fmtDate(tk.productionStart)}</td><td>${dueBadge(tk.internalDeadline, isDone(tk))}</td><td>${fmtDate(tk.publishDate)}</td><td>${tk.estimateHours ? `${tk.estimateHours} h` : ''}</td></tr>`)}`)}
      </tbody></table></div>`;
  }

  function boardView() {
    const cols = p.group === 'status' || p.group === 'none' ? optsOf('task_status').filter((o) => p.open !== '1' || !o.isDone || o.key === 'done') : null;
    const groups = cols ? cols.map((o) => [o.key, tasks.filter((x) => x.status === o.key)]) : grouped();
    const field = cols ? 'status' : p.group;
    return html`<div class="kanban" data-board-field="${field}">${groups.map(([k, list]) => html`<section class="k-col" data-col="${k}">
      <div class="k-head">${cols ? statusPill(k) : html`<span>${groupLabel(k)}</span>`}<span class="faint">${list.length}</span><span class="grow"></span><button class="btn ghost sm" data-new-in="${k}" aria-label="Aufgabe hinzufügen">${icon('plus', 'sm')}</button></div>
      <div class="k-body">${list.map((tk) => html`<article class="k-card" draggable="true" data-id="${tk.id}"><div class="row" style="justify-content:space-between"><span class="ref">${tk.ref}</span>${prioBadge(tk.priority)}</div>
        <div class="title">${tk.title}</div><div class="row wrap" style="gap:6px">${brandBadges(tk.brandIds)}${testBadge(tk.isTest)}</div>
        <div class="row" style="justify-content:space-between;margin-top:8px">${dueBadge(deadline(tk), isDone(tk))}<span class="row" style="gap:6px">${tk.commentCount ? html`<span class="faint small">${icon('message', 'sm')}${tk.commentCount}</span>` : ''}${avatar(tk.ownerId, 'sm')}</span></div></article>`)}</div></section>`)}</div>`;
  }

  let calMonth = (query.month || todayStr().slice(0, 7));
  function calendarView() {
    const [y, m] = calMonth.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const start = new Date(first); start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
    const days = [];
    for (let i = 0; i < 42; i++) { const d = new Date(start); d.setUTCDate(start.getUTCDate() + i); days.push(d.toISOString().slice(0, 10)); }
    const byDay = {};
    for (const tk of tasks) { const d = dateOnly(deadline(tk)); if (d) (byDay[d] ||= []).push(tk); }
    const label = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
    return html`<div class="row" style="margin-bottom:10px"><button class="btn sm" data-cal="-1">${icon('chevronLeft', 'sm')}</button><button class="btn sm" data-cal="0">Heute</button><button class="btn sm" data-cal="1">${icon('chevronRight', 'sm')}</button><h2 style="margin-left:8px">${label}</h2><span class="faint small" style="margin-left:auto">Aufgaben nach Deadline · per Drag & Drop verschieben</span></div>
      <div class="cal"><div class="cal-head">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => html`<div>${d}</div>`)}</div><div class="cal-grid">
      ${days.map((d) => html`<div class="cal-cell ${d.slice(0, 7) !== calMonth ? 'other' : ''} ${d === todayStr() ? 'today' : ''}" data-day="${d}"><span class="n">${Number(d.slice(8))}</span>
        ${(byDay[d] || []).map((tk) => html`<div class="cal-ev" draggable="true" data-id="${tk.id}" style="border-left-color:${brandById(tk.brandIds[0])?.color || 'var(--navy)'}">${tk.title}</div>`)}</div>`)}</div></div>`;
  }

  function timelineView() {
    const withDates = tasks.filter((tk) => deadline(tk));
    if (!withDates.length) return emptyState('Keine Aufgaben mit Terminen.', 'timeline');
    const from = new Date(todayStr() + 'T00:00:00Z'); from.setUTCDate(from.getUTCDate() - 7);
    const span = 70;
    const pos = (d) => Math.max(0, Math.min(100, ((Date.parse(dateOnly(d) + 'T00:00:00Z') - from) / 86400000 / span) * 100));
    const weeks = Array.from({ length: 10 }, (_, i) => { const d = new Date(from); d.setUTCDate(d.getUTCDate() + i * 7); return d.toISOString().slice(0, 10); });
    return html`<div class="timeline"><div class="tl-row" style="position:sticky;top:0;background:var(--surface-2)"><div class="tl-label small faint">Aufgabe</div><div class="tl-track">${weeks.map((w) => html`<span class="small faint" style="position:absolute;left:${pos(w)}%;top:10px">KW ${fmtDate(w, { short: true })}</span>`)}</div></div>
      ${withDates.map((tk) => { const s = tk.productionStart || tk.createdAt; const e = deadline(tk); const l = pos(s); const r = Math.max(pos(e), l + 1);
        return html`<div class="tl-row" data-id="${tk.id}"><div class="tl-label"><span class="ref">${tk.ref}</span> ${tk.title}</div><div class="tl-track"><span class="tl-today" style="left:${pos(todayStr())}%"></span>
          <span class="tl-bar" style="left:${l}%;width:${r - l}%;background:${brandById(tk.brandIds[0])?.color || 'var(--navy)'}" title="${fmtDate(s)} – ${fmtDate(e)}"></span></div></div>`; })}</div>`;
  }

  function draw() {
    const body = { list: listView, table: tableView, board: boardView, calendar: calendarView, timeline: timelineView }[p.view] || listView;
    el.innerHTML = String(html`${head()}${toolbar()}<div data-body>${body()}</div>`);
    bind();
  }

  function bind() {
    el.querySelector('[data-new]')?.addEventListener('click', () => quickAddTask({ brandId: filter.brand || extra.brand, campaignId: extra.campaign, onCreated: load }));
    $$('[data-view]', el).forEach((b) => b.onclick = () => { p.view = b.dataset.view; savePrefs(cfg.key, p); draw(); });
    $$('[data-f]', el).forEach((i) => {
      const fn = () => { filter[i.dataset.f] = i.value; load(); };
      i.addEventListener(i.tagName === 'INPUT' ? 'input' : 'change', i.tagName === 'INPUT' ? debounce(fn, 250) : fn);
    });
    $$('[data-p]', el).forEach((i) => i.addEventListener('change', () => { p[i.dataset.p] = i.type === 'checkbox' ? (i.checked ? '1' : '0') : i.value; savePrefs(cfg.key, p); load(); }));
    el.querySelector('[data-save-filter]')?.addEventListener('click', () => formModal({
      title: 'Filter speichern', fields: html`<label class="field full"><span>Name</span><input class="input" name="name" required placeholder="z. B. Dringend & ITB"></label>`,
      onSubmit: async (d) => { await api.post('/api/filters', { scope: 'tasks', name: d.name, query: { ...filter, view: p.view, group: p.group } }); toast('Filter gespeichert.'); saved.push(...(await api.get('/api/filters')).filter((s) => !saved.find((x) => x.id === s.id))); draw(); },
    }));
    el.querySelector('[data-load-filter]')?.addEventListener('change', (e) => { const s = saved.find((x) => x.id === e.target.value); if (!s) return; const { view, group, ...f } = s.query; Object.assign(filter, f); if (view) p.view = view; if (group) p.group = group; load(); });
  }

  function onChange(e) {
    const s = e.target.closest('[data-sel]');
    if (s) { if (s.checked) selected.add(s.dataset.sel); else selected.delete(s.dataset.sel); updateBulk(); return; }
    if (e.target.matches('[data-sel-all]')) { tasks.forEach((tk) => (e.target.checked ? selected.add(tk.id) : selected.delete(tk.id))); draw(); return; }
    const bulkMap = { 'data-bulk-status': 'status', 'data-bulk-owner': 'ownerId', 'data-bulk-prio': 'priority' };
    for (const [attr, field] of Object.entries(bulkMap)) {
      if (e.target.hasAttribute(attr) && e.target.value) bulk('update', { [field]: e.target.value });
    }
  }
  function updateBulk() {
    const b = el.querySelector('[data-bulk]');
    if (!b) return;
    b.hidden = !selected.size;
    b.querySelector('strong').textContent = `${selected.size} ausgewählt`;
  }
  async function bulk(action, patch) {
    if ((action === 'delete') && !(await confirmDialog(`${selected.size} Aufgabe(n) in den Papierkorb verschieben? Sie können dort wiederhergestellt werden.`, { okLabel: 'In den Papierkorb', danger: true }))) return;
    try { await api.post('/api/tasks/bulk', { ids: [...selected], action, patch }); toast('Aktualisiert.'); selected.clear(); load(); } catch (er) { toastError(er); }
  }

  function onClick(e) {
    const act = e.target.closest('[data-bulk-act]'); if (act) return bulk(act.dataset.bulkAct);
    if (e.target.closest('[data-bulk-clear]')) { selected.clear(); draw(); return; }
    if (e.target.closest('[data-clear-range]')) { filter.from = ''; filter.to = ''; load(); return; }
    const ni = e.target.closest('[data-new-in]');
    if (ni) {
      const k = ni.dataset.newIn; const d = { brandId: filter.brand || extra.brand, campaignId: extra.campaign, onCreated: load };
      if (p.group === 'status' || p.view === 'board') d.status = k; if (p.group === 'brand') d.brandId = k; if (p.group === 'owner') d.ownerId = k; if (p.group === 'priority') d.priority = k;
      return quickAddTask(d);
    }
    const cal = e.target.closest('[data-cal]');
    if (cal) { const n = Number(cal.dataset.cal); if (!n) calMonth = todayStr().slice(0, 7); else { const [y, m] = calMonth.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); calMonth = d.toISOString().slice(0, 7); } draw(); return; }
    if (e.target.closest('input, select, label, button')) return;
    const item = e.target.closest('[data-id]');
    if (item && el.contains(item)) openTask(item.dataset.id, { onChange: load });
  }

  function bindDnD() {
    let dragId = null;
    el.addEventListener('dragstart', (e) => { const c = e.target.closest('[data-id]'); if (!c) return; dragId = c.dataset.id; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
    el.addEventListener('dragend', (e) => { e.target.closest?.('[data-id]')?.classList.remove('dragging'); $$('.drop', el).forEach((x) => x.classList.remove('drop')); });
    const target = (e) => e.target.closest('[data-col], [data-day], [data-dropgroup]');
    el.addEventListener('dragover', (e) => { const t2 = target(e); if (!t2 || !dragId) return; e.preventDefault(); $$('.drop', el).forEach((x) => x !== t2 && x.classList.remove('drop')); t2.classList.add('drop'); });
    el.addEventListener('drop', async (e) => {
      const t2 = target(e); if (!t2 || !dragId) return;
      e.preventDefault();
      const tk = tasks.find((x) => x.id === dragId);
      let patch = null;
      if (t2.dataset.day) patch = { internalDeadline: t2.dataset.day };
      else if (t2.dataset.col !== undefined) {
        const f = el.querySelector('[data-board-field]').dataset.boardField; const k = t2.dataset.col;
        patch = f === 'status' ? { status: k } : f === 'brand' ? { brandIds: k ? [k] : [] } : f === 'owner' ? { ownerId: k || null } : f === 'priority' ? { priority: k } : f === 'campaign' ? { campaignId: k || null } : null;
      } else if (t2.dataset.dropgroup !== undefined) {
        // Manuelle Sortierung innerhalb der Liste
        const after = [...t2.querySelectorAll('[data-id]')].find((r) => e.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2);
        const list = [...t2.querySelectorAll('[data-id]')].map((r) => tasks.find((x) => x.id === r.dataset.id));
        const idx = after ? list.findIndex((x) => x.id === after.dataset.id) : list.length;
        const prev = list[idx - 1]?.sort ?? (list[0]?.sort ?? 0) - 1000; const next = list[idx]?.sort ?? prev + 2000;
        patch = { sort: (prev + next) / 2 };
        if (p.group === 'status' && t2.dataset.dropgroup !== tk.status) patch.status = t2.dataset.dropgroup;
      }
      dragId = null;
      if (!patch) return;
      try { await api.patch(`/api/tasks/${tk.id}`, patch); load(); } catch (er) { toastError(er); }
    });
  }

  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  bindDnD();
  await load();
}

// ---------- Detailpanel ----------
export async function openTask(id, { onChange } = {}) {
  let tk;
  let changed = false;
  const refresh = async () => { tk = await api.get(`/api/tasks/${id}`); render(); };
  const box = openDrawer(() => {}, { onClose: () => { if (location.pathname === `/tasks/${id}`) history.replaceState({}, '', '/tasks/all'); if (changed) onChange?.(); } }).el;
  box.innerHTML = '<div class="empty">Laden …</div>';
  try { tk = await api.get(`/api/tasks/${id}`); } catch (e) { box.innerHTML = String(html`<div class="drawer-body"><div class="alert">${e.message}</div></div>`); return; }
  const canWrite = store.me.role !== 'guest';

  const save = async (patch) => {
    try { tk = await api.patch(`/api/tasks/${id}`, patch); changed = true; render(); } catch (e) { toastError(e); render(); }
  };

  function render() {
    const camps = store._campaigns || [];
    const evs = store._events || [];
    box.innerHTML = String(html`<div class="drawer-head"><span class="ref">${tk.ref}</span>${testBadge(tk.isTest)}<span class="grow"></span>
      <button class="btn ghost sm" data-act="subscribe" title="Benachrichtigungen zu dieser Aufgabe">${icon('bell', 'sm')} ${tk.subscribed ? 'Abonniert' : 'Abonnieren'}</button>
      <button class="icon-btn" data-act="copy" title="Link kopieren">${icon('link')}</button>
      <button class="icon-btn" data-act="more" title="Weitere Aktionen">${icon('more')}</button>
      <button class="icon-btn" data-act="close" title="Schließen (Esc)">${icon('x')}</button></div>
    <div class="drawer-body">
      ${tk.archivedAt ? html`<div class="alert warn" style="margin-bottom:10px">Archiviert am ${fmtDate(tk.archivedAt)}.</div>` : ''}
      ${tk.deletedAt ? html`<div class="alert" style="margin-bottom:10px">Im Papierkorb. <button class="btn sm" data-act="restore">Wiederherstellen</button></div>` : ''}
      <input class="detail-title" value="${tk.title}" data-field="title" ${canWrite ? '' : raw('readonly')} aria-label="Titel">
      <div class="props">
        <div class="k">${icon('activity', 'sm')} Status</div><div><select class="input" data-field="status">${selectOptions(optsOf('task_status'), tk.status)}</select></div>
        <div class="k">${icon('alert', 'sm')} Priorität</div><div><select class="input" data-field="priority">${selectOptions(optsOf('priority'), tk.priority)}</select></div>
        <div class="k">${icon('user', 'sm')} Verantwortlich</div><div><select class="input" data-field="ownerId">${userOptions(tk.ownerId, '– niemand –')}</select></div>
        <div class="k">${icon('users', 'sm')} Beteiligte</div><div class="row wrap"><span class="avatars">${tk.memberIds.map((u) => avatar(u, 'sm'))}</span><button class="btn ghost sm" data-pick="members">${tk.memberIds.length ? 'Ändern' : '+ Hinzufügen'}</button></div>
        <div class="k">${icon('layers', 'sm')} Marken</div><div class="row wrap">${brandBadges(tk.brandIds)}<button class="btn ghost sm" data-pick="brands">${tk.brandIds.length ? 'Ändern' : '+ Marke zuordnen'}</button></div>
        <div class="k">${icon('tag', 'sm')} Kategorie</div><div class="row"><select class="input" data-field="category">${selectOptions(optsOf('task_category'), tk.category, { empty: '–' })}</select><input class="input" data-field="subcategory" placeholder="Unterkategorie" value="${tk.subcategory || ''}"></div>
        <div class="k">${icon('tag', 'sm')} Tags</div><div><input class="input" data-field="tags" value="${tk.tags.join(', ')}" placeholder="kommagetrennt, z. B. ITB 2027, Reel"></div>
        <div class="k">${icon('play', 'sm')} Produktionsstart</div><div><input class="input" type="date" data-field="productionStart" value="${dateOnly(tk.productionStart)}"></div>
        <div class="k">${icon('clock', 'sm')} Interne Deadline</div><div><input class="input" type="date" data-field="internalDeadline" value="${dateOnly(tk.internalDeadline)}"></div>
        <div class="k">${icon('clock', 'sm')} Externe Deadline</div><div><input class="input" type="date" data-field="externalDeadline" value="${dateOnly(tk.externalDeadline)}"></div>
        <div class="k">${icon('calendar', 'sm')} Veröffentlichung</div><div><input class="input" type="date" data-field="publishDate" value="${dateOnly(tk.publishDate)}"></div>
        <div class="k">${icon('gauge', 'sm')} Aufwand (h)</div><div><input class="input" type="number" step="0.5" min="0" data-field="estimateHours" value="${tk.estimateHours ?? ''}"></div>
        <div class="k">${icon('flag', 'sm')} Kampagne</div><div><select class="input" data-field="campaignId">${selectOptions(camps.map((c) => ({ value: c.id, label: c.name })), tk.campaignId, { empty: '–' })}</select></div>
        <div class="k">${icon('plane', 'sm')} Event</div><div><select class="input" data-field="eventId">${selectOptions(evs.map((c) => ({ value: c.id, label: c.title })), tk.eventId, { empty: '–' })}</select></div>
        <div class="k">${icon('globe', 'sm')} Plattform / Format</div><div class="row"><select class="input" data-field="platform">${selectOptions(optsOf('platform'), tk.platform, { empty: 'Plattform' })}</select><select class="input" data-field="format">${selectOptions(optsOf('format'), tk.format, { empty: 'Format' })}</select></div>
        <div class="k">${icon('refresh', 'sm')} Wiederholung</div><div><select class="input" data-field="recurrence">${selectOptions(RECUR.map(([v, l]) => ({ value: v, label: l })), tk.recurrence || '')}</select></div>
        <div class="k">${icon('bell', 'sm')} Erinnerungen</div><div class="row wrap">${REMINDERS.map((d) => html`<label class="chip ${tk.reminders.includes(d) ? 'active' : ''}"><input type="checkbox" hidden data-rem="${d}" ${tk.reminders.includes(d) ? raw('checked') : ''}>${d === 0 ? 'Am Tag' : `${d} T`}</label>`)}</div>
        ${(store.workspace.customFields || []).map((f) => html`<div class="k">${icon('settings', 'sm')} ${f.label}</div><div>${customFieldInput(f, tk.custom[f.key])}</div>`)}
        <div class="k faint">Erstellt</div><div class="small muted">${fmtDate(tk.createdAt)} von ${userById(tk.createdBy)?.name || '–'}</div>
      </div>
      <div class="section-title"><span>${t('Beschreibung')}</span></div>
      ${canWrite ? rteHtml('desc', tk.description) : html`<div class="rich">${raw(tk.description)}</div>`}

      <div class="section-title"><span>${t('Checkliste')} ${tk.checklistItems.length ? `(${tk.checklistItems.filter((c) => c.done).length}/${tk.checklistItems.length})` : ''}</span></div>
      ${tk.checklistItems.map((c) => html`<div class="check-item ${c.done ? 'done' : ''}"><input type="checkbox" data-check="${c.id}" ${c.done ? raw('checked') : ''} style="accent-color:var(--ok)"><span class="grow">${c.text}</span><button class="btn ghost sm" data-delcheck="${c.id}" aria-label="Entfernen">${icon('x', 'sm')}</button></div>`)}
      ${canWrite ? html`<form data-addcheck class="row" style="margin-top:6px"><input class="input sm" name="text" placeholder="Punkt hinzufügen …"><button class="btn sm">${icon('plus', 'sm')}</button></form>` : ''}

      <div class="section-title"><span>${t('Unteraufgaben')} (${tk.subtasks.length})</span>${canWrite ? html`<button class="btn ghost sm" data-act="subtask">${icon('plus', 'sm')} Unteraufgabe</button>` : ''}</div>
      ${tk.subtasks.map((s) => html`<div class="list-item" data-open="${s.id}"><span class="ref">${s.ref}</span><span class="grow truncate">${s.title}</span>${statusPill(s.status)}${avatar(s.ownerId, 'sm')}</div>`)}

      <div class="section-title"><span>Abhängigkeiten</span>${canWrite ? html`<button class="btn ghost sm" data-act="dep">${icon('plus', 'sm')} Hängt ab von …</button>` : ''}</div>
      ${tk.dependencies.length ? tk.dependencies.map((d) => html`<div class="list-item" data-open="${d.id}"><span class="faint small">wartet auf</span><span class="ref">${d.ref}</span><span class="grow truncate">${d.title}</span>${statusPill(d.status)}<button class="btn ghost sm" data-deldep="${d.id}">${icon('x', 'sm')}</button></div>`) : ''}
      ${tk.blocking.map((d) => html`<div class="list-item" data-open="${d.id}"><span class="faint small">blockiert</span><span class="ref">${d.ref}</span><span class="grow truncate">${d.title}</span>${statusPill(d.status)}</div>`)}
      ${!tk.dependencies.length && !tk.blocking.length ? html`<div class="faint small">Keine.</div>` : ''}

      <div class="section-title"><span>Externe Links</span>${canWrite ? html`<button class="btn ghost sm" data-act="link">${icon('plus', 'sm')} Link</button>` : ''}</div>
      ${tk.links.map((l) => html`<div class="list-item"><a href="${l.url}" target="_blank" rel="noopener noreferrer" class="grow truncate">${icon('external', 'sm')} ${l.label || l.url}</a><button class="btn ghost sm" data-dellink="${l.id}">${icon('x', 'sm')}</button></div>`)}

      <div data-attach>${attachmentsSection('task', tk.id, tk.media, { canWrite, brandId: tk.brandIds[0] })}</div>

      <div class="section-title"><span>Freigaben</span>${canWrite ? html`<button class="btn ghost sm" data-act="approval">${icon('shield', 'sm')} Zur Freigabe einreichen</button>` : ''}</div>
      ${tk.approvals.length ? tk.approvals.map((a) => html`<a class="list-item" href="/approvals">${icon('shield', 'sm')}<span class="grow">${a.title}</span><span class="badge">${a.status}</span><span class="faint small">${fmtDate(a.created_at)}</span></a>`) : html`<div class="faint small">Keine Freigaben angefragt.</div>`}

      <div data-comments-wrap>${commentsSection(tk.comments, { canWrite })}</div>
      ${activitySection(tk.activity)}
    </div>`);
    bindDrawer();
  }

  function customFieldInput(f, val) {
    const a = `data-custom="${f.key}"`;
    if (f.type === 'checkbox') return raw(`<input type="checkbox" ${a} ${val ? 'checked' : ''}>`);
    if (f.type === 'select') return html`<select class="input" ${raw(a)}>${selectOptions((f.options || []).map((o) => ({ value: o, label: o })), val, { empty: '–' })}</select>`;
    if (f.type === 'user') return html`<select class="input" ${raw(a)}>${userOptions(val)}</select>`;
    const type = { number: 'number', date: 'date', link: 'url' }[f.type] || 'text';
    return html`<input class="input" type="${type}" ${raw(a)} value="${Array.isArray(val) ? val.join(', ') : val ?? ''}">`;
  }

  function bindDrawer() {
    $$('[data-field]', box).forEach((inp) => {
      inp.addEventListener('change', () => {
        let val = inp.value;
        const f = inp.dataset.field;
        if (f === 'tags') val = val.split(',').map((s) => s.trim()).filter(Boolean);
        else if (f === 'estimateHours') val = val === '' ? null : Number(val);
        else if (val === '') val = null;
        if (f === 'title' && !val) { inp.value = tk.title; return; }
        save({ [f]: val });
      });
    });
    $$('[data-custom]', box).forEach((inp) => inp.addEventListener('change', () => save({ custom: { ...tk.custom, [inp.dataset.custom]: inp.type === 'checkbox' ? inp.checked : inp.value } })));
    $$('[data-rem]', box).forEach((c) => c.addEventListener('change', () => save({ reminders: $$('[data-rem]', box).filter((x) => x.checked).map((x) => Number(x.dataset.rem)) })));
    if (box.querySelector('#desc')) bindRte(box, 'desc', (v) => save({ description: v }));
    box.querySelector('[data-addcheck]')?.addEventListener('submit', async (e) => { e.preventDefault(); const v = e.target.text.value.trim(); if (!v) return; await api.post(`/api/tasks/${id}/checklist`, { text: v }).catch(toastError); changed = true; refresh(); });
    bindAttachments(box.querySelector('[data-attach]'), 'task', id, { brandId: tk.brandIds[0], onChange: () => { changed = true; refresh(); } });
    bindComments(box.querySelector('[data-comments-wrap]'), 'task', id, { onChange: () => { changed = true; refresh(); } });
  }

  async function onDrawerClick(e) {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'close') return closeDrawer();
    if (a === 'copy') { await navigator.clipboard?.writeText(`${location.origin}/tasks/${id}`).catch(() => {}); return toast('Link kopiert.'); }
    if (a === 'subscribe') { await api.post(`/api/tasks/${id}/subscribe`, { subscribed: !tk.subscribed }); return refresh(); }
    if (a === 'restore') { await api.post('/api/tasks/bulk', { ids: [id], action: 'restore' }); changed = true; return refresh(); }
    if (a === 'subtask') return quickAddTask({ parentId: id, brandId: tk.brandIds[0], campaignId: tk.campaignId, onCreated: () => { changed = true; refresh(); } });
    if (a === 'approval') return requestApproval('task', id, () => { changed = true; refresh(); });
    if (a === 'dep') return formModal({ title: 'Abhängigkeit hinzufügen', fields: html`<label class="field full"><span>Diese Aufgabe hängt ab von (Aufgaben-ID, z. B. AX-12)</span><input class="input" name="dependsOn" required></label>`, onSubmit: async (d) => { await api.post(`/api/tasks/${id}/dependencies`, d); changed = true; refresh(); } });
    if (a === 'link') return formModal({ title: 'Externen Link hinzufügen', fields: html`<label class="field full"><span>URL</span><input class="input" name="url" type="url" required placeholder="https://"></label><label class="field full"><span>Bezeichnung</span><input class="input" name="label"></label>`, onSubmit: async (d) => { await api.post(`/api/tasks/${id}/links`, d); refresh(); } });
    if (a === 'more') {
      return popover(e.target.closest('[data-act]'), html`<button class="menu-item" data-m="dup">${icon('copy', 'sm')} Duplizieren</button>
        <button class="menu-item" data-m="${tk.archivedAt ? 'unarchive' : 'archive'}">${icon('archive', 'sm')} ${tk.archivedAt ? 'Aus Archiv holen' : 'Archivieren'}</button>
        <button class="menu-item" data-m="fav">${icon('star', 'sm')} Zu Favoriten</button><div class="menu-sep"></div>
        <button class="menu-item" data-m="delete" style="color:var(--danger)">${icon('trash', 'sm')} In den Papierkorb</button>`, {
        align: 'right',
        onOpen: (p) => p.addEventListener('click', async (ev) => {
          const m = ev.target.closest('[data-m]')?.dataset.m; if (!m) return;
          closePopover();
          try {
            if (m === 'dup') { const c = await api.post(`/api/tasks/${id}/duplicate`); toast(`${c.ref} angelegt.`); changed = true; openTask(c.id, { onChange }); return; }
            if (m === 'fav') { await api.post('/api/favorites', { entityType: 'task', entityId: id, on: true }); toast('Zu Favoriten hinzugefügt.'); return; }
            if (m === 'delete' && !(await confirmDialog('Aufgabe in den Papierkorb verschieben?', { okLabel: 'In den Papierkorb', danger: true }))) return;
            await api.post('/api/tasks/bulk', { ids: [id], action: m }); changed = true;
            if (m === 'delete') { toast('In den Papierkorb verschoben.'); closeDrawer(); } else refresh();
          } catch (er) { toastError(er); }
        }),
      });
    }
    const pick = e.target.closest('[data-pick]')?.dataset.pick;
    if (pick === 'brands') return multiPicker(e.target.closest('[data-pick]'), brandMulti(), tk.brandIds, debounce((ids) => save({ brandIds: ids }), 500), { title: 'Marken' });
    if (pick === 'members') return multiPicker(e.target.closest('[data-pick]'), userMulti(), tk.memberIds, debounce((ids) => save({ memberIds: ids }), 500), { title: 'Beteiligte' });
    const chk = e.target.closest('[data-check]');
    if (chk) { await api.patch(`/api/checklist/${chk.dataset.check}`, { done: chk.checked }).catch(toastError); changed = true; return refresh(); }
    const dc = e.target.closest('[data-delcheck]');
    if (dc) { await api.del(`/api/checklist/${dc.dataset.delcheck}`).catch(toastError); return refresh(); }
    const dd = e.target.closest('[data-deldep]');
    if (dd) { e.stopPropagation(); await api.del(`/api/tasks/${id}/dependencies/${dd.dataset.deldep}`).catch(toastError); return refresh(); }
    const dl = e.target.closest('[data-dellink]');
    if (dl) { await api.del(`/api/task-links/${dl.dataset.dellink}`).catch(toastError); return refresh(); }
    const op = e.target.closest('[data-open]');
    if (op) return openTask(op.dataset.open, { onChange });
  }

  // Kampagnen/Events für Auswahlfelder (einmal pro Sitzung laden)
  box.addEventListener('click', onDrawerClick);
  if (!store._campaigns) { [store._campaigns, store._events] = await Promise.all([api.get('/api/campaigns').catch(() => []), api.get('/api/events').catch(() => [])]); }
  render();
}

export function invalidateLookups() { store._campaigns = null; store._events = null; }
