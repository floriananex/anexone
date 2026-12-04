// Nur Node.js: statische Auslieferung von /public inkl. SPA-Fallback (auf Cloudflare übernimmt das „Workers Static Assets“).
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
};

export function serveStatic(publicDir, pathname, headers) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return new Response('Bad request', { status: 400, headers }); }
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  if (path.basename(rel).startsWith('_')) return new Response('Not found', { status: 404, headers }); // z. B. _headers (nur Cloudflare)
  const file = path.normalize(path.join(publicDir, rel));
  if (!file.startsWith(publicDir + path.sep)) return new Response('Forbidden', { status: 403, headers });
  let st;
  try { st = fs.statSync(file); } catch { st = null; }
  if (!st || !st.isFile()) return new Response('Not found', { status: 404, headers });
  return new Response(Readable.toWeb(fs.createReadStream(file)), {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Content-Length': String(st.size),
      'Cache-Control': rel === '/index.html' || rel === '/sw.js' ? 'no-cache' : 'public, max-age=300',
    },
  });
}
