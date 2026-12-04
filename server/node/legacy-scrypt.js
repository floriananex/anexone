// Nur Node.js: Prüfung älterer Passwort-Hashes (scrypt, ANEX ONE v0.1/v0.2). Neue Hashes nutzen PBKDF2 (server/auth.js).
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
export async function verifyScrypt(pw, stored) {
  const [, N, r, p, saltB64, hashB64] = stored.split('$');
  const expected = Buffer.from(hashB64, 'base64');
  const key = await scrypt(pw, Buffer.from(saltB64, 'base64'), expected.length, { N: +N, r: +r, p: +p, maxmem: 256 * 1024 * 1024 });
  return crypto.timingSafeEqual(key, expected);
}
