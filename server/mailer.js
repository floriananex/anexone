// E-Mail-Versand – plattformneutral. Ohne konfigurierten Transport werden Mails nur im Postausgang (mail_outbox)
// protokolliert; Administratoren sehen dort u. a. Einladungslinks und können sie manuell weitergeben.
// Lokal (Node.js) kann ein SMTP-Transport gesetzt werden (server/node/smtp.js). Auf Cloudflare wird nicht versendet.
import { config } from './config.js';
import { run } from './db.js';
import { uuid, now } from './util.js';

let transport = null;
export const setMailTransport = (fn) => { transport = fn; };
export const mailConfigured = () => !!transport;

export async function sendMail({ to, subject, text }) {
  const id = uuid();
  run('INSERT INTO mail_outbox(id, to_email, subject, body, status, created_at) VALUES (?,?,?,?,?,?)', id, to, subject, text, 'queued', now());
  if (!transport) {
    run("UPDATE mail_outbox SET status = 'logged' WHERE id = ?", id);
    if (!config.quiet) console.log(`[mail] (kein Versand konfiguriert) an ${to}: ${subject}`);
    return { delivered: false, id };
  }
  try {
    await transport({ to, subject, text });
    run("UPDATE mail_outbox SET status = 'sent' WHERE id = ?", id);
    return { delivered: true, id };
  } catch (e) {
    run("UPDATE mail_outbox SET status = 'failed', error = ? WHERE id = ?", String(e.message).slice(0, 500), id);
    console.error('[mail] Versand fehlgeschlagen:', e.message);
    return { delivered: false, id, error: e.message };
  }
}
