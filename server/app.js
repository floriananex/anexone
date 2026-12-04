// Lokaler Node.js-Server: übersetzt node:http in Web-Request/Response und nutzt denselben API-Handler wie Cloudflare.
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { loadNodeConfig } from './node/env.js';
import { ROOT } from './node/paths.js';
import { openDb } from './node/sqlite.js';
import { createFsStore } from './node/fs-store.js';
import { createSmtpTransport } from './node/smtp.js';
import { verifyScrypt } from './node/legacy-scrypt.js';
import { config } from './config.js';
import { ensureDefaults } from './defaults.js';
import { setStore } from './storage.js';
import { setMailTransport } from './mailer.js';
import { setLegacyVerify } from './auth.js';
import { securityHeaders } from './http.js';
import { createHandler } from './handler.js';
import { serveStatic } from './node/static.js';

const PUBLIC_DIR = path.join(ROOT, 'public');

export function createApp() {
  loadNodeConfig();
  openDb(config.dbFile);
  ensureDefaults();
  setStore(createFsStore(config.storageDir));
  setLegacyVerify(verifyScrypt);
  setMailTransport(config.smtp.host ? createSmtpTransport(config.smtp) : null);
  const handle = createHandler();

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      let response;
      if (url.pathname.startsWith('/api/')) {
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (Array.isArray(v)) for (const x of v) headers.append(k, x); else if (v !== undefined) headers.set(k, v);
        }
        const hasBody = !['GET', 'HEAD'].includes(req.method);
        const request = new Request(url, { method: req.method, headers, body: hasBody ? Readable.toWeb(req) : undefined, duplex: hasBody ? 'half' : undefined });
        const fwd = config.trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
        response = await handle(request, { ip: fwd || req.socket.remoteAddress || null });
      } else {
        response = serveStatic(PUBLIC_DIR, url.pathname, securityHeaders(config.production));
      }
      const outHeaders = {};
      response.headers.forEach((v, k) => { if (k !== 'set-cookie') outHeaders[k] = v; });
      const cookies = response.headers.getSetCookie?.() || [];
      if (cookies.length) outHeaders['set-cookie'] = cookies;
      res.writeHead(response.status, outHeaders);
      if (!response.body || req.method === 'HEAD') { res.end(); return; }
      const body = Readable.fromWeb(response.body);
      body.on('error', () => res.destroy());
      body.pipe(res);
    } catch (e) {
      console.error('[http]', e);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Interner Fehler');
    }
  });
}
