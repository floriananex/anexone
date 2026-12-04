// Mediathek: private Dateiablage (außerhalb des öffentlichen Ordners), Auslieferung nur nach Rechteprüfung,
// Deduplizierung (lokal über SHA-256), Versionen, Verknüpfung mit beliebig vielen Objekten.
import { get, all, run, tx } from '../db.js';
import { getStore, isAssetKey } from '../storage.js';
import { config } from '../config.js';
import { requireUser, requireWriter, assertBrandsWritable, brandFilterSql } from '../auth.js';
import { assertRead, assertWrite } from '../access.js';
import { logActivity, commentsFor, activityFor } from '../services.js';
import { uuid, now, v, bad, HttpError, parseJson } from '../util.js';

const LINKABLE = ['task', 'content', 'campaign', 'event', 'idea', 'invoice', 'tool', 'contact', 'article'];
const INLINE_SAFE = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|wav)|application\/pdf|text\/plain)$/;

function mediaToApi(m) {
  return {
    id: m.id, name: m.name, mime: m.mime, size: m.size, externalUrl: m.external_url, brandId: m.brand_id, folder: m.folder, tags: parseJson(m.tags_json, []),
    approvalStatus: m.approval_status, version: m.version, rootId: m.root_id || m.id, previousVersionId: m.previous_version_id,
    uploadedBy: m.uploaded_by, createdAt: m.created_at, deletedAt: m.deleted_at, isTest: !!m.is_test,
    uploaderName: m.uploader_name, linkCount: m.link_count,
  };
}

export default function (r) {
  r.get('/api/media', (ctx) => {
    const user = requireUser(ctx);
    const q = ctx.query;
    const f = brandFilterSql(user, 'm.brand_id');
    const where = [f.sql, q.trash === '1' ? 'm.deleted_at IS NOT NULL' : 'm.deleted_at IS NULL'];
    const params = [...f.params];
    if (q.allVersions !== '1') where.push('NOT EXISTS (SELECT 1 FROM media n WHERE n.previous_version_id = m.id AND n.deleted_at IS NULL)');
    if (q.brand) { where.push('m.brand_id = ?'); params.push(q.brand); }
    if (q.folder) { where.push('m.folder = ?'); params.push(q.folder); }
    if (q.type === 'image') where.push("m.mime LIKE 'image/%'");
    if (q.type === 'video') where.push("m.mime LIKE 'video/%'");
    if (q.type === 'document') where.push("(m.mime LIKE 'application/%' OR m.mime LIKE 'text/%') AND m.external_url IS NULL");
    if (q.type === 'link') where.push('m.external_url IS NOT NULL');
    if (q.entityType && q.entityId) { where.push('EXISTS (SELECT 1 FROM media_links l WHERE l.media_id = m.id AND l.entity_type = ? AND l.entity_id = ?)'); params.push(q.entityType, q.entityId); }
    if (q.q) { where.push('(m.name LIKE ? OR m.tags_json LIKE ? OR m.folder LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    return all(`SELECT m.*, u.first_name || ' ' || u.last_name AS uploader_name, (SELECT COUNT(*) FROM media_links l WHERE l.media_id = m.id) AS link_count
                FROM media m LEFT JOIN users u ON u.id = m.uploaded_by WHERE ${where.join(' AND ')} ORDER BY m.created_at DESC LIMIT 1000`, ...params).map(mediaToApi);
  });

  r.get('/api/media/folders', (ctx) => {
    requireUser(ctx);
    return all("SELECT folder, COUNT(*) AS n FROM media WHERE deleted_at IS NULL AND folder != '' GROUP BY folder ORDER BY folder").map((x) => ({ name: x.folder, count: x.n }));
  });

  r.post('/api/media/upload', async (ctx) => {
    const user = requireUser(ctx);
    requireWriter(ctx);
    const q = ctx.query;
    const name = v.str(q.name, { max: 255, required: true, field: 'Dateiname' }).replace(/[\\/\0]/g, '_');
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(q.mime || '') ? q.mime : 'application/octet-stream';
    const brandId = q.brandId || null;
    if (brandId) assertBrandsWritable(user, [brandId]);
    let link = null;
    if (q.entityType && q.entityId) {
      if (!LINKABLE.includes(q.entityType)) throw bad('Verknüpfung nicht möglich.');
      assertWrite(user, q.entityType, q.entityId);
      link = { type: q.entityType, id: q.entityId };
    }
    let prev = null;
    if (q.previousVersionId) prev = assertWrite(user, 'media', q.previousVersionId);
    if (!ctx.request.body) throw bad('Leere Datei.');
    const declared = Number(ctx.header('content-length') || 0);
    if (declared > config.maxUploadMb * 1024 * 1024) throw new HttpError(413, `Datei zu groß (max. ${config.maxUploadMb} MB).`);
    const { key, size, sha256 } = await getStore().put(ctx.request.body, { maxBytes: config.maxUploadMb * 1024 * 1024 });
    if (!size) { getStore().deleteSync(key); throw bad('Leere Datei.'); }
    const id = uuid();
    tx(() => {
      run(`INSERT INTO media(id, name, mime, size, sha256, storage_key, brand_id, folder, tags_json, version, previous_version_id, root_id, uploaded_by, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, name, mime, size, sha256, key, prev ? prev.brand_id : brandId, prev ? prev.folder : (v.str(q.folder, { max: 120 }) || ''),
      prev ? prev.tags_json : '[]', prev ? prev.version + 1 : 1, prev ? prev.id : null, prev ? (prev.root_id || prev.id) : null, user.id, now());
      if (prev) {
        // Neue Version übernimmt alle Verknüpfungen der Vorversion
        for (const l of all('SELECT entity_type, entity_id FROM media_links WHERE media_id = ?', prev.id)) run('INSERT OR IGNORE INTO media_links(media_id, entity_type, entity_id) VALUES (?,?,?)', id, l.entity_type, l.entity_id);
      }
      if (link) run('INSERT OR IGNORE INTO media_links(media_id, entity_type, entity_id) VALUES (?,?,?)', id, link.type, link.id);
      logActivity(user.id, 'uploaded', 'media', id, prev ? `Neue Version v${prev.version + 1} von „${name}“ hochgeladen` : `Datei „${name}“ hochgeladen`);
      if (link) logActivity(user.id, 'updated', link.type, link.id, `Datei „${name}“ angehängt`);
    });
    const duplicate = !!sha256 && all('SELECT id FROM media WHERE sha256 = ? AND id != ? AND deleted_at IS NULL', sha256, id).length > 0;
    return { ...mediaToApi(get('SELECT * FROM media WHERE id = ?', id)), duplicateContent: duplicate };
  });

  // Externe Links (Canva, CapCut, Higgsfield, OneDrive, SharePoint …)
  r.post('/api/media/link', (ctx) => {
    const user = requireUser(ctx);
    requireWriter(ctx);
    const url = v.url(ctx.body.url, 'Link');
    if (!url) throw bad('Link ist erforderlich.');
    const brandId = ctx.body.brandId || null;
    if (brandId) assertBrandsWritable(user, [brandId]);
    const id = uuid();
    const host = new URL(url).hostname.replace(/^www\./, '');
    tx(() => {
      run('INSERT INTO media(id, name, mime, external_url, brand_id, folder, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?)',
        id, v.str(ctx.body.name, { max: 255 }) || host, 'text/uri-list', url, brandId, v.str(ctx.body.folder, { max: 120 }) || '', user.id, now());
      if (ctx.body.entityType && ctx.body.entityId) {
        if (!LINKABLE.includes(ctx.body.entityType)) throw bad('Verknüpfung nicht möglich.');
        assertWrite(user, ctx.body.entityType, ctx.body.entityId);
        run('INSERT INTO media_links(media_id, entity_type, entity_id) VALUES (?,?,?)', id, ctx.body.entityType, ctx.body.entityId);
      }
      logActivity(user.id, 'created', 'media', id, `Link „${host}“ hinzugefügt`);
    });
    return mediaToApi(get('SELECT * FROM media WHERE id = ?', id));
  });

  r.get('/api/media/:id', (ctx) => {
    const user = requireUser(ctx);
    const m = assertRead(user, 'media', ctx.params.id);
    const root = m.root_id || m.id;
    return {
      ...mediaToApi(m),
      versions: all('SELECT id, version, name, size, created_at, uploaded_by FROM media WHERE (id = ? OR root_id = ?) AND deleted_at IS NULL ORDER BY version', root, root),
      links: all('SELECT entity_type, entity_id FROM media_links WHERE media_id = ?', m.id).map((l) => ({
        type: l.entity_type, id: l.entity_id,
        title: get({ task: 'SELECT title FROM tasks WHERE id = ?', content: 'SELECT title FROM content_items WHERE id = ?', campaign: 'SELECT name AS title FROM campaigns WHERE id = ?', event: 'SELECT title FROM events WHERE id = ?' }[l.entity_type] || 'SELECT NULL AS title', l.entity_id)?.title,
      })),
      comments: commentsFor('media', m.id),
      activity: activityFor('media', m.id),
    };
  });

  r.patch('/api/media/:id', (ctx) => {
    const user = requireUser(ctx);
    const m = assertWrite(user, 'media', ctx.params.id);
    const b = ctx.body;
    if (b.name !== undefined) run('UPDATE media SET name = ? WHERE id = ?', v.str(b.name, { max: 255, required: true, field: 'Name' }), m.id);
    if (b.folder !== undefined) run('UPDATE media SET folder = ? WHERE id = ?', v.str(b.folder, { max: 120 }) || '', m.id);
    if (b.brandId !== undefined) { if (b.brandId) assertBrandsWritable(user, [b.brandId]); run('UPDATE media SET brand_id = ? WHERE id = ?', b.brandId || null, m.id); }
    if (b.tags !== undefined) run('UPDATE media SET tags_json = ? WHERE id = ?', JSON.stringify((b.tags || []).map((t) => String(t).slice(0, 40)).slice(0, 30)), m.id);
    if (b.approvalStatus !== undefined) run('UPDATE media SET approval_status = ? WHERE id = ?', v.oneOf(b.approvalStatus, ['draft', 'in_progress', 'submitted', 'in_review', 'changes_requested', 'approved', 'ready', 'published'], 'Freigabestatus'), m.id);
    logActivity(user.id, 'updated', 'media', m.id, 'Datei-Details geändert');
    return { ok: true };
  });

  // Verknüpfen / Lösen
  r.post('/api/media/:id/links', (ctx) => {
    const user = requireUser(ctx);
    const m = assertRead(user, 'media', ctx.params.id);
    const { entityType, entityId } = ctx.body;
    if (!LINKABLE.includes(entityType)) throw bad('Verknüpfung nicht möglich.');
    assertWrite(user, entityType, entityId);
    run('INSERT OR IGNORE INTO media_links(media_id, entity_type, entity_id) VALUES (?,?,?)', m.id, entityType, entityId);
    logActivity(user.id, 'updated', entityType, entityId, `Datei „${m.name}“ verknüpft`);
    return { ok: true };
  });
  r.delete('/api/media/:id/links/:type/:entityId', (ctx) => {
    const user = requireUser(ctx);
    assertWrite(user, ctx.params.type, ctx.params.entityId);
    run('DELETE FROM media_links WHERE media_id = ? AND entity_type = ? AND entity_id = ?', ctx.params.id, ctx.params.type, ctx.params.entityId);
    return { ok: true };
  });

  for (const [action, sql, label] of [['delete', 'deleted_at = ?', 'In den Papierkorb verschoben'], ['restore', 'deleted_at = NULL', 'Wiederhergestellt']]) {
    r.post(`/api/media/:id/${action}`, (ctx) => {
      const user = requireUser(ctx);
      const m = assertWrite(user, 'media', ctx.params.id);
      run(`UPDATE media SET ${sql} WHERE id = ?`, ...(action === 'delete' ? [now()] : []), m.id);
      logActivity(user.id, action, 'media', m.id, label);
      return { ok: true };
    });
  }

  // Geschützte Auslieferung (inline nur für sichere Typen, sonst Download). Unterstützt Range-Requests für Videos.
  for (const mode of ['download', 'view']) {
    r.get(`/api/media/:id/${mode}`, (ctx) => {
      const user = requireUser(ctx);
      const m = assertRead(user, 'media', ctx.params.id);
      if (m.external_url) return new Response(null, { status: 302, headers: { Location: m.external_url } });
      // Demo-Dateien liegen als statische, fiktive Assets unter /demo/
      if (isAssetKey(m.storage_key)) return new Response(null, { status: 302, headers: { Location: m.storage_key.slice(6), 'Cache-Control': 'private, max-age=3600' } });
      const file = getStore().open(m.storage_key);
      if (!file) throw new HttpError(404, 'Datei nicht im Speicher gefunden.');
      const inline = mode === 'view' && INLINE_SAFE.test(m.mime);
      const headers = {
        'Content-Type': inline ? m.mime : 'application/octet-stream',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(m.name)}`,
        'Cache-Control': 'private, max-age=3600', 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
      };
      const size = file.size;
      const range = /bytes=(\d*)-(\d*)/.exec(ctx.header('range') || '');
      if (range) {
        const start = range[1] ? Number(range[1]) : size - Number(range[2]);
        const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (start >= size || start < 0 || end < start) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
        return new Response(file.stream(start, end), { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } });
      }
      return new Response(file.stream(0, size - 1), { status: 200, headers: { ...headers, 'Content-Length': String(size) } });
    });
  }
}
