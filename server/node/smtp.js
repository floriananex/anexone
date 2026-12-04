// Nur Node.js: schlanker SMTP-Client (implizites TLS, Port 465, AUTH LOGIN). Wird nur genutzt, wenn SMTP_HOST gesetzt ist.
import tls from 'node:tls';

export function createSmtpTransport(smtp) {
  return function smtpSend({ to, subject, text }) {
    const { host, port, user, pass, from } = smtp;
    const fromAddr = /<([^>]+)>/.exec(from)?.[1] || from;
    const enc = (s) => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
    const body = [
      `From: ${from}`, `To: ${to}`, `Subject: ${enc(subject)}`, 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', `Date: ${new Date().toUTCString()}`, '',
      Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\r\n'),
    ].join('\r\n');
    const steps = [
      [null, 220], ['EHLO anex-one', 250],
      ...(user ? [['AUTH LOGIN', 334], [Buffer.from(user).toString('base64'), 334], [Buffer.from(pass).toString('base64'), 235]] : []),
      [`MAIL FROM:<${fromAddr}>`, 250], [`RCPT TO:<${to}>`, 250], ['DATA', 354], [body.replace(/^\./gm, '..') + '\r\n.', 250], ['QUIT', 221],
    ];
    return new Promise((resolve, reject) => {
      const sock = tls.connect({ host, port, servername: host }, () => {});
      sock.setTimeout(20_000, () => { sock.destroy(); reject(new Error('SMTP-Zeitüberschreitung')); });
      let buf = '';
      let i = 0;
      const next = () => { const [cmd] = steps[i]; if (cmd !== null) sock.write(cmd + '\r\n'); };
      sock.on('data', (d) => {
        buf += d.toString();
        const last = buf.split('\r\n').filter(Boolean).pop() || '';
        if (!/^\d{3} /.test(last)) return;
        buf = '';
        const code = Number(last.slice(0, 3));
        if (code !== steps[i][1]) { sock.destroy(); return reject(new Error(`SMTP-Fehler: ${last}`)); }
        i++;
        if (i >= steps.length) { sock.end(); return resolve(); }
        next();
      });
      sock.on('error', reject);
    });
  };
}
