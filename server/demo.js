// ANEX ONE – Demodaten
// Bespielt alle Module mit fiktiven, miteinander verknüpften Inhalten. Alle Datumsangaben sind relativ zu „heute“
// (Europe/Berlin), damit die Demo jederzeit aktuell wirkt. Jeder Datensatz trägt is_test = 1 und ist über
// „Testdaten entfernen“ vollständig löschbar. Echte Daten (inkl. Marken-Stammdaten) werden weder geändert noch gelöscht.
// Es werden keine E-Mails verschickt und keine Benachrichtigungen an echte Benutzer erzeugt.
import { get, all, run, tx } from './db.js';
import { config } from './config.js';
import { ensureDefaults } from './defaults.js';
import { hashPassword } from './auth.js';
import { createTask } from './routes/tasks.js';
import { removeTestData } from './routes/core.js';
import { uuid, berlinToday, addDays, randomBytes, hex } from './util.js';
import { DEMO_ASSETS } from './demo-manifest.js';

export const DEMO_USERS = [
  { key: 'J', first: 'Ju-Hee', email: 'ju-hee@demo.example.com', role: 'approver', position: 'Head of Social Media', dept: 'Marketing & Kommunikation',
    brands: { 'anex-tour': 1, 'anex-gruppe': 1 }, availability: 'Im Büro' },
  { key: 'F', first: 'Florian', email: 'florian@demo.example.com', role: 'member', position: 'Content Creator & Video', dept: 'Marketing & Kommunikation',
    brands: { 'neckermann-reisen': 1, 'bucher-reisen': 1 }, availability: null },
  { key: 'S', first: 'Serdar', email: 'serdar@demo.example.com', role: 'member', position: 'Social Media & Event Manager', dept: 'Marketing & Kommunikation',
    brands: { 'oeger-tours': 1, 'cafe-nec': 1, 'neckermann-reisen-lounge': 1 }, availability: 'Unterwegs – Termine vor Ort' },
];

const BRAND_OWNER = { 'anex-tour': 'J', 'anex-gruppe': 'J', 'neckermann-reisen': 'F', 'bucher-reisen': 'F', 'oeger-tours': 'S', 'cafe-nec': 'S', 'neckermann-reisen-lounge': 'S' };
const SEASONS = ['Winter', 'Winter', 'Frühling', 'Frühling', 'Frühling', 'Sommer', 'Sommer', 'Sommer', 'Herbst', 'Herbst', 'Herbst', 'Winter'];

const newPassword = () => `Demo-${hex(randomBytes(4))}-${Math.floor(Math.random() * 90 + 10)}`;
const TOTAL_STEPS = 420; // grobe Anzahl Arbeitsschritte (für die Fortschrittsanzeige)

// Komplett in einem Durchlauf (Node.js, CLI, Tests)
export async function seedDemo({ password, reset = false } = {}) {
  ensureDefaults();
  if (get('SELECT 1 FROM users WHERE is_test = 1')) {
    if (!reset) return { exists: true };
    removeTestData(null);
  }
  const pw = password || newPassword();
  const gen = build(await hashPassword(pw));
  let res;
  tx(() => { do { res = gen.next(); } while (!res.done); });
  return { password: pw, counts: res.value, users: DEMO_USERS.map((u) => u.email) };
}

// Schrittweise (Cloudflare Free: max. 10 ms CPU pro Anfrage). Der Zustand liegt im Speicher der einzigen
// Durable-Object-Instanz; geht er verloren (Neustart), meldet der Server „restart“ und der Browser beginnt neu.
let job = null;
export async function seedStep({ start = false, reset = false, password } = {}) {
  const budget = config.seedStepsPerRequest;
  if (start) {
    job = null;
    ensureDefaults();
    if (get('SELECT 1 FROM users WHERE is_test = 1')) {
      if (!reset) return { exists: true };
      removeTestData(null);
      if (budget !== Infinity) return { done: false, progress: 0.01, phase: 'Vorhandene Testdaten entfernt' };
    }
  }
  if (!job) {
    if (!start && get('SELECT 1 FROM users WHERE is_test = 1')) return { restart: true };
    const pw = password || newPassword();
    job = { pw, gen: build(await hashPassword(pw)), steps: 0 };
    if (budget !== Infinity) return { done: false, progress: 0.02, phase: 'Profile werden vorbereitet' };
  }
  let res = { done: false };
  tx(() => {
    for (let i = 0; i < budget; i++) {
      res = job.gen.next();
      job.steps++;
      if (res.done) break;
    }
  });
  if (!res.done) return { done: false, progress: Math.min(0.99, job.steps / TOTAL_STEPS) };
  const out = { done: true, progress: 1, password: job.pw, counts: res.value, users: DEMO_USERS.map((u) => u.email) };
  job = null;
  return out;
}

function* build(hash) {
  const today = berlinToday();
  const d = (n) => addDays(today, n);
  // Zeitstempel in der Vergangenheit/Zukunft (lokal gemeint, als UTC gespeichert)
  const ts = (n, hhmm = '10:00') => new Date(`${d(n)}T${hhmm}:00+01:00`).toISOString();
  const B = Object.fromEntries(all('SELECT id, slug, color FROM brands').map((b) => [b.slug, b]));
  const bid = (slug) => B[slug]?.id || null;
  const statusKeys = new Set(all("SELECT key FROM options WHERE kind = 'task_status' AND archived_at IS NULL").map((o) => o.key));
  const st = (s) => (statusKeys.has(s) ? s : 'new');
  const counts = {};
  const inc = (k, n = 1) => { counts[k] = (counts[k] || 0) + n; };

  // ---------------- Mitarbeiterprofile ----------------
  const U = {};
  for (const u of DEMO_USERS) {
    yield;
    const id = uuid();
    run(`INSERT INTO users(id, email, password_hash, first_name, last_name, position, department, role, availability, email_verified_at, settings_json, is_test, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?)`, id, u.email, hash, u.first, '', u.position, u.dept, u.role, u.availability, ts(-120), '{}', ts(-120), ts(-120));
    for (const slug of Object.keys(B)) {
      // Alle drei sehen alle Marken; bearbeiten dürfen sie alle, verantwortlich sind sie für ihre Kernmarken
      run('INSERT INTO user_brands(user_id, brand_id, access, responsible) VALUES (?,?,?,?)', id, B[slug].id, 'edit', u.brands[slug] ? 1 : 0);
    }
    U[u.key] = id;
    inc('users');
  }
  run('UPDATE users SET deputy_user_id = ? WHERE id = ?', U.S, U.F);
  run('UPDATE users SET deputy_user_id = ? WHERE id = ?', U.F, U.J);
  run('UPDATE users SET deputy_user_id = ? WHERE id = ?', U.J, U.S);
  const actor = (k) => get('SELECT * FROM users WHERE id = ?', U[k]);
  const owner = (slug) => U[BRAND_OWNER[slug]];

  // ---------------- Kampagnen ----------------
  const season = SEASONS[Number(today.slice(5, 7)) - 1];
  const C = {};
  const campaigns = [
    ['fruehbucher', 'Frühbucher-Aktion: Bis zu 30 % sparen', ['anex-tour', 'neckermann-reisen'], -21, 55, 'active', 'J', 18000,
      'Frühbucher-Kampagne über alle Kanäle: Fokus auf Familien und Paare, die ihren Sommerurlaub früh planen. Kernbotschaft: früh buchen, Lieblingshotel sichern, sparen.', 'Buchungsanfragen über Landingpage +15 % ggü. Vorjahr', 'Familien 30–50, Paare 25–45',
      'Reichweite Paid 1,2 Mio. · Klickrate ≥ 1,4 % · 2.500 Landingpage-Besuche/Woche', [['Briefing & Kreativkonzept', -28, 1], ['Shooting-Material freigegeben', -24, 1], ['Kampagnenstart', -21, 1], ['Halbzeit-Reporting', 17, 0], ['Abschlussreport', 60, 0]]],
    ['sommer', 'Sommerkampagne „Mehr Meer“', ['anex-tour', 'anex-gruppe'], 28, 150, 'planned', 'J', 42000,
      'Markenübergreifende Sommerkampagne mit Reel-Serie, Creator-Kooperationen und Out-of-Home-Verlängerung.', 'Markenbekanntheit und Reichweite in der Hauptbuchungszeit', 'Familien, Paare, Best Ager',
      'Reichweite 3 Mio. · Video-Views 800.000 · Follower-Zuwachs +4 %', [['Agenturbriefing', 0, 0], ['Creator-Auswahl', 10, 0], ['Shooting Lanzarote', 13, 0], ['Freigabe Kampagnenmotive', 21, 0], ['Kampagnenstart', 28, 0]]],
    ['hotel', 'Hotelpromotion „Bucher Lieblingshotels“', ['bucher-reisen'], -12, 40, 'active', 'F', 9500,
      'Wöchentliche Vorstellung ausgewählter Partnerhotels mit Carousel-Posts, Stories und einem Gewinnspiel.', 'Buchungen der Aktionshotels +10 %', 'Preisbewusste Urlauber:innen 35–60',
      'Engagement Rate ≥ 4 % · 600 Gewinnspiel-Teilnahmen', [['Hotelauswahl mit Einkauf', -18, 1], ['Gewinnspiel rechtlich geprüft', -14, 1], ['Start', -12, 1], ['Gewinnerziehung', 20, 0]]],
    ['wintersonne', 'Wintersonne Türkei', ['oeger-tours'], -30, 35, 'active', 'S', 12000,
      'Wintersonne-Angebote an der Türkischen Riviera: Golf, Wellness und Langzeiturlaub. Schwerpunkt TikTok und Instagram Reels.', 'Anfragen für Langzeiturlaub +20 %', 'Best Ager 55+, Golfer:innen',
      'Video-Views 400.000 · Profilbesuche +25 %', [['Content-Produktion Antalya', -35, 1], ['Start', -30, 1], ['Inforeise-Content einbinden', 22, 0]]],
    ['saison', `Café Nec Saisonkarte ${season}`, ['cafe-nec'], -6, 30, 'active', 'S', 3500,
      `Neue ${season}-Karte im Café Nec: Food-Content, Barista-Reels und Stories mit Gästen.`, 'Mehr Gäste unter der Woche', 'Hamburger:innen 20–40, Laufkundschaft',
      'Story-Aufrufe +30 % · 150 UGC-Erwähnungen', [['Foodshooting', -10, 1], ['Kartenstart', -6, 1], ['Gäste-Gewinnspiel', 12, 0]]],
    ['lounge', 'Reiseabende in der Neckermann Reisen Lounge', ['neckermann-reisen-lounge', 'neckermann-reisen'], 4, 90, 'planned', 'S', 6000,
      'Monatliche Themenabende in der Lounge mit Reiseexpert:innen, Live-Stories und Recap-Reels.', 'Ausgebuchte Abende und Leads für Beratungstermine', 'Stammkund:innen, Reiseinteressierte aus der Region',
      '80 Anmeldungen pro Abend · 40 Beratungstermine', [['Themenplanung', 0, 0], ['Erster Reiseabend', 9, 0]]],
    ['employer', 'Employer Branding #TeamANEX', ['anex-gruppe'], -95, -12, 'completed', 'J', 7000,
      'LinkedIn- und Instagram-Serie mit Mitarbeitenden-Porträts und Blicken hinter die Kulissen.', 'Bewerbungen über Social Media +25 %', 'Young Professionals, Touristik-Fachkräfte',
      'LinkedIn-Impressionen 250.000 · 60 Bewerbungen', [['Porträt-Shootings', -90, 1], ['Serie gestartet', -80, 1], ['Abschlussreport', -10, 1]]],
    ['lastminute', 'Last-Minute-Wochen', ['neckermann-reisen'], -70, -35, 'completed', 'F', 8000,
      'Kurzfristige Angebote mit täglichen Stories und Countdown-Stickern.', 'Restplätze abverkaufen', 'Spontanurlauber:innen 25–55',
      'Story-Link-Klicks 18.000', [['Start', -70, 1], ['Abschluss', -35, 1]]],
  ];
  for (const [key, name, brands, s, e, status, o, budget, desc, goal, audience, kpis, ms] of campaigns) {
    yield;
    const id = uuid();
    run(`INSERT INTO campaigns(id, name, description, goal, audience, start_date, end_date, status, budget_planned, kpis, results, owner_id, created_by, is_test, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`, id, name, desc, goal, audience, d(s), d(e), status, budget, kpis,
    status === 'completed' ? 'Ziel übertroffen: Reichweite 112 % des Plans, Kosten im Rahmen. Learnings: Reels mit Mitarbeitenden performen doppelt so gut wie Grafiken. (Demowerte)' : '',
    U[o], U.J, ts(Math.min(s, 0) - 20), ts(-1));
    brands.forEach((b) => bid(b) && run('INSERT INTO campaign_brands(campaign_id, brand_id) VALUES (?,?)', id, bid(b)));
    ms.forEach(([t, due, done], i) => run('INSERT INTO campaign_milestones(id, campaign_id, title, due_date, done, sort) VALUES (?,?,?,?,?,?)', uuid(), id, t, d(due), done, i));
    C[key] = id;
    inc('campaigns');
  }
  run('UPDATE campaigns SET archived_at = ? WHERE id = ?', ts(-30), C.lastminute);

  // ---------------- Events & Reisen ----------------
  const m = Number(today.slice(5, 7)); const day = Number(today.slice(8, 10));
  const itbYear = Number(today.slice(0, 4)) + (m > 3 || (m === 3 && day > 5) ? 1 : 0);
  const itbStart = `${itbYear}-03-03`;
  const itbIn = Math.round((Date.parse(itbStart) - Date.parse(today)) / 86400000);
  const E = {};
  const events = [
    ['itb', `ITB Berlin ${itbYear}`, 'fair', 'anex-gruppe', 'Messe Berlin, Halle 1.2', itbIn, itbIn + 2, 'J', ['J', 'F', 'S'], 'sommer', 14000,
      'Messeauftritt der ANEX Gruppe mit allen Marken. Social-Media-Begleitung live vom Stand, Partner-Interviews und Recap-Reel.',
      'Anreise per ICE am Vortag, Hotel in Laufnähe zur Messe (3 Zimmer, Kontingent über Einkauf). Standdienst-Plan folgt.',
      'Tag 1: Standaufbau, Content-Shooting, Live-Stories\nTag 2: Partner-Interviews, LinkedIn-Updates\nTag 3: Fachbesuchertag, Recap-Reel'],
    ['antalya', 'Inforeise Türkische Riviera', 'info_trip', 'oeger-tours', 'Antalya & Belek', 18, 22, 'S', ['S'], 'wintersonne', 4800,
      'Inforeise mit 12 Reisebüro-Partner:innen. Content-Produktion für Wintersonne-Kampagne und Partner-Stories.',
      'Flug ab Düsseldorf, Transfers über Zielgebietsagentur, Unterkunft in zwei Partnerhotels.', 'Tag 1: Anreise & Welcome-Dinner\nTag 2–3: Hotelbesichtigungen, Golfplatz\nTag 4: Content-Tag Altstadt\nTag 5: Rückreise'],
    ['mallorca', 'Inforeise Mallorca', 'info_trip', 'neckermann-reisen', 'Playa de Muro, Mallorca', -26, -22, 'F', ['F'], 'fruehbucher', 3900,
      'Abgeschlossene Inforeise: Content für die Frühbucher-Kampagne und Hotel-Reels.', 'Flug ab Frankfurt, Mietwagen vor Ort.', 'Hotelbesichtigungen, Drohnenaufnahmen, Interviews mit Hotelmanagement'],
    ['partnerabend', 'Partnerabend: Neue Wintersaison', 'b2b', 'neckermann-reisen-lounge', 'Neckermann Reisen Lounge', 9, 9, 'S', ['S', 'J'], 'lounge', 2500,
      'Abend für Reisebüro-Partner:innen und Stammkund:innen mit Vorträgen zur neuen Saison.', '', '18:00 Einlass · 18:30 Begrüßung · 19:00 Vorträge · 20:00 Get-together'],
    ['lanzarote', 'Content-Produktion Lanzarote', 'event', 'anex-tour', 'Playa Blanca, Lanzarote', 12, 15, 'F', ['F', 'J'], 'sommer', 11000,
      'Foto- und Videoproduktion für die Sommerkampagne mit Creator-Duo und Drohne.', 'Flug ab Hamburg, Equipment als Sondergepäck angemeldet.', 'Shotlist im Anhang · 2 Drehtage · 1 Puffertag'],
    ['kreta', 'Hotelbesichtigung Kreta', 'hotel_visit', 'bucher-reisen', 'Chersonissos, Kreta', 33, 35, 'F', ['F'], 'hotel', 2200,
      'Besichtigung von vier Hotels für die nächste Runde „Lieblingshotels“.', '', ''],
    ['roadshow', 'Roadshow Reisebüros NRW', 'roadshow', 'anex-tour', 'Köln · Düsseldorf · Dortmund', 41, 44, 'J', ['J', 'S'], null, 6500,
      'Partner-Roadshow mit Vorstellung der Frühbucher- und Sommerangebote.', 'Dienstwagen, Übernachtung in Köln und Dortmund.', ''],
    ['cafe-event', 'Creator-Frühstück im Café Nec', 'influencer', 'cafe-nec', 'Café Nec, Hamburg', 6, 6, 'S', ['S'], 'saison', 900,
      'Frühstück mit sechs Hamburger Food-Creator:innen zur neuen Saisonkarte.', '', '09:00 Ankommen · 09:30 Tasting · 10:30 Content-Session'],
    ['presse', 'Pressereise Ägypten', 'press_trip', 'anex-gruppe', 'Hurghada', 62, 66, 'J', ['J'], null, 8000, 'Pressereise mit vier Reisejournalist:innen.', '', ''],
    ['workshop', 'Interner Workshop: Social-Media-Guidelines', 'internal', 'anex-gruppe', 'Konferenzraum 3 / Teams', -4, -4, 'J', ['J', 'F', 'S'], null, null,
      'Workshop zur Überarbeitung der Social-Media-Guidelines und Freigabeprozesse.', '', 'Ergebnis siehe Wissensdatenbank'],
  ];
  for (const [key, title, cat, brand, loc, s, e, o, parts, camp, budget, desc, travel, program] of events) {
    yield;
    const id = uuid();
    run(`INSERT INTO events(id, title, category, brand_id, location, start_date, end_date, description, travel_info, program, notes, budget_planned, owner_id, campaign_id, created_by, is_test, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`, id, title, cat, bid(brand), loc, d(s), d(e), desc, travel, program,
    e < 0 ? 'Abschlussreport: Ziele erreicht, Content bereits in Kampagne eingebunden. (Demodaten)' : '', budget, U[o], camp ? C[camp] : null, U.J, ts(Math.min(s, 0) - 25), ts(-2));
    parts.forEach((p) => run('INSERT INTO event_participants(event_id, user_id) VALUES (?,?)', id, U[p]));
    E[key] = id;
    inc('events');
  }

  // ---------------- Medien (fiktive Grafiken, PDFs, Links) ----------------
  const M = {};
  const addMedia = (key, name, mime, file, { brand, folder = '', tags = [], status = 'draft', by = 'J', age = -10, prev = null, version = 1 } = {}) => {
    const id = uuid();
    run(`INSERT INTO media(id, name, mime, size, sha256, storage_key, external_url, brand_id, folder, tags_json, approval_status, version, previous_version_id, root_id, uploaded_by, is_test, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`, id, name, mime, DEMO_ASSETS[file] || 0, null, `asset:/demo/${file}`, null, bid(brand), folder, JSON.stringify(tags), status, version, prev, prev, U[by], ts(age));
    M[key] = id;
    inc('media');
    return id;
  };
  const link = (mediaKey, type, entityId) => entityId && M[mediaKey] && run('INSERT OR IGNORE INTO media_links(media_id, entity_type, entity_id) VALUES (?,?,?)', M[mediaKey], type, entityId);
  const imgs = [
    ['mallorca1', 'mallorca_strandhotel_pool.png', 'neckermann-reisen', 'Inforeise Mallorca', ['Mallorca', 'Hotel'], 'approved', 'F', -24],
    ['mallorca2', 'mallorca_drohne_bucht.png', 'neckermann-reisen', 'Inforeise Mallorca', ['Mallorca', 'Drohne'], 'approved', 'F', -24],
    ['fb_kv', 'fruehbucher_keyvisual_4x5.png', 'anex-tour', 'Kampagnen/Frühbucher', ['Frühbucher', 'Keyvisual'], 'approved', 'J', -26],
    ['fb_story', 'fruehbucher_story_countdown.png', 'anex-tour', 'Kampagnen/Frühbucher', ['Frühbucher', 'Story'], 'in_review', 'J', -3],
    ['sommer_mood', 'sommer_moodboard_lanzarote.png', 'anex-tour', 'Kampagnen/Sommer', ['Sommer', 'Moodboard'], 'draft', 'J', -5],
    ['hotel1', 'lieblingshotel_kreta_carousel_1.png', 'bucher-reisen', 'Kampagnen/Lieblingshotels', ['Carousel'], 'approved', 'F', -9],
    ['hotel2', 'lieblingshotel_kreta_carousel_2.png', 'bucher-reisen', 'Kampagnen/Lieblingshotels', ['Carousel'], 'changes_requested', 'F', -2],
    ['antalya', 'antalya_golf_sunset.png', 'oeger-tours', 'Kampagnen/Wintersonne', ['Golf', 'Antalya'], 'approved', 'S', -31],
    ['oeger_tt', 'oeger_tiktok_cover_altstadt.png', 'oeger-tours', 'Kampagnen/Wintersonne', ['TikTok'], 'submitted', 'S', -1],
    ['cafe1', 'cafe_nec_saisonkarte_flatlay.png', 'cafe-nec', 'Food', ['Saisonkarte', 'Food'], 'approved', 'S', -7],
    ['cafe2', 'cafe_nec_barista_latteart.png', 'cafe-nec', 'Food', ['Barista'], 'approved', 'S', -7],
    ['lounge1', 'lounge_reiseabend_einladung.png', 'neckermann-reisen-lounge', 'Events', ['Einladung'], 'in_review', 'S', -2],
    ['gruppe1', 'teamanex_portrait_serie.png', 'anex-gruppe', 'Employer Branding', ['#TeamANEX'], 'published', 'J', -60],
    ['itb1', 'itb_stand_rendering.png', 'anex-gruppe', 'Events/ITB', ['ITB'], 'draft', 'J', -6],
  ];
  for (const [key, name, brand, folder, tags, status, by, age] of imgs) { yield; addMedia(key, name, 'image/png', name, { brand, folder, tags, status, by, age }); }
  // Version 2 eines Carousel-Motivs (Korrekturschleife)
  const hotel2v2 = addMedia('hotel2v2', 'lieblingshotel_kreta_carousel_2.png', 'image/png', 'lieblingshotel_kreta_carousel_2_v2.png',
    { brand: 'bucher-reisen', folder: 'Kampagnen/Lieblingshotels', tags: ['Carousel'], status: 'in_review', by: 'F', age: 0, prev: M.hotel2, version: 2 });
  const docs = [
    ['brief_fb', 'Briefing_Fruehbucher.pdf', 'anex-tour', 'Kampagnen/Frühbucher', 'Briefing Frühbucher-Aktion', ['Ziel: Buchungsanfragen +15 %', 'Zielgruppe: Familien 30-50, Paare 25-45', 'Kanäle: Instagram, Facebook, Meta Ads', 'Tonalität: warm, nahbar, lösungsorientiert', 'Deadline Motive: siehe Redaktionskalender']],
    ['brief_sommer', 'Briefing_Sommerkampagne_Mehr_Meer.pdf', 'anex-tour', 'Kampagnen/Sommer', 'Briefing Sommerkampagne „Mehr Meer“', ['Reel-Serie mit 6 Folgen', 'Creator-Kooperation (2 Accounts)', 'Shooting Lanzarote, 2 Drehtage', 'Freigabe durch Head of Social Media']],
    ['shotlist', 'Shotlist_Lanzarote.pdf', 'anex-tour', 'Events/Lanzarote', 'Shotlist Content-Produktion Lanzarote', ['01 Sonnenaufgang Strand (Drohne)', '02 Familie am Pool, Slow Motion', '03 Hotel-Rooftop, Golden Hour', '04 Detailshots Frühstück', '05 Creator-Intro, 9:16']],
    ['guide', 'Social_Media_Guidelines_v3.pdf', 'anex-gruppe', 'Richtlinien', 'Social-Media-Guidelines (Entwurf v3)', ['1. Tonalität je Marke beachten', '2. Jede Veröffentlichung braucht eine Freigabe', '3. Bildrechte vor Upload prüfen', '4. Antwortzeit Community: 24 h werktags']],
  ];
  for (const [i, [key, name, brand, folder]] of docs.entries()) { yield; addMedia(key, name, 'application/pdf', name, { brand, folder, tags: ['Dokument'], status: 'approved', by: 'J', age: -20 + i }); }
  for (const [key, name, url, brand] of [
    ['canva', 'Canva – Vorlagen Frühbucher', 'https://www.canva.com/', 'anex-tour'], ['capcut', 'CapCut – Projekt Strandhotel-Reel', 'https://www.capcut.com/', 'neckermann-reisen'],
    ['onedrive', 'OneDrive – Bildarchiv Mallorca', 'https://onedrive.live.com/', 'neckermann-reisen'], ['higgsfield', 'Higgsfield – KI-Videotest Wintersonne', 'https://higgsfield.ai/', 'oeger-tours'],
  ]) {
    yield;
    const id = uuid();
    run('INSERT INTO media(id, name, mime, external_url, brand_id, folder, uploaded_by, is_test, created_at) VALUES (?,?,?,?,?,?,?,1,?)', id, name, 'text/uri-list', url, bid(brand), 'Links', U.F, ts(-8));
    M[key] = id; inc('media');
  }

  // Assets an Kampagnen und Events hängen (eine Datei, mehrere Verknüpfungen – keine Duplikate)
  for (const [mk, type, key] of [['brief_fb', 'campaign', 'fruehbucher'], ['fb_kv', 'campaign', 'fruehbucher'], ['canva', 'campaign', 'fruehbucher'], ['brief_sommer', 'campaign', 'sommer'], ['sommer_mood', 'campaign', 'sommer'],
    ['hotel1', 'campaign', 'hotel'], ['antalya', 'campaign', 'wintersonne'], ['higgsfield', 'campaign', 'wintersonne'], ['cafe1', 'campaign', 'saison'], ['gruppe1', 'campaign', 'employer'],
    ['shotlist', 'event', 'lanzarote'], ['mallorca1', 'event', 'mallorca'], ['mallorca2', 'event', 'mallorca'], ['onedrive', 'event', 'mallorca'], ['itb1', 'event', 'itb'], ['guide', 'event', 'workshop'], ['lounge1', 'event', 'partnerabend'], ['cafe2', 'event', 'cafe-event']]) {
    link(mk, type, type === 'campaign' ? C[key] : E[key]);
  }

  // ---------------- Aufgaben ----------------
  const T = {};
  // [Schlüssel, Marken, Titel, Verantwortlich, Priorität, Status, Kategorie, Deadline (Tage), Optionen]
  const tasks = [
    // Frühbucher
    ['fb1', ['anex-tour'], 'Frühbucher: Story-Countdown für die letzten 7 Tage gestalten', 'J', 'high', 'in_review', 'design', 2, { camp: 'fruehbucher', start: -3, pub: 5, est: 4, plat: 'instagram', fmt: 'story', cl: ['Countdown-Sticker anlegen', 'Varianten 1:1 und 9:16', 'Rechtstext ergänzen'], done: 3, media: ['fb_story', 'canva'] }],
    ['fb0', ['anex-tour'], 'Freigaben für die Wochenend-Posts prüfen', 'J', 'high', 'in_progress', 'social', 0, { camp: 'fruehbucher', members: ['F', 'S'] }],
    ['fb2', ['anex-tour', 'neckermann-reisen'], 'Frühbucher: Meta-Ads Zwischenauswertung erstellen', 'J', 'normal', 'planned', 'performance', 6, { camp: 'fruehbucher', est: 3, members: ['F'] }],
    ['fb3', ['neckermann-reisen'], 'Frühbucher-Reel „Strandhotel Mallorca“ schneiden', 'F', 'urgent', 'in_progress', 'video', 1, { camp: 'fruehbucher', start: -2, pub: 3, est: 6, plat: 'instagram', fmt: 'reel', cl: ['Rohschnitt', 'Untertitel', 'Musikrechte prüfen', 'Export 9:16', 'Cover-Bild'], done: 2, media: ['mallorca1', 'mallorca2', 'capcut'], tags: ['Reel', 'Mallorca'] }],
    ['fb4', ['anex-tour'], 'Landingpage-Teaser für Newsletter abstimmen', 'J', 'low', 'waiting', 'partner', 4, { camp: 'fruehbucher', members: ['F'] }],
    ['fb5', ['neckermann-reisen'], 'Frühbucher-Carousel „5 Gründe, jetzt zu buchen“', 'F', 'normal', 'done', 'social', -8, { camp: 'fruehbucher', plat: 'instagram', fmt: 'carousel', age: 20 }],
    // Sommer
    ['so1', ['anex-tour', 'anex-gruppe'], 'Sommerkampagne: Agenturbriefing finalisieren', 'J', 'high', 'in_progress', 'strategy', 3, { camp: 'sommer', est: 5, media: ['brief_sommer'], cl: ['Ziele & KPIs', 'Budgetrahmen', 'Timing', 'Freigabeprozess'], done: 2 }],
    ['so2', ['anex-tour'], 'Creator-Shortlist für „Mehr Meer“ erstellen', 'F', 'normal', 'planned', 'research', 10, { camp: 'sommer', est: 4, members: ['J'] }],
    ['so3', ['anex-tour'], 'Moodboard Sommerkampagne abstimmen', 'J', 'normal', 'rework', 'design', 5, { camp: 'sommer', media: ['sommer_mood'] }],
    ['so4', ['anex-tour'], 'Drehgenehmigung Strand Playa Blanca einholen', 'S', 'urgent', 'blocked', 'admin', 6, { camp: 'sommer', ev: 'lanzarote', desc: 'Wartet auf Rückmeldung der Gemeinde. Ohne Genehmigung kein Drohnenflug.' }],
    ['so5', ['anex-tour'], 'Equipment-Liste & Sondergepäck Lanzarote', 'F', 'normal', 'planned', 'events', 9, { ev: 'lanzarote', cl: ['Kamera A + B', 'Drohne + Akkus', 'Gimbal', 'Mikrofone', 'Sondergepäck anmelden'], done: 1 }],
    ['so6', ['anex-tour'], 'Shotlist Lanzarote finalisieren', 'F', 'high', 'in_progress', 'video', 7, { ev: 'lanzarote', media: ['shotlist'] }],
    // Hotel
    ['ho1', ['bucher-reisen'], 'Lieblingshotel der Woche: Carousel Kreta', 'F', 'high', 'rework', 'social', 1, { camp: 'hotel', plat: 'instagram', fmt: 'carousel', pub: 3, media: ['hotel1', 'hotel2'] }],
    ['ho2', ['bucher-reisen'], 'Gewinnspiel-Teilnahmebedingungen veröffentlichen', 'F', 'normal', 'done', 'admin', -11, { camp: 'hotel', age: 18 }],
    ['ho3', ['bucher-reisen'], 'Gewinner:innen ziehen und benachrichtigen', 'F', 'normal', 'new', 'community', 20, { camp: 'hotel' }],
    ['ho4', ['bucher-reisen'], 'Hotelbesichtigung Kreta vorbereiten', 'F', 'normal', 'planned', 'events', 28, { ev: 'kreta', cl: ['Termine mit Hotels', 'Fragenkatalog', 'Shotlist'], done: 0 }],
    // Wintersonne / ÖGER
    ['oe1', ['oeger-tours'], 'TikTok „Ein Tag in Antalya“ schneiden', 'S', 'high', 'in_review', 'video', 2, { camp: 'wintersonne', plat: 'tiktok', fmt: 'tiktok_video', pub: 4, media: ['oeger_tt', 'higgsfield'] }],
    ['oe2', ['oeger-tours'], 'Inforeise Antalya: Teilnehmerliste finalisieren', 'S', 'high', 'waiting', 'partner', -2, { ev: 'antalya', desc: 'Zwei Reisebüros haben noch nicht bestätigt.' }],
    ['oe3', ['oeger-tours'], 'Inforeise Antalya: Content-Plan vor Ort', 'S', 'normal', 'planned', 'content', 15, { ev: 'antalya', cl: ['Hotelrundgänge', 'Partner-Interviews', 'Sonnenuntergang Golfplatz', 'Altstadt Kaleiçi'], done: 0 }],
    ['oe4', ['oeger-tours'], 'Golf-Special: Reel mit Pro-Tipps', 'S', 'normal', 'new', 'video', 12, { camp: 'wintersonne', plat: 'instagram', fmt: 'reel' }],
    ['oe5', ['oeger-tours'], 'Community-Fragen zu Langzeiturlaub beantworten', 'S', 'normal', 'in_progress', 'community', 0, {}],
    // Café Nec
    ['cn1', ['cafe-nec'], `Café Nec: Foodshooting Saisonkarte ${season} nachbearbeiten`, 'S', 'normal', 'done', 'photo', -5, { camp: 'saison', media: ['cafe1', 'cafe2'], age: 9 }],
    ['cn2', ['cafe-nec'], 'Creator-Frühstück: Einladungen & Gästeliste', 'S', 'high', 'in_progress', 'events', 3, { ev: 'cafe-event', cl: ['Creator-Liste', 'Einladung versenden', 'Allergien abfragen', 'Tischplan'], done: 2 }],
    ['cn3', ['cafe-nec'], 'Barista-Reel „Latte Art in 15 Sekunden“', 'S', 'normal', 'planned', 'video', 8, { camp: 'saison', plat: 'instagram', fmt: 'reel' }],
    ['cn4', ['cafe-nec'], 'Google-Rezensionen beantworten', 'S', 'low', 'new', 'community', 5, {}],
    // Lounge
    ['nl1', ['neckermann-reisen-lounge'], 'Partnerabend: Einladungsgrafik', 'S', 'high', 'in_review', 'design', 1, { ev: 'partnerabend', camp: 'lounge', media: ['lounge1'] }],
    ['nl2', ['neckermann-reisen-lounge'], 'Partnerabend: Live-Story-Plan', 'S', 'normal', 'planned', 'content', 8, { ev: 'partnerabend', members: ['J'] }],
    ['nl3', ['neckermann-reisen-lounge'], 'Themenplan Reiseabende (6 Monate)', 'J', 'normal', 'new', 'strategy', 14, { camp: 'lounge', members: ['S'] }],
    // ANEX Gruppe / ITB
    ['itb1', ['anex-gruppe'], `ITB Berlin ${itbYear}: Social-Media-Konzept`, 'J', 'high', 'in_progress', 'strategy', Math.min(itbIn - 30, 45), { ev: 'itb', camp: 'sommer', tags: [`ITB ${itbYear}`], est: 8, members: ['F', 'S'], cl: ['Ziele & KPIs', 'Live-Formate', 'Standdienstplan Social', 'Hashtag-Set'], done: 1, media: ['itb1'] }],
    ['itb2', ['anex-gruppe'], `ITB Berlin ${itbYear}: Partner-Interviews anfragen`, 'S', 'normal', 'planned', 'partner', Math.min(itbIn - 20, 50), { ev: 'itb', tags: [`ITB ${itbYear}`] }],
    ['itb3', ['anex-gruppe'], `ITB Berlin ${itbYear}: Hotelkontingent bestätigen`, 'J', 'normal', 'waiting', 'admin', Math.min(itbIn - 45, 25), { ev: 'itb', tags: [`ITB ${itbYear}`] }],
    ['itb4', ['anex-gruppe'], `ITB Berlin ${itbYear}: Recap-Reel planen`, 'F', 'low', 'new', 'video', Math.min(itbIn + 7, 70), { ev: 'itb', tags: [`ITB ${itbYear}`] }],
    ['gr1', ['anex-gruppe'], 'LinkedIn: Beitrag zu neuen Ausbildungsplätzen', 'J', 'normal', 'approved', 'b2b', 2, { plat: 'linkedin', fmt: 'linkedin_post', pub: 3 }],
    ['gr2', ['anex-gruppe'], 'Employer-Branding-Abschlussreport', 'J', 'normal', 'done', 'reporting', -12, { camp: 'employer', age: 25, media: ['gruppe1'] }],
    ['gr3', ['anex-gruppe'], 'Social-Media-Guidelines v3 einarbeiten', 'J', 'high', 'in_progress', 'strategy', 10, { ev: 'workshop', media: ['guide'], members: ['F', 'S'] }],
    ['gr4', ['anex-gruppe'], 'Pressereise Ägypten: Journalist:innen-Liste', 'J', 'normal', 'new', 'partner', 30, { ev: 'presse' }],
    ['gr5', ['anex-tour'], 'Roadshow NRW: Präsentation aktualisieren', 'J', 'normal', 'planned', 'b2b', 35, { ev: 'roadshow', members: ['S'] }],
    // Neckermann / Bucher Tagesgeschäft
    ['nr1', ['neckermann-reisen'], 'Story-Umfrage „Strand oder Berge?“', 'F', 'low', 'done', 'social', -3, { plat: 'instagram', fmt: 'story', age: 6 }],
    ['nr2', ['neckermann-reisen'], 'Facebook-Post: Familienurlaub Türkei', 'F', 'normal', 'in_progress', 'social', 4, { plat: 'facebook', fmt: 'feed' }],
    ['nr3', ['neckermann-reisen'], 'YouTube Short: Packliste Familienurlaub', 'F', 'normal', 'new', 'video', 16, { plat: 'youtube', fmt: 'yt_short' }],
    ['nr4', ['neckermann-reisen'], 'Kommentar-Moderation Gewinnspiel', 'F', 'high', 'in_progress', 'community', 0, {}],
    ['br1', ['bucher-reisen'], 'Bucher Reisen: Instagram-Highlights aktualisieren', 'F', 'low', 'planned', 'design', 13, {}],
    ['br2', ['bucher-reisen'], 'Preisbanner für Sommerangebote anpassen', 'F', 'normal', 'rework', 'design', -1, {}],
    // Reporting & Organisation (wiederkehrend)
    ['rep1', ['anex-tour', 'neckermann-reisen', 'oeger-tours', 'bucher-reisen'], 'Wochenreporting Social Media', 'J', 'normal', 'planned', 'reporting', 3, { rec: 'weekly', est: 2, members: ['F', 'S'] }],
    ['rep2', ['anex-gruppe'], 'Monatsreport an Geschäftsführung', 'J', 'high', 'planned', 'reporting', 11, { rec: 'monthly', est: 4 }],
    ['rep3', ['cafe-nec', 'neckermann-reisen-lounge'], 'Monats-Content-Planung Hamburg', 'S', 'normal', 'planned', 'strategy', 18, { rec: 'monthly' }],
    ['org1', [], 'Later: Social Sets den Marken zuordnen', 'J', 'normal', 'new', 'admin', 9, {}],
    ['org2', [], 'Canva-Teamvorlagen aufräumen', 'F', 'low', 'new', 'design', 21, {}],
    ['org3', ['anex-gruppe'], 'Bildrechte-Übersicht Agenturmaterial prüfen', 'S', 'normal', 'blocked', 'admin', 2, { desc: 'Blockiert, bis die Agentur die Nutzungsrechte schriftlich bestätigt.' }],
    ['org4', ['anex-tour', 'neckermann-reisen'], 'Hashtag-Set 2. Halbjahr überarbeiten', 'F', 'low', 'planned', 'research', 24, {}],
    ['org5', ['anex-gruppe'], 'KI-Prompts für Captions testen und dokumentieren', 'S', 'normal', 'in_progress', 'research', 12, { media: ['higgsfield'] }],
    // Posteingang: spontan, noch nicht zugeordnet
    ['in1', [], 'Spontan: Story zum Wetterumschwung am Wochenende', null, 'normal', 'new', null, 1, {}],
    ['in2', ['neckermann-reisen'], 'Anfrage Kooperation Reiseblog prüfen', null, 'low', 'new', null, 7, {}],
    ['in3', [], 'Foto-Freigabe vom Hotelpartner nachfassen', 'F', 'normal', 'new', null, 3, {}],
    ['in4', ['oeger-tours'], 'Kundenbeschwerde auf Facebook – Rückmeldung abstimmen', null, 'urgent', 'new', 'community', 0, {}],
    // Erledigt / Archiv / Papierkorb
    ['old1', ['neckermann-reisen'], 'Last-Minute: Countdown-Stories', 'F', 'normal', 'done', 'social', -40, { camp: 'lastminute', age: 72, archive: true }],
    ['old2', ['neckermann-reisen'], 'Last-Minute: Abschlussreport', 'F', 'normal', 'done', 'reporting', -33, { camp: 'lastminute', age: 40, archive: true }],
    ['old3', ['anex-gruppe'], '#TeamANEX Porträt-Serie Teil 4', 'J', 'normal', 'done', 'content', -50, { camp: 'employer', age: 60 }],
    ['old4', ['oeger-tours'], 'Mallorca-Doppelpost (versehentlich angelegt)', 'S', 'low', 'new', null, 5, { trash: true }],
    ['old5', ['cafe-nec'], 'Testpost Story-Sticker', 'S', 'low', 'done', 'social', -14, { age: 15 }],
    ['ov1', ['anex-tour'], 'Hotelbeschreibungen für Carousel liefern', 'F', 'high', 'in_progress', 'content', -3, { camp: 'fruehbucher' }],
    ['ov2', ['oeger-tours'], 'Untertitel Wintersonne-Reel übersetzen (TR)', 'S', 'normal', 'planned', 'video', -1, { camp: 'wintersonne' }],
  ];
  const subtasks = [
    ['fb3', 'Musiklizenz bei Plattform prüfen', 'F', 'high', 'done', 0], ['fb3', 'Cover-Grafik erstellen', 'F', 'normal', 'in_progress', 1],
    ['itb1', 'Live-Story-Formate definieren', 'S', 'normal', 'planned', 20], ['itb1', 'Hashtag-Set ITB festlegen', 'J', 'low', 'new', 25],
    ['so1', 'Budgetrahmen mit Controlling klären', 'J', 'high', 'waiting', 2],
  ];
  // Standard-Checklisten je Kategorie, damit viele Aufgaben realistische Arbeitsschritte zeigen
  const CL_BY_CAT = {
    social: ['Text schreiben', 'Visual auswählen', 'Hashtags & Markierungen', 'Zur Freigabe einreichen'],
    design: ['Entwurf', 'Feedback einholen', 'Finale Formate exportieren'],
    video: ['Rohschnitt', 'Untertitel', 'Musik', 'Export'],
    community: ['Kommentare sichten', 'Antworten abstimmen', 'Eskalationen weitergeben'],
    reporting: ['Zahlen exportieren', 'Auswertung schreiben', 'Versand an Verteiler'],
    events: ['Teilnehmende bestätigen', 'Material packen', 'Content-Plan vor Ort'],
    partner: ['Anfrage senden', 'Nachfassen', 'Ergebnis dokumentieren'],
  };
  for (const [key, brands, title, o, prio, status, cat, due, opt] of tasks) {
    yield;
    if (!opt.cl && CL_BY_CAT[cat] && status !== 'new') {
      opt.cl = CL_BY_CAT[cat];
      opt.done = status === 'done' ? opt.cl.length : ['in_progress', 'in_review', 'rework', 'waiting', 'blocked', 'approved'].includes(status) ? Math.ceil(opt.cl.length / 2) : 0;
    }
    const age = opt.age || Math.max(2, Math.round(Math.abs(due) / 2) + 3);
    const id = createTask(actor(o || 'J'), {
      title, brandIds: brands.map(bid).filter(Boolean), ownerId: o ? U[o] : null, priority: prio, status: st(status), category: cat,
      internalDeadline: d(due), productionStart: opt.start != null ? d(opt.start) : null, publishDate: opt.pub != null ? d(opt.pub) : null,
      externalDeadline: opt.ext != null ? d(opt.ext) : null, estimateHours: opt.est ?? null, campaignId: opt.camp ? C[opt.camp] : null, eventId: opt.ev ? E[opt.ev] : null,
      platform: opt.plat || null, format: opt.fmt || null, recurrence: opt.rec || null, tags: opt.tags || [], memberIds: (opt.members || []).map((k) => U[k]),
      checklist: opt.cl || [], reminders: [7, 1, 0], description: `<p>${opt.desc || 'Demo-Aufgabe – fiktive Inhalte zur Präsentation von ANEX ONE.'}</p>`, isTest: true,
    }, { silent: true });
    T[key] = id;
    if (opt.done) run('UPDATE task_checklist SET done = 1 WHERE task_id = ? AND sort < ?', id, opt.done);
    const created = ts(-age, '09:30');
    const isDone = status === 'done';
    run('UPDATE tasks SET created_at = ?, updated_at = ?, completed_at = ?, archived_at = ?, deleted_at = ? WHERE id = ?',
      created, ts(Math.min(-1, due < 0 ? due : -1), '16:00'), isDone ? ts(Math.min(due, -1), '17:00') : null, opt.archive ? ts(-20) : null, opt.trash ? ts(-1, '11:00') : null, id);
    run("UPDATE activity SET created_at = ? WHERE entity_type = 'task' AND entity_id = ?", created, id);
    for (const mk of opt.media || []) link(mk, 'task', id);
    if (o) run('INSERT OR IGNORE INTO task_subscriptions(task_id, user_id) VALUES (?,?)', id, U[o]);
    inc('tasks');
  }
  for (const [parent, title, o, prio, status, due] of subtasks) {
    yield;
    const pt = get('SELECT * FROM tasks WHERE id = ?', T[parent]);
    const id = createTask(actor(o), { title, parentId: pt.id, ownerId: U[o], priority: prio, status: st(status), internalDeadline: d(due),
      brandIds: all('SELECT brand_id FROM task_brands WHERE task_id = ?', pt.id).map((x) => x.brand_id), campaignId: pt.campaign_id, eventId: pt.event_id, isTest: true }, { silent: true });
    run('UPDATE tasks SET created_at = ?, completed_at = ? WHERE id = ?', ts(-4), status === 'done' ? ts(-1) : null, id);
    inc('tasks');
  }
  for (const [a, b] of [['fb1', 'fb3'], ['so6', 'so4'], ['ho1', 'ho4'], ['itb4', 'itb1'], ['nl2', 'nl1']]) run('INSERT OR IGNORE INTO task_dependencies(task_id, depends_on_id) VALUES (?,?)', T[a], T[b]);
  for (const [k, url, label] of [['fb2', 'https://business.facebook.com/', 'Meta Business Suite'], ['so2', 'https://www.instagram.com/', 'Instagram-Recherche'], ['org1', 'https://app.later.com/', 'Later']]) {
    yield;
    run('INSERT INTO task_links(id, task_id, url, label) VALUES (?,?,?,?)', uuid(), T[k], url, label);
  }

  // ---------------- Redaktionskalender (10 Wochen: 2 zurück, 8 voraus) ----------------
  const CAP = {
    'neckermann-reisen': { tags: '#NeckermannReisen #Urlaubsreif #Strandurlaub', posts: [
      ['Strandhotel-Reel Mallorca', 'Sonne tanken, Akku laden ☀️ Direkt am Meer, Pool mit Ausblick und Frühstück bis 11 Uhr – unser Hoteltipp für Playa de Muro. Jetzt Frühbucherpreis sichern, Link in Bio!'],
      ['Familienurlaub Türkei', 'Kinderclub, Wasserrutschen und Zeit für euch 👨‍👩‍👧 Die schönsten Familienhotels an der Türkischen Riviera findet ihr in unserem Reisebüro oder online.'],
      ['Umfrage: Strand oder Berge?', 'Team Strand 🏖️ oder Team Berge ⛰️? Stimmt in der Story ab – wir verraten danach unsere Lieblingsziele für beide.'],
      ['Packliste Familienurlaub', 'Nichts vergessen? 📝 Unsere Packliste für entspannte Familienferien – speichern und vor der Abreise abhaken.'],
      ['Hinter den Kulissen: Inforeise', 'Wir waren für euch vor Ort und haben uns die Hotels ganz genau angeschaut 👀 Swipe für unsere Favoriten.'],
      ['Frühbucher-Countdown', 'Nur noch wenige Tage: Bis zu 30 % Frühbucherrabatt auf ausgewählte Hotels ⏳ Jetzt planen, später entspannen.']] },
    'anex-tour': { tags: '#ANEXTour #Frühbucher #Reiselust', posts: [
      ['Frühbucher: 5 Gründe, jetzt zu buchen', 'Lieblingshotel sichern, Preisvorteil nutzen, Vorfreude genießen 💙 Fünf Gründe, warum sich Frühbuchen lohnt – swipe!'],
      ['Lanzarote Teaser', 'Vulkanlandschaften, schwarze Strände und Sonne satt 🌋 Bald geht’s los mit unserer neuen Serie #MehrMeer.'],
      ['Ägypten-Wintersonne', '25 Grad im Winter? Hurghada macht’s möglich 🐠 Schnorcheln, Wüstentour und Wellness – alles in einer Reise.'],
      ['Kundenstimme der Woche', '„Alles hat perfekt geklappt – vom Transfer bis zum Abschiedsdinner.“ Danke für euer Feedback 💬'],
      ['Reisetipp: Handgepäck', 'Was darf ins Handgepäck? Unsere 6 wichtigsten Tipps für einen stressfreien Start in den Urlaub ✈️']] },
    'oeger-tours': { tags: '#ÖGERTOURS #Türkei #Wintersonne', posts: [
      ['Ein Tag in Antalya', 'POV: Du verbringst den Winter an der Türkischen Riviera 🌅 Altstadt, Hafen und Sonnenuntergang – komm mit!'],
      ['Golf in Belek', '⛳ 15 Golfplätze, 300 Sonnentage: Belek ist das Golfparadies am Mittelmeer. Unser Wintersonne-Special jetzt entdecken.'],
      ['Langzeiturlaub erklärt', 'Vier Wochen Sonne statt Grau? So funktioniert Langzeiturlaub mit ÖGER TOURS – alle Infos im Video.'],
      ['Türkisches Frühstück', 'Simit, Oliven, Menemen 😍 Welches Frühstück hättet ihr am liebsten? Kommentiert mit eurem Emoji!']] },
    'bucher-reisen': { tags: '#BucherReisen #Lieblingshotel #Griechenland', posts: [
      ['Lieblingshotel der Woche: Kreta', 'Unser Lieblingshotel der Woche liegt direkt an der Bucht von Chersonissos 🇬🇷 Swipe durch Zimmer, Pool und Strand.'],
      ['Gewinnspiel Lieblingshotels', '🎉 Gewinnspiel! Wir verlosen einen Reisegutschein. Kommentiert, wohin eure nächste Reise geht – Teilnahmebedingungen im Link.'],
      ['Preis-Check Sommer', 'Sommer 2.0 zum kleinen Preis ☀️ Unsere besten Angebote unter 800 € pro Person – jetzt im Feed.'],
      ['Hotel-Rundgang Rhodos', 'Komm mit auf einen Rundgang durch unser Partnerhotel auf Rhodos – inkl. Rooftop-Bar mit Meerblick.']] },
    'anex-gruppe': { tags: '#ANEXGruppe #TeamANEX #Touristik', posts: [
      ['Ausbildung bei der ANEX Gruppe', 'Starte deine Karriere in der Touristik: Wir suchen Auszubildende im Tourismuskaufmann/-frau-Bereich. Jetzt bewerben – wir freuen uns auf dich!'],
      ['ITB-Vorfreude', 'Die Vorbereitungen für die ITB Berlin laufen 🗓️ Wir freuen uns auf viele Gespräche mit Partner:innen aus aller Welt.'],
      ['#TeamANEX Porträt', 'Heute im Porträt: unser Kollege aus der Produktentwicklung – warum er seit 12 Jahren für Reisen brennt. #TeamANEX'],
      ['Nachhaltigkeit im Tourismus', 'Was wir konkret für nachhaltigeres Reisen tun: drei Projekte aus dem letzten Jahr im Überblick.']] },
    'cafe-nec': { tags: '#CaféNec #Hamburg #Kaffeeliebe', posts: [
      ['Neue Saisonkarte', `Unsere neue ${season}-Karte ist da 🍂☕ Kommt vorbei und probiert euch durch – wir sind gespannt auf euren Favoriten!`],
      ['Latte Art in 15 Sekunden', 'Unsere Barista zeigt, wie das perfekte Herz entsteht ❤️ Wer schafft’s nach?'],
      ['Frühstück am Sonntag', 'Sonntag = Frühstückstag 🥐 Reserviert euch einen Platz am Fenster – Link in Bio.'],
      ['Gäste-Moment', 'Danke für euren Besuch und das schöne Foto 📸 Markiert uns mit #CaféNec, wir teilen unsere Lieblinge.']] },
    'neckermann-reisen-lounge': { tags: '#NeckermannReisenLounge #Reiseabend #Hamburg', posts: [
      ['Reiseabend: Einladung', 'Save the Date ✨ Unser nächster Reiseabend in der Lounge: Expert:innen-Tipps, Getränke und Reiseinspiration. Jetzt anmelden!'],
      ['Live vom Partnerabend', 'Volles Haus beim Partnerabend 🙌 Danke an alle, die dabei waren – Recap folgt!'],
      ['Beratung in der Lounge', 'Persönliche Reiseberatung mit Kaffee aus dem Café Nec nebenan ☕ Termin buchen über den Link in Bio.']] },
  };
  const SLOTS = [ // [Wochentag 0=Mo, Marke, Plattform, Format, Uhrzeit]
    [0, 'neckermann-reisen', 'instagram', 'reel', '18:00'], [1, 'anex-tour', 'instagram', 'carousel', '12:00'], [1, 'cafe-nec', 'instagram', 'story', '08:30'],
    [2, 'oeger-tours', 'tiktok', 'tiktok_video', '19:30'], [3, 'bucher-reisen', 'instagram', 'carousel', '17:00'], [3, 'anex-gruppe', 'linkedin', 'linkedin_post', '09:00'],
    [4, 'neckermann-reisen-lounge', 'instagram', 'reel', '18:30'], [4, 'anex-tour', 'facebook', 'feed', '11:00'], [5, 'cafe-nec', 'instagram', 'reel', '10:00'],
    [6, 'neckermann-reisen', 'facebook', 'story', '15:00'],
  ];
  const CAMP_FOR = { 'anex-tour': ['fruehbucher', 'sommer'], 'neckermann-reisen': ['fruehbucher', 'lounge'], 'bucher-reisen': ['hotel'], 'oeger-tours': ['wintersonne'], 'cafe-nec': ['saison'], 'neckermann-reisen-lounge': ['lounge'], 'anex-gruppe': ['sommer'] };
  const campRange = Object.fromEntries(campaigns.map(([k, , , s, e]) => [k, [s, e]]));
  const MEDIA_FOR = { 'neckermann-reisen': ['mallorca1', 'mallorca2'], 'anex-tour': ['fb_kv', 'fb_story', 'sommer_mood'], 'oeger-tours': ['antalya', 'oeger_tt'], 'bucher-reisen': ['hotel1', 'hotel2'], 'cafe-nec': ['cafe1', 'cafe2'], 'neckermann-reisen-lounge': ['lounge1'], 'anex-gruppe': ['gruppe1', 'itb1'] };
  const weekStart = addDays(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const CT = {};
  let ci = 0;
  for (let w = -2; w < 8; w++) {
    yield;
    for (const [dow, brand, plat, fmt, time] of SLOTS) {
      yield;
      if (w % 2 !== 0 && brand === 'cafe-nec' && fmt === 'reel') continue; // Café-Reel nur jede zweite Woche
      if (!bid(brand)) continue;
      const date = addDays(weekStart, w * 7 + dow);
      const off = Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
      const pool = CAP[brand].posts;
      const [title, caption] = pool[(w + 2 + dow) % pool.length];
      const campKey = (CAMP_FOR[brand] || []).find((k) => off >= campRange[k][0] && off <= campRange[k][1]) || null;
      let approval; let pubStatus = 'planned';
      if (off < 0) { approval = 'published'; pubStatus = 'published'; }
      else if (off <= 2) { approval = ['ready', 'approved'][ci % 2]; pubStatus = approval === 'ready' ? 'scheduled' : 'planned'; }
      else if (off <= 9) approval = ['in_review', 'submitted', 'changes_requested', 'approved', 'in_progress'][ci % 5];
      else if (off <= 20) approval = ['in_progress', 'draft', 'draft'][ci % 3];
      else approval = 'draft';
      const id = uuid();
      run(`INSERT INTO content_items(id, title, brand_id, platform, format, caption, hashtags, owner_id, production_start, internal_deadline, publish_date, publish_time, campaign_id,
           approval_status, publish_status, later_url, links_json, created_by, is_test, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
      id, title, bid(brand), plat, fmt, caption, CAP[brand].tags, owner(brand), addDays(date, -7), addDays(date, -2), date, time, campKey ? C[campKey] : null,
      approval, pubStatus, pubStatus !== 'planned' ? 'https://app.later.com/' : null, '[]', owner(brand), ts(Math.min(off, 0) - 12), ts(Math.min(off, 0) - 1));
      const mk = MEDIA_FOR[brand]; link(mk[ci % mk.length], 'content', id);
      CT[`${brand}:${w}:${dow}`] = id;
      ci++;
      inc('content');
    }
  }
  // Aufgaben mit Content-Einträgen verknüpfen (Content-Detail zeigt Aufgaben)
  const contentNear = (brand, minOff) => all('SELECT id, publish_date FROM content_items WHERE is_test = 1 AND brand_id = ? AND publish_date >= ? ORDER BY publish_date LIMIT 1', bid(brand), d(minOff))[0]?.id;
  for (const [tk, brand, off] of [['fb3', 'neckermann-reisen', 1], ['fb1', 'anex-tour', 1], ['oe1', 'oeger-tours', 1], ['ho1', 'bucher-reisen', 1], ['cn3', 'cafe-nec', 5], ['nr2', 'neckermann-reisen', 3], ['gr1', 'anex-gruppe', 1], ['nl1', 'neckermann-reisen-lounge', 1]]) {
    yield;
    const cid = contentNear(brand, off); if (cid) run('UPDATE tasks SET content_id = ? WHERE id = ?', cid, T[tk]);
  }

  // ---------------- Freigaben inkl. Korrekturschleifen ----------------
  const addApproval = ({ type, entity, title, status, by, reviewers, round = 'Runde 1', created, note = '', history = [] }) => {
    const id = uuid();
    run('INSERT INTO approvals(id, entity_type, entity_id, title, status, version_label, requested_by, due_date, note, is_test, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)',
      id, type, entity, title, status, round, U[by], d(2), note, ts(created, '10:15'), ts(Math.min(created + 1, 0), '15:40'));
    for (const [rk, decision, comment, when] of reviewers) {
      run('INSERT INTO approval_reviewers(approval_id, user_id, decision, decided_at, comment) VALUES (?,?,?,?,?)', id, U[rk], decision, decision ? ts(when ?? created + 1, '14:20') : null, comment || null);
    }
    run('INSERT INTO activity(id, actor_id, action, entity_type, entity_id, summary, details_json, security, created_at) VALUES (?,?,?,?,?,?,?,0,?)', uuid(), U[by], 'submitted', 'approval', id, `Zur Freigabe eingereicht (${round})`, '{}', ts(created, '10:15'));
    for (const [hk, summary, when, time] of history) run('INSERT INTO activity(id, actor_id, action, entity_type, entity_id, summary, details_json, security, created_at) VALUES (?,?,?,?,?,?,?,0,?)', uuid(), U[hk], 'decision', 'approval', id, summary, '{}', ts(when, time || '14:20'));
    inc('approvals');
    return id;
  };
  const pickContent = (brand, status) => get('SELECT id, title FROM content_items WHERE is_test = 1 AND brand_id = ? AND approval_status = ? ORDER BY publish_date LIMIT 1', bid(brand), status);
  // Content im Status „eingereicht“ / „in Prüfung“ / „Änderungen“ / „freigegeben“ / „bereit“ / „veröffentlicht“ bekommt passende Freigabe-Vorgänge
  const statusMap = { submitted: 'submitted', in_review: 'in_review', changes_requested: 'changes_requested', approved: 'approved', ready: 'ready' };
  for (const row of all("SELECT id, title, brand_id, approval_status, publish_date, owner_id FROM content_items WHERE is_test = 1 AND approval_status IN ('submitted','in_review','changes_requested','approved','ready') ORDER BY publish_date")) {
    yield;
    const by = Object.keys(U).find((k) => U[k] === row.owner_id) || 'F';
    const s = statusMap[row.approval_status];
    const rv = by === 'J' ? 'S' : 'J'; // niemand gibt eigene Inhalte frei
    const rvName = rv === 'J' ? 'Ju-Hee' : 'Serdar'; void rvName;
    const off = Math.round((Date.parse(row.publish_date) - Date.parse(today)) / 86400000);
    const created = Math.min(-1, -Math.max(1, 6 - off));
    if (s === 'changes_requested') {
      addApproval({ type: 'content', entity: row.id, title: row.title, status: 'changes_requested', by, created, reviewers: [[rv, 'changes_requested', 'Bitte Rechtstext/Preishinweis ergänzen und Hook in den ersten 2 Sekunden stärker machen.', created + 1]],
        history: [[rv, 'Änderungen angefordert (Runde 1): Rechtstext ergänzen, Hook stärker', created + 1]] });
      run("INSERT INTO comments(id, entity_type, entity_id, author_id, body, is_test, created_at, updated_at) VALUES (?, 'content', ?, ?, ?, 1, ?, ?)", uuid(), row.id, U[rv], '[Freigabe] Bitte Rechtstext/Preishinweis ergänzen und Hook in den ersten 2 Sekunden stärker machen.', ts(created + 1, '14:20'), ts(created + 1, '14:20'));
    } else if (s === 'approved' || s === 'ready') {
      // Korrekturschleife: Runde 1 mit Änderungen, Runde 2 freigegeben
      const r1 = addApproval({ type: 'content', entity: row.id, title: row.title, status: 'changes_requested', by, created: created - 2, reviewers: [[rv, 'changes_requested', 'Bildausschnitt enger, Logo größer.', created - 1]],
        history: [[rv, 'Änderungen angefordert (Runde 1): Bildausschnitt enger, Logo größer', created - 1]] });
      addApproval({ type: 'content', entity: row.id, title: row.title, status: s, by, round: 'Runde 2', created, reviewers: [[rv, 'approved', '', created]],
        history: [[rv, 'Freigegeben (Runde 2)', created, '16:05'], ...(s === 'ready' ? [[by, 'Zur Veröffentlichung bereit', created, '16:30']] : [])] });
      run("INSERT INTO comments(id, entity_type, entity_id, author_id, body, is_test, created_at, updated_at) VALUES (?, 'content', ?, ?, ?, 1, ?, ?)", uuid(), row.id, U[rv], '[Freigabe] Bildausschnitt enger, Logo größer.', ts(created - 1, '14:20'), ts(created - 1, '14:20'));
      void r1;
    } else {
      addApproval({ type: 'content', entity: row.id, title: row.title, status: s, by, created, reviewers: s === 'in_review' ? [[rv, null, null]] : [[rv, null, null]] });
    }
  }
  // Veröffentlichte Beiträge der letzten Tage mit abgeschlossener Freigabe
  for (const row of all("SELECT id, title, owner_id, publish_date FROM content_items WHERE is_test = 1 AND approval_status = 'published' ORDER BY publish_date DESC LIMIT 4")) {
    yield;
    const by = Object.keys(U).find((k) => U[k] === row.owner_id) || 'F';
    const rv = by === 'J' ? 'S' : 'J';
    const off = Math.round((Date.parse(row.publish_date) - Date.parse(today)) / 86400000);
    addApproval({ type: 'content', entity: row.id, title: row.title, status: 'published', by, created: off - 4, reviewers: [[rv, 'approved', '', off - 3]], history: [[rv, 'Freigegeben', off - 3], [by, 'Als veröffentlicht markiert', off, '18:05']] });
  }
  // Medien- und Aufgabenfreigaben
  addApproval({ type: 'media', entity: hotel2v2, title: 'lieblingshotel_kreta_carousel_2.png', status: 'in_review', by: 'F', round: 'v2', created: 0, note: 'Neue Version mit hellerem Himmel und größerem Logo.', reviewers: [['J', null, null]] });
  yield;
  addApproval({ type: 'media', entity: M.hotel2, title: 'lieblingshotel_kreta_carousel_2.png', status: 'changes_requested', by: 'F', round: 'v1', created: -2, reviewers: [['J', 'changes_requested', 'Himmel wirkt grau – bitte aufhellen, Logo 20 % größer.', -1]], history: [['J', 'Änderungen angefordert (v1)', -1]] });
  yield;
  addApproval({ type: 'media', entity: M.lounge1, title: 'lounge_reiseabend_einladung.png', status: 'submitted', by: 'S', created: -1, reviewers: [['J', null, null]] });
  yield;
  addApproval({ type: 'task', entity: T.oe1, title: 'TikTok „Ein Tag in Antalya“ schneiden', status: 'in_review', by: 'S', created: -1, reviewers: [['J', null, null]], note: 'Erste Version, Musik noch Platzhalter.' });
  yield;
  addApproval({ type: 'campaign', entity: C.sommer, title: 'Sommerkampagne „Mehr Meer“', status: 'submitted', by: 'F', created: -2, note: 'Kampagnenkonzept zur Freigabe – Budget und Timing siehe Briefing.', reviewers: [['J', null, null]] });
  yield;
  addApproval({ type: 'task', entity: T.gr1, title: 'LinkedIn: Beitrag zu neuen Ausbildungsplätzen', status: 'approved', by: 'J', created: -3, reviewers: [['S', 'approved', 'Passt, gerne so veröffentlichen.', -2]], history: [['S', 'Freigegeben', -2]] });
  yield;

  // ---------------- Kommentare & Erwähnungen ----------------
  const comment = (type, entity, by, body, n, time = '11:00', resolved = false) => {
    if (!entity) return;
    run('INSERT INTO comments(id, entity_type, entity_id, author_id, body, resolved_at, is_test, created_at, updated_at) VALUES (?,?,?,?,?,?,1,?,?)', uuid(), type, entity, U[by], body, resolved ? ts(n, '17:00') : null, ts(n, time), ts(n, time));
    run('INSERT INTO activity(id, actor_id, action, entity_type, entity_id, summary, details_json, security, created_at) VALUES (?,?,?,?,?,?,?,0,?)', uuid(), U[by], 'commented', type, entity, 'Kommentar hinzugefügt', '{}', ts(n, time));
    inc('comments');
  };
  comment('task', T.fb3, 'J', '@Florian bitte die Musikrechte vor dem Export klären – letzte Woche hatten wir eine Sperre auf Instagram.', -2, '09:12');
  yield;
  comment('task', T.fb3, 'F', 'Ist geklärt, Track kommt aus der lizenzfreien Bibliothek. Rohschnitt steht, Untertitel folgen heute.', -1, '15:48');
  yield;
  comment('task', T.so4, 'S', 'Gemeinde hat sich noch nicht gemeldet. Ich rufe morgen früh nochmal an. @Ju-Hee falls nichts kommt: Plan B ohne Drohne?', -1, '17:05');
  yield;
  comment('task', T.so4, 'J', 'Ja, Plan B vorbereiten – die Strandszenen gehen auch vom Hotel-Rooftop.', 0, '08:40');
  yield;
  comment('task', T.itb1, 'J', 'Erste Version des Konzepts liegt im Anhang. @Serdar kannst du die Live-Formate ergänzen?', -3, '10:30');
  yield;
  comment('task', T.itb1, 'S', 'Mache ich bis Freitag. Idee: tägliches „Stand-Update in 60 Sekunden“ als Reel.', -2, '16:10');
  yield;
  comment('task', T.ho1, 'J', 'Slide 2 wirkt zu dunkel, bitte Himmel aufhellen. Rest ist super!', -1, '13:25');
  yield;
  comment('task', T.ho1, 'F', 'Neue Version ist hochgeladen (v2).', 0, '09:20');
  yield;
  comment('task', T.oe2, 'S', 'Reisebüro Sonnenschein und Reisewelt Nord fehlen noch. Frist läuft heute ab.', -2, '11:40');
  yield;
  comment('task', T.cn2, 'S', 'Vier von sechs Creator:innen haben zugesagt 🎉', -1, '12:05');
  yield;
  comment('task', T.org3, 'J', 'Agentur wurde erinnert, Rückmeldung bis Mittwoch zugesagt.', -2, '14:00');
  yield;
  comment('task', T.rep1, 'F', 'Zahlen für Neckermann sind eingetragen.', -1, '10:00', true);
  yield;
  comment('campaign', C.fruehbucher, 'J', 'Halbzeit: Klickrate liegt bei 1,6 % – über Ziel. Budget für die letzten zwei Wochen auf Reels umschichten?', -2, '09:30');
  yield;
  comment('campaign', C.fruehbucher, 'F', 'Ja, die Reels laufen deutlich besser als die Carousels.', -2, '11:15');
  yield;
  comment('campaign', C.sommer, 'S', 'Creator-Duo hat Interesse signalisiert, Angebot kommt diese Woche.', -1, '16:45');
  yield;
  comment('event', E.itb, 'J', 'Standplan von der Messeplanung ist da – Social-Ecke ist direkt am Eingang. 👍', -4, '10:20');
  yield;
  comment('event', E.antalya, 'S', 'Transfers sind bestätigt. Drohne darf in Belek nur mit Genehmigung fliegen – kläre ich.', -1, '14:30');
  yield;
  comment('media', M.hotel2, 'J', 'Himmel wirkt grau – bitte aufhellen, Logo 20 % größer.', -1, '14:20', true);
  yield;
  comment('media', hotel2v2, 'F', 'Hier die überarbeitete Version – Himmel heller, Logo größer.', 0, '09:16');
  yield;
  comment('media', M.fb_story, 'J', 'Countdown-Ziffern bitte in ANEX-Rot.', -1, '16:00');
  yield;
  comment('media', M.lounge1, 'S', '@Ju-Hee kurze Freigabe für die Einladung bis morgen möglich?', -1, '17:30');
  yield;

  // ---------------- Content-Ideen ----------------
  const ideas = [
    ['POV-Reel: „Du wachst im Hotel mit Meerblick auf“', 'idea', 'neckermann-reisen', 'instagram', null, 'Hook: Wecker → Vorhang auf → Meer. 7 Sekunden, Trend-Sound. Ende mit Frühbucher-Hinweis.', 1, 'fruehbucher'],
    ['Story-Quiz: Erkennst du das Reiseziel?', 'idea', 'anex-tour', 'instagram', null, 'Drei Detailbilder, Antwortsticker, Auflösung am nächsten Tag.', 0, null],
    ['Trend: „Silent Walk“ am Strand', 'trend', 'neckermann-reisen', 'tiktok', 'https://www.tiktok.com/', 'Ruhiges Format ohne Musik, Fokus auf Geräusche. Passt zu Wellness-Hotels.', 1, null],
    ['Hook-Sammlung Frühbucher', 'hook', 'anex-tour', 'instagram', null, '„Diesen Fehler machen 80 % bei der Urlaubsplanung …“\n„Der beste Zeitpunkt für deinen Sommerurlaub ist jetzt.“\n„3 Gründe, warum Frühbucher entspannter reisen.“', 0, 'fruehbucher'],
    ['Saisonal: Adventskalender mit Reisegutscheinen', 'seasonal', 'anex-gruppe', 'instagram', null, '24 Türchen, jeden Tag ein Reiseziel + Gewinnspiel am Wochenende.', 1, null],
    ['Saisonal: Osterferien-Countdown', 'seasonal', 'neckermann-reisen', 'facebook', null, 'Countdown-Posts 4 Wochen vor den Osterferien mit Familienangeboten.', 0, null],
    ['Wiederkehrend: „Hotel-Hack der Woche“', 'format', 'bucher-reisen', 'instagram', null, 'Jeden Donnerstag ein Insider-Tipp aus einem Partnerhotel. 30 Sekunden, Untertitel.', 1, 'hotel'],
    ['Skript: Langzeiturlaub in 45 Sekunden', 'script', 'oeger-tours', 'tiktok', null, '0–3s: Frage „4 Wochen Sonne statt Grau?“\n3–20s: Was ist inklusive\n20–40s: Kundenstimme\n40–45s: CTA', 0, 'wintersonne'],
    ['Referenzvideo: Hotel-Rundgang im Doku-Stil', 'reference', 'bucher-reisen', 'youtube', 'https://www.youtube.com/', 'Ruhige Kamerafahrten, Erzählstimme aus dem Off – als Vorlage für Kreta.', 0, null],
    ['KI-Prompt: Caption-Varianten', 'prompt', 'anex-gruppe', null, null, 'Schreibe 3 Instagram-Captions für [Marke] zum Thema [Thema]. Tonalität: [warm/nahbar]. Max. 220 Zeichen, 1 Emoji, Call-to-Action am Ende.', 1, null],
    ['Barista-Battle im Café Nec', 'idea', 'cafe-nec', 'instagram', null, 'Zwei Barista, ein Motiv, Community stimmt in der Story ab.', 1, 'saison'],
    ['Gäste-UGC-Wand', 'inspiration', 'cafe-nec', 'instagram', null, 'Fotos von Gästen mit #CaféNec als Story-Highlight sammeln (mit Einverständnis).', 0, null],
    ['Live-Q&A mit Reiseexpertin in der Lounge', 'idea', 'neckermann-reisen-lounge', 'instagram', null, 'Instagram Live während des Reiseabends, Fragen vorab per Sticker sammeln.', 0, 'lounge'],
    ['Carousel: „So entsteht ein Reisekatalog“', 'idea', 'anex-gruppe', 'linkedin', null, 'Behind the Scenes aus Produkt, Einkauf und Grafik – für Employer Branding.', 0, null],
    ['Caption-Vorlage Gewinnspiel', 'caption', 'bucher-reisen', 'instagram', null, '🎉 GEWINNSPIEL 🎉 Wir verlosen [Preis]! So bist du dabei: 1) Folge uns 2) Kommentiere [Frage] 3) Markiere eine Person. Teilnahmeschluss: [Datum]. Teilnahmebedingungen im Link.', 0, 'hotel'],
    ['Trend: „Rate den Preis“', 'trend', 'oeger-tours', 'tiktok', null, 'Hotel zeigen, Community schätzt den Preis pro Nacht, Auflösung im Kommentar.', 0, null],
    ['ITB: „60 Sekunden vom Stand“', 'idea', 'anex-gruppe', 'instagram', null, 'Tägliches Reel von der ITB mit Highlights und Partnerstimmen.', 1, 'sommer'],
    ['Saisonal: Sommerferien-Kalender nach Bundesland', 'seasonal', 'neckermann-reisen', 'instagram', null, 'Carousel mit Ferienterminen und passenden Reisezielen.', 0, 'sommer'],
  ];
  for (const [i, [title, kind, brand, plat, url, body, fav, camp]] of ideas.entries()) {
    yield;
    yield;
    run('INSERT INTO ideas(id, title, body, kind, brand_id, platform, campaign_id, url, favorite, converted_to, created_by, is_test, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?)',
      uuid(), title, body, kind, bid(brand), plat, camp ? C[camp] : null, url, fav, i === 7 ? `task:${T.oe4}` : null, U[['J', 'F', 'S'][i % 3]], ts(-(i * 2 + 1)), ts(-(i + 1)));
    inc('ideas');
  }

  // ---------------- Tools & Abonnements (Demowerte) ----------------
  for (const [name, vendor, plan, cost, interval, renewal, notice, auto, o, brand, url, notes] of [
    ['Later', 'Later', 'Growth (Demo)', 80, 'monthly', 24, 14, 1, 'J', null, 'https://later.com/', 'Social Sets für alle sieben Marken. Kosten sind Demowerte.'],
    ['Canva', 'Canva', 'Teams, 5 Plätze (Demo)', 500, 'yearly', 68, 30, 1, 'J', null, 'https://www.canva.com/', 'Markenvorlagen und Brand Kits je Marke.'],
    ['CapCut', 'CapCut', 'Pro (Demo)', 10, 'monthly', 11, 0, 1, 'F', null, 'https://www.capcut.com/', 'Videoschnitt für Reels und TikToks.'],
    ['Higgsfield', 'Higgsfield', 'Creator (Demo)', 30, 'monthly', 17, 0, 1, 'S', 'oeger-tours', 'https://higgsfield.ai/', 'KI-Videotests, Nutzung nur nach Freigabe.'],
    ['Adobe Creative Cloud', 'Adobe', 'Teams, 2 Plätze (Demo)', 1900, 'yearly', 140, 30, 1, 'F', null, 'https://www.adobe.com/', 'Premiere Pro, Lightroom, Photoshop.'],
    ['ChatGPT', 'OpenAI', 'Team (Demo)', 60, 'monthly', 9, 0, 1, 'J', null, 'https://openai.com/', 'Ideenfindung und Caption-Entwürfe.'],
    ['Claude', 'Anthropic', 'Team (Demo)', 60, 'monthly', 21, 0, 1, 'J', null, 'https://claude.ai/', 'Konzepte, Reportings, Textarbeit.'],
    ['Epidemic Sound', 'Epidemic Sound', 'Business (Demo)', 300, 'yearly', 45, 30, 0, 'F', null, 'https://www.epidemicsound.com/', 'Lizenzfreie Musik für Reels – verlängert sich nicht automatisch.'],
    ['Meta Verified', 'Meta', 'Business (Demo)', 25, 'monthly', 5, 0, 1, 'S', 'cafe-nec', 'https://www.meta.com/', 'Verifizierung Café Nec.'],
  ]) {
    yield;
    run(`INSERT INTO tools(id, name, vendor, plan, cost, currency, billing_interval, contract_start, contract_end, renewal_date, notice_period_days, auto_renew, owner_id, brand_id, url, notes, created_by, is_test, created_at, updated_at)
         VALUES (?,?,?,?,?,'EUR',?,?,?,?,?,?,?,?,?,?,?,1,?,?)`, uuid(), name, vendor, plan, cost, interval, d(renewal - (interval === 'yearly' ? 365 : 30)), null, d(renewal), notice, auto, U[o], bid(brand), url, notes, U.J, ts(-200), ts(-10));
    inc('tools');
  }

  // ---------------- Kontakte & Partner (fiktiv) ----------------
  for (const [name, company, cat, brand, notes] of [
    ['Mara Weidmann', 'Wellenreiter Kreativagentur GmbH', 'agency', 'anex-tour', 'Leadagentur Sommerkampagne. Ansprechpartnerin für Kreation und Media.'],
    ['Tobias Lindqvist', 'Nordlicht Media', 'agency', 'neckermann-reisen', 'Performance-Agentur für Meta Ads.'],
    ['Lea & Jonas Sander', 'Fernweh zu zweit (Creator-Duo)', 'creator', 'anex-tour', 'Reise-Creator, ca. 180k Follower (Demowert). Angebot für Lanzarote angefragt.'],
    ['Aylin Demir', 'Freiberufliche Content Creatorin', 'influencer', 'oeger-tours', 'Türkei-Content, zweisprachig DE/TR.'],
    ['Henrik Paulsen', 'Paulsen Photography', 'photographer', 'cafe-nec', 'Foodfotografie, Hamburg.'],
    ['Nina Albrecht', 'Bewegtbild Albrecht', 'videographer', 'anex-tour', 'Drohnenpilotin mit EU-Lizenz (A2).'],
    ['Giorgos Petrakis', 'Hotel Aegean Bay (fiktiv)', 'hotel', 'bucher-reisen', 'Marketingleitung Partnerhotel Kreta.'],
    ['Carmen Ruiz', 'Hotel Costa Serena (fiktiv)', 'hotel', 'neckermann-reisen', 'Ansprechpartnerin Mallorca, liefert Bildmaterial.'],
    ['Emre Yıldız', 'Riviera Golf Resort (fiktiv)', 'hotel', 'oeger-tours', 'Golf-Packages Belek.'],
    ['Sabine Krüger', 'Reisebüro Sonnenschein (fiktiv)', 'travel_agency', 'oeger-tours', 'Teilnahme Inforeise noch offen.'],
    ['Frank Becker', 'Reisewelt Nord (fiktiv)', 'travel_agency', 'neckermann-reisen-lounge', 'Stammgast Partnerabende.'],
    ['Julia Hoffmann', 'Messebau Hoffmann & Co. (fiktiv)', 'service', 'anex-gruppe', 'Standbau ITB.'],
    ['Dr. Michael Stein', 'Kanzlei Stein (fiktiv)', 'service', 'anex-gruppe', 'Rechtliche Prüfung Gewinnspiele.'],
    ['Petra Wolff', 'ANEX Gruppe – Einkauf (Demo)', 'internal', 'anex-gruppe', 'Hotelkontingente und Inforeisen.'],
    ['Kai Brandt', 'ANEX Gruppe – Controlling (Demo)', 'internal', 'anex-gruppe', 'Budgetfreigaben.'],
    ['Lotte Hansen', 'Hamburger Food-Blog (fiktiv)', 'creator', 'cafe-nec', 'Teilnahme Creator-Frühstück zugesagt.'],
  ]) {
    yield;
    const slug = name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '');
    run('INSERT INTO contacts(id, name, company, category, email, phone, website, brand_id, notes, created_by, is_test, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)',
      uuid(), name, company, cat, `${slug}@example.com`, `+49 40 0000${String(counts.contacts || 0).padStart(4, '0')}`, 'https://example.com/', bid(brand), notes, U.J, ts(-150), ts(-15));
    inc('contacts');
  }

  // ---------------- Budgets & Rechnungen (fiktiv) ----------------
  const inv = (num, supplier, gross, brand, cat, kind, age, { camp = null, ev = null, pay = 'unpaid', appr = 'open', cc = 'MK-100', o = 'J', notes = '' } = {}) => {
    const net = Math.round((gross / 1.19) * 100) / 100;
    run(`INSERT INTO invoices(id, invoice_number, supplier, invoice_date, due_date, net_amount, tax_amount, gross_amount, currency, brand_id, campaign_id, event_id, cost_center, category, owner_id,
         approval_status, payment_status, kind, notes, created_by, is_test, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,'EUR',?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
    uuid(), num, supplier, d(age), d(age + 30), net, Math.round((gross - net) * 100) / 100, gross, bid(brand), camp ? C[camp] : null, ev ? E[ev] : null, cc, cat, U[o], appr, pay, kind, notes, U.J, ts(Math.min(age, 0)), ts(Math.min(age, 0)));
    inc('invoices');
  };
  inv('DEMO-1041', 'Wellenreiter Kreativagentur GmbH', 11900, 'anex-tour', 'agencies', 'actual', -40, { camp: 'fruehbucher', pay: 'paid', appr: 'approved' });
  yield;
  inv('DEMO-1058', 'Nordlicht Media', 5950, 'neckermann-reisen', 'ads', 'actual', -18, { camp: 'fruehbucher', pay: 'paid', appr: 'approved' });
  yield;
  inv('', 'Meta Ads Frühbucher (Plan)', 6000, 'anex-tour', 'ads', 'planned', 5, { camp: 'fruehbucher' });
  yield;
  inv('AN-2207', 'Fernweh zu zweit (Angebot)', 8330, 'anex-tour', 'influencer', 'committed', -1, { camp: 'sommer', notes: 'Angebot liegt vor, Vertrag in Prüfung.' });
  yield;
  inv('', 'Produktion Lanzarote (Plan)', 11000, 'anex-tour', 'video', 'planned', 12, { camp: 'sommer', ev: 'lanzarote' });
  yield;
  inv('DEMO-1063', 'Bewegtbild Albrecht', 2380, 'anex-tour', 'video', 'committed', 2, { ev: 'lanzarote', o: 'F' });
  yield;
  inv('DEMO-1012', 'Paulsen Photography', 1428, 'cafe-nec', 'photo', 'actual', -9, { camp: 'saison', pay: 'paid', appr: 'approved', o: 'S' });
  yield;
  inv('DEMO-1066', 'Hamburger Bäckerei Demo', 340, 'cafe-nec', 'events', 'actual', -2, { ev: 'cafe-event', o: 'S' });
  yield;
  inv('DEMO-0987', 'Messebau Hoffmann & Co.', 9520, 'anex-gruppe', 'events', 'committed', -12, { ev: 'itb', appr: 'approved', cc: 'MK-200' });
  yield;
  inv('', 'ITB Standfläche (Plan)', 14000, 'anex-gruppe', 'events', 'planned', 30, { ev: 'itb', cc: 'MK-200' });
  yield;
  inv('DEMO-1033', 'Zielgebietsagentur Riviera Demo', 3620, 'oeger-tours', 'travel', 'committed', -5, { ev: 'antalya', o: 'S' });
  yield;
  inv('DEMO-1001', 'Airline Demo – Flüge Mallorca', 1240, 'neckermann-reisen', 'travel', 'actual', -30, { ev: 'mallorca', pay: 'paid', appr: 'approved', o: 'F' });
  yield;
  inv('DEMO-1019', 'Kanzlei Stein', 595, 'bucher-reisen', 'other', 'actual', -16, { camp: 'hotel', pay: 'paid', appr: 'approved', o: 'F' });
  yield;
  inv('', 'Gewinnspiel-Preis Lieblingshotels', 1500, 'bucher-reisen', 'other', 'planned', 20, { camp: 'hotel', o: 'F' });
  yield;
  inv('DEMO-0950', 'Canva Pty (Demo)', 500, 'anex-gruppe', 'licenses', 'actual', -70, { pay: 'paid', appr: 'approved', cc: 'MK-300' });
  yield;
  inv('DEMO-0961', 'Adobe (Demo)', 1900, 'anex-gruppe', 'licenses', 'actual', -95, { pay: 'paid', appr: 'approved', cc: 'MK-300' });
  yield;
  inv('DEMO-1071', 'Later (Demo)', 80, 'anex-gruppe', 'social_tools', 'actual', -6, { pay: 'unpaid', cc: 'MK-300' });
  yield;
  inv('DEMO-0930', 'Nordlicht Media', 4760, 'neckermann-reisen', 'ads', 'actual', -55, { camp: 'lastminute', pay: 'paid', appr: 'approved', o: 'F' });
  yield;
  inv('DEMO-0911', 'Porträtshooting #TeamANEX', 2140, 'anex-gruppe', 'photo', 'actual', -85, { camp: 'employer', pay: 'paid', appr: 'approved' });
  yield;
  inv('', 'Reiseabende Catering (Plan)', 1800, 'neckermann-reisen-lounge', 'events', 'planned', 9, { camp: 'lounge', ev: 'partnerabend', o: 'S' });
  yield;
  inv('DEMO-1074', 'Aylin Demir', 1190, 'oeger-tours', 'influencer', 'actual', -3, { camp: 'wintersonne', o: 'S', notes: 'Rechnung zur Freigabe.' });
  yield;
  inv('DEMO-1022', 'Wellenreiter Kreativagentur GmbH', 3570, 'anex-tour', 'agencies', 'actual', -120, { pay: 'paid', appr: 'approved' });
  yield;

  // ---------------- Wissensdatenbank ----------------
  for (const [title, cat, brand, body] of [
    ['Tonalität Neckermann Reisen', 'tone', 'neckermann-reisen', '<p>Warm, nahbar, lösungsorientiert. Wir duzen auf Instagram und TikTok, auf Facebook neutral.</p><ul><li>Max. 2 Emojis pro Post</li><li>Immer ein klarer Call-to-Action</li><li>Preise nur mit Rechtstext</li></ul>'],
    ['Tonalität ANEX Tour', 'tone', 'anex-tour', '<p>Modern, inspirierend, kompetent. Fokus auf Reiselust und Preisvorteil.</p>'],
    ['Social-Media-Guidelines ANEX Gruppe (v3, Entwurf)', 'social_guidelines', 'anex-gruppe', '<h3>Grundsätze</h3><ol><li>Jede Veröffentlichung braucht eine Freigabe im Freigabecenter.</li><li>Bildrechte vor dem Upload prüfen.</li><li>Antwortzeit Community: 24 h werktags.</li></ol>'],
    ['Antwortvorlagen Community-Management', 'community', null, '<p><b>Lob:</b> Vielen Dank für dein schönes Feedback! 💙</p><p><b>Beschwerde:</b> Das tut uns leid. Bitte schreib uns eine Direktnachricht mit deiner Buchungsnummer, wir kümmern uns sofort.</p><p><b>Preisfrage:</b> Die aktuellen Preise findest du über den Link in unserer Bio.</p>'],
    ['Freigabeprozess Social Media', 'workflow', null, '<ol><li>Entwurf im Redaktionskalender anlegen</li><li>Zur Freigabe einreichen (Ju-Hee)</li><li>Änderungen einarbeiten, neue Version hochladen</li><li>Nach Freigabe: in Later einplanen und Status „Bereit“ setzen</li></ol>'],
    ['Checkliste Reel-Produktion', 'checklist', null, '<ul><li>Hook in den ersten 2 Sekunden</li><li>Untertitel</li><li>Musikrechte</li><li>Cover-Bild 9:16</li><li>Markenlogo im Endframe</li></ul>'],
    ['KI-Prompts für Captions', 'prompts', null, '<p>Schreibe 3 Instagram-Captions für [Marke] zum Thema [Thema]. Tonalität: [laut Wissensdatenbank]. Max. 220 Zeichen, 1 Emoji, Call-to-Action.</p><p><i>Wichtig:</i> KI-Texte immer prüfen und freigeben lassen.</p>'],
    ['Protokoll Workshop Social-Media-Guidelines', 'minutes', 'anex-gruppe', '<p><b>Teilnehmende:</b> Ju-Hee, Florian, Serdar</p><ul><li>Guidelines v3 bis Monatsende finalisieren (Ju-Hee)</li><li>Hashtag-Sets je Marke überarbeiten (Florian)</li><li>KI-Prompt-Bibliothek aufbauen (Serdar)</li></ul>'],
    ['Briefing-Vorlage Kampagne', 'briefing', null, '<ol><li>Ausgangslage</li><li>Ziel & KPIs</li><li>Zielgruppe</li><li>Kernbotschaft</li><li>Kanäle & Formate</li><li>Timing & Budget</li><li>Freigaben</li></ol>'],
    ['Best Practice: Reels mit Mitarbeitenden', 'best_practice', 'anex-gruppe', '<p>Reels mit echten Kolleg:innen erzielten in der #TeamANEX-Serie die doppelte Reichweite von Grafik-Posts (Demowert).</p>'],
    ['Markenrichtlinien Café Nec', 'brand_guidelines', 'cafe-nec', '<p>Natürliche Farben, warmes Licht, keine Stockfotos. Food immer mit Händen oder Personen im Bild.</p>'],
  ]) {
    yield;
    run('INSERT INTO articles(id, title, category, brand_id, body, created_by, is_test, created_at, updated_at) VALUES (?,?,?,?,?,?,1,?,?)', uuid(), title, cat, bid(brand), body, U.J, ts(-60), ts(-(counts.articles || 0) - 2));
    inc('articles');
  }

  // ---------------- Abwesenheiten ----------------
  for (const [u, s, e, kind, dep, note] of [['F', 16, 23, 'vacation', 'S', 'Urlaub'], ['S', 18, 22, 'travel', 'J', 'Inforeise Türkische Riviera'], ['J', -9, -7, 'training', 'F', 'Weiterbildung Social Ads'], ['J', 45, 49, 'vacation', 'S', '']]) {
    yield;
    run('INSERT INTO absences(id, user_id, start_date, end_date, kind, deputy_user_id, note, is_test, created_at) VALUES (?,?,?,?,?,?,?,1,?)', uuid(), U[u], d(s), d(e), kind, U[dep], note, ts(-20));
    inc('absences');
  }

  // ---------------- Aktivitätsverlauf (für Dashboard „Letzte Aktivitäten“) ----------------
  const act = (by, type, entity, summary, n, time) => entity && run('INSERT INTO activity(id, actor_id, action, entity_type, entity_id, summary, details_json, security, created_at) VALUES (?,?,?,?,?,?,?,0,?)',
    uuid(), U[by], 'updated', type, entity, summary, '{}', ts(n, time));
  act('F', 'task', T.fb3, 'Status „In Bearbeitung“ gesetzt', -1, '09:05');
  yield;
  act('J', 'task', T.fb1, 'Zur Freigabe eingereicht', -1, '11:30');
  yield;
  act('S', 'task', T.cn2, 'Checkliste aktualisiert', -1, '12:10');
  yield;
  act('F', 'task', T.ho1, 'Datei „lieblingshotel_kreta_carousel_2.png“ (v2) angehängt', 0, '09:18');
  yield;
  act('S', 'event', E.antalya, 'Event aktualisiert', -1, '14:35');
  yield;
  act('J', 'campaign', C.sommer, 'Kampagne aktualisiert', -1, '16:00');
  yield;
  act('F', 'task', T.nr4, 'Priorität auf „Hoch“ geändert', 0, '08:55');
  yield;
  act('S', 'task', T.oe5, 'Status „In Bearbeitung“ gesetzt', 0, '09:40');
  yield;

  // ---------------- In-App-Benachrichtigungen (nur für Demo-Profile) ----------------
  for (const [u, type, title, body, link2, n, read] of [
    ['J', 'approval_request', 'Freigabe angefragt: lieblingshotel_kreta_carousel_2.png', 'von Florian', '/approvals', 0, 0],
    ['J', 'mention', 'Serdar hat dich erwähnt', '„lounge_reiseabend_einladung.png“: kurze Freigabe bis morgen möglich?', '/approvals', -1, 0],
    ['J', 'approval_request', 'Freigabe angefragt: TikTok „Ein Tag in Antalya“', 'von Serdar', '/approvals', -1, 0],
    ['F', 'mention', 'Ju-Hee hat dich erwähnt', 'Musikrechte vor dem Export klären', `/tasks/${T.fb3}`, -2, 1],
    ['F', 'approval_decision', 'Änderungen angefordert: Carousel Kreta', 'Himmel aufhellen, Logo größer', '/approvals', -1, 0],
    ['F', 'reminder', 'Interne Deadline morgen: Frühbucher-Reel', 'AX-Demo', `/tasks/${T.fb3}`, 0, 0],
    ['S', 'mention', 'Ju-Hee hat dich erwähnt', 'Live-Formate für das ITB-Konzept ergänzen', `/tasks/${T.itb1}`, -3, 1],
    ['S', 'overdue', 'Überfällig: Inforeise Antalya – Teilnehmerliste', '', `/tasks/${T.oe2}`, 0, 0],
  ]) {
    yield;
    run('INSERT INTO notifications(id, user_id, type, title, body, link, read_at, created_at) VALUES (?,?,?,?,?,?,?,?)', uuid(), U[u], type, title, body, link2, read ? ts(n, '18:00') : null, ts(n, '08:00'));
    inc('notifications');
  }
  return counts;
}
