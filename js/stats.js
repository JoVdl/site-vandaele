// ============================================================
// CURAGE VANDAELE – Mesure d'audience maison (sans cookie)
// Une ligne par page vue dans la collection Firestore `visites`.
// Pas d'adresse IP, pas de cookie, identifiant de session aléatoire
// gardé uniquement dans sessionStorage (effacé à la fermeture de l'onglet).
// Visiteurs uniques : identifiant anonyme aléatoire gardé 13 mois au plus dans le navigateur
// (localStorage), jamais créé si le visiteur a refusé les cookies sur le bandeau.
// Désactivé si le visiteur demande « Ne pas suivre ».
// ============================================================
(function () {
  'use strict';

  var PROJECT = 'curage-vandaele';
  var API_KEY = 'AIzaSyCedrdegva_01oxW1zqhMX-qrRdn_Xczjc';
  var ENDPOINT = 'https://firestore.googleapis.com/v1/projects/' + PROJECT +
    '/databases/(default)/documents/visites?key=' + API_KEY;

  if (navigator.doNotTrack === '1' || navigator.webdriver) return;
  if (/\/admin(\.html)?$/.test(location.pathname)) return;

  var own = location.hostname.replace(/^www\./, '');

  function session(key, make) {
    try {
      var v = sessionStorage.getItem(key);
      if (!v) { v = make(); sessionStorage.setItem(key, v); }
      return v;
    } catch (e) {
      return make();
    }
  }
  function randomId() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  var sid = session('cv_sid', randomId);

  // Identifiant anonyme de visiteur (13 mois au plus) : reconnaît un visiteur qui revient un autre jour
  var vid = '', vnew = false;
  try {
    if (localStorage.getItem('cookies_choice') !== 'refused') {
      var saved = JSON.parse(localStorage.getItem('cv_vid') || 'null');
      if (!saved || !saved.id || Date.now() - (saved.t || 0) > 395 * 86400000) {
        saved = { id: randomId(), t: Date.now() };
        localStorage.setItem('cv_vid', JSON.stringify(saved));
        vnew = true;
      }
      vid = String(saved.id).slice(0, 40);
    } else {
      localStorage.removeItem('cv_vid');
    }
  } catch (e) { vid = ''; }
  var previous = parseInt(session('cv_pages', function () { return '0'; }), 10) || 0;
  try { sessionStorage.setItem('cv_pages', String(previous + 1)); } catch (e) { /* navigation privée */ }
  var entry = previous === 0; // première page vue de la visite = page d'entrée

  var params = new URLSearchParams(location.search);
  // Visites de l'équipe : on active le marquage une fois sur chaque appareil avec ?equipe=1, on le retire avec ?equipe=0
  try {
    if (params.get('equipe') === '1') localStorage.setItem('cv_equipe', '1');
    if (params.get('equipe') === '0') localStorage.removeItem('cv_equipe');
  } catch (e) { /* stockage indisponible : pas de marquage */ }
  var team = false;
  try { team = localStorage.getItem('cv_equipe') === '1'; } catch (e) { team = false; }
  var refHost = '';
  try { refHost = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) { refHost = ''; }
  var internal = refHost !== '' && (refHost === own || refHost.slice(-own.length - 1) === '.' + own);

  function classify() {
    if (team) return 'équipe';
    if (params.get('utm_source')) return 'campagne';
    if (!refHost) return 'direct';
    if (internal) return 'interne';
    if (/google|bing|qwant|duckduckgo|ecosia|yahoo|startpage|brave|ecosia/.test(refHost)) return 'moteur de recherche';
    if (/facebook|instagram|linkedin|twitter|x\.com|t\.co|tiktok|youtube|pinterest|whatsapp|messenger/.test(refHost)) return 'réseau social';
    return 'autre site';
  }

  var source = classify();
  var device = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'ordinateur';

  // Informations techniques lues dans le navigateur (aucune donnée envoyée ailleurs, aucune demande au visiteur)
  var ua = navigator.userAgent || '';
  var browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Autre';
  var system = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Autre';
  var lang = (navigator.language || '').slice(0, 15);
  var zone = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { zone = ''; }
  zone = zone.slice(0, 60);
  var w = window.screen ? window.screen.width : 0;
  var ecran = w < 360 ? '<360' : w < 600 ? '360-599' : w < 1024 ? '600-1023' : w < 1440 ? '1024-1439' : '1440+';
  // Profondeur de lecture : part de la page descendue (0 à 100 %)
  var maxScroll = 0;
  function measureScroll() {
    var doc = document.documentElement;
    var total = Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0);
    if (total <= 0) return;
    var seen = Math.round(((window.scrollY || window.pageYOffset || 0) + window.innerHeight) / total * 100);
    if (seen > maxScroll) maxScroll = Math.min(100, seen);
  }
  window.addEventListener('scroll', measureScroll, { passive: true });
  window.addEventListener('resize', measureScroll);
  var start = Date.now();
  var sent = false;

  function send() {
    if (sent) return;
    sent = true;
    measureScroll();
    var seconds = Math.min(7200, Math.max(0, Math.round((Date.now() - start) / 1000)));
    var body = { fields: {
      path:     { stringValue: location.pathname.slice(0, 200) || '/' },
      ts:       { timestampValue: new Date(start).toISOString() },
      duration: { integerValue: String(seconds) },
      source:   { stringValue: source },
      referrer: { stringValue: refHost.slice(0, 120) },
      device:   { stringValue: device },
      sid:      { stringValue: sid },
      entry:    { booleanValue: entry },
      campaign: { stringValue: (params.get('utm_campaign') || '').slice(0, 80) },
      lang:     { stringValue: lang },
      fuseau:   { stringValue: zone },
      navigateur: { stringValue: browser },
      systeme:  { stringValue: system },
      ecran:    { stringValue: ecran },
      defilement: { integerValue: String(Math.min(100, Math.max(0, maxScroll))) }
    } };
    if (vid) { body.fields.vid = { stringValue: vid }; body.fields.vnew = { booleanValue: vnew && entry }; }
    try {
      fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), keepalive: true }).catch(function () {});
    } catch (e) { /* hors ligne : on ignore */ }
  }

  window.addEventListener('pagehide', send);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') send();
  });
})();
