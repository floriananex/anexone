// Plattformneutral: nur Web-Standard-APIs (läuft in Node.js 22+ und Cloudflare Workers)
import { sha256Hex } from './sha256.js';

export const uuid = () => globalThis.crypto.randomUUID();
export const now = () => new Date().toISOString();
export const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export const b64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
export const fromB64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
export const b64url = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const token = (bytes = 32) => b64url(randomBytes(bytes));
export const sha256 = (s) => sha256Hex(s);
export const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
// Vergleich in konstanter Zeit
// Zeitkonstanter Vergleich zweier Zeichenketten
export function safeEqualStr(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  let r = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return r === 0;
}
export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
}

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const bad = (msg, details) => new HttpError(400, msg, details);
export const forbidden = (msg = 'Keine Berechtigung für diese Aktion.') => new HttpError(403, msg);
export const notFound = (msg = 'Nicht gefunden.') => new HttpError(404, msg);

// ---- Validierung (serverseitig) ----
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

export const v = {
  str(val, { max = 500, required = false, field = 'Feld' } = {}) {
    if (val === undefined || val === null) {
      if (required) throw bad(`${field} ist erforderlich.`);
      return val;
    }
    if (typeof val !== 'string') throw bad(`${field} muss Text sein.`);
    const s = val.trim();
    if (required && !s) throw bad(`${field} ist erforderlich.`);
    if (s.length > max) throw bad(`${field} ist zu lang (max. ${max} Zeichen).`);
    return s;
  },
  date(val, field = 'Datum') {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    if (typeof val !== 'string' || !DATETIME_RE.test(val) || Number.isNaN(Date.parse(val.length === 10 ? val + 'T00:00:00Z' : val))) {
      throw bad(`${field} ist kein gültiges Datum.`);
    }
    return val;
  },
  dateOnly(val, field = 'Datum') {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    if (typeof val !== 'string' || !DATE_RE.test(val)) throw bad(`${field} muss im Format JJJJ-MM-TT sein.`);
    return val;
  },
  num(val, field = 'Zahl') {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n)) throw bad(`${field} muss eine Zahl sein.`);
    return n;
  },
  oneOf(val, list, field = 'Wert') {
    if (val === undefined) return undefined;
    if (!list.includes(val)) throw bad(`${field} ist ungültig.`);
    return val;
  },
  ids(val, field = 'Liste') {
    if (val === undefined) return undefined;
    if (!Array.isArray(val) || val.some((x) => typeof x !== 'string' || x.length > 64)) throw bad(`${field} ist ungültig.`);
    return [...new Set(val)];
  },
  email(val) {
    const s = v.str(val, { max: 254, required: true, field: 'E-Mail-Adresse' }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('Bitte eine gültige E-Mail-Adresse angeben.');
    return s;
  },
  url(val, field = 'Link') {
    const s = v.str(val, { max: 2000, field });
    if (!s) return s;
    let u;
    try { u = new URL(s); } catch { throw bad(`${field} ist keine gültige URL.`); }
    if (!['http:', 'https:'].includes(u.protocol)) throw bad(`${field} muss mit http(s) beginnen.`);
    return u.toString();
  },
};

// Sehr restriktive HTML-Bereinigung für den Rich-Text-Editor (Allowlist).
const ALLOWED_TAGS = new Set(['p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'ul', 'ol', 'li', 'h2', 'h3', 'blockquote', 'code', 'pre', 'a']);
export function sanitizeHtml(html = '') {
  if (typeof html !== 'string') return '';
  html = html.slice(0, 100_000);
  // Skripte/Styles inkl. Inhalt entfernen
  html = html.replace(/<(script|style|iframe|object|embed|svg|math)[\s\S]*?<\/\1\s*>/gi, '');
  return html.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (m, tag, attrs) => {
    tag = tag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    const closing = m.startsWith('</');
    if (closing) return `</${tag}>`;
    if (tag === 'a') {
      const href = /href\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] || /href\s*=\s*'([^']*)'/i.exec(attrs)?.[1] || '';
      if (/^(https?:|mailto:)/i.test(href)) return `<a href="${href.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer">`;
      return '<a>';
    }
    return `<${tag}>`;
  });
}

export const parseJson = (s, fallback) => {
  try { return JSON.parse(s); } catch { return fallback; }
};

// Datumshelfer in Europe/Berlin
export function berlinToday(d = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d); // JJJJ-MM-TT
}
export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
}
