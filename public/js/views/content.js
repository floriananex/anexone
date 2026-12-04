// Redaktionskalender (Tag/Woche/Monat/Jahr), Content-Einträge, Later-Export-Workflow, Content-Ideen.
import { api } from '../api.js';
import { optLabel } from '../i18n.js';
import {
  html, raw, $$, icon, store, toast, toastError, brandById, opt, optsOf, selectOptions, brandOptions, emptyState, todayStr, fmtDate, dateOnly, avatar, statusPill, testBadge, popover, closePopover,
} from '../ui.js';
import { openRecord, recordPage, loadLookups } from './records.js';
import { requestApproval } from './common.js';
import { quickAddTask, openTask } from './tasks.js';
import { navigate } from '../app.js';

export const APPROVAL_STATES = [['draft', 'Entwurf'], ['in_progress', 'In Bearbeitung'], ['submitted', 'Zur Freigabe eingereicht'], ['in_review', 'In Prüfung'], ['changes_requested', 'Änderungen erforderlich'], ['approved', 'Freigegeben'], ['ready', 'Zur Veröffentlichung bereit'], ['published', 'Veröffentlicht']];
const APPROVAL_COLOR = { draft: '#8A94A6', in_progress: '#2F6FED', submitted: '#8E4EC6', in_review: '#8E4EC6', changes_requested: '#E5732B', approved: '#14946B', ready: '#0E8C7F', published: '#1F9D55' };
export const approvalPill = (s) => html`<span class="status-pill" style="background:${APPROVAL_COLOR[s] || '#8A94A6'}1F;color:${APPROVAL_COLOR[s] || '#8A94A6'}">${(APPROVAL_STATES.find(([k]) => k === s) || [, s])[1]}</span>`;

export const CONTENT_CFG = {
  title: 'Content-Eintrag', singular: 'Content-Eintrag', endpoint: 'content', type: 'content', newLabel: 'Content-Eintrag',
  fields: [
    { key: 'title', label: 'Titel', required: true, full: true }, { key: 'brandId', label: 'Marke', type: 'brand' },
    { key: 'platform', label: 'Plattform', type: 'select', kind: 'platform', empty: '–' }, { key: 'format', label: 'Format', type: 'select', kind: 'format', empty: '–' },
    { key: 'ownerId', label: 'Verantwortlich', type: 'user' }, { key: 'campaignId', label: 'Kampagne', type: 'campaign' },
    { key: 'productionStart', label: 'Produktionsstart', type: 'date' }, { key: 'internalDeadline', label: 'Interne Deadline', type: 'date' },
    { key: 'publishDate', label: 'Veröffentlichungsdatum', type: 'date' }, { key: 'publishTime', label: 'Uhrzeit', type: 'time' },
    { key: 'approvalStatus', label: 'Freigabestatus', type: 'select', options: APPROVAL_STATES },
    { key: 'publishStatus', label: 'Veröffentlichungsstatus', type: 'select', options: [['planned', 'Geplant'], ['scheduled', 'In Later eingeplant'], ['published', 'Veröffentlicht']] },
    { key: 'caption', label: 'Caption', type: 'textarea', rows: 5 }, { key: 'hashtags', label: 'Hashtags', type: 'textarea', rows: 2 },
    { key: 'laterUrl', label: 'Link zum Later-Beitrag', type: 'url', full: true, help: 'Direktlink zum geplanten Beitrag in Later (manuell, da keine offizielle Later-Schnittstelle verbunden ist).' },
  ],
  extraActions: (rec) => html`<button class="btn ghost sm" data-copy-caption>${icon('copy', 'sm')} Caption kopieren</button><button class="btn ghost sm" data-export>${icon('download', 'sm')} Für Later exportieren</button>`,
  afterDetail: (rec) => html`<div class="section-title"><span>Vorschau</span></div>
    <div class="card pad" style="max-width:420px"><div class="row">${(() => { const b = brandById(rec.brandId); return b ? html`<span class="brand-logo" style="background:${b.color};width:30px;height:30px;font-size:11px">${b.short}</span><strong>${b.name}</strong>` : ''; })()}
      <span class="grow"></span><span class="badge">${optLabel(opt('platform', rec.platform)) || 'Plattform'} · ${optLabel(opt('format', rec.format)) || 'Format'}</span></div>
      ${(rec.media || []).find((m) => /^image\//.test(m.mime)) ? html`<img src="/api/media/${rec.media.find((m) => /^image\//.test(m.mime)).id}/view" alt="" style="width:100%;border-radius:10px;margin-top:10px">` : html`<div class="file-thumb" style="border-radius:10px;margin-top:10px">${icon('image')}</div>`}
      <p style="white-space:pre-wrap;margin:10px 0 4px">${rec.caption || ''}</p><p class="small" style="color:var(--info);margin:0">${rec.hashtags || ''}</p>
      <div class="small faint" style="margin-top:8px">${rec.publishDate ? `${fmtDate(rec.publishDate)} ${rec.publishTime || ''}` : 'Kein Termin'}</div></div>
    <div class="section-title"><span>Freigabe</span>${store.me.role !== 'guest' ? html`<button class="btn ghost sm" data-approve>${icon('shield', 'sm')} Zur Freigabe einreichen</button>` : ''}</div>
    <div>${approvalPill(rec.approvalStatus)} ${(rec.approvals || []).map((a) => html`<a class="list-item" href="/approvals">${icon('shield', 'sm')}<span class="grow">${a.version_label}</span>${approvalPill(a.status)}<span class="small faint">${fmtDate(a.created_at)}</span></a>`)}</div>
    <div class="section-title"><span>Verknüpfte Aufgaben (${(rec.tasks || []).length})</span>${store.me.role !== 'guest' ? html`<button class="btn ghost sm" data-add-task>${icon('plus', 'sm')} Aufgabe</button>` : ''}</div>
    ${(rec.tasks || []).map((tk) => html`<div class="list-item" data-task="${tk.id}"><span class="ref">${tk.ref}</span><span class="grow truncate">${tk.title}</span>${statusPill(tk.status)}${avatar(tk.ownerId, 'sm')}</div>`)}`,
  bindDetail: (box, rec, reload) => {
    box.querySelector('[data-approve]')?.addEventListener('click', () => requestApproval('content', rec.id, reload));
    box.querySelector('[data-add-task]')?.addEventListener('click', () => quickAddTask({ brandId: rec.brandId, campaignId: rec.campaignId, contentId: rec.id, onCreated: reload }));
    box.querySelectorAll('[data-task]').forEach((r) => r.addEventListener('click', () => openTask(r.dataset.task, { onChange: reload })));
    box.querySelector('[data-copy-caption]')?.addEventListener('click', async () => { await navigator.clipboard?.writeText(`${rec.caption || ''}\n\n${rec.hashtags || ''}`.trim()); toast('Caption & Hashtags kopiert.'); });
    box.querySelector('[data-export]')?.addEventListener('click', (e) => laterExportMenu(e.currentTarget, [rec.id], rec));
  },
};

export function laterExportMenu(anchor, ids, rec) {
  popover(anchor, html`<div class="small faint" style="padding:6px 10px;max-width:320px">Später-Workflow ohne API: Inhalte strukturiert exportieren, Medien herunterladen und in Later einplanen.</div>
    <a class="menu-item" href="/api/content-export?format=csv&ids=${ids.join(',')}" download>${icon('table', 'sm')} CSV-Export (Excel-kompatibel)</a>
    ${rec ? html`${(rec.media || []).filter((m) => !m.external_url).map((m) => html`<a class="menu-item" href="/api/media/${m.id}/download" download>${icon('download', 'sm')} ${m.name}</a>`)}` : ''}
    <a class="menu-item" href="https://app.later.com" target="_blank" rel="noopener noreferrer">${icon('external', 'sm')} Later öffnen</a>`, { align: 'right', onOpen: (p) => p.addEventListener('click', () => setTimeout(closePopover, 50)) });
}

// ---------- Redaktionskalender ----------
export async function calendar(host, params, query, extra = {}) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  await loadLookups();
  let mode = localStorage.getItem('anex-cal-mode') || 'month';
  let cursor = query.date || todayStr();
  const filter = { brand: extra.brand || query.brand || '', platform: '', campaign: '' };
  let items = [];

  const range = () => {
    const d = new Date(cursor + 'T12:00:00Z');
    if (mode === 'day') return [cursor, cursor];
    if (mode === 'week') { const s = new Date(d); s.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); const e = new Date(s); e.setUTCDate(s.getUTCDate() + 6); return [s.toISOString().slice(0, 10), e.toISOString().slice(0, 10)]; }
    if (mode === 'year') return [`${cursor.slice(0, 4)}-01-01`, `${cursor.slice(0, 4)}-12-31`];
    const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); const s = new Date(first); s.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
    const e = new Date(s); e.setUTCDate(s.getUTCDate() + 41); return [s.toISOString().slice(0, 10), e.toISOString().slice(0, 10)];
  };
  async function load() {
    const [from, to] = range();
    items = await api.get('/api/content', { from, to, brand: filter.brand, platform: filter.platform, campaign: filter.campaign });
    draw();
  }
  const ev = (c) => { const b = brandById(c.brandId); return html`<div class="cal-ev" draggable="true" data-id="${c.id}" style="border-left-color:${b?.color || 'var(--navy)'};background:${b?.color || '#0B1F5C'}14" title="${c.title} · ${optLabel(opt('platform', c.platform))}">
    ${c.publishTime ? html`<span class="t">${c.publishTime}</span>` : ''}${c.title}</div>`; };
  const byDay = () => { const m = {}; items.forEach((c) => { const d = dateOnly(c.publishDate); if (d) (m[d] ||= []).push(c); }); return m; };
  const shift = (n) => { const d = new Date(cursor + 'T12:00:00Z'); if (mode === 'day') d.setUTCDate(d.getUTCDate() + n); if (mode === 'week') d.setUTCDate(d.getUTCDate() + 7 * n); if (mode === 'month') d.setUTCMonth(d.getUTCMonth() + n, 1); if (mode === 'year') d.setUTCFullYear(d.getUTCFullYear() + n); cursor = d.toISOString().slice(0, 10); load(); };
  const title = () => { const d = new Date(cursor + 'T12:00:00Z'); const f = (o) => new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', ...o }).format(d);
    return mode === 'day' ? f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : mode === 'week' ? `KW ${isoWeek(d)} · ${fmtDate(range()[0], { short: true })} – ${fmtDate(range()[1])}` : mode === 'year' ? f({ year: 'numeric' }) : f({ month: 'long', year: 'numeric' }); };

  function body() {
    const map = byDay();
    if (mode === 'month') {
      const [from] = range(); const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(from + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
      return html`<div class="cal"><div class="cal-head">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((x) => html`<div>${x}</div>`)}</div><div class="cal-grid">
        ${days.map((d) => html`<div class="cal-cell ${d.slice(0, 7) !== cursor.slice(0, 7) ? 'other' : ''} ${d === todayStr() ? 'today' : ''}" data-day="${d}"><div class="row" style="justify-content:space-between"><span class="n">${Number(d.slice(8))}</span><button class="btn ghost sm" data-add="${d}" aria-label="Eintrag am ${fmtDate(d)}" style="height:22px;padding:0 4px;opacity:.5">${icon('plus', 'sm')}</button></div>${(map[d] || []).map(ev)}</div>`)}</div></div>`;
    }
    if (mode === 'week') {
      const [from] = range(); const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(from + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
      return html`<div class="week-grid">${days.map((d) => html`<div class="week-col cal-cell ${d === todayStr() ? 'today' : ''}" data-day="${d}" style="border:1px solid var(--border)"><div class="row" style="justify-content:space-between"><strong class="small">${new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'))}</strong><button class="btn ghost sm" data-add="${d}">${icon('plus', 'sm')}</button></div>
        ${(map[d] || []).sort((a, b) => (a.publishTime || '').localeCompare(b.publishTime || '')).map(ev)}</div>`)}</div>`;
    }
    if (mode === 'day') {
      const list = map[cursor] || [];
      return html`<div class="card pad cal-cell" data-day="${cursor}" style="min-height:300px">${list.length ? list.sort((a, b) => (a.publishTime || '').localeCompare(b.publishTime || '')).map((c) => html`<div class="list-item" data-id="${c.id}"><strong style="width:50px">${c.publishTime || '–'}</strong><i class="brand-dot" style="background:${brandById(c.brandId)?.color}"></i><span class="grow">${c.title}</span><span class="badge">${optLabel(opt('platform', c.platform))} · ${optLabel(opt('format', c.format))}</span>${approvalPill(c.approvalStatus)}${avatar(c.ownerId, 'sm')}</div>`) : emptyState('Keine Veröffentlichungen an diesem Tag.', 'calendar')}
        <button class="btn sm" data-add="${cursor}" style="margin-top:10px">${icon('plus', 'sm')} Eintrag</button></div>`;
    }
    const y = cursor.slice(0, 4);
    return html`<div class="year-grid">${Array.from({ length: 12 }, (_, m) => { const mm = String(m + 1).padStart(2, '0'); const list = items.filter((c) => dateOnly(c.publishDate).slice(0, 7) === `${y}-${mm}`);
      return html`<div class="card pad" data-month="${y}-${mm}-01" style="cursor:pointer"><div class="row" style="justify-content:space-between"><strong>${new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' }).format(new Date(`${y}-${mm}-15T12:00:00Z`))}</strong><span class="badge">${list.length}</span></div>
        <div class="row wrap" style="gap:4px;margin-top:8px">${store.brands.map((b) => { const n = list.filter((c) => c.brandId === b.id).length; return n ? html`<span class="badge"><i class="d" style="background:${b.color}"></i>${b.short} ${n}</span>` : ''; })}</div></div>`; })}</div>`;
  }

  function draw() {
    el.innerHTML = String(html`${extra.embedded ? '' : html`<div class="page-head"><div><h1>Redaktionskalender</h1><p>Markenübergreifende Content-Planung für Instagram, Facebook, TikTok, LinkedIn, YouTube und weitere Plattformen.</p></div>
      <div class="row"><button class="btn" data-export-range>${icon('download', 'sm')} Export für Later</button><button class="btn primary" data-add="${cursor}">${icon('plus', 'sm')} Content-Eintrag</button></div></div>`}
      <div class="toolbar"><div class="btn-group">${[['day', 'Tag'], ['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr']].map(([k, l]) => html`<button class="${mode === k ? 'active' : ''}" data-mode="${k}">${l}</button>`)}</div>
        <button class="btn sm" data-shift="-1" aria-label="Zurück">${icon('chevronLeft', 'sm')}</button><button class="btn sm" data-today>Heute</button><button class="btn sm" data-shift="1" aria-label="Vor">${icon('chevronRight', 'sm')}</button>
        <h2 style="margin:0 8px">${title()}</h2><span class="grow"></span>
        ${extra.brand ? '' : html`<select class="input sm" data-f="brand">${brandOptions(filter.brand, 'Alle Marken')}</select>`}
        <select class="input sm" data-f="platform"><option value="">Alle Plattformen</option>${selectOptions(optsOf('platform'), filter.platform)}</select>
        <select class="input sm" data-f="campaign"><option value="">Alle Kampagnen</option>${selectOptions((store._campaigns || []).map((c) => ({ value: c.id, label: c.name })), filter.campaign)}</select></div>
      ${extra.embedded ? html`<div class="row" style="justify-content:flex-end;margin:-6px 0 10px"><button class="btn primary sm" data-add="${cursor}">${icon('plus', 'sm')} Content-Eintrag</button></div>` : ''}
      ${body()}
      <div class="row wrap small faint" style="margin-top:10px;gap:12px">${store.brands.map((b) => html`<span class="row" style="gap:5px"><i class="brand-dot" style="background:${b.color}"></i>${b.name}</span>`)}</div>`);
  }

  el.addEventListener('click', (e) => {
    const m = e.target.closest('[data-mode]'); if (m) { mode = m.dataset.mode; localStorage.setItem('anex-cal-mode', mode); return load(); }
    const s = e.target.closest('[data-shift]'); if (s) return shift(Number(s.dataset.shift));
    if (e.target.closest('[data-today]')) { cursor = todayStr(); return load(); }
    const mo = e.target.closest('[data-month]'); if (mo) { cursor = mo.dataset.month; mode = 'month'; return load(); }
    const a = e.target.closest('[data-add]'); if (a) return openRecord({ ...CONTENT_CFG, defaults: { publishDate: a.dataset.add, brandId: filter.brand || null, ownerId: store.me.id, approvalStatus: 'draft', publishStatus: 'planned' } }, null, load);
    if (e.target.closest('[data-export-range]')) return laterExportMenu(e.target.closest('[data-export-range]'), items.map((i) => i.id));
    const it = e.target.closest('[data-id]'); if (it) return openRecord(CONTENT_CFG, it.dataset.id, load);
  });
  el.addEventListener('change', (e) => { if (e.target.matches('[data-f]')) { filter[e.target.dataset.f] = e.target.value; load(); } });
  // Drag & Drop: Veröffentlichungsdatum verschieben
  let drag = null;
  el.addEventListener('dragstart', (e) => { const c = e.target.closest('[data-id]'); if (c) { drag = c.dataset.id; e.dataTransfer.setData('text/plain', drag); } });
  el.addEventListener('dragover', (e) => { const d = e.target.closest('[data-day]'); if (d && drag) { e.preventDefault(); $$('.drop', el).forEach((x) => x.classList.remove('drop')); d.classList.add('drop'); } });
  el.addEventListener('drop', async (e) => { const d = e.target.closest('[data-day]'); if (!d || !drag) return; e.preventDefault(); const id = drag; drag = null; try { await api.patch(`/api/content/${id}`, { publishDate: d.dataset.day }); toast('Termin verschoben.'); load(); } catch (er) { toastError(er); } });
  await load();
  if (query.open) openRecord(CONTENT_CFG, query.open, load);
}
function isoWeek(d) { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t - y) / 86400000 + 1) / 7); }

// ---------- Content-Ideen ----------
const IDEA_KINDS = [['idea', 'Spontane Idee'], ['trend', 'Trend-Recherche'], ['reference', 'Referenzvideo'], ['inspiration', 'Inspirationsbild'], ['hook', 'Hook'], ['caption', 'Caption'], ['script', 'Skript'], ['prompt', 'KI-Prompt'], ['format', 'Wiederkehrendes Format'], ['seasonal', 'Saisonale Idee']];
export const IDEA_CFG = {
  title: 'Content-Ideen', singular: 'Idee', endpoint: 'ideas', type: 'idea', newLabel: 'Idee', archivable: false, icon: 'bulb',
  sub: 'Ideen, Trends, Hooks, Skripte und KI-Prompts sammeln – und mit einem Klick in Aufgaben, Kampagnen oder Kalendereinträge umwandeln.',
  fields: [
    { key: 'title', label: 'Titel', required: true, full: true }, { key: 'kind', label: 'Art', type: 'select', options: IDEA_KINDS }, { key: 'brandId', label: 'Marke', type: 'brand' },
    { key: 'platform', label: 'Plattform', type: 'select', kind: 'platform', empty: '–' }, { key: 'campaignId', label: 'Kampagne', type: 'campaign' },
    { key: 'url', label: 'Link (Referenz, Social-Media-Post …)', type: 'url', full: true }, { key: 'body', label: 'Inhalt / Notizen', type: 'textarea', rows: 6 },
    { key: 'favorite', label: 'Favorit', type: 'checkbox', checkLabel: 'Als Favorit markieren' },
  ],
  filters: [{ key: 'kind', label: 'Alle Arten', options: IDEA_KINDS }],
  columns: [['title', 'Titel', (r) => html`${r.favorite ? icon('star', 'sm') : ''} ${r.title}`], ['kind', 'Art'], ['brandId', 'Marke'], ['platform', 'Plattform'], ['convertedTo', 'Umgewandelt', (r) => (r.convertedTo ? html`<span class="badge">${r.convertedTo.split(':')[0]}</span>` : '')], ['createdAt', 'Erstellt', (r) => fmtDate(r.createdAt)]],
  extraActions: () => html`<button class="btn ghost sm" data-convert="task">${icon('checkSquare', 'sm')} → Aufgabe</button><button class="btn ghost sm" data-convert="content">${icon('calendar', 'sm')} → Kalender</button><button class="btn ghost sm" data-convert="campaign">${icon('flag', 'sm')} → Kampagne</button>`,
  bindDetail: (box, rec) => box.querySelectorAll('[data-convert]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const r = await api.post(`/api/ideas/${rec.id}/convert`, { to: b.dataset.convert });
      toast('Umgewandelt.');
      store._campaigns = null;
      if (r.type === 'task') { navigate('/tasks/all'); openTask(r.id); } else if (r.type === 'content') navigate(`/calendar?open=${r.id}`); else navigate(`/campaigns/${r.id}`);
    } catch (e) { toastError(e); }
  })),
};
export const ideas = (host, p, q) => recordPage(host, IDEA_CFG, q);
