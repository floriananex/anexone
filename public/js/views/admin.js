// Verwaltung: Benutzer & Einladungen, Rollen, Workspace-Konfiguration, Integrationen, Aktivitätsprotokoll, Archiv, Papierkorb, Einstellungen.
import { api } from '../api.js';
import { t, optLabel } from '../i18n.js';
import {
  html, raw, $$, icon, store, toast, toastError, modal, formModal, confirmDialog, avatar, emptyState, fmtDate, fmtDateTime, relTime, selectOptions, brandOptions, optsOf, userOptions,
} from '../ui.js';
import { reloadMeta, navigate, NAV } from '../app.js';
import { openTask } from './tasks.js';

const ROLE_LABEL = { admin: 'Administrator', member: 'Teammitglied', approver: 'Freigabeberechtigter', guest: 'Gast / Betrachter' };
const ROLE_DESC = {
  admin: 'Voller Zugriff auf alle Marken und Module, Benutzer- und Workspace-Verwaltung.',
  member: 'Bearbeitet Inhalte in zugewiesenen Marken; sieht eigene Aufgaben markenübergreifend.',
  approver: 'Wie Teammitglied, zusätzlich Freigaben erteilen bzw. Änderungen anfordern.',
  guest: 'Nur Lesezugriff auf zugewiesene Marken; kann nichts ändern.',
};
const requireAdminView = (host) => { if (store.me.role !== 'admin') { host.innerHTML = String(html`<div class="alert">Nur für Administratoren.</div>`); return false; } return true; };

// ---------- Benutzerverwaltung ----------
export async function adminUsers(host) {
  if (!requireAdminView(host)) return;
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const draw = async () => {
    const [users, invites] = await Promise.all([api.get('/api/users'), api.get('/api/invitations')]);
    el.innerHTML = String(html`<div class="page-head"><div><h1>Benutzerverwaltung</h1><p>Zugang ausschließlich per persönlicher, zeitlich begrenzter Einladung. Keine öffentliche Registrierung.</p></div>
      <div class="row"><button class="btn" data-outbox>${icon('mail', 'sm')} Postausgang</button><button class="btn primary" data-invite>${icon('plus', 'sm')} Mitarbeiter:in einladen</button></div></div>
      ${store.mailConfigured ? '' : html`<div class="alert warn" style="margin-bottom:14px">E-Mail-Versand ist noch nicht eingerichtet (SMTP). Einladungslinks werden nach dem Erstellen angezeigt und können manuell weitergegeben werden; alle Mails landen im Postausgang.</div>`}
      <div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>E-Mail</th><th>Rolle</th><th>Marken</th><th>Budgets</th><th>Status</th><th>Letzte Anmeldung</th></tr></thead><tbody>
      ${users.map((u) => html`<tr data-u="${u.id}"><td><span class="row">${avatar(u, 'sm')} <strong>${u.name}</strong> ${u.isTest ? html`<span class="badge test">Test</span>` : ''}</span></td><td>${u.email}</td><td>${ROLE_LABEL[u.role]}</td>
        <td>${u.role === 'admin' ? html`<span class="faint">alle</span>` : u.brands.length}</td><td>${u.role === 'admin' || u.modules?.budgets ? 'Ja' : 'Nein'}</td><td>${u.active ? html`<span class="badge" style="color:var(--ok)">aktiv</span>` : html`<span class="badge">deaktiviert</span>`}</td><td class="small">${u.lastLogin ? relTime(u.lastLogin) : '–'}</td></tr>`)}</tbody></table></div>
      <div class="section-title" style="margin-top:28px"><span>Einladungen</span></div>
      ${invites.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>E-Mail</th><th>Rolle</th><th>Status</th><th>Gültig bis</th><th>Eingeladen von</th><th></th></tr></thead><tbody>${invites.map((i) => html`<tr style="cursor:default"><td>${i.email}</td><td>${ROLE_LABEL[i.role]}</td>
        <td><span class="badge">${{ open: 'offen', accepted: 'angenommen', revoked: 'widerrufen', expired: 'abgelaufen' }[i.status]}</span></td><td>${fmtDateTime(i.expires_at)}</td><td>${i.invited_by_name || '–'}</td>
        <td>${i.status === 'open' ? html`<button class="btn ghost sm danger" data-revoke="${i.id}">Widerrufen</button>` : ''}${i.status !== 'accepted' ? html`<button class="btn ghost sm" data-reinvite="${i.email}" data-role="${i.role}" data-brands="${JSON.stringify(i.brandIds)}">Neu einladen</button>` : ''}</td></tr>`)}</tbody></table></div>` : html`<div class="faint small">Noch keine Einladungen.</div>`}`);
  };
  const invite = (pre = {}) => formModal({
    title: 'Mitarbeiter:in einladen', submitLabel: 'Einladung erstellen', wide: true,
    fields: html`<label class="field"><span>E-Mail-Adresse</span><input class="input" type="email" name="email" required value="${pre.email || ''}"></label>
      <label class="field"><span>Rolle</span><select class="input" name="role">${selectOptions(Object.entries(ROLE_LABEL).map(([v, l]) => ({ value: v, label: l })), pre.role || 'member')}</select></label>
      <div class="field full"><span class="small" style="font-weight:600;color:var(--text-2)">Zuständige Marken (Zugriff)</span><div class="row wrap" style="margin-top:6px">${store.brands.map((b) => html`<label class="chip"><input type="checkbox" name="brandIds" data-multi value="${b.id}" ${(pre.brands || []).includes(b.id) ? raw('checked') : ''}><i class="brand-dot" style="background:${b.color}"></i>${b.name}</label>`)}</div></div>
      <div class="full help">Der Link ist persönlich und zeitlich begrenzt gültig. Die eingeladene Person legt selbst ihr Passwort fest.</div>`,
    onSubmit: async (d) => {
      const r = await api.post('/api/invitations', d);
      modal({ title: 'Einladung erstellt', body: html`<p>${r.mailDelivered ? 'Die Einladung wurde per E-Mail verschickt.' : 'Es wurde keine E-Mail verschickt (SMTP nicht eingerichtet). Gib diesen persönlichen Link sicher weiter:'}</p>
        <div class="row"><input class="input mono" readonly value="${r.link}" id="inv-link"><button class="btn" data-copy>${icon('copy', 'sm')}</button></div><p class="small faint">Gültig bis ${fmtDateTime(r.expiresAt)}. Der Link wird aus Sicherheitsgründen nur jetzt angezeigt.</p>`,
        onOpen: (box) => box.querySelector('[data-copy]').onclick = async () => { await navigator.clipboard?.writeText(r.link); toast('Link kopiert.'); } });
      draw();
    },
  });
  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-invite]')) return invite();
    const ri = e.target.closest('[data-reinvite]'); if (ri) return invite({ email: ri.dataset.reinvite, role: ri.dataset.role, brands: JSON.parse(ri.dataset.brands || '[]') });
    const rv = e.target.closest('[data-revoke]'); if (rv && (await confirmDialog('Einladung widerrufen? Der Link wird sofort ungültig.', { danger: true, okLabel: 'Widerrufen' }))) { await api.del(`/api/invitations/${rv.dataset.revoke}`); toast('Widerrufen.'); return draw(); }
    if (e.target.closest('[data-outbox]')) {
      const mails = await api.get('/api/admin/outbox');
      return modal({ title: 'Postausgang (letzte 100 E-Mails)', wide: true, body: mails.length ? html`${mails.map((m) => html`<details class="card pad" style="margin-bottom:8px"><summary><strong>${m.subject}</strong> → ${m.to_email} <span class="badge">${m.status}</span> <span class="small faint">${fmtDateTime(m.created_at)}</span></summary><pre style="white-space:pre-wrap;font-size:12px">${m.body}</pre>${m.error ? html`<div class="alert">${m.error}</div>` : ''}</details>`)}` : emptyState('Keine E-Mails.', 'mail') });
    }
    const row = e.target.closest('[data-u]'); if (row) editUser(row.dataset.u, draw);
  });
  await draw();
}

async function editUser(id, onDone) {
  const users = await api.get('/api/users');
  const u = users.find((x) => x.id === id);
  const access = Object.fromEntries(u.brands.map((b) => [b.brandId, b]));
  formModal({
    title: `${u.name} bearbeiten`, wide: true,
    fields: html`<label class="field"><span>Vorname</span><input class="input" name="firstName" value="${u.firstName}"></label><label class="field"><span>Nachname</span><input class="input" name="lastName" value="${u.lastName}"></label>
      <label class="field"><span>Position</span><input class="input" name="position" value="${u.position}"></label><label class="field"><span>Abteilung</span><input class="input" name="department" value="${u.department}"></label>
      <label class="field"><span>Rolle</span><select class="input" name="role">${selectOptions(Object.entries(ROLE_LABEL).map(([v, l]) => ({ value: v, label: l })), u.role)}</select></label>
      <label class="field"><span>Konto</span><label class="check"><input type="checkbox" name="active" ${u.active ? raw('checked') : ''}> aktiv (Deaktivieren beendet alle Sitzungen)</label></label>
      <label class="field full"><span>Modulrechte</span><label class="check"><input type="checkbox" name="budgets" ${u.modules?.budgets ? raw('checked') : ''}> Zugriff auf Budgets & Rechnungen</label></label>
      <div class="field full"><span class="small" style="font-weight:600;color:var(--text-2)">Markenrechte</span><table class="table" style="margin-top:6px"><thead><tr><th>Marke</th><th>Zugriff</th><th>Verantwortlich</th></tr></thead><tbody>
      ${store.brands.map((b) => html`<tr style="cursor:default"><td><span class="row"><i class="brand-dot" style="background:${b.color}"></i>${b.name}</span></td>
        <td><select class="input sm" name="access_${b.id}">${selectOptions([{ value: '', label: 'kein Zugriff' }, { value: 'view', label: 'lesen' }, { value: 'edit', label: 'bearbeiten' }], access[b.id]?.access || '')}</select></td>
        <td><input type="checkbox" name="resp_${b.id}" ${access[b.id]?.responsible ? raw('checked') : ''}></td></tr>`)}</tbody></table><div class="help">Administratoren haben unabhängig davon Zugriff auf alle Marken.</div></div>`,
    onSubmit: async (d) => {
      const brands = store.brands.filter((b) => d[`access_${b.id}`]).map((b) => ({ brandId: b.id, access: d[`access_${b.id}`], responsible: d[`resp_${b.id}`] }));
      await api.patch(`/api/users/${id}`, { firstName: d.firstName, lastName: d.lastName, position: d.position, department: d.department, role: d.role, active: d.active, brands, modules: { budgets: d.budgets } });
      toast('Gespeichert.'); await reloadMeta(); onDone();
    },
  });
}

export async function adminRoles(host) {
  if (!requireAdminView(host)) return;
  host.innerHTML = String(html`<div class="page-head"><div><h1>Rollen & Berechtigungen</h1><p>Alle Berechtigungen werden serverseitig geprüft – ausgeblendete Schaltflächen sind nur Komfort, kein Schutz.</p></div><a class="btn" href="/admin/users">${icon('user', 'sm')} Zur Benutzerverwaltung</a></div>
    <div class="grid cols-2">${Object.entries(ROLE_LABEL).map(([k, l]) => html`<div class="card pad"><h3>${l}</h3><p class="muted">${ROLE_DESC[k]}</p></div>`)}</div>
    <div class="card pad" style="margin-top:16px"><h3>Rechte pro Marke und Modul</h3><ul class="muted"><li>Pro Person und Marke: <strong>kein Zugriff</strong>, <strong>lesen</strong> oder <strong>bearbeiten</strong>.</li>
    <li>Aufgaben sind zusätzlich für verantwortliche, beteiligte und erstellende Personen sichtbar – auch markenübergreifend.</li>
    <li>Budgets & Rechnungen sind ein gesondert freizuschaltendes Modul.</li><li>Suchergebnisse, Dashboard, Aktivitäten und Dateidownloads berücksichtigen dieselben Rechte.</li>
    <li>Microsoft Entra ID (Firmenanmeldung) ist architektonisch vorbereitet; siehe Integrationen.</li></ul></div>`);
}

// ---------- Workspace-Verwaltung ----------
const LIST_KINDS = [['task_status', 'Aufgabenstatus'], ['priority', 'Prioritäten'], ['task_category', 'Aufgabenkategorien'], ['platform', 'Plattformen'], ['format', 'Content-Formate'], ['event_category', 'Event-Kategorien'], ['invoice_category', 'Kostenkategorien'], ['contact_category', 'Kontaktkategorien'], ['article_category', 'Wissenskategorien']];
export async function adminWorkspace(host, p, query) {
  if (!requireAdminView(host)) return;
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  let tab = query.tab || 'brands';
  const draw = async () => {
    await reloadMeta();
    let body = '';
    if (tab === 'brands') {
      const all = await api.get('/api/brands', { archived: '1' });
      body = html`<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn primary sm" data-new-brand>${icon('plus', 'sm')} Marke hinzufügen</button></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Marke</th><th>Farbe</th><th>Reihenfolge</th><th>Status</th><th></th></tr></thead><tbody>${all.map((b, i) => html`<tr style="cursor:default"><td><span class="row"><i class="brand-dot" style="background:${b.color}"></i>${b.name}</span></td><td class="mono">${b.color}</td>
          <td><button class="btn ghost sm" data-bsort="${b.id}" data-dir="-1" ${i === 0 ? raw('disabled') : ''}>↑</button><button class="btn ghost sm" data-bsort="${b.id}" data-dir="1" ${i === all.length - 1 ? raw('disabled') : ''}>↓</button></td>
          <td>${b.archivedAt ? 'archiviert' : 'aktiv'}</td><td><a class="btn ghost sm" href="/brands/${b.slug}">Öffnen & bearbeiten</a><button class="btn ghost sm" data-barch="${b.id}" data-v="${b.archivedAt ? '0' : '1'}">${b.archivedAt ? 'Reaktivieren' : 'Archivieren'}</button></td></tr>`)}</tbody></table></div>`;
    } else if (tab === 'lists') {
      body = html`${LIST_KINDS.map(([k, l]) => html`<section class="card" style="margin-bottom:14px"><div class="card-head"><h3>${l}</h3><button class="btn sm" data-new-opt="${k}">${icon('plus', 'sm')} Eintrag</button></div><div class="card-body">
        ${optsOf(k, { includeArchived: true }).map((o) => html`<div class="list-item" style="cursor:default">${o.color ? html`<i class="brand-dot" style="background:${o.color}"></i>` : ''}<input class="input sm" value="${o.label}" data-olabel="${o.id}" style="max-width:260px"><input class="input sm" value="${o.labelEn || ''}" placeholder="EN" data-olabelen="${o.id}" style="max-width:200px">
          ${o.color ? html`<input type="color" value="${o.color}" data-ocolor="${o.id}" style="width:36px;height:28px;border:0;background:none">` : ''}<span class="small faint mono">${o.key}</span><span class="grow"></span>
          <button class="btn ghost sm" data-osort="${o.id}" data-dir="-1">↑</button><button class="btn ghost sm" data-osort="${o.id}" data-dir="1">↓</button>
          <button class="btn ghost sm" data-oarch="${o.id}" data-v="${o.archived ? '0' : '1'}">${o.archived ? 'Reaktivieren' : 'Archivieren'}</button></div>`)}</div></section>`)}
        <p class="small faint">Umbenennen, Verschieben und Archivieren ändert keine bestehenden Daten – der technische Schlüssel bleibt erhalten.</p>`;
    } else if (tab === 'navigation') {
      const nav = store.workspace.navigation || {};
      body = html`<p class="muted">Bezeichnungen der Navigation anpassen, Einträge ausblenden und Reihenfolge innerhalb einer Gruppe festlegen.</p>
        ${NAV.filter((g) => !g.brands).map((g) => html`<section class="card" style="margin-bottom:14px"><div class="card-head"><input class="input sm" data-gl="group:${g.group}" value="${nav.labels?.['group:' + g.group] || g.group}" style="max-width:260px;font-weight:650"></div><div class="card-body">
          ${[...g.items].sort((a, b) => (nav.order?.[a[0]] ?? 99) - (nav.order?.[b[0]] ?? 99)).map(([k, l, href, ic]) => html`<div class="list-item" style="cursor:default">${icon(ic, 'sm')}<input class="input sm" data-nl="${k}" value="${nav.labels?.[k] || l}" style="max-width:280px"><span class="small faint mono">${href}</span><span class="grow"></span>
          <button class="btn ghost sm" data-nsort="${k}" data-group="${g.group}" data-dir="-1">↑</button><button class="btn ghost sm" data-nsort="${k}" data-group="${g.group}" data-dir="1">↓</button>
          ${['admin-workspace', 'settings', 'dashboard'].includes(k) ? '' : html`<label class="check small"><input type="checkbox" data-nh="${k}" ${(nav.hidden || []).includes(k) ? '' : raw('checked')}> sichtbar</label>`}</div>`)}</div></section>`)}
        <button class="btn primary" data-save-nav>Navigation speichern</button>`;
    } else if (tab === 'fields') {
      const fields = store.workspace.customFields || [];
      body = html`<p class="muted">Eigene Datenfelder für Aufgaben – erscheinen automatisch im Detailpanel.</p><div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn primary sm" data-new-field>${icon('plus', 'sm')} Feld</button></div>
        ${fields.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Bezeichnung</th><th>Typ</th><th>Schlüssel</th><th>Optionen</th><th></th></tr></thead><tbody>${fields.map((f, i) => html`<tr style="cursor:default"><td>${f.label}</td><td>${f.type}</td><td class="mono">${f.key}</td><td>${(f.options || []).join(', ')}</td><td><button class="btn ghost sm danger" data-del-field="${i}">Entfernen</button></td></tr>`)}</tbody></table></div>` : emptyState('Noch keine eigenen Felder.', 'settings')}`;
    } else if (tab === 'data') {
      const stats = await api.get('/api/admin/stats');
      body = html`<div class="grid cols-2"><section class="card pad"><h3>Datenbestand</h3><table class="table" style="margin-top:8px"><thead><tr><th>Tabelle</th><th>Gesamt</th><th>davon Testdaten</th></tr></thead><tbody>${Object.entries(stats).map(([k, v]) => html`<tr style="cursor:default"><td>${k}</td><td>${v.n}</td><td>${v.test || 0}</td></tr>`)}</tbody></table></section>
        <section class="card pad"><h3>Demodaten</h3><p class="muted">Bespielt alle Module mit fiktiven, verknüpften Beispielinhalten (Profile Ju-Hee, Florian, Serdar). Alles wird als Testdaten gekennzeichnet; echte Daten bleiben unverändert, es werden keine E-Mails verschickt.</p>
        <div class="row wrap"><button class="btn primary" data-seed-demo="0">${icon('layers', 'sm')} Demodaten laden</button><button class="btn" data-seed-demo="1">${icon('refresh', 'sm')} Demodaten ersetzen</button></div>
        <hr><h3>Testdaten entfernen</h3><p class="muted">Entfernt alle als Testdaten gekennzeichneten Datensätze (inkl. fiktiver Testprofile). Echte Daten bleiben erhalten.</p><button class="btn danger" data-remove-test>${icon('trash', 'sm')} Alle Testdaten entfernen</button>
        <hr><h3>Backup & Export</h3><p class="muted small">${store.platform === 'cloudflare' ? 'Cloudflare hält Datenbankstände der letzten 30 Tage vor (Point-in-Time-Recovery; Wiederherstellung durch die IT, siehe Anleitung).' : html`Backups erfolgen serverseitig (<code>npm run backup</code>, siehe Dokumentation).`} Ein Datenexport einzelner Module ist per CSV möglich (Rechnungen, Redaktionskalender).</p></section></div>`;
    }
    el.innerHTML = String(html`<div class="page-head"><div><h1>Workspace-Verwaltung</h1><p>Marken, Listen, Navigation und eigene Felder – ohne Programmierkenntnisse anpassbar.</p></div></div>
      <div class="tabs">${[['brands', 'Marken'], ['lists', 'Status, Prioritäten & Kategorien'], ['navigation', 'Navigation & Module'], ['fields', 'Eigene Felder'], ['data', 'Daten & Testdaten']].map(([k, l]) => html`<button class="${tab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`)}</div>${body}`);
  };
  el.addEventListener('click', async (e) => {
    try {
      const tb = e.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; return draw(); }
      if (e.target.closest('[data-new-brand]')) return formModal({ title: 'Marke hinzufügen', fields: html`<label class="field"><span>Name</span><input class="input" name="name" required></label><label class="field"><span>Kürzel</span><input class="input" name="short" maxlength="4"></label><label class="field"><span>Farbe</span><input class="input" type="color" name="color" value="#0B1F5C" style="padding:2px"></label>`, onSubmit: async (d) => { await api.post('/api/brands', d); await reloadMeta(); location.reload(); } });
      const bs = e.target.closest('[data-bsort]');
      if (bs) { const list = await api.get('/api/brands', { archived: '1' }); const i = list.findIndex((b) => b.id === bs.dataset.bsort); const j = i + Number(bs.dataset.dir); [list[i], list[j]] = [list[j], list[i]]; for (const [k, b] of list.entries()) await api.patch(`/api/brands/${b.id}`, { sort: k }); return location.reload(); }
      const ba = e.target.closest('[data-barch]'); if (ba) { await api.patch(`/api/brands/${ba.dataset.barch}`, { archived: ba.dataset.v === '1' }); return location.reload(); }
      const no = e.target.closest('[data-new-opt]');
      if (no) return formModal({ title: 'Neuer Eintrag', fields: html`<label class="field"><span>Bezeichnung (DE)</span><input class="input" name="label" required></label><label class="field"><span>Bezeichnung (EN)</span><input class="input" name="labelEn"></label>${['task_status', 'priority', 'platform'].includes(no.dataset.newOpt) ? html`<label class="field"><span>Farbe</span><input type="color" class="input" name="color" value="#2F6FED" style="padding:2px"></label>` : ''}${no.dataset.newOpt === 'task_status' ? html`<label class="field"><span>Abschluss-Status</span><label class="check"><input type="checkbox" name="isDone"> zählt als erledigt</label></label>` : ''}`, onSubmit: async (d) => { await api.post('/api/options', { kind: no.dataset.newOpt, ...d }); draw(); } });
      const os = e.target.closest('[data-osort]');
      if (os) { const o = Object.values(store.options).flat().find((x) => x.id === os.dataset.osort); const list = optsOf(Object.entries(store.options).find(([, l]) => l.includes(o))[0], { includeArchived: true }); const i = list.indexOf(o); const j = i + Number(os.dataset.dir); if (!list[j]) return; [list[i], list[j]] = [list[j], list[i]]; for (const [k, x] of list.entries()) await api.patch(`/api/options/${x.id}`, { sort: k }); return draw(); }
      const oa = e.target.closest('[data-oarch]'); if (oa) { await api.patch(`/api/options/${oa.dataset.oarch}`, { archived: oa.dataset.v === '1' }); return draw(); }
      const ns = e.target.closest('[data-nsort]');
      if (ns) { const g = NAV.find((x) => x.group === ns.dataset.group); const nav = store.workspace.navigation || {}; const keys = [...g.items].sort((a, b) => (nav.order?.[a[0]] ?? 99) - (nav.order?.[b[0]] ?? 99)).map((x) => x[0]); const i = keys.indexOf(ns.dataset.nsort); const j = i + Number(ns.dataset.dir); if (j < 0 || j >= keys.length) return; [keys[i], keys[j]] = [keys[j], keys[i]]; const order = { ...(nav.order || {}) }; keys.forEach((k, n) => { order[k] = n; }); await api.patch('/api/workspace', { navigation: { ...nav, order } }); return draw(); }
      if (e.target.closest('[data-save-nav]')) {
        const nav = store.workspace.navigation || {}; const labels = {}; const hidden = [];
        $$('[data-nl]', el).forEach((i) => { const def = NAV.flatMap((g) => g.items || []).find((x) => x[0] === i.dataset.nl)?.[1]; if (i.value.trim() && i.value.trim() !== def) labels[i.dataset.nl] = i.value.trim(); });
        $$('[data-gl]', el).forEach((i) => { if (i.value.trim() && i.value.trim() !== i.dataset.gl.slice(6)) labels[i.dataset.gl] = i.value.trim(); });
        $$('[data-nh]', el).forEach((c) => { if (!c.checked) hidden.push(c.dataset.nh); });
        await api.patch('/api/workspace', { navigation: { ...nav, labels, hidden } }); toast('Navigation gespeichert.'); return location.reload();
      }
      if (e.target.closest('[data-new-field]')) return formModal({ title: 'Eigenes Feld', fields: html`<label class="field"><span>Bezeichnung</span><input class="input" name="label" required></label><label class="field"><span>Typ</span><select class="input" name="type">${selectOptions([['text', 'Text'], ['number', 'Zahl'], ['date', 'Datum'], ['select', 'Auswahl'], ['multiselect', 'Mehrfachauswahl'], ['checkbox', 'Checkbox'], ['link', 'Link'], ['user', 'Mitarbeiterzuordnung']].map(([v, l]) => ({ value: v, label: l })), 'text')}</select></label><label class="field full"><span>Optionen (bei Auswahl, kommagetrennt)</span><input class="input" name="options"></label>`,
        onSubmit: async (d) => { const key = d.label.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_'); const fields = [...(store.workspace.customFields || []), { key, label: d.label, type: d.type, options: d.options ? d.options.split(',').map((x) => x.trim()).filter(Boolean) : [] }]; await api.patch('/api/workspace', { customFields: fields }); draw(); } });
      const df = e.target.closest('[data-del-field]'); if (df && (await confirmDialog('Feld entfernen? Bereits gespeicherte Werte bleiben in den Aufgaben erhalten.'))) { const fields = [...store.workspace.customFields]; fields.splice(Number(df.dataset.delField), 1); await api.patch('/api/workspace', { customFields: fields }); return draw(); }
      const sd = e.target.closest('[data-seed-demo]');
      if (sd) {
        if (sd.dataset.seedDemo === '1' && !(await confirmDialog('Vorhandene Testdaten werden entfernt und durch neue Demodaten ersetzt. Echte Daten bleiben unverändert.', { okLabel: 'Ersetzen' }))) return;
        // Schrittweise laden (auf Cloudflare Free ist die Rechenzeit pro Anfrage begrenzt) – Fortschritt im Button
        const reset = sd.dataset.seedDemo === '1';
        const label = sd.innerHTML;
        $$('[data-seed-demo]', el).forEach((b) => { b.disabled = true; });
        let r;
        try {
          r = await api.post('/api/admin/seed-demo', { start: true, reset });
          for (let guard = 0; !r.done && guard < 1000; guard++) {
            sd.textContent = `Wird geladen … ${Math.round((r.progress || 0) * 100)} %`;
            r = r.restart ? await api.post('/api/admin/seed-demo', { start: true, reset: true }) : await api.post('/api/admin/seed-demo', {});
          }
        } finally { $$('[data-seed-demo]', el).forEach((b) => { b.disabled = false; }); sd.innerHTML = label; }
        if (!r?.done) throw new Error('Demodaten konnten nicht vollständig geladen werden. Bitte „Demodaten ersetzen“ wählen.');
        return modal({ title: 'Demodaten geladen', body: html`<p>${Object.values(r.counts).reduce((a, b) => a + b, 0)} Datensätze angelegt. Mit diesen Demo-Profilen kannst du dich zusätzlich anmelden:</p>
          <ul>${r.users.map((u) => html`<li class="mono">${u}</li>`)}</ul><p>Passwort: <strong class="mono">${r.password}</strong></p><p class="small faint">Das Passwort wird nur jetzt angezeigt.</p>`,
          foot: html`<button class="btn primary" data-close>Zum Dashboard</button>`, onOpen: (box, entry) => { entry.onClose = () => { location.href = '/'; }; } });
      }
      if (e.target.closest('[data-remove-test]')) return formModal({ title: 'Alle Testdaten entfernen', submitLabel: 'Endgültig entfernen', fields: html`<p class="full" style="margin:0">Zur Bestätigung bitte <strong>TESTDATEN LÖSCHEN</strong> eingeben.</p><label class="field full"><input class="input" name="confirm" required></label>`, onSubmit: async (d) => { const r = await api.post('/api/admin/remove-test-data', d); toast(`Entfernt: ${Object.values(r.counts).reduce((a, b) => a + b, 0)} Datensätze.`); await reloadMeta(); location.href = '/'; } });
    } catch (er) { toastError(er); }
  });
  el.addEventListener('change', async (e) => {
    try {
      const l = e.target.closest('[data-olabel]'); if (l) { await api.patch(`/api/options/${l.dataset.olabel}`, { label: l.value }); toast('Gespeichert.'); }
      const le = e.target.closest('[data-olabelen]'); if (le) { await api.patch(`/api/options/${le.dataset.olabelen}`, { labelEn: le.value }); toast('Gespeichert.'); }
      const c = e.target.closest('[data-ocolor]'); if (c) { await api.patch(`/api/options/${c.dataset.ocolor}`, { color: c.value }); toast('Gespeichert.'); }
    } catch (er) { toastError(er); }
  });
  await draw();
}

// ---------- Integrationen ----------
const INTEGRATIONS = {
  later: { name: 'Later', icon: 'calendar', desc: 'Social-Media-Planung. Eine offizielle, öffentlich dokumentierte Later-API konnte bei der Prüfung nicht verifiziert werden – es wird daher keine Verbindung simuliert.', fallback: 'Aktiv nutzbar: Zuordnung Marke → Later Social Set, strukturierter CSV-Export, Medien-Download, Caption-Kopierfunktion und Direktlinks (im Redaktionskalender).', cfg: ['workspaceUrl'] },
  m365_onedrive: { name: 'OneDrive & SharePoint', icon: 'folder', desc: 'Zugriff auf freigegebene Unternehmensdateien über Microsoft Graph (Files.Read.All / Sites.Read.All).', fallback: 'Aktuell: Links zu OneDrive-/SharePoint-Dateien können in Mediathek und Aufgaben hinterlegt werden.', cfg: ['tenantId', 'siteUrl'] },
  m365_outlook: { name: 'Outlook-Kalender', icon: 'calendar', desc: 'Synchronisierung von Deadlines, Events und Reisen über Microsoft Graph (Calendars.ReadWrite).', fallback: '', cfg: ['tenantId'] },
  m365_teams: { name: 'Microsoft Teams', icon: 'message', desc: 'Benachrichtigungen, Zuweisungen und Freigabeanfragen per Teams-Workflow/Graph.', fallback: '', cfg: ['tenantId', 'channelName'] },
  entra_id: { name: 'Microsoft Entra ID (SSO)', icon: 'key', desc: 'Anmeldung mit Firmenkonten per OpenID Connect. Benötigt App-Registrierung; Client-Secret ausschließlich als Umgebungsvariable.', fallback: 'Aktuell: Anmeldung per E-Mail & Passwort mit Einladung.', cfg: ['tenantId', 'clientId'] },
  powerbi: { name: 'Power BI', icon: 'chart', desc: 'Einbindung autorisierter Social-Media-Reportings (Embed).', fallback: '', cfg: ['workspaceId', 'reportId'] },
  meta: { name: 'Meta (Instagram/Facebook)', icon: 'globe', desc: 'Offizielle Graph-API für Insights; erfordert Business-Verifizierung und App-Review.', fallback: '', cfg: ['businessId'] },
};
export async function adminIntegrations(host) {
  if (!requireAdminView(host)) return;
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const draw = async () => {
    const list = await api.get('/api/integrations');
    el.innerHTML = String(html`<div class="page-head"><div><h1>Integrationen</h1><p>Modular vorbereitet. Verbindungen werden erst aktiviert, wenn Berechtigungen und Freigaben der IT vorliegen. Keine simulierten Verbindungen.</p></div></div>
      <div class="grid cols-2">${list.map((i) => { const d = INTEGRATIONS[i.key]; if (!d) return ''; return html`<section class="card pad"><div class="row"><span class="brand-logo" style="background:var(--surface-3);color:var(--text)">${icon(d.icon)}</span><div class="grow"><h3>${d.name}</h3>
        <span class="badge" style="color:${i.status === 'connected' ? 'var(--ok)' : 'var(--text-2)'}">${{ not_configured: 'Nicht verbunden', configured_manual: 'Konfiguration hinterlegt – nicht verbunden', connected: 'Verbunden' }[i.status] || i.status}</span></div></div>
        <p class="muted small">${d.desc}</p>${d.fallback ? html`<div class="alert info small">${d.fallback}</div>` : ''}
        <div class="small faint" style="margin-top:8px">Letzte Synchronisierung: ${i.last_sync_at ? fmtDateTime(i.last_sync_at) : 'nie'}${i.last_error ? html` · <span style="color:var(--red)">${i.last_error}</span>` : ''}</div>
        <button class="btn sm" style="margin-top:10px" data-cfg="${i.key}">${icon('settings', 'sm')} Konfiguration</button></section>`; })}</div>`);
    el.onclick = (e) => {
      const b = e.target.closest('[data-cfg]'); if (!b) return;
      const i = list.find((x) => x.key === b.dataset.cfg); const d = INTEGRATIONS[i.key];
      formModal({ title: `${d.name} – Konfiguration`, fields: html`${d.cfg.map((k) => html`<label class="field full"><span>${k}</span><input class="input" name="${k}" value="${i.config[k] || ''}"></label>`)}<div class="full help">Geheime Schlüssel (Client-Secrets, Tokens) gehören in Umgebungsvariablen auf dem Server und werden hier nicht gespeichert.</div>`,
        onSubmit: async (f) => { await api.patch(`/api/integrations/${i.key}`, { config: Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }); draw(); } });
    };
  };
  await draw();
}

// ---------- Aktivitätsprotokoll ----------
export async function adminActivity(host) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  let security = false;
  const draw = async () => {
    const list = await api.get('/api/activity', { security: security ? '1' : undefined });
    el.innerHTML = String(html`<div class="page-head"><div><h1>Aktivitätsprotokoll</h1><p>Nachvollziehbare Änderungen mit Benutzer und Zeitstempel.</p></div></div>
      ${store.me.role === 'admin' ? html`<div class="tabs"><button class="${security ? '' : 'active'}" data-s="0">Inhalte</button><button class="${security ? 'active' : ''}" data-s="1">Sicherheitsrelevant</button></div>` : ''}
      <div class="table-wrap"><table class="table"><thead><tr><th>Zeitpunkt</th><th>Person</th><th>Objekt</th><th>Aktion</th></tr></thead><tbody>${list.map((a) => html`<tr data-e="${a.entity_type}:${a.entity_id || ''}"><td class="small">${fmtDateTime(a.created_at)}</td><td>${a.actor || 'System'}</td><td><span class="badge">${a.entity_type}</span></td><td>${a.summary}</td></tr>`)}</tbody></table></div>`);
  };
  el.addEventListener('click', (e) => {
    const s = e.target.closest('[data-s]'); if (s) { security = s.dataset.s === '1'; return draw(); }
    const r = e.target.closest('[data-e]'); if (!r) return;
    const [type, id] = r.dataset.e.split(':'); if (!id) return;
    if (type === 'task') return openTask(id);
    const href = { campaign: `/campaigns/${id}`, event: `/events/${id}`, media: `/media/${id}`, content: `/calendar?open=${id}` }[type]; if (href) navigate(href);
  });
  await draw();
}

// ---------- Archiv & Papierkorb ----------
export async function archive(host) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const [tasks, camps, evs] = await Promise.all([api.get('/api/tasks', { archived: '1' }), api.get('/api/campaigns', { archived: '1' }), api.get('/api/events', { archived: '1' })]);
  el.innerHTML = String(html`<div class="page-head"><div><h1>Archiv</h1><p>Archivierte Inhalte bleiben vollständig erhalten und können jederzeit reaktiviert werden.</p></div></div>
    <div class="grid cols-3">${[['Aufgaben', tasks.map((t) => [`/tasks/${t.id}`, `${t.ref} ${t.title}`])], ['Kampagnen', camps.map((c) => [`/campaigns/${c.id}`, c.name])], ['Events', evs.map((e) => [`/events/${e.id}`, e.title])]]
      .map(([l, items]) => html`<section class="card"><div class="card-head"><h3>${l} (${items.length})</h3></div><div class="card-body">${items.length ? items.map(([h, t2]) => html`<a class="list-item" href="${h}">${icon('archive', 'sm')}<span class="grow truncate">${t2}</span></a>`) : emptyState('Leer', 'archive')}</div></section>`)}</div>`);
}

export async function trash(host) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const draw = async () => {
    const list = await api.get('/api/trash');
    el.innerHTML = String(html`<div class="page-head"><div><h1>Papierkorb</h1><p>Gelöschte Inhalte können wiederhergestellt werden. Endgültiges Löschen ist Administratoren vorbehalten.</p></div></div>
      ${list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Typ</th><th>Titel</th><th>Gelöscht</th><th>Automatische Bereinigung ab</th><th></th></tr></thead><tbody>${list.map((x) => html`<tr style="cursor:default"><td><span class="badge">${x.type}</span></td><td>${x.title}</td><td>${fmtDateTime(x.deletedAt)}</td><td class="small faint">${['idea', 'content'].includes(x.type) ? fmtDate(x.purgeAt) : 'manuell'}</td>
        <td><button class="btn sm" data-restore="${x.type}:${x.id}">${icon('refresh', 'sm')} Wiederherstellen</button>${store.me.role === 'admin' ? html`<button class="btn ghost sm danger" data-purge="${x.type}:${x.id}">Endgültig löschen</button>` : ''}</td></tr>`)}</tbody></table></div>` : emptyState('Der Papierkorb ist leer.', 'trash')}`);
  };
  const EP = { task: null, content: 'content', campaign: 'campaigns', event: 'events', idea: 'ideas', contact: 'contacts', tool: 'tools', invoice: 'invoices', article: 'articles', media: 'media' };
  el.addEventListener('click', async (e) => {
    try {
      const r = e.target.closest('[data-restore]');
      if (r) { const [type, id] = r.dataset.restore.split(':'); if (type === 'task') await api.post('/api/tasks/bulk', { ids: [id], action: 'restore' }); else await api.post(`/api/${EP[type]}/${id}/restore`); toast('Wiederhergestellt.'); return draw(); }
      const p = e.target.closest('[data-purge]');
      if (p && (await confirmDialog('Endgültig löschen? Dies kann nicht rückgängig gemacht werden.', { okLabel: 'Endgültig löschen', danger: true }))) { const [type, id] = p.dataset.purge.split(':'); await api.post('/api/trash/purge', { type, id }); toast('Endgültig gelöscht.'); draw(); }
    } catch (er) { toastError(er); }
  });
  await draw();
}

// ---------- Persönliche Einstellungen ----------
const NOTIFY = [['task_assigned', 'Neue Aufgaben & Zuweisungen'], ['deadline_changed', 'Änderungen von Deadlines'], ['urgent', 'Dringende Aufgaben'], ['overdue', 'Überfällige Aufgaben'], ['reminder', 'Erinnerungen (Produktionsstart, Deadline, Veröffentlichung)'],
  ['comment', 'Kommentare'], ['mention', 'Persönliche Erwähnungen (@Name)'], ['approval_request', 'Freigabeanfragen'], ['approval_decision', 'Freigaben & angeforderte Überarbeitungen'], ['event', 'Kommende Events'], ['contract', 'Vertragsverlängerungen']];
export async function settings(host) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const me = store.me; const prefs = me.settings?.notify || {};
  el.innerHTML = String(html`<div class="page-head"><div><h1>Einstellungen</h1><p>Profil, Darstellung, Benachrichtigungen und Sicherheit.</p></div></div>
    <div class="grid cols-2">
      <section class="card pad"><h2>Profil</h2><div class="row" style="margin:14px 0">${avatar(me, 'xl')}<div><label class="btn sm">${icon('upload', 'sm')} Profilbild ändern<input type="file" accept="image/*" hidden data-avatar></label>${me.avatarMediaId ? html`<button class="btn ghost sm" data-avatar-del>Entfernen</button>` : ''}</div></div>
        <form class="form-grid" id="pf"><label class="field"><span>Vorname</span><input class="input" name="firstName" value="${me.firstName}" required></label><label class="field"><span>Nachname</span><input class="input" name="lastName" value="${me.lastName}" required></label>
        <label class="field"><span>Position</span><input class="input" name="position" value="${me.position}"></label><label class="field"><span>Abteilung</span><input class="input" name="department" value="${me.department}"></label>
        <label class="field"><span>E-Mail</span><input class="input" value="${me.email}" disabled></label><label class="field"><span>Rolle</span><input class="input" value="${ROLE_LABEL[me.role]}" disabled></label>
        <label class="field"><span>Verfügbarkeitsstatus (freiwillig)</span><input class="input" name="availability" value="${me.availability || ''}" placeholder="z. B. Im Homeoffice, vor Ort auf Messe …"></label>
        <label class="field"><span>Urlaubsvertretung</span><select class="input" name="deputyUserId">${userOptions(me.deputyUserId, '– keine –')}</select></label>
        <div class="full row" style="justify-content:flex-end"><button class="btn primary">Speichern</button></div></form></section>
      <section class="card pad"><h2>Darstellung & Sprache</h2><form class="form-grid" id="af" style="margin-top:12px"><label class="field"><span>Design</span><select class="input" name="theme">${selectOptions([['system', 'Systemeinstellung'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([v, l]) => ({ value: v, label: l })), me.theme)}</select></label>
        <label class="field"><span>Sprache</span><select class="input" name="locale">${selectOptions([['de', 'Deutsch'], ['en', 'English']].map(([v, l]) => ({ value: v, label: l })), me.locale)}</select></label><div class="full row" style="justify-content:flex-end"><button class="btn">Übernehmen</button></div></form>
        <hr><h2 id="notifications">Benachrichtigungen</h2><form id="nf" style="margin-top:10px">${NOTIFY.map(([k, l]) => html`<label class="check" style="display:flex;margin:7px 0"><input type="checkbox" name="${k}" ${prefs[k] === false ? '' : raw('checked')}> ${l}</label>`)}
        <div class="row" style="justify-content:flex-end"><button class="btn">Speichern</button></div></form>
        <p class="small faint">Erinnerungszeitpunkte (90/60/30/14/7/3/1 Tage, am Tag) stellst du je Aufgabe im Detailpanel ein.</p>
        <hr><h2>Sicherheit</h2><form class="form-grid" id="pw" style="margin-top:12px"><label class="field full"><span>Aktuelles Passwort</span><input class="input" type="password" name="currentPassword" autocomplete="current-password" required></label>
        <label class="field full"><span>Neues Passwort</span><input class="input" type="password" name="newPassword" autocomplete="new-password" required><div class="help">Mindestens 10 Zeichen, Buchstaben sowie Zahl oder Sonderzeichen.</div></label>
        <div class="full row" style="justify-content:space-between"><button type="button" class="btn ghost" data-logout-all>Auf allen Geräten abmelden</button><button class="btn">Passwort ändern</button></div></form>
        <p class="small faint">Zwei-Faktor-Authentifizierung: in Vorbereitung (siehe Dokumentation).</p></section></div>`);
  const f = (id) => el.querySelector(id);
  f('#pf').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await api.patch('/api/me', { ...d, deputyUserId: d.deputyUserId || null }); toast('Profil gespeichert.'); location.reload(); } catch (er) { toastError(er); } };
  f('#af').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); await api.patch('/api/me', d); try { localStorage.setItem('anex-theme', d.theme); } catch { /* */ } location.reload(); };
  f('#nf').onsubmit = async (e) => { e.preventDefault(); const notify = Object.fromEntries(NOTIFY.map(([k]) => [k, e.target[k].checked])); await api.patch('/api/me', { settings: { notify } }); store.me.settings = { ...store.me.settings, notify }; toast('Benachrichtigungen gespeichert.'); };
  f('#pw').onsubmit = async (e) => { e.preventDefault(); try { await api.post('/api/me/password', Object.fromEntries(new FormData(e.target))); toast('Passwort geändert. Andere Sitzungen wurden beendet.'); e.target.reset(); } catch (er) { toastError(er); } };
  el.querySelector('[data-logout-all]').onclick = async () => { if (await confirmDialog('Auf allen Geräten abmelden (inkl. diesem)?')) { await api.post('/api/auth/logout-all'); location.href = '/login'; } };
  el.querySelector('[data-avatar]').onchange = async (e) => { try { const m = await api.upload(e.target.files[0], { folder: 'Profilbilder' }); await api.patch('/api/me', { avatarMediaId: m.id }); location.reload(); } catch (er) { toastError(er); } };
  el.querySelector('[data-avatar-del]')?.addEventListener('click', async () => { await api.patch('/api/me', { avatarMediaId: null }); location.reload(); });
}
