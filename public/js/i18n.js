// Oberflächentexte (Deutsch Standard, Englisch optional). Fachliche Listen kommen mit label/labelEn aus der Datenbank.
const EN = {
  'Workspace': 'Workspace', 'Dashboard': 'Dashboard', 'Meine Aufgaben': 'My tasks', 'Alle Aufgaben': 'All tasks', 'Posteingang': 'Inbox',
  'Redaktionskalender': 'Editorial calendar', 'Kampagnen': 'Campaigns', 'Content-Ideen': 'Content ideas', 'Freigabecenter': 'Approvals',
  'Marken': 'Brands', 'Content & Medien': 'Content & media', 'Mediathek': 'Media library', 'Dokumente': 'Documents', 'Content-Vorlagen': 'Content templates',
  'Markenrichtlinien': 'Brand guidelines', 'Organisation': 'Organisation', 'Events & Reisen': 'Events & travel', 'Kontakte & Partner': 'Contacts & partners',
  'Budgets & Rechnungen': 'Budgets & invoices', 'Tools & Abonnements': 'Tools & subscriptions', 'Analytics & Reporting': 'Analytics & reporting',
  'Wissensdatenbank': 'Knowledge base', 'Team': 'Team', 'Teamübersicht': 'Team overview', 'Kapazitätsplanung': 'Capacity planning', 'Abwesenheiten': 'Absences',
  'Teamkalender': 'Team calendar', 'Verwaltung': 'Administration', 'Workspace-Verwaltung': 'Workspace settings', 'Benutzerverwaltung': 'User management',
  'Rollen & Berechtigungen': 'Roles & permissions', 'Integrationen': 'Integrations', 'Aktivitätsprotokoll': 'Activity log', 'Archiv': 'Archive', 'Papierkorb': 'Trash',
  'Einstellungen': 'Settings', 'Suchen …': 'Search …', 'Neu': 'New', 'Speichern': 'Save', 'Abbrechen': 'Cancel', 'Löschen': 'Delete', 'Schließen': 'Close',
  'Benachrichtigungen': 'Notifications', 'Abmelden': 'Sign out', 'Profil': 'Profile', 'Aufgabe': 'Task', 'Aufgaben': 'Tasks', 'Titel': 'Title', 'Marke': 'Brand',
  'Verantwortlich': 'Owner', 'Priorität': 'Priority', 'Status': 'Status', 'Deadline': 'Deadline', 'Kategorie': 'Category', 'Heute': 'Today', 'Diese Woche': 'This week',
  'Überfällig': 'Overdue', 'Dringend': 'Urgent', 'Blockiert': 'Blocked', 'Ohne Verantwortliche': 'Unassigned', 'Liste': 'List', 'Tabelle': 'Table', 'Board': 'Board',
  'Kalender': 'Calendar', 'Timeline': 'Timeline', 'Filter': 'Filter', 'Sortierung': 'Sort', 'Gruppierung': 'Group by', 'Alle': 'All', 'Erstellen': 'Create',
  'Guten Morgen': 'Good morning', 'Guten Tag': 'Good afternoon', 'Guten Abend': 'Good evening', 'Schnell anlegen': 'Quick add', 'Kommentare': 'Comments',
  'Aktivität': 'Activity', 'Anhänge': 'Attachments', 'Checkliste': 'Checklist', 'Unteraufgaben': 'Subtasks', 'Beschreibung': 'Description',
  'In Vorbereitung': 'Coming soon', 'Testdaten': 'Test data', 'Alle als gelesen markieren': 'Mark all as read', 'Keine Einträge': 'No entries',
  'Events': 'Events', 'Veröffentlichungen': 'Publications', 'Freigaben': 'Approvals', 'Vorausschau': 'Outlook', 'Letzte Aktivitäten': 'Recent activity',
  'Neue Kommentare': 'New comments', 'Vertragsverlängerungen': 'Contract renewals', 'Aktive Kampagnen': 'Active campaigns', 'Kommende Events': 'Upcoming events',
  'Ausstehende Freigaben': 'Pending approvals', 'Anstehende Veröffentlichungen': 'Upcoming publications', 'Dashboard anpassen': 'Customise dashboard',
};
let lang = 'de';
export const setLang = (l) => { lang = l === 'en' ? 'en' : 'de'; document.documentElement.lang = lang; };
export const getLang = () => lang;
export const t = (s) => (lang === 'en' ? EN[s] || s : s);
export const optLabel = (o) => (o ? (lang === 'en' ? o.labelEn || o.label : o.label) : '');
