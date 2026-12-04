// Mediathek, Dokumente und Medienprüfung (Frame.io-inspiriert: Zeitmarken-Kommentare, Versionen, Vergleich, Freigabe).
import { api } from '../api.js';
import {
  html, raw, $$, icon, store, toast, toastError, formModal, confirmDialog, brandById, brandOptions, emptyState, fmtDate, fmtDateTime, fileSize, fmtTimecode, testBadge, avatar, userById, modal, selectOptions,
} from '../ui.js';
import { fileTile, isImage, isVideo, commentsSection, bindComments, activitySection, requestApproval, bindAttachments } from './common.js';
import { approvalPill, APPROVAL_STATES } from './content.js';
import { navigate } from '../app.js';

export async function media(host, params, query, extra = {}) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  const filter = { brand: extra.brand || '', type: extra.type || '', folder: '', q: '' };
  let folders = [];
  async function draw() {
    const [items, f] = await Promise.all([api.get('/api/media', filter), api.get('/api/media/folders')]);
    folders = f;
    el.innerHTML = String(html`${extra.embedded ? '' : html`<div class="page-head"><div><h1>${extra.title || 'Mediathek'}</h1><p>${extra.sub || 'Fotos, Videos, Logos, Grafiken, PDFs, Präsentationen und Links – privat gespeichert, einmal abgelegt, beliebig oft verknüpft.'}</p></div></div>`}
      <div class="card pad" style="margin-bottom:14px" data-up>
        <div class="dropzone" data-dropzone>${icon('upload')} <div><strong>Dateien hierher ziehen</strong> oder <u>auswählen</u> – Mehrfach-Upload, auch vom Smartphone</div><input type="file" multiple hidden data-file ${extra.type === 'image' ? raw('accept="image/*,video/*"') : ''}></div>
        <div class="row wrap" style="margin-top:10px"><label class="small muted">Ablegen unter:</label><select class="input sm" data-up-brand style="width:auto">${brandOptions(filter.brand, '– keine Marke –')}</select>
          <input class="input sm" data-up-folder placeholder="Ordner (optional)" list="folders" style="width:200px"><datalist id="folders">${folders.map((x) => html`<option value="${x.name}">`)}</datalist>
          <span class="grow"></span><button class="btn sm" data-link>${icon('link', 'sm')} Externen Link (Canva, CapCut, OneDrive …)</button></div><div data-progress></div></div>
      <div class="toolbar"><input class="input sm" data-f="q" placeholder="Dateien durchsuchen …" value="${filter.q}" style="width:220px">
        ${extra.brand ? '' : html`<select class="input sm" data-f="brand">${brandOptions(filter.brand, 'Alle Marken')}</select>`}
        <select class="input sm" data-f="type">${selectOptions([{ value: '', label: 'Alle Typen' }, { value: 'image', label: 'Bilder' }, { value: 'video', label: 'Videos' }, { value: 'document', label: 'Dokumente' }, { value: 'link', label: 'Links' }], filter.type)}</select>
        <select class="input sm" data-f="folder"><option value="">Alle Ordner</option>${folders.map((x) => html`<option value="${x.name}" ${filter.folder === x.name ? raw('selected') : ''}>${x.name} (${x.count})</option>`)}</select>
        <span class="grow"></span><span class="small faint">${items.length} Dateien · ${fileSize(items.reduce((s, m) => s + (m.size || 0), 0))}</span></div>
      ${items.length ? html`<div class="attachments" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr))">${items.map((m) => fileTile({ ...m, external_url: m.externalUrl }))}</div>` : emptyState('Noch keine Dateien.', 'image')}`);
    bindUpload();
  }
  function bindUpload() {
    const dz = el.querySelector('[data-dropzone]'); const input = dz.querySelector('[data-file]'); const prog = el.querySelector('[data-progress]');
    const up = async (files) => {
      for (const f of files) {
        const row = document.createElement('div'); row.className = 'upload-progress';
        row.innerHTML = String(html`<div class="row small"><span class="grow truncate">${f.name}</span><span data-pct>0 %</span><span class="faint">${fileSize(f.size)}</span></div><div class="progress"><i style="width:0"></i></div>`);
        prog.appendChild(row);
        try {
          await api.upload(f, { brandId: el.querySelector('[data-up-brand]').value, folder: el.querySelector('[data-up-folder]').value }, (p) => { row.querySelector('i').style.width = `${p * 100}%`; row.querySelector('[data-pct]').textContent = `${Math.round(p * 100)} %`; });
        } catch (e) { toastError(e); }
      }
      toast(`${files.length} Datei(en) hochgeladen.`);
      draw();
    };
    dz.onclick = () => input.click();
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
    dz.ondragleave = () => dz.classList.remove('over');
    dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); up([...e.dataTransfer.files]); };
    input.onchange = () => up([...input.files]);
    el.querySelector('[data-link]').onclick = () => formModal({
      title: 'Externen Link hinzufügen', fields: html`<label class="field full"><span>URL</span><input class="input" type="url" name="url" required placeholder="https://"></label><label class="field full"><span>Bezeichnung</span><input class="input" name="name"></label>`,
      onSubmit: async (d) => { await api.post('/api/media/link', { ...d, brandId: el.querySelector('[data-up-brand]').value || null, folder: el.querySelector('[data-up-folder]').value }); draw(); },
    });
  }
  el.addEventListener('change', (e) => { if (e.target.matches('select[data-f]')) { filter[e.target.dataset.f] = e.target.value; draw(); } });
  let h; el.addEventListener('input', (e) => { if (e.target.matches('input[data-f]')) { clearTimeout(h); h = setTimeout(() => { filter.q = e.target.value; draw().then(() => { const i = el.querySelector('input[data-f]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); } });
  await draw();
}

export const documents = (host, p, q, extra = {}) => media(host, p, q, { ...extra, type: 'document', title: 'Dokumente', sub: 'PDFs, Präsentationen, Briefings, Verträge und Vorlagen.' });

// ---------- Einzelansicht / Medienprüfung ----------
export async function mediaItem(host, [id]) {
  const el = document.createElement('div'); host.innerHTML = ''; host.appendChild(el);
  let m; let compare = null;
  const canWrite = store.me.role !== 'guest';
  const load = async () => { m = await api.get(`/api/media/${id}`); draw(); };
  const stage = (x) => {
    if (x.externalUrl) return html`<div style="padding:40px;text-align:center;color:#fff">${icon('link')}<p><a href="${x.externalUrl}" target="_blank" rel="noopener noreferrer" style="color:#fff;text-decoration:underline">${x.externalUrl}</a></p></div>`;
    if (isImage(x)) return html`<img src="/api/media/${x.id}/view" alt="${x.name}">`;
    if (isVideo(x)) return html`<video src="/api/media/${x.id}/view" controls preload="metadata" playsinline data-video></video>`;
    if (x.mime === 'application/pdf') return html`<iframe src="/api/media/${x.id}/view" title="${x.name}"></iframe>`;
    return html`<div style="padding:40px;text-align:center;color:#ccd">${icon('file')}<p>Keine Vorschau für diesen Dateityp.</p><a class="btn" href="/api/media/${x.id}/download">${icon('download', 'sm')} Herunterladen</a></div>`;
  };
  function draw() {
    const video = isVideo(m);
    el.innerHTML = String(html`<div class="page-head"><div><a class="small muted" href="/media">${icon('chevronLeft', 'sm')} Mediathek</a><h1 style="margin-top:4px" class="truncate">${m.name} ${testBadge(m.isTest)}</h1>
      <p>${fileSize(m.size)} · v${m.version} · ${fmtDateTime(m.createdAt)} · ${approvalPill(m.approvalStatus)}</p></div>
      <div class="row wrap">${!m.externalUrl ? html`<a class="btn" href="/api/media/${m.id}/download">${icon('download', 'sm')} Download</a>` : ''}
        ${canWrite ? html`${!m.externalUrl ? html`<button class="btn" data-version>${icon('upload', 'sm')} Neue Version</button>` : ''}<button class="btn" data-approve>${icon('shield', 'sm')} Zur Freigabe</button><button class="btn" data-edit>${icon('settings', 'sm')} Details</button><button class="btn ghost danger" data-del>${icon('trash', 'sm')}</button>` : ''}</div></div>
      <div class="viewer"><div>
        ${compare ? html`<div class="grid cols-2"><div><div class="small muted" style="margin-bottom:4px">v${compare.version} (Vergleich)</div><div class="viewer-stage">${stage(compare)}</div></div><div><div class="small muted" style="margin-bottom:4px">v${m.version} (aktuell)</div><div class="viewer-stage">${stage(m)}</div></div></div>` : html`<div class="viewer-stage">${stage(m)}</div>`}
        ${video ? html`<div class="markers" title="Kommentar-Zeitmarken">${m.comments.filter((c) => c.timecode != null).map((c) => html`<i data-seek="${c.timecode}" title="${fmtTimecode(c.timecode)}: ${c.body}" style="left:calc(${c.timecode} / var(--dur, 1) * 100%)"></i>`)}</div>
          <div class="small faint" style="margin-top:6px">Tipp: Video pausieren und kommentieren – der Kommentar wird automatisch mit der aktuellen Position verknüpft (z. B. „Textstörer bei 0:15 ändern“).</div>` : ''}
        ${m.versions.length > 1 ? html`<div class="section-title"><span>Versionen</span></div><div class="row wrap">${m.versions.map((v) => html`<a class="chip ${v.id === m.id ? 'active' : ''}" href="/media/${v.id}">v${v.version} · ${fmtDate(v.created_at, { short: true })}</a>`)}
          <select class="input sm" data-compare style="width:auto"><option value="">Vergleichen mit …</option>${m.versions.filter((v) => v.id !== m.id).map((v) => html`<option value="${v.id}">v${v.version}</option>`)}</select></div>` : ''}
        <div class="section-title"><span>Verknüpft mit (${m.links.length})</span></div>
        ${m.links.length ? m.links.map((l) => html`<a class="list-item" href="${{ task: `/tasks/${l.id}`, content: `/calendar?open=${l.id}`, campaign: `/campaigns/${l.id}`, event: `/events/${l.id}` }[l.type] || '#'}">${icon({ task: 'checkSquare', content: 'calendar', campaign: 'flag', event: 'plane' }[l.type] || 'link', 'sm')}<span class="grow">${l.title || l.type}</span><span class="badge">${l.type}</span></a>`) : html`<div class="faint small">Noch nicht verknüpft – Dateien können in Aufgaben, Kampagnen, Events und Content-Einträgen „Aus Mediathek“ verknüpft werden.</div>`}
      </div>
      <div class="card pad"><div class="row wrap" style="margin-bottom:8px">${m.brandId ? html`<span class="badge"><i class="d" style="background:${brandById(m.brandId)?.color}"></i>${brandById(m.brandId)?.name}</span>` : ''}${m.folder ? html`<span class="badge">${icon('folder', 'sm')} ${m.folder}</span>` : ''}${m.tags.map((t) => html`<span class="badge">#${t}</span>`)}</div>
        <div class="small muted">Hochgeladen von ${userById(m.uploadedBy)?.name || '–'}</div>
        <div data-cw>${commentsSection(m.comments, { canWrite, video })}</div>${activitySection(m.activity)}</div></div>`);
    const v = el.querySelector('[data-video]');
    if (v) {
      v.addEventListener('loadedmetadata', () => el.querySelector('.markers')?.style.setProperty('--dur', v.duration || 1));
      v.addEventListener('timeupdate', () => { const c = el.querySelector('[data-cur]'); if (c) c.textContent = fmtTimecode(v.currentTime); });
    }
    bindComments(el.querySelector('[data-cw]'), 'media', id, { onChange: load, getTime: v ? () => Math.round(v.currentTime * 10) / 10 : null });
  }
  el.addEventListener('click', async (e) => {
    const s = e.target.closest('[data-seek]'); if (s) { const v = el.querySelector('[data-video]'); if (v) { v.currentTime = Number(s.dataset.seek); v.play().catch(() => {}); v.pause(); } return; }
    if (e.target.closest('[data-approve]')) return requestApproval('media', id, load);
    if (e.target.closest('[data-del]')) { if (await confirmDialog('Datei in den Papierkorb verschieben? Verknüpfungen bleiben bis zur endgültigen Löschung erhalten.', { okLabel: 'In den Papierkorb', danger: true })) { await api.post(`/api/media/${id}/delete`); navigate('/media'); } return; }
    if (e.target.closest('[data-version]')) {
      const input = document.createElement('input'); input.type = 'file';
      input.onchange = async () => { try { const r = await api.upload(input.files[0], { previousVersionId: id }, () => {}); toast(`Version v${r.version} hochgeladen.`); navigate(`/media/${r.id}`); } catch (er) { toastError(er); } };
      input.click(); return;
    }
    if (e.target.closest('[data-edit]')) return formModal({
      title: 'Datei-Details', fields: html`<label class="field full"><span>Name</span><input class="input" name="name" value="${m.name}" required></label>
        <label class="field"><span>Marke</span><select class="input" name="brandId">${brandOptions(m.brandId)}</select></label><label class="field"><span>Ordner</span><input class="input" name="folder" value="${m.folder}"></label>
        <label class="field"><span>Freigabestatus</span><select class="input" name="approvalStatus">${selectOptions(APPROVAL_STATES.map(([v, l]) => ({ value: v, label: l })), m.approvalStatus)}</select></label>
        <label class="field"><span>Tags (kommagetrennt)</span><input class="input" name="tags" value="${m.tags.join(', ')}"></label>`,
      onSubmit: async (d) => { await api.patch(`/api/media/${id}`, { ...d, brandId: d.brandId || null, tags: d.tags.split(',').map((x) => x.trim()).filter(Boolean) }); load(); },
    });
  });
  el.addEventListener('change', async (e) => { if (e.target.matches('[data-compare]')) { compare = e.target.value ? await api.get(`/api/media/${e.target.value}`) : null; draw(); } });
  await load();
}
