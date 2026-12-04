// UI-Bausteine: sicheres HTML-Templating, Icons, Toasts, Modals, Drawer, Popover, Formatierung.
import { t, optLabel, getLang } from './i18n.js';

// ---------- Sicheres Templating ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s ?? ''));
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < vals.length) {
      const v = vals[i];
      if (v instanceof Raw) out += v.s;
      else if (Array.isArray(v)) out += v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('');
      else if (v === false || v === null || v === undefined) out += '';
      else out += esc(v);
    }
  });
  return new Raw(out);
}
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

// ---------- Icons (eigene, einheitliche Linien-Icons im Stil von Lucide) ----------
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  checkSquare: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="17" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  flag: '<path d="M4 21V4M4 4h12l-2 4 2 4H4"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-1.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  template: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  wallet: '<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/><path d="M21 11h-5a2 2 0 0 0 0 4h5z"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  gauge: '<path d="M12 14 16 9"/><path d="M3.3 17a9 9 0 1 1 17.4 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sidebar: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>', chevronRight: '<path d="m9 18 6-6-6-6"/>', chevronDown: '<path d="m6 9 6 6 6-6"/>',
  kanban: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 7v7M12 7v4M16 7v10"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  timeline: '<path d="M3 6h10M7 12h12M5 18h8"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  userX: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 8l5 5M22 8l-5 5"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  play: '<path d="m6 4 14 8-14 8z"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  plug: '<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  video: '<rect x="2" y="5" width="14" height="14" rx="2"/><path d="m22 8-6 4 6 4z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  filter: '<path d="M3 4h18l-7 8.5V19l-4 2v-8.5z"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  coffee: '<path d="M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2"/>',
};
export const icon = (name, cls = '') => raw(`<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || P.file}</svg>`);

// ---------- Formatierung (Europe/Berlin, deutsches Format) ----------
const TZ = 'Europe/Berlin';
const loc = () => (getLang() === 'en' ? 'en-GB' : 'de-DE');
export const todayStr = () => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(new Date());
export const dateOnly = (s) => (s ? String(s).slice(0, 10) : '');
export function fmtDate(s, opts = {}) {
  if (!s) return '';
  const d = new Date(String(s).length === 10 ? s + 'T12:00:00Z' : s);
  return new Intl.DateTimeFormat(loc(), { timeZone: TZ, day: '2-digit', month: '2-digit', year: opts.short ? undefined : 'numeric', ...opts.fmt }).format(d);
}
export function fmtDateTime(s) {
  if (!s) return '';
  return new Intl.DateTimeFormat(loc(), { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(s));
}
export function relTime(s) {
  const diff = (Date.now() - new Date(s).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(loc(), { numeric: 'auto' });
  if (diff < 60) return rtf.format(-Math.round(diff), 'second');
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (diff < 86400 * 30) return rtf.format(-Math.round(diff / 86400), 'day');
  return fmtDate(s);
}
export function daysFromToday(s) {
  if (!s) return null;
  return Math.round((Date.parse(dateOnly(s) + 'T12:00:00Z') - Date.parse(todayStr() + 'T12:00:00Z')) / 86400000);
}
export function dueLabel(s) {
  const d = daysFromToday(s);
  if (d === null) return '';
  if (d === 0) return getLang() === 'en' ? 'Today' : 'Heute';
  if (d === 1) return getLang() === 'en' ? 'Tomorrow' : 'Morgen';
  if (d === -1) return getLang() === 'en' ? 'Yesterday' : 'Gestern';
  return fmtDate(s, { short: true });
}
export const money = (n, cur = 'EUR') => (n == null ? '–' : new Intl.NumberFormat(loc(), { style: 'currency', currency: cur || 'EUR' }).format(n));
export const fileSize = (b) => (b == null ? '' : b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`);
export const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';
export const fmtTimecode = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- Toast ----------
export function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 6000 : 3200);
}
export const toastError = (e) => toast(e?.message || String(e), 'error');

// ---------- Modal ----------
const stack = [];
export function closeTop() { const top = stack.pop(); if (top) top.close(); return !!top; }
export function modal({ title, body, foot, wide = false, onOpen, cls = '' }) {
  const overlay = document.createElement('div');
  overlay.className = 'overlay top';
  const box = document.createElement('div');
  box.className = `modal ${wide ? 'wide' : ''} ${cls}`;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.innerHTML = String(html`${title ? html`<div class="modal-head"><h2>${title}</h2><button class="icon-btn" data-close aria-label="Schließen">${icon('x')}</button></div>` : ''}
    <div class="modal-body">${body}</div>${foot ? html`<div class="modal-foot">${foot}</div>` : ''}`);
  const prevFocus = document.activeElement;
  const entry = {
    el: box,
    close() { overlay.remove(); box.remove(); const i = stack.indexOf(entry); if (i >= 0) stack.splice(i, 1); prevFocus?.focus?.(); entry.onClose?.(); },
  };
  overlay.addEventListener('click', () => entry.close());
  box.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) entry.close(); });
  document.body.append(overlay, box);
  stack.push(entry);
  onOpen?.(box, entry);
  setTimeout(() => (box.querySelector('[autofocus]') || box.querySelector('input, select, textarea, button:not([data-close])'))?.focus(), 30);
  return entry;
}

export function confirmDialog(message, { okLabel = 'Bestätigen', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title: 'Bitte bestätigen', body: html`<p style="margin:0">${message}</p>`,
      foot: html`<button class="btn" data-close>${t('Abbrechen')}</button><button class="btn ${danger ? 'primary' : 'navy'}" data-ok>${okLabel}</button>`,
      onOpen: (el, entry) => el.querySelector('[data-ok]').addEventListener('click', () => { done = true; entry.close(); resolve(true); }),
    });
    m.onClose = () => { if (!done) resolve(false); };
  });
}

// Formular-Modal: liefert Objekt aus FormData (Checkboxen → boolean, Mehrfachauswahl → Array)
export function formModal({ title, fields, submitLabel = t('Speichern'), wide, onSubmit }) {
  return modal({
    title, wide,
    body: html`<form class="form-grid" id="modal-form" novalidate>${fields}</form>`,
    foot: html`<button class="btn" data-close type="button">${t('Abbrechen')}</button><button class="btn primary" type="submit" form="modal-form">${submitLabel}</button>`,
    onOpen: (el, entry) => {
      const form = el.querySelector('form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = readForm(form);
        const btn = el.querySelector('button[type=submit]');
        btn.disabled = true;
        try { await onSubmit(data, entry); entry.close(); } catch (err) { toastError(err); } finally { btn.disabled = false; }
      });
    },
  });
}
export function readForm(form) {
  const data = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') { if (el.dataset.multi) { (data[el.name] ||= []); if (el.checked) data[el.name].push(el.value); } else data[el.name] = el.checked; }
    else if (el.multiple) data[el.name] = [...el.selectedOptions].map((o) => o.value);
    else if (el.type === 'number') data[el.name] = el.value === '' ? null : Number(el.value);
    else data[el.name] = el.value;
  }
  return data;
}

// ---------- Drawer (seitliches Detailpanel) ----------
let drawerEntry = null;
export function openDrawer(render, { onClose } = {}) {
  closeDrawer();
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  const box = document.createElement('aside');
  box.className = 'drawer';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  document.body.append(overlay, box);
  drawerEntry = { el: box, overlay, onClose, close: closeDrawer };
  overlay.addEventListener('click', closeDrawer);
  render(box);
  return drawerEntry;
}
export function closeDrawer() {
  if (!drawerEntry) return false;
  const d = drawerEntry; drawerEntry = null;
  d.overlay.remove(); d.el.remove(); d.onClose?.();
  return true;
}
export const drawerOpen = () => !!drawerEntry;

// ---------- Popover-Menü ----------
let pop = null;
export function closePopover() { if (pop) { pop.remove(); pop = null; document.removeEventListener('mousedown', outside, true); } }
function outside(e) { if (pop && !pop.contains(e.target)) closePopover(); }
export function popover(anchor, content, { onOpen, align = 'left' } = {}) {
  closePopover();
  pop = document.createElement('div');
  pop.className = 'popover';
  pop.innerHTML = String(content);
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  let left = align === 'right' ? r.right - w : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  let top = r.bottom + 6;
  if (top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 6);
  pop.style.left = `${left}px`; pop.style.top = `${top}px`;
  setTimeout(() => document.addEventListener('mousedown', outside, true));
  onOpen?.(pop);
  return pop;
}

// ---------- Fachliche Darstellungs-Helfer ----------
export const store = { me: null, brands: [], allBrands: [], options: {}, users: [], workspace: {}, unread: 0 };
export const brandById = (id) => (store.allBrands || store.brands).find((b) => b.id === id);
export const userById = (id) => store.users.find((u) => u.id === id);
export const opt = (kind, key) => (store.options[kind] || []).find((o) => o.key === key);
export const optsOf = (kind, { includeArchived = false } = {}) => (store.options[kind] || []).filter((o) => includeArchived || !o.archived);

const AV_COLORS = ['#0B1F5C', '#D7000F', '#1E5AA8', '#0E8C7F', '#8A5A3C', '#6B4FA0', '#E5732B'];
export function avatar(userOrId, size = '') {
  const u = typeof userOrId === 'string' ? userById(userOrId) : userOrId;
  if (!u) return html`<span class="avatar ${size}" style="background:var(--surface-3);color:var(--text-3)" title="Nicht zugewiesen">${icon('user', 'sm')}</span>`;
  const name = u.name || `${u.firstName || ''} ${u.lastName || ''}`;
  const color = AV_COLORS[[...(u.id || name)].reduce((s, c) => s + c.charCodeAt(0), 0) % AV_COLORS.length];
  if (u.avatarMediaId) return html`<span class="avatar ${size}" title="${name}"><img src="/api/media/${u.avatarMediaId}/view" alt=""></span>`;
  return html`<span class="avatar ${size}" style="background:${color}" title="${name}">${initials(name)}</span>`;
}
export function brandLogo(b, size = '') {
  if (!b) return '';
  if (b.logoMediaId || b.logo_media_id) return html`<span class="brand-logo ${size}" style="background:${b.color}"><img src="/api/media/${b.logoMediaId || b.logo_media_id}/view" alt="${b.name}"></span>`;
  return html`<span class="brand-logo ${size}" style="background:${b.color}" aria-hidden="true">${b.short || initials(b.name)}</span>`;
}
export function brandBadges(ids = []) {
  return html`${ids.map((id) => { const b = brandById(id); return b ? html`<span class="badge" title="${b.name}"><i class="d" style="background:${b.color}"></i>${b.short || b.name}</span>` : ''; })}`;
}
export function statusPill(key, kind = 'task_status') {
  const o = opt(kind, key);
  const c = o?.color || '#8A94A6';
  return html`<span class="status-pill" style="background:${c}1F;color:${c}"><i class="d" style="width:7px;height:7px;border-radius:99px;background:${c};display:inline-block"></i>${o ? optLabel(o) : key}</span>`;
}
export function prioBadge(key) {
  const o = opt('priority', key);
  if (!o) return '';
  const bars = { urgent: 4, high: 3, normal: 2, low: 1 }[key] || 2;
  return html`<span class="prio" style="color:${o.color}" title="${optLabel(o)}"><svg class="i sm" viewBox="0 0 24 24">${raw([0, 1, 2, 3].map((i) => `<rect x="${3 + i * 5}" y="${18 - i * 4}" width="3" height="${3 + i * 4}" rx="1" fill="${i < bars ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.2"/>`).join(''))}</svg>${optLabel(o)}</span>`;
}
export function dueBadge(s, done = false) {
  if (!s) return '';
  const d = daysFromToday(s);
  const cls = done ? '' : d < 0 ? 'overdue' : d === 0 ? 'today' : '';
  return html`<span class="due ${cls}" title="${fmtDate(s)}">${icon('calendar', 'sm')} ${dueLabel(s)}</span>`;
}
export const testBadge = (x) => (x ? html`<span class="badge test" title="Fiktive Testdaten">${t('Testdaten')}</span>` : '');
export const emptyState = (text, ic = 'inbox') => html`<div class="empty">${icon(ic)}<div>${text}</div></div>`;

export function selectOptions(list, selected, { empty } = {}) {
  return html`${empty !== undefined ? html`<option value="">${empty}</option>` : ''}${list.map((o) => html`<option value="${o.value ?? o.key ?? o.id}" ${String(o.value ?? o.key ?? o.id) === String(selected ?? '') ? raw('selected') : ''}>${o.label ?? optLabel(o) ?? o.name}</option>`)}`;
}
export const userOptions = (selected, empty = '– niemand –') => selectOptions(store.users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name })), selected, { empty });
export const brandOptions = (selected, empty = '– keine Marke –') => selectOptions(store.brands.map((b) => ({ value: b.id, label: b.name })), selected, { empty });

export function debounce(fn, ms = 250) { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; }

// Text mit @Erwähnungen sicher hervorheben
export function renderMentions(text) {
  const names = store.users.flatMap((u) => [`${u.firstName} ${u.lastName}`, `${u.firstName}.${u.lastName}`, u.firstName]).filter(Boolean)
    .sort((a, b) => b.length - a.length).map((n) => esc(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!names.length) return raw(esc(text));
  const re = new RegExp(`@(${names.join('|')})(?![\\p{L}])`, 'giu');
  return raw(esc(text).replace(re, (m) => `<span class="mention">${m}</span>`));
}
