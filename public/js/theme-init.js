// Verhindert Aufblitzen des falschen Farbschemas beim Laden
(function () {
  var t = 'system';
  try { t = localStorage.getItem('anex-theme') || 'system'; } catch (e) { /* ignorieren */ }
  var dark = t === 'dark' || (t === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
