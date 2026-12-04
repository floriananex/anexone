// Zentrales Hauptdashboard – individuell konfigurierbar (Module ein-/ausblenden, Reihenfolge).
import { api } from '../api.js';
import { t } from '../i18n.js';
import { html, raw, $$, icon, store, toast, modal, avatar, brandById, brandLogo, brandBadges, statusPill, prioBadge, dueBadge, emptyState, fmtDate, relTime, money, todayStr, testBadge, renderMentions } from '../ui.js';
import { navigate } from '../app.js';
import { openTask } from './tasks.js';

const MODULES = [
  ['brands', 'Markenübersicht', 12], ['stats', 'Kennzahlen', 12], ['horizon', 'Vorausschau 7–90 Tage', 12], ['mine', 'Meine Aufgaben', 6], ['overdue', 'Überfällig & blockiert', 6],
  ['approvals', 'Ausstehende Freigaben', 4], ['publications', 'Anstehende Veröffentlichungen', 4], ['campaigns', 'Aktive Kampagnen', 4], ['events', 'Kommende Events', 4],
  ['team', 'Teamübersicht', 4], ['renewals', 'Vertragsverlängerungen', 4], ['activity', 'Letzte Aktivitäten', 6], ['comments', 'Neue Kommentare', 6], ['unassigned', 'Aufgaben ohne Verantwortliche', 6], ['urgent', 'Dringende Aufgaben', 6],
];

export async function dashboard(host) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const d = await api.get('/api/dashboard');
  const cfg = store.me.settings?.dashboard || {};
  let horizon = cfg.horizon || 30;
  const order = cfg.order?.length ? [...cfg.order, ...MODULES.map((m) => m[0]).filter((k) => !cfg.order.includes(k))] : MODULES.map((m) => m[0]);
  const hidden = new Set(cfg.hidden || []);
  const hour = Number(new Intl.DateTimeFormat('de-DE', { hour: 'numeric', hour12: false, timeZone: 'Europe/Berlin' }).format(new Date()));
  const greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
  const dateLong = new Intl.DateTimeFormat(store.me.locale === 'en' ? 'en-GB' : 'de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' }).format(new Date());

  const taskItem = (tk) => html`<li class="list-item" data-task="${tk.id}"><span class="ref">${tk.ref}</span><span class="grow truncate">${tk.title}</span>${brandBadges(tk.brandIds.slice(0, 2))}${prioBadge(tk.priority)}${dueBadge(tk.internalDeadline || tk.externalDeadline || tk.publishDate)}</li>`;
  const card = (key, title, ic, body, link, w) => html`<section class="card w-${w}" data-module="${key}"><div class="card-head"><h3>${icon(ic, 'sm')} ${t(title)}</h3>${link ? html`<a class="btn ghost sm" href="${link}">Alle ${icon('chevronRight', 'sm')}</a>` : ''}</div><div class="card-body">${body}</div></section>`;
  const list = (items, fn, empty) => (items.length ? html`<ul class="list">${items.map(fn)}</ul>` : emptyState(empty, 'check'));

  const R = {
    brands: () => html`<section class="w-12" data-module="brands"><div class="grid brand-grid">${d.brands.map((b) => html`
      <a class="brand-tile" href="/brands/${store.brands.find((x) => x.id === b.id)?.slug}">${brandLogo(b)}<div class="grow" style="min-width:0"><div class="truncate" style="font-weight:650">${b.name}</div>
      <div class="small muted">${b.open} offen${b.overdue ? html` · <span style="color:var(--red);font-weight:600">${b.overdue} überfällig</span>` : ''}</div></div></a>`)}</div></section>`,
    stats: () => html`<section class="w-12" data-module="stats"><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      ${[['Meine Aufgaben', d.mine.length, '/tasks/mine', 'checkSquare'], ['Heute', d.dueToday.length, '/tasks/mine?due=today', 'clock'], ['Diese Woche', d.dueWeek.length, '/tasks/mine?due=week', 'calendar'],
        ['Dringend', d.urgent.length, '/tasks/all?priority=urgent', 'alert', 'red'], ['Überfällig', d.overdue.length, '/tasks/all?due=overdue', 'alert', 'red'], ['Blockiert', d.blocked.length, '/tasks/all?status=blocked', 'ban'],
        ['Ohne Verantwortliche', d.unassigned.length, '/tasks/all?owner=none', 'userX'], ['Ausstehende Freigaben', d.approvalsOpenTotal, '/approvals', 'shield']]
        .map(([l, v, href, ic, cls]) => html`<a class="stat ${v && cls ? cls : ''}" href="${href}"><span class="l">${icon(ic, 'sm')} ${t(l)}</span><span class="v">${v}</span></a>`)}</div></section>`,
    horizon: () => html`<section class="card w-12" data-module="horizon"><div class="card-head"><h3>${icon('timeline', 'sm')} ${t('Vorausschau')}</h3><span class="small faint">Was in den nächsten Wochen ansteht</span></div><div class="card-body">
      <div class="horizon">${[7, 14, 30, 60, 90].map((n) => html`<button class="${n === horizon ? 'active' : ''}" data-h="${n}"><div class="d">${n} Tage</div><div class="small muted">${d.horizon[n].tasks} Aufgaben · ${d.horizon[n].content} Posts</div><div class="small faint">${d.horizon[n].events} Events · ${d.horizon[n].renewals} Verträge</div></button>`)}</div>
      <div class="row wrap" style="margin-top:12px;gap:8px"><a class="btn sm" href="/tasks/all?view=timeline">${icon('timeline', 'sm')} Timeline öffnen</a><a class="btn sm" href="/calendar">${icon('calendar', 'sm')} Redaktionskalender</a><a class="btn sm" href="/events">${icon('plane', 'sm')} Events & Reisen</a></div></div></section>`,
    mine: (w) => card('mine', 'Meine Aufgaben', 'checkSquare', list(d.mine.slice(0, 8), taskItem, 'Keine offenen Aufgaben – stark!'), '/tasks/mine', w),
    overdue: (w) => card('overdue', 'Überfällig & blockiert', 'alert', list([...d.overdue, ...d.blocked.filter((b) => !d.overdue.find((o) => o.id === b.id))].slice(0, 8), taskItem, 'Nichts überfällig oder blockiert.'), '/tasks/all?due=overdue', w),
    urgent: (w) => card('urgent', 'Dringende Aufgaben', 'alert', list(d.urgent.slice(0, 8), taskItem, 'Keine dringenden Aufgaben.'), '/tasks/all?priority=urgent', w),
    unassigned: (w) => card('unassigned', 'Aufgaben ohne Verantwortliche', 'userX', list(d.unassigned.slice(0, 8), taskItem, 'Alle Aufgaben sind zugewiesen.'), '/inbox', w),
    approvals: (w) => card('approvals', 'Ausstehende Freigaben', 'shield', list(d.approvals, (a) => html`<li class="list-item" data-href="/approvals">${icon('shield', 'sm')}<span class="grow truncate">${a.title}</span><span class="faint small">${relTime(a.created_at)}</span></li>`, 'Keine Freigaben für dich offen.'), '/approvals', w),
    publications: (w) => card('publications', 'Anstehende Veröffentlichungen', 'calendar', list(d.publications, (c) => html`<li class="list-item" data-href="/calendar?open=${c.id}"><i class="brand-dot" style="background:${brandById(c.brand_id)?.color || 'var(--navy)'}"></i><span class="grow truncate">${c.title}</span><span class="small faint">${fmtDate(c.publish_date, { short: true })}${c.publish_time ? ` ${c.publish_time}` : ''}</span></li>`, 'Keine geplanten Veröffentlichungen.'), '/calendar', w),
    campaigns: (w) => card('campaigns', 'Aktive Kampagnen', 'flag', list(d.campaigns, (c) => html`<li class="list-item" data-href="/campaigns/${c.id}">${icon('flag', 'sm')}<span class="grow truncate">${c.name}</span><span class="small faint">bis ${fmtDate(c.end_date, { short: true })}</span></li>`, 'Keine aktiven Kampagnen.'), '/campaigns', w),
    events: (w) => card('events', 'Kommende Events', 'plane', list(d.events, (e) => html`<li class="list-item" data-href="/events/${e.id}"><i class="brand-dot" style="background:${brandById(e.brand_id)?.color || 'var(--navy)'}"></i><span class="grow truncate">${e.title}</span><span class="small faint">${fmtDate(e.start_date, { short: true })}</span></li>`, 'Keine anstehenden Events.'), '/events', w),
    team: (w) => card('team', 'Teamübersicht', 'users', list(d.team, (u) => html`<li class="list-item" data-href="/team">${avatar(u, 'sm')}<span class="grow truncate">${u.name}<span class="small faint"> · ${u.position}</span></span>${u.absent ? html`<span class="badge">abwesend</span>` : ''}<span class="small muted">${u.open} offen</span></li>`, 'Noch keine Teammitglieder.'), '/team', w),
    renewals: (w) => card('renewals', 'Vertragsverlängerungen', 'box', list(d.renewals, (x) => html`<li class="list-item" data-href="/tools?open=${x.id}">${icon('box', 'sm')}<span class="grow truncate">${x.name}</span><span class="small faint">${fmtDate(x.renewal_date, { short: true })}</span></li>`, 'Keine Verlängerungen in den nächsten 90 Tagen.'), '/tools', w),
    activity: (w) => card('activity', 'Letzte Aktivitäten', 'activity', list(d.activity, (a) => html`<li class="list-item" data-entity="${a.entity_type}:${a.entity_id}">${icon('activity', 'sm')}<span class="grow truncate"><strong>${a.actor || 'System'}</strong> ${a.summary}</span><span class="small faint">${relTime(a.created_at)}</span></li>`, 'Noch keine Aktivität.'), null, w),
    comments: (w) => card('comments', 'Neue Kommentare', 'message', list(d.comments, (c) => html`<li class="list-item" data-entity="${c.entity_type}:${c.entity_id}">${icon('message', 'sm')}<span class="grow truncate"><strong>${c.author}</strong>: ${renderMentions(c.body)}</span><span class="small faint">${relTime(c.created_at)}</span></li>`, 'Keine neuen Kommentare.'), null, w),
  };

  function draw() {
    el.innerHTML = String(html`<div class="page-head"><div><h1>${t(greet)}, ${store.me.firstName}</h1><p>${dateLong}</p></div>
      <div class="row"><button class="btn" data-config>${icon('settings', 'sm')} ${t('Dashboard anpassen')}</button></div></div>
      <div class="dash-grid">${order.filter((k) => !hidden.has(k) && R[k]).map((k) => R[k](MODULES.find((m) => m[0] === k)[2]))}</div>`);
  }
  draw();
  el.addEventListener('click', (e) => {
    const h = e.target.closest('[data-h]');
    if (h) { const n = Number(h.dataset.h); const to = new Date(Date.parse(todayStr() + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); persist({ horizon: n }); navigate(`/tasks/all?from=${todayStr()}&to=${to}&view=timeline`); return; }
    const tk = e.target.closest('[data-task]'); if (tk) return openTask(tk.dataset.task, { onChange: () => dashboard(host) });
    const hr = e.target.closest('[data-href]'); if (hr) return navigate(hr.dataset.href);
    const en = e.target.closest('[data-entity]');
    if (en) { const [type, id] = en.dataset.entity.split(':'); if (type === 'task') return openTask(id); return navigate({ content: `/calendar?open=${id}`, campaign: `/campaigns/${id}`, event: `/events/${id}`, media: `/media/${id}`, idea: '/ideas', contact: '/contacts', article: '/knowledge' }[type] || '/'); }
    if (e.target.closest('[data-config]')) configure();
  });

  async function persist(patch) {
    const dashboardCfg = { ...(store.me.settings?.dashboard || {}), ...patch };
    store.me.settings = { ...(store.me.settings || {}), dashboard: dashboardCfg };
    await api.patch('/api/me', { settings: { dashboard: dashboardCfg } }).catch(() => {});
  }

  function configure() {
    let ord = [...order];
    const draw2 = (box) => {
      box.querySelector('#mods').innerHTML = String(html`${ord.map((k, i) => { const m = MODULES.find((x) => x[0] === k); return html`<div class="row list-item" style="cursor:default"><label class="check grow"><input type="checkbox" data-k="${k}" ${hidden.has(k) ? '' : raw('checked')}> ${m[1]}</label>
        <button class="btn ghost sm" data-up="${i}" ${i === 0 ? raw('disabled') : ''} aria-label="Nach oben">↑</button><button class="btn ghost sm" data-down="${i}" ${i === ord.length - 1 ? raw('disabled') : ''} aria-label="Nach unten">↓</button></div>`; })}`);
    };
    modal({
      title: 'Dashboard anpassen', body: html`<p class="muted small" style="margin-top:0">Module ein- oder ausblenden und die Reihenfolge festlegen. Die Einstellung gilt nur für dich.</p><div id="mods"></div>`,
      foot: html`<button class="btn" data-reset>Standard</button><button class="btn primary" data-save>Speichern</button>`,
      onOpen: (box, entry) => {
        draw2(box);
        box.addEventListener('click', async (e) => {
          const up = e.target.closest('[data-up]'); const dn = e.target.closest('[data-down]');
          if (up) { const i = Number(up.dataset.up); [ord[i - 1], ord[i]] = [ord[i], ord[i - 1]]; draw2(box); }
          if (dn) { const i = Number(dn.dataset.down); [ord[i + 1], ord[i]] = [ord[i], ord[i + 1]]; draw2(box); }
          if (e.target.closest('[data-reset]')) { ord = MODULES.map((m) => m[0]); hidden.clear(); draw2(box); }
          if (e.target.closest('[data-save]')) {
            hidden.clear(); $$('[data-k]', box).forEach((c) => { if (!c.checked) hidden.add(c.dataset.k); });
            await persist({ order: ord, hidden: [...hidden] });
            order.splice(0, order.length, ...ord);
            entry.close(); draw(); toast('Dashboard gespeichert.');
          }
        });
      },
    });
  }
}
