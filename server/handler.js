// Plattformneutraler API-Handler auf Basis der Web-Standard-Klassen Request/Response.
// Wird lokal vom Node.js-Server (server/app.js) und auf Cloudflare vom Durable Object (worker/index.js) aufgerufen.
import { config } from './config.js';
import { Router, parseCookies, securityHeaders } from './http.js';
import { loadSession, SESSION_COOKIE } from './auth.js';
import { HttpError } from './util.js';
import authRoutes from './routes/auth.js';
import taskRoutes from './routes/tasks.js';
import moduleRoutes from './routes/modules.js';
import mediaRoutes from './routes/media.js';
import coreRoutes from './routes/core.js';

// Cloudflare Durable Objects erlauben LIKE-Muster bis 50 Byte → Suchbegriffe kürzen (UTF-8-sicher)
function clampBytes(s, max = 44) {
  const enc = new TextEncoder();
  if (enc.encode(s).length <= max) return s;
  let out = '';
  for (const ch of s) { if (enc.encode(out + ch).length > max) break; out += ch; }
  return out;
}

export function createHandler() {
  const router = new Router();
  authRoutes(router);
  taskRoutes(router);
  moduleRoutes(router);
  mediaRoutes(router);
  coreRoutes(router);
  router.get('/api/health', () => ({ ok: true, platform: config.platform, time: new Date().toISOString() }));

  return async function handle(request, { ip = null } = {}) {
    const url = new URL(request.url);
    const cookieOut = [];
    const query = Object.fromEntries(url.searchParams);
    if (typeof query.q === 'string') query.q = clampBytes(query.q);
    const ctx = {
      request, url, ip, query, params: {}, body: {},
      secure: url.protocol === 'https:' || config.appUrl.startsWith('https://') || config.production,
      cookies: parseCookies(request.headers.get('cookie') || ''),
      header: (name) => request.headers.get(name),
      setCookie: (c) => cookieOut.push(c),
    };
    const finish = (res) => {
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(securityHeaders(config.production))) if (!headers.has(k)) headers.set(k, v);
      if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
      for (const c of cookieOut) headers.append('Set-Cookie', c);
      return new Response(res.body, { status: res.status, headers });
    };
    const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

    try {
      const m = router.match(request.method, url.pathname);
      if (!m) throw new HttpError(404, 'Endpunkt nicht gefunden.');
      if (m.methodNotAllowed) throw new HttpError(405, 'Methode nicht erlaubt.');
      ctx.params = m.params;
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        // CSRF-Schutz: eigener Header ist für fremde Seiten ohne CORS nicht setzbar; zusätzlich Origin-Prüfung.
        if (request.headers.get('x-anex-request') !== '1') throw new HttpError(403, 'Ungültige Anfrage (CSRF-Schutz).');
        const origin = request.headers.get('origin');
        if (origin && origin !== config.appUrl) {
          let host = null;
          try { host = new URL(origin).host; } catch { /* ungültig */ }
          if (host !== url.host) throw new HttpError(403, 'Ungültige Herkunft der Anfrage.');
        }
      }
      ctx.user = loadSession(ctx.cookies[SESSION_COOKIE]);
      const isUpload = url.pathname === '/api/media/upload';
      if (!isUpload && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method)) {
        const text = await request.text();
        if (text.length > 2 * 1024 * 1024) throw new HttpError(413, 'Anfrage zu groß.');
        if (text) { try { ctx.body = JSON.parse(text); } catch { throw new HttpError(400, 'Ungültiges JSON.'); } }
        if (ctx.body === null || typeof ctx.body !== 'object') ctx.body = {};
      }
      let result;
      for (const h of m.route.handlers) result = await h(ctx);
      if (result instanceof Response) return finish(result);
      return finish(json(200, result ?? { ok: true }));
    } catch (e) {
      let status = e instanceof HttpError ? e.status : 500;
      let message = e instanceof HttpError ? e.message : 'Interner Fehler. Bitte erneut versuchen.';
      if (!(e instanceof HttpError) && /FOREIGN KEY|CHECK constraint|UNIQUE constraint/.test(e?.message || '')) {
        status = 400; message = 'Die Daten verweisen auf einen nicht vorhandenen oder doppelten Eintrag.';
      } else if (status === 500) console.error('[api]', request.method, url.pathname, e);
      return finish(json(status, { error: message, details: e?.details }));
    }
  };
}
