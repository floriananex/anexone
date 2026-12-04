// Wiederverwendbare Bausteine: Mehrfachauswahl, Rich-Text-Editor, Anhänge/Uploads, Kommentare, Aktivität, Freigabe anfordern.
import { api } from '../api.js';
import {
  html, raw, $, $$, icon, store, toast, toastError, popover, closePopover, avatar, relTime, fileSize, fmtTimecode, renderMentions,
  formModal, emptyState, fmtDateTime, esc,
} from '../ui.js';

export function multiPicker(anchor, items, selected, onChange, { title = '' } = {}) {
  const sel = new Set(selected);
  const draw = () => html`${title ? html`<div class="small faint" style="padding:6px 10px">${title}</div>` : ''}
    <input class="input sm" placeholder="Filtern …" id="mp-f" style="margin:4px 0 6px">
    <div id="mp-l">${items.map((it) => html`<label class="menu-item" data-label="${it.label.toLowerCase()}"><input type="checkbox" value="${it.value}" ${sel.has(it.value) ? raw('checked') : ''} style="accent-color:var(--navy)">
      ${it.color ? html`<i class="brand-dot" style="background:${it.color}"></i>` : ''}${it.avatar ? it.avatar : ''}<span class="grow">${it.label}</span></label>`)}</div>`;
  popover(anchor, draw(), {
    onOpen: (p) => {
      p.querySelector('#mp-f').addEventListener('input', (e) => $$('[data-label]', p).forEach((l) => { l.hidden = !l.dataset.label.includes(e.target.value.toLowerCase()); }));
      p.addEventListener('change', (e) => {
        if (e.target.type !== 'checkbox') return;
        if (e.target.checked) sel.add(e.target.value); else sel.delete(e.target.value);
        onChange([...sel]);
      });
    },
  });
}

// ---------- Rich-Text-Editor (bewusst schlank; Server bereinigt per Allowlist) ----------
export function rteHtml(id, value) {
  return html`<div class="rte-toolbar" role="toolbar" aria-label="Formatierung">
    <button type="button" data-cmd="bold" title="Fett"><b>B</b></button><button type="button" data-cmd="italic" title="Kursiv"><i>I</i></button>
    <button type="button" data-cmd="underline" title="Unterstrichen"><u>U</u></button><button type="button" data-cmd="insertUnorderedList" title="Aufzählung">•</button>
    <button type="button" data-cmd="insertOrderedList" title="Nummerierung">1.</button><button type="button" data-cmd="formatBlock" data-val="h3" title="Überschrift">H</button>
    <button type="button" data-cmd="createLink" title="Link">${icon('link', 'sm')}</button><button type="button" data-cmd="removeFormat" title="Formatierung entfernen">⌫</button></div>
    <div class="rte rich" id="${id}" contenteditable="true" role="textbox" aria-multiline="true">${raw(value || '')}</div>`;
}
export function bindRte(container, id, onSave) {
  const ed = container.querySelector('#' + id);
  const bar = ed.previousElementSibling;
  bar.addEventListener('mousedown', (e) => e.preventDefault());
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd]'); if (!b) return;
    let val = b.dataset.val || null;
    if (b.dataset.cmd === 'createLink') { val = prompt('Link (https://…)'); if (!val || !/^https?:\/\//.test(val)) return; }
    document.execCommand(b.dataset.cmd, false, val);
    ed.focus();
  });
  let last = ed.innerHTML;
  ed.addEventListener('blur', () => { if (ed.innerHTML !== last) { last = ed.innerHTML; onSave(ed.innerHTML); } });
}

// ---------- Anhänge ----------
export function isImage(m) { return /^image\//.test(m.mime); }
export function isVideo(m) { return /^video\//.test(m.mime); }
export function fileTile(m) {
  const thumb = m.external_url || m.externalUrl ? html`${icon('link')}` : isImage(m) ? html`<img src="/api/media/${m.id}/view" alt="" loading="lazy">` : isVideo(m) ? html`<span style="display:grid;place-items:center">${icon('video')}</span>` : html`${icon('file')}`;
  return html`<a class="file-tile" href="/media/${m.id}"><div class="file-thumb">${thumb}</div><div class="file-meta"><div class="truncate" style="font-weight:550">${m.name}</div>
    <div class="faint">${m.external_url || m.externalUrl ? 'Externer Link' : fileSize(m.size)}${m.version > 1 ? ` · v${m.version}` : ''}</div></div></a>`;
}

export function attachmentsSection(entityType, entityId, media, { canWrite = true, brandId = null } = {}) {
  return html`<div class="section-title"><span>Anhänge (${media.length})</span>${canWrite ? html`<span class="row"><button class="btn ghost sm" data-add-link>${icon('link', 'sm')} Link</button><button class="btn ghost sm" data-pick-media>${icon('folder', 'sm')} Aus Mediathek</button></span>` : ''}</div>
    ${media.length ? html`<div class="attachments">${media.map(fileTile)}</div>` : ''}
    ${canWrite ? html`<div class="dropzone" data-dropzone style="margin-top:10px">${icon('upload')} <div>Dateien hierher ziehen oder <u>auswählen</u> – Fotos, Videos, PDFs …</div><input type="file" multiple hidden data-file></div><div data-progress></div>` : ''}`;
}

export function bindAttachments(container, entityType, entityId, { brandId = null, onChange } = {}) {
  const dz = container.querySelector('[data-dropzone]');
  if (!dz) return;
  const input = dz.querySelector('[data-file]');
  const prog = container.querySelector('[data-progress]');
  dz.addEventListener('click', () => input.click());
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('over'); upload([...e.dataTransfer.files]); });
  input.addEventListener('change', () => upload([...input.files]));
  async function upload(files) {
    for (const f of files) {
      const row = document.createElement('div');
      row.className = 'upload-progress';
      row.innerHTML = String(html`<div class="row small"><span class="grow truncate">${f.name}</span><span class="faint" data-pct>0 %</span><span class="faint">${fileSize(f.size)}</span></div><div class="progress"><i style="width:0"></i></div>`);
      prog.appendChild(row);
      try {
        const res = await api.upload(f, { entityType, entityId, brandId }, (p) => { row.querySelector('i').style.width = `${Math.round(p * 100)}%`; row.querySelector('[data-pct]').textContent = `${Math.round(p * 100)} %`; });
        if (res.duplicateContent) toast(`„${f.name}“: identische Datei existiert bereits – Speicher wird geteilt.`);
        row.remove();
      } catch (e) { row.querySelector('[data-pct]').textContent = 'Fehler'; toastError(e); }
    }
    onChange?.();
  }
  container.querySelector('[data-add-link]')?.addEventListener('click', () => formModal({
    title: 'Externen Link anhängen',
    fields: html`<label class="field full"><span>URL (Canva, CapCut, Higgsfield, OneDrive, SharePoint …)</span><input class="input" name="url" type="url" required placeholder="https://"></label>
      <label class="field full"><span>Bezeichnung</span><input class="input" name="name"></label>`,
    onSubmit: async (d) => { await api.post('/api/media/link', { ...d, entityType, entityId, brandId }); onChange?.(); },
  }));
  container.querySelector('[data-pick-media]')?.addEventListener('click', async (e) => {
    const list = await api.get('/api/media', brandId ? { brand: brandId } : {});
    popover(e.currentTarget, html`<div class="small faint" style="padding:6px 10px">Datei aus der Mediathek verknüpfen (keine Kopie)</div>
      ${list.length ? list.slice(0, 60).map((m) => html`<button class="menu-item" data-m="${m.id}">${icon(isImage(m) ? 'image' : isVideo(m) ? 'video' : m.externalUrl ? 'link' : 'file', 'sm')}<span class="grow truncate">${m.name}</span></button>`) : html`<div class="empty">Mediathek ist leer.</div>`}`, {
      onOpen: (p) => p.addEventListener('click', async (ev) => {
        const b = ev.target.closest('[data-m]'); if (!b) return;
        try { await api.post(`/api/media/${b.dataset.m}/links`, { entityType, entityId }); closePopover(); toast('Datei verknüpft.'); onChange?.(); } catch (er) { toastError(er); }
      }),
    });
  });
}

// ---------- Kommentare ----------
export function commentsSection(comments, { canWrite = true, video = false } = {}) {
  return html`<div class="section-title"><span>Kommentare (${comments.length})</span></div>
    <div data-comments>${comments.length ? comments.map((c) => html`<div class="comment ${c.resolved_at ? 'resolved' : ''}" data-c="${c.id}">${avatar(c.author_id || { name: c.author_name || 'Gelöschter Benutzer' }, 'sm')}
      <div class="grow"><div class="row small"><strong>${c.author_name || 'Gelöschter Benutzer'}</strong><span class="faint">${relTime(c.created_at)}</span>
      ${c.timecode != null ? html`<button class="timecode" data-seek="${c.timecode}" title="Zu dieser Stelle springen">${fmtTimecode(c.timecode)}</button>` : ''}
      <span class="grow"></span>${canWrite ? html`<button class="btn ghost sm" data-resolve="${c.id}" data-state="${c.resolved_at ? '1' : '0'}" title="${c.resolved_at ? 'Wieder öffnen' : 'Als erledigt markieren'}">${icon('check', 'sm')}</button>` : ''}
      ${c.author_id === store.me.id || store.me.role === 'admin' ? html`<button class="btn ghost sm" data-delc="${c.id}" title="Löschen">${icon('trash', 'sm')}</button>` : ''}</div>
      <div class="body">${renderMentions(c.body)}</div></div></div>`) : html`<div class="faint small" style="padding:6px 0">Noch keine Kommentare.</div>`}</div>
    ${canWrite ? html`<form data-comment-form style="margin-top:10px"><textarea class="input" name="body" rows="2" placeholder="Kommentar schreiben … mit @Vorname erwähnen" required></textarea>
      <div class="row" style="justify-content:space-between;margin-top:6px">${video ? html`<label class="check small"><input type="checkbox" name="withTime" checked> Mit aktueller Videoposition <span class="timecode" data-cur>0:00</span></label>` : html`<span class="small faint">Strg+Enter zum Senden</span>`}
      <button class="btn navy sm">Kommentieren</button></div></form>` : ''}`;
}

export function bindComments(container, entityType, entityId, { onChange, getTime } = {}) {
  const form = container.querySelector('[data-comment-form]');
  if (form) {
    const ta = form.querySelector('textarea');
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) form.requestSubmit(); });
    mentionAutocomplete(ta);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = ta.value.trim(); if (!body) return;
      const timecode = getTime && form.withTime?.checked ? getTime() : null;
      try { await api.post('/api/comments', { entityType, entityId, body, timecode }); ta.value = ''; onChange?.(); } catch (er) { toastError(er); }
    });
  }
  container.addEventListener('click', async (e) => {
    const r = e.target.closest('[data-resolve]');
    if (r) { await api.patch(`/api/comments/${r.dataset.resolve}`, { resolved: r.dataset.state !== '1' }).catch(toastError); onChange?.(); }
    const d = e.target.closest('[data-delc]');
    if (d && confirm('Kommentar löschen?')) { await api.del(`/api/comments/${d.dataset.delc}`).catch(toastError); onChange?.(); }
  });
}

function mentionAutocomplete(ta) {
  ta.addEventListener('input', () => {
    const before = ta.value.slice(0, ta.selectionStart);
    const m = /@([\p{L}]*)$/u.exec(before);
    if (!m) { closePopover(); return; }
    const q = m[1].toLowerCase();
    const users = store.users.filter((u) => u.active && (u.firstName.toLowerCase().startsWith(q) || u.lastName.toLowerCase().startsWith(q))).slice(0, 6);
    if (!users.length) { closePopover(); return; }
    popover(ta, html`${users.map((u) => html`<button type="button" class="menu-item" data-u="${u.firstName} ${u.lastName}">${avatar(u, 'sm')} ${u.name}</button>`)}`, {
      onOpen: (p) => p.addEventListener('mousedown', (e) => {
        const b = e.target.closest('[data-u]'); if (!b) return;
        e.preventDefault();
        const start = before.length - m[0].length;
        ta.value = ta.value.slice(0, start) + '@' + b.dataset.u + ' ' + ta.value.slice(ta.selectionStart);
        closePopover(); ta.focus();
      }),
    });
  });
}

export function activitySection(activity) {
  return html`<div class="section-title"><span>Aktivitätsverlauf</span></div>
    ${activity.length ? activity.map((a) => html`<div class="activity-item">${icon('activity', 'sm')}<span class="grow"><strong>${a.actor_name || 'System'}</strong> · ${a.summary}</span><span class="faint" title="${fmtDateTime(a.created_at)}">${relTime(a.created_at)}</span></div>`) : html`<div class="faint small">Keine Aktivität.</div>`}`;
}

export function requestApproval(entityType, entityId, onDone) {
  const reviewers = store.users.filter((u) => u.active && ['admin', 'approver'].includes(u.role));
  if (!reviewers.length) { toast('Es gibt noch keine freigabeberechtigten Personen (Rolle „Freigabeberechtigter“ oder Administrator).', 'error'); return; }
  formModal({
    title: 'Zur Freigabe einreichen', submitLabel: 'Einreichen',
    fields: html`<div class="field full"><span class="small" style="font-weight:600;color:var(--text-2)">Freigabeberechtigte</span>
      ${reviewers.map((u) => html`<label class="check" style="display:flex;margin:6px 0"><input type="checkbox" name="reviewerIds" data-multi value="${u.id}" ${u.id !== store.me.id ? '' : ''}> ${avatar(u, 'sm')} ${u.name} <span class="faint small">${u.position}</span></label>`)}</div>
      <label class="field"><span>Gewünscht bis</span><input class="input" type="date" name="dueDate"></label>
      <label class="field full"><span>Hinweis an Prüfer:innen</span><textarea class="input" name="note" rows="3"></textarea></label>`,
    onSubmit: async (d) => { await api.post('/api/approvals', { entityType, entityId, ...d }); toast('Zur Freigabe eingereicht.'); onDone?.(); },
  });
}

export const brandMulti = (ids) => store.brands.map((b) => ({ value: b.id, label: b.name, color: b.color }));
export const userMulti = () => store.users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name, avatar: avatar(u, 'sm') }));
export { esc };
