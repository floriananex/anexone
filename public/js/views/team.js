// Team: Übersicht, Kapazitätsplanung (auf Basis zugewiesener Aufgaben & geschätzter Aufwände), Abwesenheiten, Teamkalender.
// Bewusst keine versteckte Überwachung oder automatische Leistungsbewertung.
import { api } from '../api.js';
import { html, raw, icon, store, toast, toastError, formModal, confirmDialog, avatar, emptyState, fmtDate, todayStr, userOptions, selectOptions, userById } from '../ui.js';

const KIND = { vacation: 'Urlaub', sick: 'Krank', travel: 'Dienstreise', training: 'Weiterbildung', other: 'Sonstiges' };

export async function team(host) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const list = await api.get('/api/team');
  el.innerHTML = String(html`<div class="page-head"><div><h1>Teamübersicht</h1><p>Wer arbeitet woran – Zuständigkeiten, offene Aufgaben, Deadlines und Abwesenheiten.</p></div>
    ${store.me.role === 'admin' ? html`<a class="btn primary" href="/admin/users">${icon('plus', 'sm')} Mitarbeitende einladen</a>` : ''}</div>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">${list.map((u) => html`<section class="card pad">
      <div class="row" style="gap:12px">${avatar(u, 'lg')}<div class="grow" style="min-width:0"><div style="font-weight:650">${u.name} ${u.isTest ? html`<span class="badge test">Testdaten</span>` : ''}</div><div class="small muted">${u.position || '–'}${u.department ? ` · ${u.department}` : ''}</div>
        ${u.availability ? html`<div class="small" style="color:var(--ok)">● ${u.availability}</div>` : ''}</div></div>
      <div class="row wrap" style="margin:10px 0">${u.brands.map((b) => html`<span class="badge"><i class="d" style="background:${b.color}"></i>${b.name}</span>`)}</div>
      <div class="grid cols-2" style="gap:8px"><a class="stat" href="/tasks/all?owner=${u.id}"><span class="l">Offen</span><span class="v">${u.open}</span></a><a class="stat" href="/tasks/all?owner=${u.id}&status=in_progress"><span class="l">In Bearbeitung</span><span class="v">${u.inProgress}</span></a></div>
      ${u.nextDeadlines.length ? html`<div class="section-title" style="margin-top:14px"><span>Nächste Deadlines</span></div>${u.nextDeadlines.map((t) => html`<a class="list-item" href="/tasks/${t.id}"><span class="grow truncate small">${t.title}</span><span class="small faint">${fmtDate(t.date, { short: true })}</span></a>`)}` : ''}
      ${u.campaigns.length ? html`<div class="section-title"><span>Aktuelle Projekte</span></div><div class="row wrap">${u.campaigns.map((c) => html`<a class="badge" href="/campaigns/${c.id}">${icon('flag', 'sm')} ${c.name}</a>`)}</div>` : ''}
      ${u.absences.length ? html`<div class="section-title"><span>Abwesenheiten</span></div>${u.absences.map((a) => html`<div class="small">${KIND[a.kind]}: ${fmtDate(a.start_date)} – ${fmtDate(a.end_date)}${a.deputy_name ? html` · Vertretung: <strong>${a.deputy_name}</strong>` : ''}</div>`)}` : ''}
    </section>`)}</div>`);
}

export async function capacity(host) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  let weekly = Number(localStorage.getItem('anex-capacity-hours') || 32);
  const list = await api.get('/api/team', { weeks: 6 });
  const draw = () => {
    el.innerHTML = String(html`<div class="page-head"><div><h1>Kapazitätsplanung</h1><p>Geplante Stunden je Woche auf Basis der geschätzten Aufwände offener Aufgaben (nach interner Deadline). Planungshilfe – keine Leistungsbewertung.</p></div>
      <label class="row small">Verfügbare Stunden / Woche <input class="input sm" type="number" min="1" max="60" value="${weekly}" data-weekly style="width:80px"></label></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Person</th>${(list[0]?.capacity || []).map((w) => html`<th>${fmtDate(w.from, { short: true })} – ${fmtDate(w.to, { short: true })}</th>`)}</tr></thead><tbody>
      ${list.map((u) => html`<tr style="cursor:default"><td><span class="row">${avatar(u, 'sm')} ${u.name}</span></td>${u.capacity.map((w) => { const absent = u.absences.some((a) => a.start_date <= w.to && a.end_date >= w.from); const pct = Math.round((w.hours / weekly) * 100);
        const c = absent ? 'var(--text-3)' : pct > 100 ? 'var(--red)' : pct > 80 ? 'var(--warn)' : 'var(--ok)';
        return html`<td><div class="row small" style="justify-content:space-between"><strong style="color:${c}">${w.hours} h</strong><span class="faint">${absent ? 'abwesend' : `${pct} %`}</span></div><div class="progress" style="margin-top:4px"><i style="width:${Math.min(100, pct)}%;background:${c}"></i></div></td>`; })}</tr>`)}
      </tbody></table></div><p class="small faint">Aufgaben ohne Aufwandsschätzung zählen mit 0 h. Aufwände pflegst du im Aufgaben-Detailpanel.</p>`);
  };
  el.addEventListener('change', (e) => { if (e.target.matches('[data-weekly]')) { weekly = Number(e.target.value) || 32; localStorage.setItem('anex-capacity-hours', weekly); draw(); } });
  draw();
}

export async function absences(host) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const draw = async () => {
    const list = await api.get('/api/absences');
    el.innerHTML = String(html`<div class="page-head"><div><h1>Abwesenheiten</h1><p>Urlaube, Dienstreisen und Vertretungen – damit Deadlines nicht unbemerkt liegen bleiben.</p></div><button class="btn primary" data-new>${icon('plus', 'sm')} Abwesenheit eintragen</button></div>
      ${list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Person</th><th>Art</th><th>Von</th><th>Bis</th><th>Vertretung</th><th>Notiz</th><th></th></tr></thead><tbody>${list.map((a) => html`<tr style="cursor:default"><td><span class="row">${avatar(a.user_id, 'sm')} ${a.user_name}</span></td><td>${KIND[a.kind]}</td><td>${fmtDate(a.start_date)}</td><td>${fmtDate(a.end_date)}</td><td>${a.deputy_name || '–'}</td><td>${a.note}</td>
        <td>${a.user_id === store.me.id || store.me.role === 'admin' ? html`<button class="btn ghost sm" data-del="${a.id}">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>` : emptyState('Keine aktuellen oder geplanten Abwesenheiten.', 'sun')}`);
  };
  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-new]')) formModal({
      title: 'Abwesenheit eintragen', fields: html`${store.me.role === 'admin' ? html`<label class="field full"><span>Person</span><select class="input" name="userId">${userOptions(store.me.id, undefined)}</select></label>` : ''}
        <label class="field"><span>Art</span><select class="input" name="kind">${selectOptions(Object.entries(KIND).map(([v, l]) => ({ value: v, label: l })), 'vacation')}</select></label>
        <label class="field"><span>Vertretung</span><select class="input" name="deputyUserId">${userOptions('', '– keine –')}</select></label>
        <label class="field"><span>Von</span><input class="input" type="date" name="startDate" required></label><label class="field"><span>Bis</span><input class="input" type="date" name="endDate" required></label>
        <label class="field full"><span>Notiz</span><input class="input" name="note"></label>`,
      onSubmit: async (d) => { await api.post('/api/absences', { ...d, deputyUserId: d.deputyUserId || null }); toast('Eingetragen.'); draw(); },
    });
    const d = e.target.closest('[data-del]'); if (d && (await confirmDialog('Abwesenheit löschen?'))) { await api.del(`/api/absences/${d.dataset.del}`); draw(); }
  });
  await draw();
}

export async function teamCalendar(host) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const [abs, events, tasks] = await Promise.all([api.get('/api/absences'), api.get('/api/events', { upcoming: '1' }), api.get('/api/tasks', { open: '1' })]);
  const start = new Date(todayStr() + 'T12:00:00Z'); start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const days = Array.from({ length: 28 }, (_, i) => { const d = new Date(start); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
  el.innerHTML = String(html`<div class="page-head"><div><h1>Teamkalender</h1><p>Abwesenheiten, Events und Deadlines des Teams – die nächsten vier Wochen.</p></div></div>
    <div class="cal"><div class="cal-head">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => html`<div>${d}</div>`)}</div><div class="cal-grid">
    ${days.map((d) => html`<div class="cal-cell ${d === todayStr() ? 'today' : ''}"><span class="n">${Number(d.slice(8))}</span>
      ${abs.filter((a) => a.start_date <= d && a.end_date >= d).map((a) => html`<div class="cal-ev" style="border-left-color:var(--warn)" title="${KIND[a.kind]}">${icon('sun', 'sm')} ${a.user_name.split(' ')[0]}</div>`)}
      ${events.filter((e) => e.startDate && e.startDate.slice(0, 10) <= d && (e.endDate || e.startDate).slice(0, 10) >= d).map((e) => html`<a class="cal-ev" href="/events/${e.id}" style="border-left-color:var(--red)">${e.title}</a>`)}
      ${tasks.filter((t) => (t.internalDeadline || '').slice(0, 10) === d && t.ownerId).slice(0, 3).map((t) => html`<a class="cal-ev" href="/tasks/${t.id}">${userById(t.ownerId)?.firstName}: ${t.title}</a>`)}</div>`)}</div></div>`);
}
