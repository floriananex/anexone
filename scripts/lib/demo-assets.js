// Erzeugt einfache, fiktive Demo-Dateien ohne Fremdpakete: PNG-Grafiken (Farbverläufe in Markenfarbe) und kleine PDF-Dokumente.
import zlib from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** Grafik mit diagonalem Verlauf, weichem Kreis und Streifen – variiert über `seed`. */
export function demoPng(color, seed = 0, w = 540, h = 675) {
  const a = hex(color); const b = [255, 255, 255];
  const raw = Buffer.alloc((w * 3 + 1) * h);
  const cx = w * (0.3 + ((seed * 37) % 40) / 100); const cy = h * (0.35 + ((seed * 53) % 30) / 100); const r = Math.min(w, h) * (0.22 + (seed % 3) * 0.05);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      let t = (x / w) * 0.45 + (y / h) * 0.55;
      if (((x + y + seed * 13) % 90) < 6) t += 0.08;
      const inCircle = (x - cx) ** 2 + (y - cy) ** 2 < r * r;
      if (inCircle) t = 0.85 - t * 0.3;
      if (y > h * 0.78) t = Math.min(1, t + 0.25);
      const i = row + 1 + x * 3;
      for (let k = 0; k < 3; k++) raw[i + k] = Math.round(a[k] * (1 - t) + b[k] * t);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Minimales einseitiges PDF (Helvetica, WinAnsi für Umlaute). */
export function demoPdf(title, lines) {
  const esc = (s) => s.replace(/[\\()]/g, (m) => '\\' + m);
  const text = [`BT /F1 20 Tf 60 770 Td (${esc(title)}) Tj ET`, 'BT /F1 9 Tf 60 750 Td (DEMODATEN - fiktiver Inhalt) Tj ET',
    ...lines.map((l, i) => `BT /F1 11 Tf 60 ${715 - i * 18} Td (${esc(l)}) Tj ET`)].join('\n');
  const content = Buffer.from(text, 'latin1');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  const parts = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets = [];
  let pos = parts[0].length;
  objs.forEach((o, i) => {
    const body = o === null ? Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream', 'latin1')]) : Buffer.from(o, 'latin1');
    const buf = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
    offsets.push(pos); pos += buf.length; parts.push(buf);
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(parts);
}
