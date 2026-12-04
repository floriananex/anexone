// ANEX ONE – Anwendungsrahmen: Anmeldung, Navigation, Topbar, Routing, Suche, Quick Add, Tastaturkürzel.
import { api } from './api.js';
import { t, setLang, getLang } from './i18n.js';
import {
  html, raw, $, $$, icon, store, toast, toastError, modal, closeTop, closeDrawer, drawerOpen, popover, closePopover,
  avatar, brandById, relTime, debounce, esc, readForm, fmtDate,
} from './ui.js';
import * as views from './views/index.js';
import { openTask, quickAddTask } from './views/tasks.js';

const root = document.getElementById('root');

// ---------- Navigation (Schlüssel bleiben stabil, Bezeichnungen sind konfigurierbar) ----------
export const NAV = [
  { group: 'Workspace', items: [
    ['dashboard', 'Dashboard', '/', 'home'], ['my-tasks', 'Meine Aufgaben', '/tasks/mine', 'checkSquare'], ['all-tasks', 'Alle Aufgaben', '/tasks/all', 'list'],
    ['inbox', 'Posteingang', '/inbox', 'inbox'], ['calendar', 'Redaktionskalender', '/calendar', 'calendar'], ['campaigns', 'Kampagnen', '/campaigns', 'flag'],
    ['ideas', 'Content-Ideen', '/ideas', 'bulb'], ['approvals', 'Freigabecenter', '/approvals', 'shield'],
  ] },
  { group: 'Marken', brands: true },
  { group: 'Content & Medien', items: [
    ['media', 'Mediathek', '/media', 'image'], ['documents', 'Dokumente', '/documents', 'file'], ['templates', 'Content-Vorlagen', '/templates', 'template'], ['guidelines', 'Markenrichtlinien', '/guidelines', 'book'],
  ] },
  { group: 'Organisation', items: [
    ['events', 'Events & Reisen', '/events', 'plane'], ['contacts', 'Kontakte & Partner', '/contacts', 'users'], ['budgets', 'Budgets & Rechnungen', '/budgets', 'wallet'],
    ['tools', 'Tools & Abonnements', '/tools', 'box'], ['analytics', 'Analytics & Reporting', '/analytics', 'chart'], ['knowledge', 'Wissensdatenbank', '/knowledge', 'book'],
  ] },
  { group: 'Team', items: [
    ['team', 'Teamübersicht', '/team', 'users'], ['capacity', 'Kapazitätsplanung', '/team/capacity', 'gauge'], ['absences', 'Abwesenheiten', '/team/absences', 'sun'], ['team-calendar', 'Teamkalender', '/team/calendar', 'calendar'],
  ] },
  { group: 'Verwaltung', admin: true, items: [
    ['admin-workspace', 'Workspace-Verwaltung', '/admin/workspace', 'layers'], ['admin-users', 'Benutzerverwaltung', '/admin/users', 'user'], ['admin-roles', 'Rollen & Berechtigungen', '/admin/roles', 'key'],
    ['admin-integrations', 'Integrationen', '/admin/integrations', 'plug'], ['admin-activity', 'Aktivitätsprotokoll', '/admin/activity', 'activity'], ['archive', 'Archiv', '/archive', 'archive'],
    ['trash', 'Papierkorb', '/trash', 'trash'], ['settings', 'Einstellungen', '/settings', 'settings'],
  ] },
];
const SOON = new Set(['templates', 'analytics']);

const ROUTES = [
  [/^\/$/, 'dashboard'], [/^\/tasks\/mine$/, 'myTasks'], [/^\/tasks\/all$/, 'allTasks'], [/^\/inbox$/, 'inbox'], [/^\/tasks\/([\w-]+)$/, 'taskDirect'],
  [/^\/calendar$/, 'calendar'], [/^\/campaigns$/, 'campaigns'], [/^\/campaigns\/([\w-]+)$/, 'campaign'], [/^\/ideas$/, 'ideas'], [/^\/approvals$/, 'approvals'],
  [/^\/brands\/([\w-]+)(?:\/([\w-]+))?$/, 'brand'], [/^\/media$/, 'media'], [/^\/media\/([\w-]+)$/, 'mediaItem'], [/^\/documents$/, 'documents'], [/^\/templates$/, 'templates'],
  [/^\/guidelines$/, 'guidelines'], [/^\/events$/, 'events'], [/^\/events\/([\w-]+)$/, 'event'], [/^\/contacts$/, 'contacts'], [/^\/budgets$/, 'budgets'], [/^\/tools$/, 'tools'],
  [/^\/analytics$/, 'analytics'], [/^\/knowledge$/, 'knowledge'], [/^\/team$/, 'team'], [/^\/team\/capacity$/, 'capacity'], [/^\/team\/absences$/, 'absences'],
  [/^\/team\/calendar$/, 'teamCalendar'], [/^\/admin\/workspace$/, 'adminWorkspace'], [/^\/admin\/users$/, 'adminUsers'], [/^\/admin\/roles$/, 'adminRoles'],
  [/^\/admin\/integrations$/, 'adminIntegrations'], [/^\/admin\/activity$/, 'adminActivity'], [/^\/archive$/, 'archive'], [/^\/trash$/, 'trash'], [/^\/settings$/, 'settings'],
  [/^\/search$/, 'searchPage'],
];

// ---------- Theme & Sprache ----------
function applyTheme(theme) {
  try { localStorage.setItem('anex-theme', theme); } catch { /* ignorieren */ }
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  $('meta[name=theme-color]')?.setAttribute('content', dark ? '#151A22' : '#FFFFFF');
}

// ---------- Start ----------
export async function boot() {
  let state;
  try { state = await api.get('/api/auth/state'); } catch (e) { root.innerHTML = String(html`<div class="auth"><div class="auth-card"><div class="alert">${e.message}</div></div></div>`); return; }
  const path = location.pathname;
  if (state.needsSetup) return authScreen('setup', state);
  const inv = path.match(/^\/invite\/([\w-]+)$/); if (inv) return authScreen('invite', state, inv[1]);
  const rs = path.match(/^\/reset\/([\w-]+)$/); if (rs) return authScreen('reset', state, rs[1]);
  if (!state.user) return authScreen(path === '/forgot' ? 'forgot' : 'login', state);
  store.me = state.user;
  store.mailConfigured = state.mailConfigured;
  store.demoActive = state.demoActive;
  store.platform = state.platform;
  store.maxUploadMb = state.maxUploadMb;
  setLang(store.me.locale);
  applyTheme(store.me.theme);
  await reloadMeta();
  renderShell();
  route();
  pollNotifications();
}

export async function reloadMeta() {
  const [allBrands, options, users, workspace] = await Promise.all([api.get('/api/brands', { all: '1' }), api.get('/api/options'), api.get('/api/users'), api.get('/api/workspace')]);
  // store.brands = Marken mit Lesezugriff (Navigation, Auswahlfelder); store.allBrands nur zur Anzeige verknüpfter Marken
  Object.assign(store, { brands: allBrands.filter((b) => b.canRead), allBrands, options, users, workspace });
}

// ---------- Anmeldeseiten ----------
function authScreen(kind, state, token) {
  if (!['/setup', '/', '/login', '/forgot'].includes(location.pathname) && kind === 'login') history.replaceState({}, '', '/login?next=' + encodeURIComponent(location.pathname + location.search));
  if (kind === 'setup' && location.pathname !== '/setup') history.replaceState({}, '', '/setup');
  const logo = html`<img class="logo" src="/assets/anex-one-logo.png" alt="ANEX ONE"><div class="claim">Seven brands. One team. One workspace.</div>`;
  const pwHelp = html`<div class="help">Mindestens 10 Zeichen, Buchstaben sowie Zahl oder Sonderzeichen.</div>`;
  const forms = {
    login: html`<h2 style="margin-bottom:14px">Anmelden</h2>
      <form class="stack" id="f"><label class="field"><span>E-Mail-Adresse</span><input class="input" name="email" type="email" autocomplete="username" required autofocus></label>
      <label class="field"><span>Passwort</span><input class="input" name="password" type="password" autocomplete="current-password" required></label>
      <div id="err"></div><button class="btn primary" style="width:100%">Anmelden</button>
      <div class="row" style="justify-content:space-between"><a href="/forgot" class="small muted" data-link>Passwort vergessen?</a><span class="small faint">Zugang nur per Einladung</span></div></form>`,
    forgot: html`<h2 style="margin-bottom:6px">Passwort zurücksetzen</h2><p class="muted small" style="margin-top:0">Du erhältst einen Link per E-Mail, falls ein Konto existiert.</p>
      <form class="stack" id="f"><label class="field"><span>E-Mail-Adresse</span><input class="input" name="email" type="email" required autofocus></label>
      <div id="err"></div><button class="btn primary" style="width:100%">Link anfordern</button><a href="/login" class="small muted" data-link>Zurück zur Anmeldung</a></form>`,
    reset: html`<h2 style="margin-bottom:14px">Neues Passwort festlegen</h2>
      <form class="stack" id="f"><label class="field"><span>Neues Passwort</span><input class="input" name="password" type="password" autocomplete="new-password" required autofocus>${pwHelp}</label>
      <div id="err"></div><button class="btn primary" style="width:100%">Passwort speichern</button></form>`,
    setup: html`<h2>Ersteinrichtung</h2><p class="muted small" style="margin-top:4px">Lege den ersten Administrator-Account an. Diese Seite ist nur verfügbar, solange noch kein Konto existiert.</p>
      <form class="stack" id="f">${state.setupTokenRequired ? html`<label class="field"><span>Einrichtungstoken (SETUP_TOKEN)</span><input class="input" name="setupToken" required></label>` : ''}
      <div class="form-grid"><label class="field"><span>Vorname</span><input class="input" name="firstName" required autofocus></label><label class="field"><span>Nachname</span><input class="input" name="lastName" required></label></div>
      <label class="field"><span>E-Mail-Adresse</span><input class="input" name="email" type="email" autocomplete="username" required></label>
      <label class="field"><span>Position</span><input class="input" name="position" placeholder="z. B. Head of Social Media"></label>
      <label class="field"><span>Passwort</span><input class="input" name="password" type="password" autocomplete="new-password" required>${pwHelp}</label>
      <div id="err"></div><button class="btn primary" style="width:100%">Workspace einrichten</button></form>`,
    invite: html`<h2>Willkommen bei ANEX ONE</h2><p class="muted small" id="inv-info" style="margin-top:4px">Einladung wird geprüft …</p>
      <form class="stack" id="f" hidden><div class="form-grid"><label class="field"><span>Vorname</span><input class="input" name="firstName" required></label><label class="field"><span>Nachname</span><input class="input" name="lastName" required></label></div>
      <div class="form-grid"><label class="field"><span>Position</span><input class="input" name="position"></label><label class="field"><span>Abteilung</span><input class="input" name="department"></label></div>
      <label class="field"><span>Passwort festlegen</span><input class="input" name="password" type="password" autocomplete="new-password" required>${pwHelp}</label>
      <div id="err"></div><button class="btn primary" style="width:100%">Konto erstellen</button></form>`,
  };
  root.innerHTML = String(html`<main class="auth"><div class="auth-card">${logo}${forms[kind]}</div></main>`);
  const form = $('#f');
  const err = $('#err');
  root.addEventListener('click', (e) => { const a = e.target.closest('a[data-link]'); if (a) { e.preventDefault(); history.pushState({}, '', a.getAttribute('href')); boot(); } });
  if (kind === 'invite') {
    api.get(`/api/invite/${token}`).then((i) => { $('#inv-info').textContent = `Einladung für ${i.email}. Bitte vervollständige dein Profil und lege ein Passwort fest.`; form.hidden = false; form.firstName.focus(); })
      .catch((e) => { $('#inv-info').innerHTML = String(html`<span class="alert" style="display:block">${e.message}</span>`); });
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.innerHTML = '';
    const data = readForm(form);
    const btn = form.querySelector('button.primary');
    btn.disabled = true;
    try {
      if (kind === 'login') { await api.post('/api/auth/login', data); const next = new URLSearchParams(location.search).get('next'); history.replaceState({}, '', next && next.startsWith('/') && !next.startsWith('//') ? next : '/'); return boot(); }
      if (kind === 'setup') { await api.post('/api/setup', data); history.replaceState({}, '', '/'); return boot(); }
      if (kind === 'invite') { await api.post(`/api/invite/${token}/accept`, data); history.replaceState({}, '', '/'); return boot(); }
      if (kind === 'forgot') { await api.post('/api/auth/forgot', data); err.innerHTML = String(html`<div class="alert info">Falls ein Konto existiert, wurde ein Link verschickt.${state.mailConfigured ? '' : ' (Hinweis: Es ist noch kein E-Mail-Versand eingerichtet – ein Admin findet den Link im Postausgang.)'}</div>`); }
      if (kind === 'reset') { await api.post('/api/auth/reset', { token, password: data.password }); toast('Passwort geändert. Bitte melde dich an.'); history.replaceState({}, '', '/login'); return boot(); }
    } catch (ex) { err.innerHTML = String(html`<div class="alert">${ex.message}</div>`); } finally { btn.disabled = false; }
  });
}

// ---------- App-Rahmen ----------
function navLabel(key, fallback) { return store.workspace.navigation?.labels?.[key] || t(fallback); }
function navHidden(key) { return (store.workspace.navigation?.hidden || []).includes(key) || (store.workspace.hiddenModules || []).includes(key); }

function sidebarHtml() {
  const collapsedGroups = JSON.parse(localStorage.getItem('anex-nav-collapsed') || '[]');
  const order = store.workspace.navigation?.order || {};
  return html`${NAV.map((g) => {
    if (g.admin && store.me.role !== 'admin') {
      // Nicht-Admins sehen nur persönliche Einstellungen, Archiv und Papierkorb
      g = { ...g, items: g.items.filter(([k]) => ['archive', 'trash', 'settings'].includes(k)) };
    }
    const closed = collapsedGroups.includes(g.group);
    let items;
    if (g.brands) {
      items = store.brands.map((b) => html`<a href="/brands/${b.slug}" data-nav="/brands/${b.slug}" title="${b.name}"><i class="brand-dot" style="background:${b.color}"></i><span class="truncate">${b.name}</span></a>`);
    } else {
      const list = [...g.items].sort((a, b) => (order[a[0]] ?? 99) - (order[b[0]] ?? 99));
      items = list.filter(([k]) => !navHidden(k)).map(([k, label, href, ic]) => html`<a href="${href}" data-nav="${href}" title="${navLabel(k, label)}">${icon(ic)}<span class="truncate">${navLabel(k, label)}</span>${SOON.has(k) ? html`<em class="soon">${t('In Vorbereitung')}</em>` : ''}${k === 'inbox' ? html`<em class="count" id="inbox-count"></em>` : ''}${k === 'approvals' ? html`<em class="count" id="approvals-count"></em>` : ''}</a>`);
    }
    return html`<div class="nav-group"><button class="nav-group-title" data-group="${g.group}" aria-expanded="${!closed}"><span>${navLabel('group:' + g.group, g.group)}</span>${icon(closed ? 'chevronRight' : 'chevronDown', 'sm')}</button>${closed ? '' : items}</div>`;
  })}`;
}

function renderShell() {
  const me = store.me;
  const collapsed = localStorage.getItem('anex-sidebar') === 'collapsed';
  root.innerHTML = String(html`
  <div class="app ${collapsed ? 'collapsed' : ''}" id="app">
    <aside class="sidebar" aria-label="Hauptnavigation">
      <div class="sidebar-head"><a href="/" class="logo-wrap" aria-label="ANEX ONE – Dashboard"><img src="/assets/anex-one-logo.png" alt="ANEX ONE"></a><span class="logo-mark">A1</span>
        <button class="icon-btn collapse-btn" id="collapse" title="Sidebar ein-/ausklappen ( [ )" aria-label="Sidebar einklappen">${icon('sidebar')}</button></div>
      <nav class="nav" id="nav">${sidebarHtml()}</nav>
      <div class="sidebar-foot">ANEX ONE · v0.3</div>
    </aside>
    <div class="mobile-scrim" id="scrim"></div>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn hamburger" id="hamburger" aria-label="Menü öffnen">${icon('menu')}</button>
        <button class="search-trigger" id="search-open" aria-label="Globale Suche">${icon('search')}<span>${t('Suchen …')}</span><kbd>⌘K</kbd></button>
        <div class="spacer"></div>
        ${store.demoActive ? html`<span class="badge test hide-mobile" title="Es sind fiktive Demodaten geladen. Entfernen unter Workspace-Verwaltung → Daten & Testdaten.">Demodaten aktiv</span>` : ''}
        <button class="btn primary sm" id="quick-add" title="Schnell anlegen (Q)">${icon('plus', 'sm')}<span class="hide-mobile">${t('Neu')}</span></button>
        <button class="icon-btn" id="notif-btn" aria-label="${t('Benachrichtigungen')}" title="${t('Benachrichtigungen')}">${icon('bell')}<span class="dot" id="notif-dot" hidden></span></button>
        <button class="icon-btn lang-btn hide-mobile" id="lang-btn" title="Sprache wechseln">${getLang() === 'de' ? 'DE' : 'EN'}</button>
        <button class="icon-btn" id="theme-btn" title="Light/Dark Mode" aria-label="Darstellung wechseln">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button>
        <a class="icon-btn hide-mobile" href="/settings" title="${t('Einstellungen')}" aria-label="${t('Einstellungen')}">${icon('settings')}</a>
        <button class="me-btn" id="me-btn" aria-label="Profilmenü">${avatar(me)}<span class="name">${me.name}</span></button>
      </header>
      <main class="content" id="view" tabindex="-1"></main>
    </div>
    <button class="fab" id="fab" aria-label="Schnell anlegen">${icon('plus')}</button>
  </div>`);

  const app = $('#app');
  $('#collapse').onclick = () => { app.classList.toggle('collapsed'); localStorage.setItem('anex-sidebar', app.classList.contains('collapsed') ? 'collapsed' : ''); };
  $('#hamburger').onclick = () => app.classList.add('nav-open');
  $('#scrim').onclick = () => app.classList.remove('nav-open');
  $('#nav').addEventListener('click', (e) => {
    const g = e.target.closest('[data-group]');
    if (!g) return;
    const list = JSON.parse(localStorage.getItem('anex-nav-collapsed') || '[]');
    const i = list.indexOf(g.dataset.group);
    if (i >= 0) list.splice(i, 1); else list.push(g.dataset.group);
    localStorage.setItem('anex-nav-collapsed', JSON.stringify(list));
    $('#nav').innerHTML = String(sidebarHtml());
    markActive();
  });
  $('#search-open').onclick = openSearch;
  $('#quick-add').onclick = (e) => quickAddMenu(e.currentTarget);
  $('#fab').onclick = (e) => quickAddMenu(e.currentTarget);
  $('#notif-btn').onclick = (e) => openNotifications(e.currentTarget);
  $('#theme-btn').onclick = async () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next); store.me.theme = next;
    $('#theme-btn').innerHTML = String(icon(next === 'dark' ? 'sun' : 'moon'));
    api.patch('/api/me', { theme: next }).catch(() => {});
  };
  $('#lang-btn').onclick = async () => {
    const next = getLang() === 'de' ? 'en' : 'de';
    setLang(next); store.me.locale = next;
    await api.patch('/api/me', { locale: next }).catch(() => {});
    renderShell(); route();
  };
  $('#me-btn').onclick = (e) => popover(e.currentTarget, html`
    <div style="padding:8px 10px"><div style="font-weight:650">${me.name}</div><div class="small muted">${me.email}</div><div class="small faint">${me.position || ''}</div></div><div class="menu-sep"></div>
    <a class="menu-item" href="/settings" data-link>${icon('user', 'sm')} ${t('Profil')} & ${t('Einstellungen')}</a>
    <a class="menu-item" href="/tasks/mine" data-link>${icon('checkSquare', 'sm')} ${t('Meine Aufgaben')}</a>
    <div class="menu-sep"></div><button class="menu-item" id="logout">${icon('external', 'sm')} ${t('Abmelden')}</button>`,
  { align: 'right', onOpen: (p) => p.querySelector('#logout').onclick = async () => { await api.post('/api/auth/logout'); location.href = '/login'; } });
}

// ---------- Router ----------
export function navigate(href, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', href); else history.pushState({}, '', href);
  route();
}
function markActive() {
  const p = location.pathname;
  $$('#nav a').forEach((a) => {
    const n = a.dataset.nav;
    a.classList.toggle('active', n === '/' ? p === '/' : p === n || p.startsWith(n + '/'));
  });
}
let routeSeq = 0;
export async function route() {
  const seq = ++routeSeq;
  closePopover();
  $('#app')?.classList.remove('nav-open');
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const query = Object.fromEntries(new URLSearchParams(location.search));
  const view = $('#view');
  if (!view) return;
  markActive();
  let name = 'notFound'; let params = [];
  for (const [re, n] of ROUTES) { const m = path.match(re); if (m) { name = n; params = m.slice(1); break; } }
  const fn = views[name] || views.notFound;
  view.innerHTML = '<div class="empty">Laden …</div>';
  try {
    await fn(view, params, query, () => seq === routeSeq);
    if (seq === routeSeq) { view.focus({ preventScroll: true }); document.title = `${(view.querySelector('h1')?.textContent || 'ANEX ONE').trim()} · ANEX ONE`; }
  } catch (e) {
    if (seq !== routeSeq) return;
    view.innerHTML = String(html`<div class="card pad"><div class="alert">${e.message}</div></div>`);
  }
  refreshCounts();
}

async function refreshCounts() {
  try {
    const [inbox, appr] = await Promise.all([api.get('/api/tasks', { scope: 'inbox', open: '1', limit: 500 }), api.get('/api/approvals', { mine: '1' })]);
    const ic = $('#inbox-count'); if (ic) ic.textContent = inbox.length || '';
    const ac = $('#approvals-count'); if (ac) ac.textContent = appr.length || '';
  } catch { /* still */ }
}

// Globale Link-Abfangung (SPA-Navigation)
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank' || a.hasAttribute('download')) return;
  const href = a.getAttribute('href');
  if (!href.startsWith('/') || href.startsWith('/api/') || !store.me) return;
  e.preventDefault();
  closePopover();
  closeTop();
  navigate(href);
});
window.addEventListener('popstate', () => { if (store.me) { closeDrawer(); route(); } else boot(); });
window.addEventListener('anex:unauthorized', () => { if (store.me) { store.me = null; toast('Sitzung abgelaufen – bitte erneut anmelden.', 'error'); boot(); } });

// ---------- Tastaturkürzel ----------
document.addEventListener('keydown', (e) => {
  if (!store.me) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
  if (e.key === 'Escape') { if (closeTop()) return; closePopover(); if (drawerOpen()) { closeDrawer(); return; } }
  if (typing) return;
  if (e.key === '/') { e.preventDefault(); openSearch(); }
  else if (e.key === 'q' || e.key === 'n') { e.preventDefault(); quickAddTask(); }
  else if (e.key === '[') $('#collapse')?.click();
  else if (e.key === '?') shortcutsHelp();
  else if (e.key === 'g') { const next = (ev) => { document.removeEventListener('keydown', next, true); const map = { d: '/', m: '/tasks/mine', a: '/tasks/all', i: '/inbox', k: '/calendar', f: '/approvals', c: '/campaigns', t: '/team' }; if (map[ev.key]) { ev.preventDefault(); navigate(map[ev.key]); } }; document.addEventListener('keydown', next, true); }
});
function shortcutsHelp() {
  modal({ title: 'Tastaturkürzel', body: html`<div class="props" style="grid-template-columns:120px 1fr">
    ${[['⌘/Strg + K', 'Globale Suche'], ['/', 'Globale Suche'], ['Q oder N', 'Aufgabe schnell anlegen'], ['[', 'Sidebar ein-/ausklappen'], ['Esc', 'Panel/Dialog schließen'], ['G dann D', 'Dashboard'], ['G dann M', 'Meine Aufgaben'], ['G dann A', 'Alle Aufgaben'], ['G dann I', 'Posteingang'], ['G dann K', 'Redaktionskalender'], ['G dann F', 'Freigabecenter'], ['?', 'Diese Hilfe']]
    .map(([k, v]) => html`<div><kbd>${k}</kbd></div><div>${v}</div>`)}</div>` });
}

// ---------- Quick Add ----------
function quickAddMenu(anchor) {
  const items = [['task', 'checkSquare', 'Aufgabe', 'Q'], ['content', 'calendar', 'Content-Eintrag'], ['idea', 'bulb', 'Content-Idee'], ['campaign', 'flag', 'Kampagne'], ['event', 'plane', 'Event / Reise'],
    ['note', 'file', 'Notiz (Posteingang)'], ['media', 'upload', 'Medien hochladen'], ['contact', 'users', 'Kontakt'], ['invoice', 'wallet', 'Rechnung']];
  popover(anchor, html`<div class="small faint" style="padding:6px 10px">${t('Schnell anlegen')}</div>${items.map(([k, ic, l, kb]) => html`<button class="menu-item" data-qa="${k}">${icon(ic, 'sm')}<span class="grow">${l}</span>${kb ? html`<kbd>${kb}</kbd>` : ''}</button>`)}`, {
    align: 'right',
    onOpen: (p) => p.addEventListener('click', (e) => { const b = e.target.closest('[data-qa]'); if (!b) return; closePopover(); views.quickCreate(b.dataset.qa); }),
  });
}

// ---------- Globale Suche ----------
const TYPE_LABEL = { brand: 'Marken', task: 'Aufgaben', content: 'Redaktionskalender', campaign: 'Kampagnen', event: 'Events & Reisen', contact: 'Kontakte', idea: 'Ideen', article: 'Wissen', invoice: 'Rechnungen', tool: 'Tools', media: 'Medien & Dokumente', comment: 'Kommentare', category: 'Kategorien', tag: 'Tags' };
const TYPE_ICON = { brand: 'layers', task: 'checkSquare', content: 'calendar', campaign: 'flag', event: 'plane', contact: 'users', idea: 'bulb', article: 'book', invoice: 'wallet', tool: 'box', media: 'image', comment: 'message', category: 'tag', tag: 'tag' };
export function resultHref(r) {
  return { brand: `/brands/${store.brands.find((b) => b.id === r.id)?.slug}`, task: `/tasks/${r.id}`, content: `/calendar?open=${r.id}`, campaign: `/campaigns/${r.id}`, event: `/events/${r.id}`,
    contact: `/contacts?open=${r.id}`, idea: `/ideas?open=${r.id}`, article: `/knowledge?open=${r.id}`, invoice: `/budgets?open=${r.id}`, tool: `/tools?open=${r.id}`, media: `/media/${r.id}`,
    comment: r.entityType === 'task' ? `/tasks/${r.entityId}` : r.entityType === 'media' ? `/media/${r.entityId}` : r.entityType === 'campaign' ? `/campaigns/${r.entityId}` : r.entityType === 'event' ? `/events/${r.entityId}` : '/',
    category: `/tasks/all?category=${r.key}`, tag: `/tasks/all?q=${encodeURIComponent(r.id)}` }[r.type];
}
function openSearch() {
  closePopover();
  const m = modal({
    cls: 'search-modal',
    body: html`<input class="search-input" id="gs" placeholder="Alles durchsuchen – z. B. „ITB 2027“" autocomplete="off" aria-label="Suchbegriff">
      <div class="row wrap" style="padding:8px 12px;border-bottom:1px solid var(--border)" id="gs-filters">
        <select class="input sm" id="gs-brand" style="width:auto">${raw(`<option value="">Alle Marken</option>${store.brands.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}`)}</select>
        <select class="input sm" id="gs-type" style="width:auto"><option value="">Alle Inhaltstypen</option>${Object.entries(TYPE_LABEL).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select>
        <span class="small faint grow" style="text-align:right">↑↓ wählen · Enter öffnen</span></div>
      <div class="search-results" id="gs-res"><div class="empty">Mindestens 2 Zeichen eingeben.</div></div>`,
    onOpen: (el, entry) => {
      el.querySelector('.modal-body').style.padding = '0';
      const input = el.querySelector('#gs'); const res = el.querySelector('#gs-res');
      let flat = []; let idx = 0;
      const draw = () => $$('[data-r]', res).forEach((b, i) => b.classList.toggle('active', i === idx));
      const go = (r) => { entry.close(); navigate(resultHref(r)); };
      const run = debounce(async () => {
        const q = input.value.trim();
        if (q.length < 2) { res.innerHTML = '<div class="empty">Mindestens 2 Zeichen eingeben.</div>'; flat = []; return; }
        try {
          const data = await api.get('/api/search', { q, brand: el.querySelector('#gs-brand').value, types: el.querySelector('#gs-type').value });
          flat = data.results; idx = 0;
          if (!flat.length) { res.innerHTML = String(html`<div class="empty">Keine Treffer für „${q}“.</div>`); return; }
          const groups = {};
          flat.forEach((r, i) => (groups[r.type] ||= []).push([r, i]));
          res.innerHTML = String(html`${Object.entries(groups).map(([type, list]) => html`<div class="search-group">${TYPE_LABEL[type] || type} · ${list.length}</div>${list.map(([r, i]) => html`
            <button class="menu-item" data-r="${i}">${type === 'brand' ? html`<i class="brand-dot" style="background:${r.color}"></i>` : icon(TYPE_ICON[type] || 'file', 'sm')}
            <span class="grow" style="min-width:0"><span class="truncate" style="display:block;font-weight:550">${r.title}</span><span class="small faint truncate" style="display:block">${r.snippet || ''}</span></span>
            ${(r.brandIds || []).slice(0, 2).map((b) => { const br = brandById(b); return br ? html`<i class="brand-dot" title="${br.name}" style="background:${br.color}"></i>` : ''; })}
            ${r.date ? html`<span class="small faint">${fmtDate(r.date, { short: true })}</span>` : ''}</button>`)}`)}`);
          draw();
        } catch (e) { res.innerHTML = String(html`<div class="alert">${e.message}</div>`); }
      }, 180);
      input.addEventListener('input', run);
      el.querySelector('#gs-brand').onchange = run; el.querySelector('#gs-type').onchange = run;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { idx = Math.min(idx + 1, flat.length - 1); draw(); e.preventDefault(); }
        if (e.key === 'ArrowUp') { idx = Math.max(idx - 1, 0); draw(); e.preventDefault(); }
        if (e.key === 'Enter' && flat[idx]) go(flat[idx]);
      });
      res.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) go(flat[Number(b.dataset.r)]); });
    },
  });
  return m;
}

// ---------- Benachrichtigungen ----------
let notifTimer;
async function pollNotifications() {
  clearTimeout(notifTimer);
  try {
    const n = await api.get('/api/notifications');
    store.unread = n.unread;
    const dot = $('#notif-dot');
    if (dot) { dot.hidden = !n.unread; dot.textContent = n.unread > 9 ? '9+' : n.unread; }
  } catch { /* ignorieren */ }
  notifTimer = setTimeout(pollNotifications, document.hidden ? 120000 : 30000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && store.me) pollNotifications(); });

async function openNotifications(anchor) {
  const n = await api.get('/api/notifications');
  const p = popover(anchor, html`<div class="row" style="justify-content:space-between;padding:6px 8px"><strong>${t('Benachrichtigungen')}</strong><button class="btn ghost sm" id="mark-all">${t('Alle als gelesen markieren')}</button></div>
    <div class="row" style="padding:0 8px 6px"><a class="small muted" href="/settings#notifications">Einstellungen anpassen</a></div><div class="menu-sep"></div>
    ${n.items.length ? n.items.map((x) => html`<button class="menu-item" data-n="${x.id}" data-link="${x.link || ''}" style="align-items:flex-start;${x.read_at ? 'opacity:.6' : ''}">
      <span style="margin-top:2px">${icon({ mention: 'message', comment: 'message', approval_request: 'shield', approval_decision: 'shield', overdue: 'alert', urgent: 'alert', reminder: 'clock', event: 'plane', contract: 'box' }[x.type] || 'bell', 'sm')}</span>
      <span class="grow" style="min-width:0"><span style="display:block;font-weight:${x.read_at ? 500 : 650}">${x.title}</span>${x.body ? html`<span class="small muted" style="display:block">${x.body}</span>` : ''}<span class="small faint">${relTime(x.created_at)}</span></span>
      ${x.read_at ? '' : html`<i class="brand-dot" style="background:var(--red);border-radius:99px;margin-top:6px"></i>`}</button>`) : html`<div class="empty">Keine Benachrichtigungen.</div>`}`, { align: 'right' });
  p.style.width = '380px';
  p.querySelector('#mark-all').onclick = async () => { await api.post('/api/notifications/read', { all: true }); closePopover(); pollNotifications(); };
  p.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-n]');
    if (!b) return;
    await api.post('/api/notifications/read', { ids: [b.dataset.n] });
    closePopover(); pollNotifications();
    if (b.dataset.link) navigate(b.dataset.link);
  });
}

export { openTask };
boot().catch(toastError);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
