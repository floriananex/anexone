// Routen → Views
import { html, icon, store, toast, formModal, selectOptions, brandOptions, userOptions, optsOf } from '../ui.js';
import { api } from '../api.js';
import { taskPage, openTask, quickAddTask } from './tasks.js';
import { calendar, ideas, CONTENT_CFG, IDEA_CFG } from './content.js';
import { campaigns, campaign, approvals, events, event, contacts, tools, budgets, knowledge, guidelines, CONTACT_CFG, INVOICE_CFG } from './org.js';
import { media, mediaItem, documents } from './media.js';
import { brand } from './brand.js';
import { team, capacity, absences, teamCalendar } from './team.js';
import { adminUsers, adminRoles, adminWorkspace, adminIntegrations, adminActivity, archive, trash, settings } from './admin.js';
import { dashboard } from './dashboard.js';
import { openRecord, loadLookups } from './records.js';
import { navigate } from '../app.js';

export { dashboard, calendar, ideas, campaigns, campaign, approvals, events, event, contacts, tools, budgets, knowledge, guidelines, media, mediaItem, documents, brand, team, capacity, absences, teamCalendar,
  adminUsers, adminRoles, adminWorkspace, adminIntegrations, adminActivity, archive, trash, settings };

export const myTasks = (el, p, q) => taskPage(el, 'mine', q);
export const allTasks = (el, p, q) => taskPage(el, 'all', q);
export const inbox = (el, p, q) => taskPage(el, 'inbox', q);
export async function taskDirect(el, [id], q) { await taskPage(el, 'all', q); openTask(id); }

const soon = (title, text) => (el) => { el.innerHTML = String(html`<div class="page-head"><div><h1>${title}</h1></div></div><div class="notice-soon"><h3>${icon('clock', 'sm')} In Vorbereitung</h3><p class="muted">${text}</p></div>`); };
export const templates = soon('Content-Vorlagen', 'Vorlagen für Aufgaben, Kampagnen, Content-Einträge, Events, Inforeisen, Roadshows, Messen, Reportings und Freigabeprozesse folgen in der nächsten Ausbaustufe. Bereits verfügbar: Kampagnenvorlagen beim Anlegen einer Kampagne, Duplizieren von Aufgaben (inkl. Checkliste) sowie wiederkehrende Aufgaben (täglich bis jährlich).');
export const analytics = soon('Analytics & Reporting', 'Manuelle KPI-Erfassung und CSV-Import (Reichweite, Impressionen, Engagement, Follower, Videoaufrufe …) sowie die Anbindung von Meta und Power BI sind vorbereitet, aber noch nicht umgesetzt. Es werden keine erfundenen Live-Daten angezeigt.');
export const notFound = (el) => { el.innerHTML = String(html`<div class="empty" style="padding:80px">${icon('search')}<h2>Seite nicht gefunden</h2><p><a class="btn" href="/">Zum Dashboard</a></p></div>`); };
export const searchPage = (el) => { el.innerHTML = String(html`<div class="empty">Nutze die Suche oben (⌘K).</div>`); };

// Quick-Add für weitere Objekttypen
export async function quickCreate(kind) {
  await loadLookups();
  if (kind === 'task') return quickAddTask();
  if (kind === 'content') return openRecord({ ...CONTENT_CFG, defaults: { ownerId: store.me.id, approvalStatus: 'draft', publishStatus: 'planned' } }, null, () => {});
  if (kind === 'idea') return openRecord({ ...IDEA_CFG, defaults: { kind: 'idea' } }, null, () => {});
  if (kind === 'contact') return openRecord({ ...CONTACT_CFG, defaults: { category: 'partner' } }, null, () => {});
  if (kind === 'invoice') return openRecord({ ...INVOICE_CFG, defaults: { kind: 'actual', currency: 'EUR', ownerId: store.me.id } }, null, () => {});
  if (kind === 'campaign') return navigate('/campaigns') || setTimeout(() => document.querySelector('[data-new]')?.click(), 400);
  if (kind === 'event') return navigate('/events') || setTimeout(() => document.querySelector('[data-new]')?.click(), 400);
  if (kind === 'media') return navigate('/media');
  if (kind === 'note') {
    return formModal({
      title: 'Notiz / spontane Aufgabe', submitLabel: 'In den Posteingang',
      fields: html`<label class="field full"><span>Titel</span><input class="input" name="title" required autofocus></label><label class="field full"><span>Notiz</span><textarea class="input" name="note" rows="4"></textarea></label>`,
      onSubmit: async (d) => { const t = await api.post('/api/tasks', { title: d.title, description: d.note ? `<p>${d.note.replace(/[<>&]/g, '')}</p>` : '' }); toast(`${t.ref} im Posteingang.`); },
    });
  }
}
