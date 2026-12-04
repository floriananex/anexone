// Standardkonfiguration: wird beim ersten Start angelegt und ist danach vollständig über die Workspace-Verwaltung änderbar.
import { get, run, tx } from './db.js';
import { uuid, now } from './util.js';

export const DEFAULT_BRANDS = [
  { slug: 'anex-tour', name: 'ANEX Tour', short: 'AT', color: '#D7000F' },
  { slug: 'anex-gruppe', name: 'ANEX Gruppe', short: 'AG', color: '#0B1F5C' },
  { slug: 'neckermann-reisen', name: 'Neckermann Reisen', short: 'NR', color: '#1E5AA8' },
  { slug: 'oeger-tours', name: 'ÖGER TOURS', short: 'ÖT', color: '#E5732B' },
  { slug: 'bucher-reisen', name: 'Bucher Reisen', short: 'BR', color: '#0E8C7F' },
  { slug: 'cafe-nec', name: 'Café Nec', short: 'CN', color: '#8A5A3C' },
  { slug: 'neckermann-reisen-lounge', name: 'Neckermann Reisen Lounge', short: 'NL', color: '#6B4FA0' },
];

// [kind, key, label DE, label EN, color, is_done]
const OPTIONS = [
  ['task_status', 'new', 'Neu', 'New', '#8A94A6'],
  ['task_status', 'planned', 'Geplant', 'Planned', '#6E7FD6'],
  ['task_status', 'in_progress', 'In Bearbeitung', 'In progress', '#2F6FED'],
  ['task_status', 'waiting', 'Wartet auf Rückmeldung', 'Waiting for feedback', '#C99A06'],
  ['task_status', 'blocked', 'Blockiert', 'Blocked', '#D7000F'],
  ['task_status', 'in_review', 'In Freigabe', 'In review', '#8E4EC6'],
  ['task_status', 'rework', 'Überarbeitung erforderlich', 'Rework needed', '#E5732B'],
  ['task_status', 'approved', 'Freigegeben', 'Approved', '#14946B'],
  ['task_status', 'done', 'Erledigt', 'Done', '#1F9D55', 1],
  ['task_status', 'archived', 'Archiviert', 'Archived', '#A0A7B4', 1],
  ['priority', 'urgent', 'Dringend', 'Urgent', '#D7000F'],
  ['priority', 'high', 'Hoch', 'High', '#E5732B'],
  ['priority', 'normal', 'Normal', 'Normal', '#2F6FED'],
  ['priority', 'low', 'Niedrig', 'Low', '#8A94A6'],
  ...[
    ['social', 'Social Media', 'Social media'], ['content', 'Content-Produktion', 'Content production'], ['community', 'Community Management', 'Community management'],
    ['campaigns', 'Kampagnen', 'Campaigns'], ['performance', 'Performance Marketing', 'Performance marketing'], ['reporting', 'Reporting', 'Reporting'],
    ['design', 'Grafikdesign', 'Graphic design'], ['video', 'Videoschnitt', 'Video editing'], ['photo', 'Fotografie', 'Photography'],
    ['research', 'Recherche', 'Research'], ['strategy', 'Strategie', 'Strategy'], ['events', 'Eventorganisation', 'Event organisation'],
    ['b2b', 'B2B-Kommunikation', 'B2B communication'], ['partner', 'Partnerkommunikation', 'Partner communication'], ['admin', 'Administration', 'Administration'],
    ['other', 'Sonstiges', 'Other'],
  ].map(([k, de, en]) => ['task_category', k, de, en]),
  ...[['instagram', 'Instagram', '#C13584'], ['facebook', 'Facebook', '#1877F2'], ['tiktok', 'TikTok', '#111111'], ['linkedin', 'LinkedIn', '#0A66C2'], ['youtube', 'YouTube', '#FF0000']]
    .map(([k, l, c]) => ['platform', k, l, l, c]),
  ...[['feed', 'Feed-Post', 'Feed post'], ['reel', 'Reel', 'Reel'], ['story', 'Story', 'Story'], ['carousel', 'Carousel', 'Carousel'], ['tiktok_video', 'TikTok-Video', 'TikTok video'], ['yt_short', 'YouTube Short', 'YouTube Short'], ['linkedin_post', 'LinkedIn-Beitrag', 'LinkedIn post']]
    .map(([k, de, en]) => ['format', k, de, en]),
  ...[['event', 'Events', 'Events'], ['fair', 'Messen', 'Trade fairs'], ['info_trip', 'Inforeisen', 'Info trips'], ['roadshow', 'Roadshows', 'Roadshows'], ['press_trip', 'Pressereisen', 'Press trips'],
    ['hotel_visit', 'Hotelbesichtigungen', 'Hotel visits'], ['business_trip', 'Geschäftsreisen', 'Business trips'], ['b2b', 'B2B-Veranstaltungen', 'B2B events'], ['influencer', 'Influencer-Events', 'Influencer events'],
    ['store_opening', 'Store-Eröffnungen', 'Store openings'], ['internal', 'Interne Veranstaltungen', 'Internal events'], ['other', 'Sonstiges', 'Other']]
    .map(([k, de, en]) => ['event_category', k, de, en]),
  ...[['social_tools', 'Social-Media-Tools', 'Social media tools'], ['licenses', 'Softwarelizenzen', 'Software licenses'], ['content', 'Content-Produktion', 'Content production'], ['ads', 'Werbebudget', 'Ad budget'],
    ['influencer', 'Influencer', 'Influencer'], ['agencies', 'Agenturen', 'Agencies'], ['photo', 'Fotografie', 'Photography'], ['video', 'Videografie', 'Videography'], ['travel', 'Reisen', 'Travel'], ['events', 'Events', 'Events'], ['other', 'Sonstiges', 'Other']]
    .map(([k, de, en]) => ['invoice_category', k, de, en]),
  ...[['agency', 'Agenturen', 'Agencies'], ['influencer', 'Influencer', 'Influencers'], ['creator', 'Content Creator', 'Content creators'], ['photographer', 'Fotografen', 'Photographers'],
    ['videographer', 'Videografen', 'Videographers'], ['hotel', 'Hotels', 'Hotels'], ['travel_agency', 'Reisebüros', 'Travel agencies'], ['service', 'Externe Dienstleister', 'External services'],
    ['partner', 'Kooperationspartner', 'Partners'], ['internal', 'Interne Ansprechpartner', 'Internal contacts']]
    .map(([k, de, en]) => ['contact_category', k, de, en]),
  ...[['brand_guidelines', 'Markenrichtlinien', 'Brand guidelines'], ['ci', 'Corporate Design', 'Corporate design'], ['tone', 'Tonalität', 'Tone of voice'], ['audiences', 'Zielgruppen', 'Audiences'],
    ['social_guidelines', 'Social-Media-Guidelines', 'Social media guidelines'], ['community', 'Community-Management-Vorlagen', 'Community templates'], ['minutes', 'Meeting-Protokolle', 'Meeting notes'],
    ['briefing', 'Briefings', 'Briefings'], ['workflow', 'Arbeitsabläufe', 'Workflows'], ['checklist', 'Checklisten', 'Checklists'], ['guide', 'Anleitungen', 'Guides'], ['prompts', 'KI-Prompts', 'AI prompts'], ['best_practice', 'Best Practices', 'Best practices']]
    .map(([k, de, en]) => ['article_category', k, de, en]),
];

const INTEGRATIONS = ['later', 'm365_onedrive', 'm365_outlook', 'm365_teams', 'entra_id', 'powerbi', 'meta'];

export function ensureDefaults() {
  tx(() => {
    if (!get('SELECT 1 FROM brands LIMIT 1')) {
      DEFAULT_BRANDS.forEach((b, i) => run(
        'INSERT INTO brands(id, slug, name, short, color, sort, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        uuid(), b.slug, b.name, b.short, b.color, i, now(), now()));
    }
    let sort = 0;
    for (const [kind, key, label, labelEn, color, isDone] of OPTIONS) {
      run('INSERT OR IGNORE INTO options(id, kind, key, label, label_en, color, sort, is_done) VALUES (?,?,?,?,?,?,?,?)',
        uuid(), kind, key, label, labelEn, color || null, sort++, isDone ? 1 : 0);
    }
    for (const key of INTEGRATIONS) run('INSERT OR IGNORE INTO integrations(key, status, updated_at) VALUES (?,?,?)', key, 'not_configured', now());
  });
}
