// API-Client. Alle schreibenden Anfragen tragen den CSRF-Header X-ANEX-Request.
export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function request(method, url, body) {
  const opts = { method, headers: { 'X-ANEX-Request': '1' }, credentials: 'same-origin' };
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, opts); } catch { throw new ApiError(0, 'Keine Verbindung zum Server.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/') && !url.startsWith('/api/setup')) window.dispatchEvent(new CustomEvent('anex:unauthorized'));
    throw new ApiError(res.status, data.error || `Fehler ${res.status}`);
  }
  return data;
}

export const api = {
  get: (u, q) => request('GET', q ? `${u}?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''))}` : u),
  post: (u, b = {}) => request('POST', u, b),
  patch: (u, b = {}) => request('PATCH', u, b),
  del: (u) => request('DELETE', u),
  // Upload mit Fortschritt (XHR), Datei als roher Body – geeignet für große Videos
  upload(file, params = {}, onProgress) {
    return new Promise((resolve, reject) => {
      const q = new URLSearchParams({ name: file.name, mime: file.type || 'application/octet-stream', ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) });
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/media/upload?${q}`);
      xhr.setRequestHeader('X-ANEX-Request', '1');
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch { /* leer */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data); else reject(new ApiError(xhr.status, data.error || 'Upload fehlgeschlagen.'));
      };
      xhr.onerror = () => reject(new ApiError(0, 'Upload fehlgeschlagen – keine Verbindung.'));
      xhr.send(file);
    });
  },
};
