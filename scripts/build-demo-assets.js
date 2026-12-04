// Erzeugt die fiktiven Demo-Dateien (Grafiken + PDFs) unter public/demo/ und die Größenliste server/demo-manifest.js.
// Muss nur nach Änderungen an den Demo-Dateien ausgeführt werden: npm run build:demo-assets
// (Die erzeugten Dateien sind im Repository enthalten; Cloudflare liefert sie als statische Assets aus.)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/node/paths.js';
import { DEFAULT_BRANDS } from '../server/defaults.js';
import { demoPng, demoPdf } from './lib/demo-assets.js';

const color = (slug) => DEFAULT_BRANDS.find((b) => b.slug === slug)?.color || '#0B1F5C';
const IMAGES = [
  ['mallorca_strandhotel_pool.png', 'neckermann-reisen'], ['mallorca_drohne_bucht.png', 'neckermann-reisen'], ['fruehbucher_keyvisual_4x5.png', 'anex-tour'],
  ['fruehbucher_story_countdown.png', 'anex-tour'], ['sommer_moodboard_lanzarote.png', 'anex-tour'], ['lieblingshotel_kreta_carousel_1.png', 'bucher-reisen'],
  ['lieblingshotel_kreta_carousel_2.png', 'bucher-reisen'], ['antalya_golf_sunset.png', 'oeger-tours'], ['oeger_tiktok_cover_altstadt.png', 'oeger-tours'],
  ['cafe_nec_saisonkarte_flatlay.png', 'cafe-nec'], ['cafe_nec_barista_latteart.png', 'cafe-nec'], ['lounge_reiseabend_einladung.png', 'neckermann-reisen-lounge'],
  ['teamanex_portrait_serie.png', 'anex-gruppe'], ['itb_stand_rendering.png', 'anex-gruppe'],
];
const DOCS = [
  ['Briefing_Fruehbucher.pdf', 'Briefing Frühbucher-Aktion', ['Ziel: Buchungsanfragen +15 %', 'Zielgruppe: Familien 30-50, Paare 25-45', 'Kanäle: Instagram, Facebook, Meta Ads', 'Tonalität: warm, nahbar, lösungsorientiert', 'Deadline Motive: siehe Redaktionskalender']],
  ['Briefing_Sommerkampagne_Mehr_Meer.pdf', 'Briefing Sommerkampagne „Mehr Meer“', ['Reel-Serie mit 6 Folgen', 'Creator-Kooperation (2 Accounts)', 'Shooting Lanzarote, 2 Drehtage', 'Freigabe durch Head of Social Media']],
  ['Shotlist_Lanzarote.pdf', 'Shotlist Content-Produktion Lanzarote', ['01 Sonnenaufgang Strand (Drohne)', '02 Familie am Pool, Slow Motion', '03 Hotel-Rooftop, Golden Hour', '04 Detailshots Frühstück', '05 Creator-Intro, 9:16']],
  ['Social_Media_Guidelines_v3.pdf', 'Social-Media-Guidelines (Entwurf v3)', ['1. Tonalität je Marke beachten', '2. Jede Veröffentlichung braucht eine Freigabe', '3. Bildrechte vor Upload prüfen', '4. Antwortzeit Community: 24 h werktags']],
];

const outDir = path.join(ROOT, 'public', 'demo');
fs.mkdirSync(outDir, { recursive: true });
const sizes = {};
const write = (name, buf) => { fs.writeFileSync(path.join(outDir, name), buf); sizes[name] = buf.length; };
IMAGES.forEach(([name, slug], i) => write(name, demoPng(color(slug), i + 1)));
write('lieblingshotel_kreta_carousel_2_v2.png', demoPng(color('bucher-reisen'), 99));
for (const [name, title, lines] of DOCS) write(name, demoPdf(title, lines));
fs.writeFileSync(path.join(ROOT, 'server', 'demo-manifest.js'),
  `// Automatisch erzeugt von scripts/build-demo-assets.js – Dateigrößen der fiktiven Demo-Dateien unter public/demo/\nexport const DEMO_ASSETS = ${JSON.stringify(sizes, null, 2)};\n`);
console.log(`${Object.keys(sizes).length} Demo-Dateien erzeugt in public/demo/`);
