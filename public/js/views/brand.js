// Marken-Workspaces: eigenes Dashboard + alle Module gefiltert auf die Marke (gleiche Datensätze wie global, keine Duplikate).
import { api } from '../api.js';
import { html, raw, icon, store, toast, toastError, brandLogo, emptyState, formModal, modal, avatar, selectOptions, optsOf } from '../ui.js';
import { optLabel } from '../i18n.js';
import { taskPage, quickAddTask } from './tasks.js';
import { calendar, IDEA_CFG } from './content.js';
import { campaigns, approvals, events, CONTACT_CFG, INVOICE_CFG, ARTICLE_CFG } from './org.js';
import { media, documents } from './media.js';
import { recordPage } from './records.js';
import { reloadMeta, navigate } from '../app.js';

const TABS = [['overview', 'Marken-Dashboard', 'home'], ['tasks', 'Aufgaben', 'checkSquare'], ['calendar', 'Redaktionskalender', 'calendar'], ['campaigns', 'Kampagnen', 'flag'], ['ideas', 'Content-Ideen', 'bulb'],
  ['approvals', 'Freigaben', 'shield'], ['media', 'Mediathek', 'image'], ['documents', 'Dokumente', 'file'], ['events', 'Events', 'plane'], ['partners', 'Partner', 'users'], ['budgets', 'Budgets & Rechnungen', 'wallet'],
  ['analytics', 'Analytics', 'chart'], ['guidelines', 'Markenrichtlinien', 'book']];

export async function brand(host, [slug, tab = 'overview'], query) {
  const b = store.brands.find((x) => x.slug === slug);
  if (!b) { host.innerHTML = String(html`<div class="alert">Marke nicht gefunden oder kein Zugriff.</div>`); return; }
  host.innerHTML = String(html`<div class="page-head"><div class="row" style="gap:14px">${brandLogo(b, 'lg')}<div><h1>${b.name}</h1><p>${b.description || 'Noch keine Markenbeschreibung hinterlegt.'}</p></div></div>
    <div class="row">${b.canWrite ? html`<button class="btn" data-edit-brand>${icon('settings', 'sm')} Marke bearbeiten</button>` : ''}<button class="btn primary" data-quick>${icon('plus', 'sm')} Aufgabe</button></div></div>
    <div class="tabs" style="border-bottom-color:var(--border)">${TABS.map(([k, l]) => html`<a href="/brands/${slug}${k === 'overview' ? '' : '/' + k}" class="${tab === k ? 'active' : ''}" style="${tab === k ? `border-bottom-color:${b.color}` : ''}">${l}</a>`)}</div><div data-brand-body></div>`);
  host.querySelector('[data-quick]').onclick = () => quickAddTask({ brandId: b.id });
  host.querySelector('[data-edit-brand]')?.addEventListener('click', () => editBrand(b));
  const body = host.querySelector('[data-brand-body]');
  const extra = { brand: b.id, embedded: true };
  switch (tab) {
    case 'tasks': return taskPage(body, `brand-${b.id}`, query, extra);
    case 'calendar': return calendar(body, [], query, extra);
    case 'campaigns': return campaigns(body, [], query, extra);
    case 'ideas': return recordPage(body, { ...IDEA_CFG, embedded: true, initialFilter: { brand: b.id }, defaults: { brandId: b.id, kind: 'idea' } }, query);
    case 'approvals': return approvals(body, [], query, extra);
    case 'media': return media(body, [], query, extra);
    case 'documents': return documents(body, [], query, extra);
    case 'events': return events(body, [], query, extra);
    case 'partners': return recordPage(body, { ...CONTACT_CFG, embedded: true, initialFilter: { brand: b.id }, defaults: { brandId: b.id, category: 'partner' } }, query);
    case 'budgets': return store.me.role === 'admin' || store.me.modules?.budgets ? recordPage(body, { ...INVOICE_CFG, embedded: true, initialFilter: { brand: b.id }, defaults: { brandId: b.id, kind: 'actual', currency: 'EUR' } }, query) : (body.innerHTML = String(html`<div class="alert info">Keine Berechtigung für Budgets & Rechnungen.</div>`));
    case 'analytics': body.innerHTML = String(html`<div class="notice-soon"><h3>${icon('chart', 'sm')} Analytics für ${b.name} – in Vorbereitung</h3><p class="muted">Manuelle KPI-Erfassung, CSV-Import sowie die spätere Anbindung von Meta und Power BI sind architektonisch vorbereitet (siehe Integrationen), aber in dieser Grundversion noch nicht umgesetzt. Es werden bewusst keine erfundenen Live-Daten angezeigt.</p></div>`); return;
    case 'guidelines': return guidelinesTab(body, b);
    default: return overview(body, b);
  }
}

async function overview(el, b) {
  const s = await api.get(`/api/brands/${b.id}/summary`);
  const tasks = await api.get('/api/tasks', { brand: b.id, open: '1', limit: 8 });
  el.innerHTML = String(html`<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr));margin-bottom:16px">
    ${[['Offene Aufgaben', s.openTasks, 'tasks'], ['Überfällig', s.overdue, 'tasks?due=overdue', true], ['Dringend', s.urgent, 'tasks?priority=urgent', true], ['Geplante Posts', s.upcomingContent, 'calendar'], ['Aktive Kampagnen', s.activeCampaigns, 'campaigns'], ['Kommende Events', s.upcomingEvents, 'events'], ['Dateien', s.media, 'media']]
      .map(([l, v, href, red]) => html`<a class="stat ${red && v ? 'red' : ''}" href="/brands/${b.slug}/${href}"><span class="l">${l}</span><span class="v">${v}</span></a>`)}</div>
    <div class="grid cols-2"><section class="card"><div class="card-head"><h3>Nächste Aufgaben</h3><a class="btn ghost sm" href="/brands/${b.slug}/tasks">Alle</a></div><div class="card-body">
      ${tasks.length ? tasks.map((t) => html`<a class="list-item" href="/tasks/${t.id}"><span class="ref">${t.ref}</span><span class="grow truncate">${t.title}</span>${avatar(t.ownerId, 'sm')}</a>`) : emptyState('Keine offenen Aufgaben.', 'check')}</div></section>
    <section class="card"><div class="card-head"><h3>Markenprofil</h3></div><div class="card-body">
      <div class="props" style="margin:0"><div class="k">Zuständig</div><div class="row wrap">${b.members.length ? b.members.map((m) => html`<span class="row small">${avatar(m.id, 'sm')} ${m.name}${m.responsible ? ' (verantwortlich)' : ''}</span>`) : html`<span class="faint">–</span>`}</div>
      <div class="k">Social-Media-Kanäle</div><div>${b.channels.length ? b.channels.map((c) => html`<div class="small">${c.platform}: ${c.url ? html`<a href="${c.url}" target="_blank" rel="noopener noreferrer">${c.handle || c.url}</a>` : c.handle}</div>`) : html`<span class="faint small">Noch keine Kanäle hinterlegt.</span>`}</div>
      <div class="k">Zielgruppen</div><div class="small" style="white-space:pre-wrap">${b.audiences || '–'}</div>
      <div class="k">Kategorien</div><div class="row wrap">${b.categories.map((c) => html`<span class="badge">${c}</span>`)}</div>
      <div class="k">Later Social Set</div><div class="small">${b.laterSocialSet || html`<span class="faint">nicht zugeordnet</span>`}</div></div></div></section></div>`);
}

function guidelinesTab(el, b) {
  el.innerHTML = String(html`<div class="grid cols-2"><section class="card pad"><h3>Markenrichtlinien (Kurzfassung)</h3><div style="white-space:pre-wrap;margin-top:8px">${b.guidelines || html`<span class="faint">Noch keine Richtlinien hinterlegt.</span>`}</div>
    ${b.canWrite ? html`<button class="btn sm" style="margin-top:10px" data-edit-g>${icon('settings', 'sm')} Bearbeiten</button>` : ''}</section><div data-articles></div></div>`);
  el.querySelector('[data-edit-g]')?.addEventListener('click', () => editBrand(b));
  recordPage(el.querySelector('[data-articles]'), { ...ARTICLE_CFG, embedded: true, noBrandFilter: true, initialFilter: { brand: b.id }, defaults: { brandId: b.id, category: 'brand_guidelines' } }, {});
}

export function editBrand(b) {
  const isAdmin = store.me.role === 'admin';
  formModal({
    title: `Marke bearbeiten: ${b.name}`, wide: true,
    fields: html`${isAdmin ? html`<label class="field"><span>Name</span><input class="input" name="name" value="${b.name}" required></label><label class="field"><span>Kürzel</span><input class="input" name="short" value="${b.short}" maxlength="4"></label>
      <label class="field"><span>Markenfarbe</span><input class="input" type="color" name="color" value="${b.color}" style="padding:2px;height:38px"></label>
      <label class="field"><span>Logo (Bilddatei)</span><input class="input" type="file" name="logo" accept="image/*" style="padding:6px"></label>
      <label class="field"><span>Later Social Set (Zuordnung)</span><input class="input" name="laterSocialSet" value="${b.laterSocialSet || ''}" placeholder="Name des Social Sets in Later"></label>` : ''}
      <label class="field full"><span>Markenbeschreibung</span><textarea class="input" name="description" rows="3">${b.description}</textarea></label>
      <label class="field full"><span>Zielgruppen</span><textarea class="input" name="audiences" rows="2">${b.audiences}</textarea></label>
      <label class="field full"><span>Markenrichtlinien (Kurzfassung)</span><textarea class="input" name="guidelines" rows="4">${b.guidelines}</textarea></label>
      <label class="field full"><span>Social-Media-Kanäle (eine Zeile je Kanal: Plattform | Handle | URL)</span><textarea class="input" name="channels" rows="3">${b.channels.map((c) => `${c.platform} | ${c.handle} | ${c.url}`).join('\n')}</textarea></label>
      <label class="field full"><span>Individuelle Kategorien (kommagetrennt)</span><input class="input" name="categories" value="${b.categories.join(', ')}"></label>`,
    onSubmit: async (d) => {
      const patch = { description: d.description, audiences: d.audiences, guidelines: d.guidelines, categories: d.categories.split(',').map((x) => x.trim()).filter(Boolean),
        channels: d.channels.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0]).map(([platform, handle = '', url = '']) => ({ platform, handle, url })) };
      if (isAdmin) {
        Object.assign(patch, { name: d.name, short: d.short, color: d.color, laterSocialSet: d.laterSocialSet });
        const file = document.querySelector('#modal-form [name=logo]').files[0];
        if (file) { const m = await api.upload(file, { brandId: b.id, folder: 'Logos' }); patch.logoMediaId = m.id; }
      }
      await api.patch(`/api/brands/${b.id}`, patch);
      toast('Marke gespeichert.');
      location.reload();
    },
  });
}
