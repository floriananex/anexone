// Generische Modulseiten (Tabelle + Detailpanel mit Formular, Anhängen, Kommentaren) für Kontakte, Tools, Rechnungen, Wissen, Ideen.
import { api } from '../api.js';
import { optLabel } from '../i18n.js';
import {
  html, raw, $$, icon, store, toast, toastError, confirmDialog, openDrawer, closeDrawer, emptyState, selectOptions, userOptions, brandOptions, optsOf, opt,
  brandById, userById, testBadge, fmtDate, dateOnly, money, debounce, readForm, avatar,
} from '../ui.js';
import { attachmentsSection, bindAttachments, commentsSection, bindComments, activitySection, rteHtml, bindRte } from './common.js';

// Feldtypen: text, textarea, html, date, number, select(options|kind), user, brand, campaign, event, checkbox, url, email
export function fieldInput(f, val) {
  const name = f.key;
  const req = f.required ? raw('required') : '';
  switch (f.type) {
    case 'textarea': return html`<textarea class="input" name="${name}" rows="${f.rows || 4}" ${req}>${val ?? ''}</textarea>`;
    case 'html': return rteHtml(`rte-${name}`, val);
    case 'date': return html`<input class="input" type="date" name="${name}" value="${dateOnly(val)}" ${req}>`;
    case 'time': return html`<input class="input" type="time" name="${name}" value="${val ?? ''}">`;
    case 'number': return html`<input class="input" type="number" step="${f.step || 'any'}" name="${name}" value="${val ?? ''}" ${req}>`;
    case 'checkbox': return html`<label class="check"><input type="checkbox" name="${name}" ${val ? raw('checked') : ''}> ${f.checkLabel || 'Ja'}</label>`;
    case 'user': return html`<select class="input" name="${name}">${userOptions(val)}</select>`;
    case 'brand': return html`<select class="input" name="${name}">${brandOptions(val)}</select>`;
    case 'campaign': return html`<select class="input" name="${name}">${selectOptions((store._campaigns || []).map((c) => ({ value: c.id, label: c.name })), val, { empty: '–' })}</select>`;
    case 'event': return html`<select class="input" name="${name}">${selectOptions((store._events || []).map((c) => ({ value: c.id, label: c.title })), val, { empty: '–' })}</select>`;
    case 'select': return html`<select class="input" name="${name}">${selectOptions(f.kind ? optsOf(f.kind) : f.options.map(([v, l]) => ({ value: v, label: l })), val, f.empty !== undefined ? { empty: f.empty } : {})}</select>`;
    default: return html`<input class="input" type="${f.type || 'text'}" name="${name}" value="${val ?? ''}" ${req} placeholder="${f.placeholder || ''}">`;
  }
}
export function formFields(fields, rec = {}) {
  return html`${fields.map((f) => html`<label class="field ${f.full || ['textarea', 'html'].includes(f.type) ? 'full' : ''}"><span>${f.label}${f.required ? ' *' : ''}</span>${fieldInput(f, rec[f.key] ?? f.default)}${f.help ? html`<div class="help">${f.help}</div>` : ''}</label>`)}`;
}
export function collect(form, fields) {
  const raw0 = readForm(form);
  const out = {};
  for (const f of fields) {
    if (f.type === 'html') { out[f.key] = form.querySelector(`#rte-${f.key}`).innerHTML; continue; }
    let v = raw0[f.key];
    if (v === '' && !['text', 'textarea', 'url', 'email', undefined].includes(f.type)) v = null;
    if (f.type === 'url' && v === '') v = null;
    out[f.key] = v;
  }
  return out;
}

export async function loadLookups() {
  if (!store._campaigns) [store._campaigns, store._events] = await Promise.all([api.get('/api/campaigns').catch(() => []), api.get('/api/events').catch(() => [])]);
}

export function display(f, rec) {
  const v = rec[f.key];
  if (v == null || v === '') return html`<span class="faint">–</span>`;
  switch (f.type) {
    case 'date': return fmtDate(v);
    case 'user': return html`<span class="row">${avatar(v, 'sm')} ${userById(v)?.name || ''}</span>`;
    case 'brand': { const b = brandById(v); return b ? html`<span class="badge"><i class="d" style="background:${b.color}"></i>${b.name}</span>` : ''; }
    case 'select': return f.kind ? optLabel(opt(f.kind, v)) || v : (f.options.find(([k]) => k === v) || [, v])[1];
    case 'checkbox': return v ? 'Ja' : 'Nein';
    case 'money': return money(v, rec.currency);
    case 'url': return html`<a href="${v}" target="_blank" rel="noopener noreferrer">${icon('external', 'sm')}</a>`;
    default: return String(v);
  }
}

/**
 * cfg: { title, sub, endpoint, type, fields, columns:[[key,label,render?]], filters:[{key,label,options}], newLabel, defaults, extraActions(rec), afterDetail(rec) }
 */
export async function recordPage(host, cfg, query = {}) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  await loadLookups();
  const filter = { q: '', ...(cfg.initialFilter || {}) };
  let rows = [];
  let showArchived = false;
  async function load() {
    try { rows = await api.get(`/api/${cfg.endpoint}`, { ...filter, archived: showArchived ? '1' : undefined }); } catch (e) { el.innerHTML = String(html`<div class="alert">${e.message}</div>`); return; }
    draw();
  }
  function draw() {
    el.innerHTML = String(html`${cfg.embedded ? '' : html`<div class="page-head"><div><h1>${cfg.title}</h1>${cfg.sub ? html`<p>${cfg.sub}</p>` : ''}</div>
      <div class="row">${cfg.headerExtra ? cfg.headerExtra() : ''}${store.me.role !== 'guest' ? html`<button class="btn primary" data-new>${icon('plus', 'sm')} ${cfg.newLabel || 'Neu'}</button>` : ''}</div></div>`}
      ${cfg.embedded && store.me.role !== 'guest' ? html`<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn primary sm" data-new>${icon('plus', 'sm')} ${cfg.newLabel || 'Neu'}</button></div>` : ''}
      ${cfg.top ? cfg.top(rows) : ''}
      <div class="toolbar"><input class="input sm" data-q placeholder="Suchen …" value="${filter.q}" style="width:240px">
        ${(cfg.filters || []).map((f) => html`<select class="input sm" data-f="${f.key}"><option value="">${f.label}</option>${selectOptions(f.kind ? optsOf(f.kind) : f.options.map(([v, l]) => ({ value: v, label: l })), filter[f.key])}</select>`)}
        ${!cfg.noBrandFilter && !cfg.initialFilter?.brand ? html`<select class="input sm" data-f="brand">${brandOptions(filter.brand, 'Alle Marken')}</select>` : ''}
        ${cfg.archivable === false ? '' : html`<label class="check small"><input type="checkbox" data-arch ${showArchived ? raw('checked') : ''}> Archiv anzeigen</label>`}
        ${cfg.toolbarExtra ? cfg.toolbarExtra(rows) : ''}<span class="grow"></span><span class="small faint">${rows.length} Einträge</span></div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr>${cfg.columns.map(([, l]) => html`<th>${l}</th>`)}</tr></thead><tbody>
        ${rows.map((r) => html`<tr data-id="${r.id}">${cfg.columns.map(([k, , fn], i) => html`<td ${i === 0 ? raw('style="font-weight:550"') : ''}>${fn ? fn(r) : display(cfg.fields.find((f) => f.key === k) || { key: k }, r)}${i === 0 ? testBadge(r.isTest) : ''}</td>`)}</tr>`)}</tbody></table></div>`
        : emptyState(cfg.empty || 'Noch keine Einträge.', cfg.icon || 'inbox')}`);
  }
  el.addEventListener('input', debounce((e) => { if (e.target.matches('[data-q]')) { filter.q = e.target.value; load().then(() => { const q = el.querySelector('[data-q]'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }); } }, 300));
  el.addEventListener('change', (e) => {
    if (e.target.matches('[data-f]')) { filter[e.target.dataset.f] = e.target.value; load(); }
    if (e.target.matches('[data-arch]')) { showArchived = e.target.checked; load(); }
  });
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-new]')) return openRecord(cfg, null, load);
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-id]'); if (tr) openRecord(cfg, tr.dataset.id, load);
  });
  await load();
  if (query.open) openRecord(cfg, query.open, load);
  return { reload: load };
}

export async function openRecord(cfg, id, onChange) {
  let rec = id ? await api.get(`/api/${cfg.endpoint}/${id}`).catch((e) => { toastError(e); return null; }) : { ...(cfg.defaults || {}) };
  if (id && !rec) return;
  const canWrite = store.me.role !== 'guest';
  const drawer = openDrawer(() => {});
  const box = drawer.el;
  const render = () => {
    box.innerHTML = String(html`<div class="drawer-head"><strong>${id ? cfg.singular || cfg.title : `${cfg.newLabel || 'Neu'}`}</strong>${testBadge(rec.isTest)}<span class="grow"></span>
      ${id && cfg.extraActions ? cfg.extraActions(rec) : ''}
      ${id && canWrite ? html`<button class="btn ghost sm" data-life="${rec.archivedAt ? 'unarchive' : 'archive'}">${icon('archive', 'sm')} ${rec.archivedAt ? 'Aus Archiv' : 'Archivieren'}</button><button class="btn ghost sm danger" data-life="delete">${icon('trash', 'sm')}</button>` : ''}
      <button class="icon-btn" data-close-drawer>${icon('x')}</button></div>
      <div class="drawer-body"><form class="form-grid" id="rec-form">${formFields(cfg.fields, rec)}
        ${canWrite ? html`<div class="full row" style="justify-content:flex-end"><button class="btn primary">${id ? 'Speichern' : 'Anlegen'}</button></div>` : ''}</form>
        ${id && cfg.afterDetail ? cfg.afterDetail(rec) : ''}
        ${id ? html`<div data-attach>${attachmentsSection(cfg.type, id, rec.media || [], { canWrite, brandId: rec.brandId })}</div><div data-cw>${commentsSection(rec.comments || [], { canWrite })}</div>${activitySection(rec.activity || [])}` : ''}</div>`);
    const form = box.querySelector('#rec-form');
    if (!canWrite) $$('input,select,textarea', form).forEach((i) => { i.disabled = true; });
    cfg.fields.filter((f) => f.type === 'html').forEach((f) => { if (canWrite) bindRte(box, `rte-${f.key}`, () => {}); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = collect(form, cfg.fields);
        if (cfg.beforeSave) cfg.beforeSave(data);
        const saved = id ? await api.patch(`/api/${cfg.endpoint}/${id}`, data) : await api.post(`/api/${cfg.endpoint}`, data);
        toast(id ? 'Gespeichert.' : 'Angelegt.');
        store._campaigns = null; store._events = null;
        onChange?.();
        if (!id) { closeDrawer(); openRecord(cfg, saved.id, onChange); } else { rec = await api.get(`/api/${cfg.endpoint}/${id}`); render(); }
      } catch (er) { toastError(er); }
    });
    if (id) {
      const reload = async () => { rec = await api.get(`/api/${cfg.endpoint}/${id}`); render(); };
      bindAttachments(box.querySelector('[data-attach]'), cfg.type, id, { brandId: rec.brandId, onChange: reload });
      bindComments(box.querySelector('[data-cw]'), cfg.type, id, { onChange: reload });
      cfg.bindDetail?.(box, rec, reload);
    }
  };
  box.addEventListener('click', async (e) => {
    if (e.target.closest('[data-close-drawer]')) return closeDrawer();
    const l = e.target.closest('[data-life]');
    if (l) {
      const a = l.dataset.life;
      if (a === 'delete' && !(await confirmDialog('In den Papierkorb verschieben? Wiederherstellung ist dort möglich.', { okLabel: 'In den Papierkorb', danger: true }))) return;
      try { await api.post(`/api/${cfg.endpoint}/${id}/${a}`); toast('Erledigt.'); closeDrawer(); onChange?.(); } catch (er) { toastError(er); }
    }
  });
  render();
}
