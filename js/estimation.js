/* ============================================================
   CURAGE VANDAELE – ESTIMATION TOOL
   ============================================================ */

// Toujours partir du haut de la page à l'arrivée
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.scrollTo(0, 0);
window.addEventListener('load', () => window.scrollTo(0, 0));

// ── FIREBASE ──────────────────────────────────────────────────
// Remplacer par votre config : Firebase Console > Paramètres du projet > Vos applications
const FIREBASE_CONFIG = {
  apiKey:            'AIzaSyCedrdegva_01oxW1zqhMX-qrRdn_Xczjc',
  authDomain:        'curage-vandaele.firebaseapp.com',
  projectId:         'curage-vandaele',
  storageBucket:     'curage-vandaele.firebasestorage.app',
  messagingSenderId: '391514836726',
  appId:             '1:391514836726:web:357672b95b8af8275426d7',
};
let db = null;
try {
  if (typeof firebase !== 'undefined') {
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    db = firebase.firestore();
  }
} catch (e) {
  console.error('[Firebase] Initialisation échouée :', e);
}

// ── INTERRUPTEUR DE L'OUTIL (réglé depuis l'admin : config/estimation) ──
// Si l'outil est désactivé, on affiche un message à la place du formulaire.
// En cas d'erreur de lecture, l'outil reste accessible.
function escapeHtmlSw(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// Demande de diagnostic simple, affichée quand l'outil est désactivé : enregistrée comme « contact » dans l'admin
function buildDiagnosticForm(container) {
  const inp = 'width:100%;box-sizing:border-box;padding:.6rem .75rem;border:1.5px solid #fdba74;border-radius:8px;font:inherit;font-size:.95rem;background:#fff;color:#1f2937;';
  const lbl = 'flex:1 1 240px;display:block;font-size:.85rem;font-weight:600;color:#7c2d12;';
  const wrap = document.createElement('div');
  wrap.className = 'est-diag';
  wrap.style.cssText = 'margin-top:1.2rem;padding-top:1.2rem;border-top:1px solid #fdba74;';
  wrap.innerHTML = `
    <strong style="display:block;font-size:1.05rem;margin-bottom:.3rem;color:#7c2d12;">Demander un diagnostic simple</strong>
    <p style="margin:0 0 .9rem;color:#7c2d12;font-size:.9rem;">Décrivez-nous votre projet en quelques mots : nous vous recontactons. Aucune information technique n'est nécessaire.</p>
    <form id="est-diag-form" novalidate style="display:flex;flex-wrap:wrap;gap:.8rem .9rem;position:relative;">
      <label style="${lbl}">Nom et prénom *<input name="nom" autocomplete="name" style="${inp};margin-top:.3rem;"></label>
      <label style="${lbl}">Téléphone *<input name="telephone" type="tel" autocomplete="tel" style="${inp};margin-top:.3rem;"></label>
      <label style="${lbl}">Email (facultatif)<input name="email" type="email" autocomplete="email" style="${inp};margin-top:.3rem;"></label>
      <label style="${lbl};position:relative;">Adresse ou commune du projet *
        <input name="adresse" autocomplete="off" placeholder="Tapez une adresse ou une commune" style="${inp};margin-top:.3rem;">
        <div class="est-diag-sugg" hidden style="position:absolute;left:0;right:0;top:100%;z-index:5;background:#fff;border:1.5px solid #fdba74;border-radius:8px;margin-top:4px;box-shadow:0 8px 20px rgba(0,0,0,.15);max-height:260px;overflow:auto;"></div>
      </label>
      <label style="flex:1 1 100%;display:block;font-size:.85rem;font-weight:600;color:#7c2d12;">Type de travaux (facultatif)
        <select name="travaux" style="${inp};margin-top:.3rem;">
          <option value="">Je ne sais pas encore</option>
          <option value="hydrocurage">Curage par aspiration</option>
          <option value="curage">Curage mécanique</option>
          <option value="faucardage">Faucardage</option>
          <option value="broyage-roseaux">Broyage de roseaux</option>
          <option value="berges">Défenses de berges</option>
          <option value="broyage-forestier">Broyage forestier</option>
          <option value="creation-mare">Création de mare ou d'étang</option>
          <option value="marais">Travaux dans les marais</option>
        </select></label>
      <label style="flex:1 1 100%;display:block;font-size:.85rem;font-weight:600;color:#7c2d12;">Votre message (facultatif)
        <textarea name="message" rows="3" style="${inp};margin-top:.3rem;resize:vertical;"></textarea></label>
      <input type="text" name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0;">
      <div style="flex:1 1 100%;display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;">
        <button type="submit" id="est-diag-send" style="background:#7c2d12;color:#fff;border:0;border-radius:10px;padding:.7rem 1.3rem;font-weight:700;font-size:.95rem;cursor:pointer;">Envoyer ma demande</button>
        <span id="est-diag-status" role="status" style="font-size:.9rem;color:#7c2d12;"></span>
      </div>
    </form>`;
  container.appendChild(wrap);
  const form = wrap.querySelector('#est-diag-form');
  const status = wrap.querySelector('#est-diag-status');
  // Adresse : suggestions réelles via la Base Adresse Nationale ; le choix donne aussi les coordonnées
  const addrInput = form.adresse;
  const sugg = wrap.querySelector('.est-diag-sugg');
  let picked = null, timer = null, reqId = 0;
  const pick = (f) => {
    picked = { label: f.properties.label, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
    addrInput.value = picked.label;
    sugg.hidden = true; sugg.innerHTML = '';
  };
  addrInput.addEventListener('input', () => {
    picked = null;
    clearTimeout(timer);
    const q = addrInput.value.trim();
    if (q.length < 3) { sugg.hidden = true; sugg.innerHTML = ''; return; }
    timer = setTimeout(async () => {
      const id = ++reqId;
      try {
        const res = await fetch('https://api-adresse.data.gouv.fr/search/?q=' + encodeURIComponent(q) + '&limit=6');
        const json = await res.json();
        if (id !== reqId) return;
        const feats = json.features || [];
        if (!feats.length) { sugg.hidden = true; sugg.innerHTML = ''; return; }
        sugg.innerHTML = feats.map((f, i) => `<div data-i="${i}" style="padding:.55rem .75rem;cursor:pointer;font-size:.9rem;color:#1f2937;border-bottom:1px solid #fde7c7;">${f.properties.label.replace(/</g, '&lt;')}</div>`).join('');
        sugg.hidden = false;
        sugg.querySelectorAll('[data-i]').forEach(el => {
          el.addEventListener('mousedown', ev => { ev.preventDefault(); pick(feats[+el.dataset.i]); });
        });
      } catch (e) { sugg.hidden = true; }
    }, 250);
  });
  addrInput.addEventListener('blur', () => setTimeout(() => { sugg.hidden = true; }, 150));
  const say = (msg, ok) => { status.textContent = msg; status.style.color = ok ? '#3A5B4D' : '#b91c1c'; };
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = form;
    if (f.website.value) { say('Merci, votre demande a bien été envoyée.', true); return; }
    const nom = f.nom.value.trim(), tel = f.telephone.value.trim(), email = f.email.value.trim(), adr = f.adresse.value.trim();
    if (!nom) return say('Indiquez votre nom.', false);
    if (!tel && !email) return say('Indiquez un téléphone ou un email pour vous répondre.', false);
    if (!adr) return say("Indiquez l'adresse ou la commune du projet.", false);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say("L'adresse email ne semble pas valide.", false);
    const btn = wrap.querySelector('#est-diag-send');
    btn.disabled = true; say('Envoi en cours…', true);
    try {
      if (!db) throw new Error('service indisponible');
      await db.collection('demandes').add({
        type: 'contact', source: 'diagnostic', statut: 'nouveau',
        nom, telephone: tel, email, adresse: adr,
        ...(picked ? { lat: picked.lat, lng: picked.lng } : {}),
        travaux: f.travaux.value ? [f.travaux.value] : [],
        message: f.message.value.trim().slice(0, 2000),
        created_at: firebase.firestore.FieldValue.serverTimestamp(),
      });
      f.reset();
      say('Merci ! Votre demande a bien été envoyée. Nous vous recontactons rapidement.', true);
    } catch (e) {
      console.error('[diagnostic]', e);
      say("Impossible d'envoyer la demande pour le moment. Vous pouvez aussi appeler le 06 32 44 11 17.", false);
    } finally { btn.disabled = false; }
  });
}

function showEstimationOff(message) {
  document.querySelectorAll('#btn-start-estimation').forEach(b => b.remove());
  const hero = document.querySelector('.page-hero .container') || document.querySelector('.page-hero');
  if (!hero || hero.querySelector('.est-off-notice')) return;
  document.querySelectorAll('.est-test-banner').forEach(el => el.remove());
  // Message personnalisé seulement s'il n'répète pas le titre ni les coordonnées
  const custom = message && !/ajustement|indisponib|appelez|06 32 44 11 17|@/i.test(message) ? message : '';
  const link = 'color:#7c2d12;font-weight:700;text-decoration:underline;';
  const note = document.createElement('div');
  note.className = 'est-off-notice';
  note.setAttribute('role', 'status');
  note.style.cssText = 'margin-top:1.5rem;background:#fff7ed;border:1px solid #fdba74;color:#7c2d12;border-radius:14px;padding:1.2rem 1.4rem;text-align:left;width:100%;max-width:none;box-sizing:border-box;display:block;box-shadow:0 6px 24px rgba(0,0,0,.18);';
  note.innerHTML = `<strong style="display:block;font-size:1.15rem;margin-bottom:.45rem;color:#7c2d12;">Outil d'estimation indisponible <span style="font-weight:600;">(en cours d'ajustement)</span></strong>
    ${custom ? `<p style="margin:0 0 .5rem;color:#7c2d12;">${escapeHtmlSw(custom)}</p>` : ''}
    <p style="margin:0;color:#7c2d12;">Pour un devis, appelez le <a href="tel:+33632441117" style="${link}">06 32 44 11 17</a> ou envoyez un mail à <a href="mailto:vandaelemarcel@orange.fr" style="${link}">vandaelemarcel@orange.fr</a>.</p>`;
  hero.appendChild(note);
  buildDiagnosticForm(note);
}
// Aperçu hors site officiel : connexion admin, pour tester l'envoi même quand l'outil est désactivé
function initPreviewLogin() {
  const box = document.getElementById('preview-login');
  if (!box || typeof firebase === 'undefined' || !firebase.auth || !firebase.apps.length) return;
  const auth = firebase.auth();
  const form = document.getElementById('preview-login-form');
  const status = document.getElementById('preview-login-status');
  box.hidden = false;
  auth.onAuthStateChanged(user => {
    form.hidden = !!user;
    status.textContent = user ? `Connecté (${user.email}) : l'envoi est autorisé pour les tests.` : '';
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    status.textContent = 'Connexion…';
    auth.signInWithEmailAndPassword(form.email.value.trim(), form.password.value)
      .then(() => { form.password.value = ''; })
      .catch(() => { status.textContent = 'Connexion refusée.'; });
  });
}
function checkEstimationSwitch() {
  // Le bouton de démarrage est masqué par défaut : il n'apparaît que si l'outil est actif
  const btn = document.getElementById('btn-start-estimation');
  const reveal = () => { if (btn) btn.style.display = ''; };
  // Interrupteur : il ne s'applique que sur le site officiel. Sur une autre adresse (aperçu GitHub Pages,
  // copie locale), l'outil reste accessible, avec un bandeau, et n'est pas indexé par les moteurs de recherche.
  if (!/(^|\.)curagevandaele\.fr$/.test(location.hostname)) {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    const bar = document.createElement('div');
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'background:#2F4A3F;color:#fff;text-align:center;font-size:.8rem;padding:.45rem .8rem;font-weight:600;';
    bar.textContent = "Aperçu hors site officiel : l'outil reste accessible ici, même lorsqu'il est désactivé sur curagevandaele.fr.";
    document.body.prepend(bar);
    initPreviewLogin();
    reveal();
    return;
  }
  if (!db) { reveal(); return; }
  db.collection('config').doc('estimation').get().then(snap => {
    const d = snap.exists ? snap.data() : {};
    if (d.active === false) showEstimationOff(d.message); else reveal();
  }).catch(e => { console.warn('[estimation] interrupteur indisponible :', e && e.code); reveal(); });
}
document.addEventListener('DOMContentLoaded', checkEstimationSwitch);

// ── TARIFS (fourchettes min/max en €) ─────────────────────────
// mobilisation + modificateurs % = partagés tous profils
// prix de prestation = par profil client (particulier / professionnel / collectivite / association)
let TARIFS = {
  hydrocurage: {
    mobilisation:  { min: 800,  max: 2000 },
    moyen:         20,
    difficile:     40,
    particulier:   { base: { min: 15, max: 30 }, evacuation: { min: 8,  max: 15 } },
    professionnel: { base: { min: 15, max: 30 }, evacuation: { min: 8,  max: 15 } },
    collectivite:  { base: { min: 17, max: 33 }, evacuation: { min: 9,  max: 17 } },
    association:   { base: { min: 15, max: 30 }, evacuation: { min: 8,  max: 15 } },
  },
  curage: {
    mobilisation:  { min: 1200, max: 3000 },
    moyen:         20,
    difficile:     40,
    particulier:   { base: { min: 12, max: 22 }, evacuation: { min: 5,  max: 10 } },
    professionnel: { base: { min: 12, max: 22 }, evacuation: { min: 5,  max: 10 } },
    collectivite:  { base: { min: 13, max: 25 }, evacuation: { min: 6,  max: 12 } },
    association:   { base: { min: 12, max: 22 }, evacuation: { min: 5,  max: 10 } },
  },
  faucardage: {
    mobilisation:  { min: 600,  max: 1500 },
    moyen:         20,
    difficile:     40,
    exportTerrain: 0,  // surcharge « exportée sur un point du terrain » (%) — à confirmer dans l'admin
    exportComplet: 60, // surcharge « export complet hors du terrain » (%) — hypothèse à confirmer dans l'admin
    particulier:   { base: { min: 700, max: 1200 } },
    professionnel: { base: { min: 700, max: 1200 } },
    collectivite:  { base: { min: 770, max: 1320 } },
    association:   { base: { min: 700, max: 1200 } },
  },
  berges: {
    mobilisation:  { min: 800,  max: 2000 },
    particulier:   { enrochement: { min: 150, max: 280 }, palplanche: { min: 200, max: 400 }, gabion: { min: 120, max: 220 }, vegetal: { min: 50,  max: 100 }, retalutage: { min: 6, max: 10 }, conseil: { min: 150, max: 280 } },
    professionnel: { enrochement: { min: 150, max: 280 }, palplanche: { min: 200, max: 400 }, gabion: { min: 120, max: 220 }, vegetal: { min: 50,  max: 100 }, retalutage: { min: 6, max: 10 }, conseil: { min: 150, max: 280 } },
    collectivite:  { enrochement: { min: 165, max: 308 }, palplanche: { min: 220, max: 440 }, gabion: { min: 132, max: 242 }, vegetal: { min: 55,  max: 110 }, retalutage: { min: 6.6, max: 11 }, conseil: { min: 165, max: 308 } },
    association:   { enrochement: { min: 150, max: 280 }, palplanche: { min: 200, max: 400 }, gabion: { min: 120, max: 220 }, vegetal: { min: 50,  max: 100 }, retalutage: { min: 6, max: 10 }, conseil: { min: 150, max: 280 } },
  },
  'broyage-forestier': {
    mobilisation:  { min: 600,  max: 1500 },
    particulier:   { legere: { min: 900,  max: 1600 }, moyenne: { min: 1500, max: 2800 }, dense: { min: 2500, max: 4500 } },
    professionnel: { legere: { min: 900,  max: 1600 }, moyenne: { min: 1500, max: 2800 }, dense: { min: 2500, max: 4500 } },
    collectivite:  { legere: { min: 990,  max: 1760 }, moyenne: { min: 1650, max: 3080 }, dense: { min: 2750, max: 4950 } },
    association:   { legere: { min: 900,  max: 1600 }, moyenne: { min: 1500, max: 2800 }, dense: { min: 2500, max: 4500 } },
  },
  'broyage-roseaux': {
    mobilisation:  { min: 500,  max: 1200 },
    moyen:         30,
    difficile:     60,
    ramassage:     60,  // fauche avec ramassage et mise en tas à proximité (%) — à confirmer
    exportTotal:   100, // fauche, ramassage, mise en tas puis export total de la zone (%) — à confirmer
    particulier:   { base: { min: 500, max: 800 } },
    professionnel: { base: { min: 500, max: 800 } },
    collectivite:  { base: { min: 550, max: 880 } },
    association:   { base: { min: 500, max: 800 } },
  },
  diagnostic: { min: 0, max: 0 },
};

// Charge les tarifs depuis Firestore si disponible (admin peut les modifier)
if (typeof db !== 'undefined' && db) {
  db.collection('config').doc('tarifs').get().then(snap => {
    if (snap.exists) {
      const data = snap.data();
      // Ignorer si ancien format (avant structure par profil client)
      if (data.hydrocurage?.particulier?.base) {
        TARIFS = data;
        if (typeof computeEstimation === 'function') computeEstimation();
      }
    }
  }).catch(e => console.error('[Firebase] Tarifs load failed:', e.code, e.message));
}

// ── ÉTAT ──────────────────────────────────────────────────────
let lastEstMin = 0, lastEstMax = 0, lastEstLines = [];
let currentDocId      = null;
let abandonDocId      = null;
let sessionCompleted  = false;
let abandonReasonSaved = false;
const sessionId       = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const sessionDevice   = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'desktop';

// ── MÉTADONNÉES SESSION ───────────────────────────────────────
const sessionMeta = (() => {
  // Compteur de visites sur l'outil (localStorage)
  let visits = { count: 1, first: null };
  try {
    const stored = JSON.parse(localStorage.getItem('cv_est_visits') || 'null');
    const now = new Date().toISOString();
    visits = { count: (stored?.count || 0) + 1, first: stored?.first || now };
    localStorage.setItem('cv_est_visits', JSON.stringify(visits));
  } catch (_) { /* localStorage indisponible (navigation privée) */ }

  // Source de trafic
  const ref = document.referrer || '';
  let source = 'direct';
  if (ref) {
    if (/google\./i.test(ref))    source = 'Google';
    else if (/bing\./i.test(ref)) source = 'Bing';
    else if (/facebook\.|fb\./i.test(ref)) source = 'Facebook';
    else if (/instagram\./i.test(ref))     source = 'Instagram';
    else if (/linkedin\./i.test(ref))      source = 'LinkedIn';
    else if (/yahoo\./i.test(ref))         source = 'Yahoo';
    else { try { source = new URL(ref).hostname.replace('www.', ''); } catch (_) { source = ref; } }
  }

  return {
    visit_count:     visits.count,
    first_visit:     visits.first,
    referrer:        ref || 'direct',
    referrer_source: source,
    language:        navigator.language || null,
    timezone:        (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (_) { return null; } })(),
    screen:          `${screen.width}×${screen.height}`,
    connection:      navigator.connection?.effectiveType || null,
  };
})();

// Géolocalisation IP (non bloquante, résultat mis en cache dans la promesse)
const geoPromise = (async () => {
  try {
    const ctrl  = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res   = await fetch('https://ipapi.co/json/', { signal: ctrl.signal });
    clearTimeout(timer);
    const d = await res.json();
    return { geo_city: d.city || null, geo_region: d.region || null, geo_country: d.country_name || null };
  } catch (_) { return {}; }
})();

let currentPanel = 1;
// Types de terrain de stockage (les autres : sac filtrant, pas de surface)
const STOCK_TERRAIN = ['pature', 'champ', 'bois', 'friche', 'autre'];

const state = {
  surface: 0,
  perimetre: 0,
  acces: 'moyen',
  travaux: new Set(),
  // Hydrocurage
  epaisseurHydro: 30,
  destinationVaseHydro: 'sur-place',
  natureTerrainHydro: null,
  distanceDepotHydro: 50,
  // Curage mécanique
  profVase: 40,
  pctCurage: 100,
  destinationVase: 'sur-place',
  // Stockage
  epandageSurfaceHydro: null,
  epandageCentroidHydro: null,
  epandageGeojsonHydro: null,
  epandageSurfaceCurage: null,
  epandageCentroidCurage: null,
  epandageGeojsonCurage: null,
  stockTypeHydro: null,       // pature | champ | bois | friche | autre | sac | none
  stockTypeCurage: null,
  epandageZonesHydro: [],     // zones de stockage tracées : { area, centroid, geojson }
  epandageZonesCurage: [],
  // Faucardage
  pctFauc: 30,
  surfFaucMesure: null,
  accesPoint: null, // point d'accès placé sur la carte {lat, lng}
  zones: [],
  faucExport: 'sur-place', // devenir de la végétation coupée : sur-place | export-terrain | export-complet
  faucJussie: false,
  // Berges
  lgBerges: 100,
  mapBergesOnly: false,
  typeBerge: 'conseil',
  // Broyage forestier
  surfBroyageForestier: 1.0,
  densiteBroyage: 'moyenne',
  // Broyage roseaux
  surfBroyageRoseaux: 1.0,
  avecRamassage: false,
  sortieRoseaux: 'broyage', // broyage | tas | export
  // Profil client
  typeClient: 'particulier',
  // Zone de travaux
  zoneType: 'etang',
  ponds: [],          // plusieurs étangs : [{ layer, geojson, surfM2, perim, lat, lng }]
  pondsAsking: false, // après un étang : demander s'il y en a un autre
  // Infos libres
  infosSup: '',
  geojson: null,
  lat: null,
  lng: null,
  demandeAccompagnement: false,
};

// ── STEPPER NAVIGATION ────────────────────────────────────────
// ── PAS À PAS DE L'ÉTAPE MESURES : une question à la fois ──
let wzCurrent = null;

// Questions visibles de l'étape Mesures (champs réellement affichés selon les travaux choisis)
function wzEligible() {
  const panel = document.getElementById('panel-4');
  if (!panel) return [];
  return Array.from(panel.querySelectorAll('.form-group')).filter(el => {
    if (el.querySelector('.form-group')) return false;
    if (el.closest('.wz-side')) return false;
    // La carte n'apparaît qu'après l'adresse
    if (el.querySelector('#leaflet-map') && !document.getElementById('adresse')?.value.trim()) return false;
    // Surface et périmètre viennent du tracé sur la carte : pas de question dédiée
    if (el.querySelector('#surface, #perimetre')) return false;
    let p = el;
    while (p && p !== panel) {
      if (p.hidden || p.style.display === 'none' || (p.classList.contains('detail-section') && !p.classList.contains('visible'))) return false;
      p = p.parentElement;
    }
    return true;
  });
}

// Mot court qui désigne chaque question (affiché dans son carré)
function wzName(el) {
  const has = sel => !!el.querySelector(sel);
  if (has('#leaflet-map')) return mapKind() === 'linear' ? 'Linéaire' : mapKind() === 'zones' ? 'Zones' : "Plan d'eau";
  if (has('#adresse')) return 'Adresse';
  if (has('#acces')) return 'Accès';
  if (has('#ep-hydrocurage, #prof-vase')) return 'Vase';
  if (has('#pct-curage')) return 'Zone traitée';
  if (has('#destination-vase, input[name="dest-vase-hydro"]')) return 'Destination';
  if (has('#adresse-stockage-hydro, #adresse-stockage-curage, input[name^="stock-type"]')) return 'Stockage';
  if (has('#dist-depot-hydro')) return 'Distance';
  if (has('#pct-fauc, input[id^="fauc-"]')) return 'Végétation';
  if (has('#lg-berges, input[name="type-berge"]')) return 'Berges';
  if (has('#surf-broyage-forestier, #surf-broyage-roseaux')) return 'Surface';
  const lab = el.querySelector('label')?.textContent.replace(/[^\p{L}\p{N} ]/gu, ' ').trim() || 'Question';
  return lab.split(' ').slice(0, 2).join(' ');
}

function wzEsc(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Valeur saisie pour une question (affichée dans son carré)
function wzValue(el) {
  // Carte du plan d'eau : contour tracé ou non
  if (el.querySelector('#leaflet-map')) {
    if (state.ponds.length) {
      const ha = (state.ponds.reduce((t, p) => t + p.surfM2, 0) / 10000).toFixed(2).replace('.', ',');
      return `${state.ponds.length} étang${state.ponds.length > 1 ? 's' : ''} · ${ha} ha`;
    }
    if (linearKind() && state.fosseLongueurM) { const n = (state.lineaires || []).length; return `${n > 1 ? n + ' tronçons · ' : ''}${state.fosseLongueurM.toLocaleString('fr-FR')} m`; }
    if (state.geojson?.geometry?.type === 'LineString') return 'Linéaire tracé';
    if (mapKind() === 'zones') { const n = state.zones.filter(z => zoneWorkSelected(z.type)).length; return n ? `${n} zone${n > 1 ? 's' : ''} tracée${n > 1 ? 's' : ''}` : 'À tracer'; }
    return state.geojson ? 'Contour tracé' : 'À tracer';
  }
  // Stockage : type de terrain choisi, zones tracées
  const stockInput = el.querySelector('input[name^="stock-type"]');
  if (stockInput) {
    const t = stockInput.name.endsWith('hydro') ? 'hydro' : 'curage';
    const v = el.querySelector(`input[name="stock-type-${t}"]:checked`)?.value;
    if (!v) return 'À choisir';
    if (v === 'sac') return 'Sac filtrant';
    if (v === 'none') return 'Pas de surface';
    const n = storageZones(t).length;
    return n ? `${n} zone${n > 1 ? 's' : ''} tracée${n > 1 ? 's' : ''}` : 'À tracer';
  }
  // Stockage : épandage possible ou non, zone tracée ou non
  if (el.querySelector('[id^="epandage-map-wrap"]')) {
    if (el.querySelector('input[name^="epandage-dispo"]:checked')?.value === 'non') return 'Pas de surface';
    return (state.epandageGeojsonHydro || state.epandageGeojsonCurage) ? 'Zone tracée' : 'À tracer';
  }
  // Valeur réellement utilisée par le calcul (y compris les valeurs par défaut non modifiées)
  const ins = Array.from(el.querySelectorAll('input,select,textarea')).filter(i => i.type !== 'hidden');
  const picked = ins.filter(i => (i.type === 'radio' || i.type === 'checkbox') && i.checked)
    .map(i => (i.closest('label')?.textContent || i.value).replace(/\s+/g, ' ').trim());
  if (picked.length) return picked.join(', ');
  const sel = ins.find(i => i.tagName === 'SELECT' && i.value);
  if (sel) return sel.options[sel.selectedIndex]?.text.trim() || '';
  const range = ins.find(i => i.type === 'range');
  if (range) {
    const txt = range.value + ' ' + (el.querySelector('.range-val')?.textContent.replace(range.value, '').trim() || '');
    // Épaisseur de vase : on montre aussi le volume à curer qui en découle
    if ((range.id === 'prof-vase' || range.id === 'ep-hydrocurage') && state.surface > 0) {
      const pct = range.id === 'prof-vase' ? (state.pctCurage ?? 100) / 100 : 1;
      const vol = Math.round(state.surface * 10000 * pct * (+range.value / 100));
      if (vol > 0) return `${txt} · ≈ ${vol.toLocaleString('fr-FR')} m³`;
    }
    return txt;
  }
  const txt = ins.find(i => !['radio', 'checkbox'].includes(i.type) && i.value && i.value.trim() !== '');
  return txt ? txt.value.trim() : '';
}

function wzBuild() {
  const panel = document.getElementById('panel-4');
  if (!panel || document.getElementById('wz-nav')) return;
  // Le stockage se trace directement sur la carte : plus de demande d'adresse ni de distance saisie
  ['hydro', 'curage'].forEach(t => document.getElementById('adresse-stockage-' + t)?.closest('.form-group')?.remove());
  const dist = document.getElementById('dist-depot-hydro')?.closest('.form-group');
  if (dist) dist.style.display = 'none';
  const cf = panel.querySelector('.contact-form');
  const firstGroup = cf?.querySelector('.form-group');
  if (cf && firstGroup && !cf.querySelector('.wz-layout')) {
    const layout = document.createElement('div');
    layout.className = 'wz-layout';
    const main = document.createElement('div'); main.className = 'wz-main';
    layout.append(main);
    const wb = document.createElement('div');
    wb.id = 'wz-work'; wb.className = 'wz-work'; wb.hidden = true;
    main.prepend(wb);
    cf.insertBefore(layout, firstGroup);
    const stop = cf.querySelector('.panel-nav');
    let node = firstGroup;
    while (node && node !== stop && node !== layout) {
      const next = node.nextElementSibling;
      main.appendChild(node);
      node = next;
    }
  }
  const squares = document.createElement('div');
  squares.className = 'wz-squares';
  squares.id = 'wz-squares';
  cf?.insertBefore(squares, cf.querySelector('.wz-layout'));
  // Saisie : on marque la question comme remplie
  const mark = e => e.target.closest?.('.form-group')?.setAttribute('data-touched', '1');
  panel.addEventListener('input', mark);
  panel.addEventListener('change', mark);
  // Adresse de stockage : localisée dès la saisie (Entrée ou sortie du champ)
  [['adresse-stockage-hydro', 'hydro'], ['adresse-stockage-curage', 'curage']].forEach(([id, type]) => {
    const inp = document.getElementById(id);
    if (!inp) return;
    inp.addEventListener('change', () => window.geocodeEpandage(type));
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); window.geocodeEpandage(type); } });
  });
  const bar = document.createElement('div');
  bar.className = 'wz-nav';
  bar.id = 'wz-nav';
  bar.innerHTML = `<button class="btn btn-outline" type="button" id="wz-prev">← Précédent</button>
    <span class="wz-count" id="wz-count"></span>
    <button class="btn btn-primary" type="button" id="wz-next">Continuer →</button>`;
  const pn = panel.querySelector('.panel-nav');
  if (pn) pn.before(bar); else panel.appendChild(bar);
  const prog = document.createElement('div');
  prog.className = 'wz-bar';
  prog.innerHTML = '<i id="wz-fill"></i>';
  cf?.prepend(prog);
  document.getElementById('wz-prev').onclick = () => wzStep(-1);
  document.getElementById('wz-next').onclick = () => wzStep(1);
}

function wzShow() {
  const list = wzEligible();
  if (!list.length) return;
  if (!wzCurrent || !list.includes(wzCurrent)) wzCurrent = list[0];
  // On masque tout ce qui n'est pas la question en cours ni l'un de ses conteneurs
  const panel = document.getElementById('panel-4');
  // La carte reste affichée sous chaque question (une fois l'adresse saisie)
  const mapGroup = document.getElementById('leaflet-map')?.closest('.form-group');
  const needsMap = !!(mapGroup && document.getElementById('adresse')?.value.trim());
  const storageNow = !!wzCurrent.querySelector('[id^="epandage-map-wrap"]:not([hidden])');
  mapGroup?.classList.toggle('wz-map-storage', storageNow);
  mapGroup?.classList.toggle('wz-map-below', needsMap && !mapGroup.contains(wzCurrent));
  panel.querySelectorAll('.wz-current').forEach(el => el.classList.remove('wz-current'));
  wzCurrent.classList.add('wz-current');
  // Barre réduite de la carte (quand elle n'est pas la question en cours) et boutons Précédent/Suivant dans la question en cours
  const mapBar = document.getElementById('map-tools-toggle');
  const belowNow = !!mapGroup && mapGroup.classList.contains('wz-map-below');
  if (mapBar) { mapBar.hidden = !belowNow; if (belowNow) mapBar.textContent = mapSummaryText(); }
  const navEl = document.getElementById('wz-nav');
  if (navEl) wzCurrent.appendChild(navEl);
  const banner = document.getElementById('wz-work');
  const secOf = wzCurrent.closest('.detail-section');
  const workInfo = secOf ? WORK_INFO[secOf.id] : null;
  if (banner) {
    banner.hidden = !workInfo;
    if (workInfo) {
      banner.textContent = workInfo.label + workSurfaceSuffix(secOf.id);
      banner.style.background = workInfo.color;
      wzCurrent.prepend(banner); // juste au-dessus de la question en cours
    }
  }
  panel.querySelectorAll('.wz-off').forEach(el => el.classList.remove('wz-off'));
  panel.querySelectorAll('*').forEach(el => {
    if (el.closest('.wz-nav, .wz-bar, .panel-nav, .wz-side, .wz-squares')) return;
    if (el.contains(wzCurrent) || wzCurrent.contains(el)) return;
    if (needsMap && (mapGroup.contains(el) || el.contains(mapGroup))) return;
    el.classList.add('wz-off');
  });
  const idx = list.indexOf(wzCurrent);
  const n = list.length;
  document.getElementById('wz-count').textContent = `Question ${idx + 1} sur ${n}`;
  document.getElementById('wz-fill').style.width = ((idx + 1) / n * 100) + '%';
  document.getElementById('wz-prev').textContent = idx === 0 ? '← Retour' : '← Précédent';
  document.getElementById('wz-next').textContent = idx === n - 1 ? 'Suivant →' : 'Continuer →';
  if (leafletMap) setTimeout(() => leafletMap.invalidateSize(), 60);
  // Carrés : un par question, rempli avec la réponse, cliquable pour revenir en arrière
  const sq = document.getElementById('wz-squares');
  if (sq) {
    // Seules les questions déjà atteintes sont affichées : les suivantes apparaissent plus tard
    sq.innerHTML = list.slice(0, idx + 1).map((el, i) => {
      const v = wzValue(el);
      const cls = ['wz-sq', v ? 'done' : '', el === wzCurrent ? 'current' : ''].join(' ');
      return `<button type="button" class="${cls}" data-i="${i}"><span class="n">${i + 1}</span><span class="t">${wzEsc(wzName(el))}</span><span class="v">${wzEsc(v || '–')}</span></button>`;
    }).join('');
    sq.querySelectorAll('.wz-sq').forEach(b => b.onclick = () => { wzCurrent = list[+b.dataset.i]; wzShow(); });
  }
  wzCurrent.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function wzStep(dir) {
  const list = wzEligible();
  const idx = list.indexOf(wzCurrent);
  if (dir > 0) {
    const adresse = document.getElementById('adresse');
    if (wzCurrent && wzCurrent.contains(adresse) && !adresse.value.trim()) {
      showToast("Indiquez l'adresse ou la commune du chantier pour continuer.", 'error');
      return;
    }
    if (wzCurrent && wzCurrent.contains(adresse)) wzLocateAddress();
    if (idx >= 0 && idx < list.length - 1) { wzCurrent = list[idx + 1]; wzShow(); }
    else goToPanel(5);
  } else {
    if (idx > 0) { wzCurrent = list[idx - 1]; wzShow(); }
    else goToPanel(3);
  }
}

// Centre la carte sur l'adresse saisie (Base Adresse Nationale)
async function wzLocateAddress() {
  const q = document.getElementById('adresse')?.value.trim();
  if (!q || !leafletMap) return;
  try {
    const res = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=1`);
    const feat = (await res.json()).features?.[0];
    if (feat) {
      const [lng, lat] = feat.geometry.coordinates;
      selectedCoords = [lng, lat]; // position du chantier, pour le calcul du déplacement
      computeEstimation();
      leafletMap.setView([lat, lng], 16);
      leafletMap.invalidateSize();
    }
  } catch { /* adresse non localisée : l'utilisateur peut tout de même tracer */ }
}

function wzStart() {
  wzBuild();
  orderDetailSections();
  wzCurrent = null;
  document.getElementById('panel-4')?.classList.add('wz-mode');
  wzShow();
}

function wzExit() {
  const panel = document.getElementById('panel-4');
  if (!panel) return;
  panel.classList.remove('wz-mode');
  panel.querySelectorAll('.wz-off').forEach(el => el.classList.remove('wz-off'));
  wzCurrent = null;
}

// Formulaire centré tant que la carte de résultat est vide
function updateLayoutMode() {
  const layout = document.querySelector('.estimation-layout');
  const card = document.getElementById('result-card');
  if (!layout || !card) return;
  layout.classList.toggle('no-result', card.offsetHeight === 0);
}

// Distance entre le bord du plan d'eau et la zone de stockage, tracée automatiquement sur la carte
let storageLinkLayer = null;
function updateStorageDistance(type) {
  const zones = storageZones(type);
  const pond = state.geojson;
  if (!zones.length || !pond || !leafletMap) return;
  // Tous les points d'un tracé, quel que soit son format : un étang, plusieurs étangs (FeatureCollection),
  // polygone, multipolygone, ligne…
  const toVertices = g => {
    const out = [];
    const walk = c => {
      if (!Array.isArray(c)) return;
      if (typeof c[0] === 'number') { if (Number.isFinite(c[0]) && Number.isFinite(c[1])) out.push(L.latLng(c[1], c[0])); return; }
      c.forEach(walk);
    };
    const visit = o => {
      if (!o) return;
      if (o.type === 'FeatureCollection') (o.features || []).forEach(visit);
      else if (o.type === 'Feature') visit(o.geometry);
      else if (o.type === 'GeometryCollection') (o.geometries || []).forEach(visit);
      else walk(o.coordinates);
    };
    visit(g);
    return out;
  };
  const a = toVertices(pond);
  let best = { d: Infinity, p: null, q: null };
  zones.forEach(z => {
    const b = toVertices(z.geojson);
    a.forEach(p => b.forEach(q => { const d = p.distanceTo(q); if (d < best.d) best = { d, p, q }; }));
  });
  if (!best.p) return;
  const metres = Math.round(best.d);
  state.distanceDepotHydro = metres;
  if (storageLinkLayer) storageLinkLayer.remove();
  storageLinkLayer = L.polyline([best.p, best.q], { color: '#0f172a', weight: 3, dashArray: '8 8' })
    .bindTooltip(`${metres.toLocaleString('fr')} m`, { permanent: true, direction: 'center', className: 'zone-tip' })
    .addTo(leafletMap);
  const box = document.getElementById(`epandage-result-${type}`);
  if (box) {
    let line = document.getElementById('storage-distance');
    if (!line) { line = document.createElement('div'); line.id = 'storage-distance'; line.style.cssText = 'margin-top:.4rem;font-weight:600;'; box.appendChild(line); }
    line.textContent = `📏 Distance entre le plan d'eau et la zone de stockage : ${metres.toLocaleString('fr')} m`;
  }
  updateStorageElevation(type, best.p, best.q, toVertices);
}

// ── DÉNIVELÉ PLAN D'EAU → ZONE DE STOCKAGE (altimétrie IGN RGE ALTI, Géoplateforme) ──
// Niveau de l'eau : médiane de points pris à l'intérieur de l'étang le plus proche.
// Zone de stockage : point le plus haut et altitude moyenne. Trajet : point le plus haut du profil
// entre le bord de l'étang et le bord de la zone (une butte limite aussi le refoulement).
const ALTI_URL = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest';
const altiSeq = {};
function altiSamples(ring, n) {
  // Centre + sommets ramenés vers le centre (on reste à l'intérieur), au plus n points
  const pts = ring.length > 1 && ring[0].equals(ring[ring.length - 1]) ? ring.slice(0, -1) : ring;
  const c = L.latLng(pts.reduce((a, p) => a + p.lat, 0) / pts.length, pts.reduce((a, p) => a + p.lng, 0) / pts.length);
  const step = Math.max(1, Math.ceil(pts.length / n));
  const out = [c];
  pts.forEach((p, i) => { if (i % step === 0) out.push(L.latLng(c.lat + (p.lat - c.lat) * 0.6, c.lng + (p.lng - c.lng) * 0.6)); });
  return out;
}
async function altiPoints(pts) {
  const url = `${ALTI_URL}/elevation.json?resource=ign_rge_alti_wld&zonly=true&lon=${pts.map(p => p.lng.toFixed(6)).join('|')}&lat=${pts.map(p => p.lat.toFixed(6)).join('|')}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('altimétrie ' + r.status);
  const d = await r.json();
  return (d.elevations || []).map(e => (typeof e === 'number' ? e : e.z)).filter(z => typeof z === 'number' && z > -100);
}
async function altiProfile(a, b) {
  const url = `${ALTI_URL}/elevationLine.json?resource=ign_rge_alti_wld&profile_mode=simple&sampling=40&lon=${a.lng.toFixed(6)}|${b.lng.toFixed(6)}&lat=${a.lat.toFixed(6)}|${b.lat.toFixed(6)}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('profil ' + r.status);
  const d = await r.json();
  return (d.elevations || []).map(e => e.z).filter(z => typeof z === 'number' && z > -100);
}
async function updateStorageElevation(type, p, q, toVertices) {
  const seq = altiSeq[type] = (altiSeq[type] || 0) + 1;
  const box = document.getElementById(`epandage-result-${type}`);
  let line = document.getElementById(`storage-deniv-${type}`);
  if (box && !line) { line = document.createElement('div'); line.id = `storage-deniv-${type}`; line.className = 'storage-deniv'; box.appendChild(line); }
  if (line) line.textContent = '⛰️ Calcul du dénivelé entre le plan d\'eau et la zone de stockage…';
  try {
    // Étang le plus proche du point de départ, zone de stockage contenant le point d'arrivée
    const ringsOf = g => {
      const out = [];
      const visit = o => { if (!o) return; if (o.type === 'FeatureCollection') o.features.forEach(visit); else if (o.type === 'Feature') visit(o.geometry);
        else if (o.type === 'Polygon') out.push(o.coordinates[0].map(([x, y]) => L.latLng(y, x)));
        else if (o.type === 'MultiPolygon') o.coordinates.forEach(pg => out.push(pg[0].map(([x, y]) => L.latLng(y, x))));
        else if (o.type === 'LineString') out.push(o.coordinates.map(([x, y]) => L.latLng(y, x))); };
      visit(g); return out;
    };
    const nearest = (rings, pt) => rings.reduce((best, r) => { const d = Math.min(...r.map(v => v.distanceTo(pt))); return !best || d < best.d ? { r, d } : best; }, null)?.r;
    const pondRing = nearest(ringsOf(state.geojson), p);
    const zone = storageZones(type).map(z => ringsOf(z.geojson)).flat();
    const stockRing = nearest(zone, q);
    if (!pondRing || !stockRing) throw new Error('tracés incomplets');
    const pondPts = altiSamples(pondRing, 10);
    const stockPts = altiSamples(stockRing, 14).concat(stockRing.slice(0, 14));
    const [zPond, zStock, prof] = await Promise.all([altiPoints(pondPts), altiPoints(stockPts), altiProfile(p, q).catch(() => [])]);
    if (seq !== altiSeq[type]) return;
    if (!zPond.length || !zStock.length) throw new Error('pas de données');
    const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const r1 = v => Math.round(v * 10) / 10;
    const zEau = r1(med(zPond)), zMax = r1(Math.max(...zStock)), zMoy = r1(zStock.reduce((t, z) => t + z, 0) / zStock.length);
    const zTraj = prof.length ? r1(Math.max(...prof)) : null;
    const deniv = r1(zMax - zEau);
    const hautMax = r1(Math.max(zMax, zTraj ?? -Infinity) - zEau);
    state['denivele' + (type === 'hydro' ? 'Hydro' : 'Curage')] = { z_eau: zEau, z_stockage_max: zMax, z_stockage_moy: zMoy, z_trajet_max: zTraj, denivele_m: deniv, hauteur_max_m: hautMax };
    const fm = v => (v > 0 ? '+' : '') + String(v).replace('.', ',') + ' m';
    const fz = v => String(v).replace('.', ',') + ' m';
    if (line) line.innerHTML = `⛰️ Dénivelé plan d'eau → zone de stockage : <strong>${fm(deniv)}</strong>`
      + `<small>Eau ≈ ${fz(zEau)} · point haut de la zone ${fz(zMax)} (moyenne ${fz(zMoy)})`
      + (zTraj != null && zTraj > zMax + 0.5 ? ` · point haut du trajet ${fz(zTraj)}, soit ${fm(hautMax)} au-dessus de l'eau` : '')
      + ` · altitudes IGN</small>`;
  } catch (e) {
    if (seq !== altiSeq[type]) return;
    state['denivele' + (type === 'hydro' ? 'Hydro' : 'Curage')] = null;
    if (line) line.textContent = '⛰️ Dénivelé non disponible pour le moment (service d\'altitude IGN).';
  }
}

// Bouton « Démarrer l'estimation » : on affiche le formulaire et on y fait défiler la page
document.getElementById('btn-start-estimation')?.addEventListener('click', () => {
  // Bandeau et bouton ne servent plus une fois l'estimation commencée : on les retire
  document.querySelector('.page-hero')?.remove();
  document.querySelectorAll('.not-started').forEach(el => el.classList.remove('not-started'));
  goToPanel(1);
  const stepper = document.getElementById('stepper');
  if (stepper) window.scrollTo({ top: window.scrollY + stepper.getBoundingClientRect().top - 90, behavior: 'smooth' });
});

// Cliquer sur un numéro d'étape déjà passée (ou en cours) : on y revient
document.querySelectorAll('.step-item').forEach(item => {
  item.addEventListener('click', () => {
    if (item.classList.contains('done') || item.classList.contains('active')) {
      goToPanel(parseInt(item.dataset.step, 10));
    }
  });
});

// Dernière étape atteinte : les étapes déjà franchies restent visibles en revenant en arrière
let maxStepReached = 1;

function goToPanel(n) {
  if (n !== 4) wzExit();
  maxStepReached = Math.max(maxStepReached, n);
  setTimeout(updateLayoutMode, 0);
  const panels = document.querySelectorAll('.est-panel');
  panels.forEach(p => p.classList.remove('active'));
  const target = document.getElementById('panel-' + n);
  if (target) target.classList.add('active');

  document.querySelectorAll('.step-item').forEach(item => {
    const s = parseInt(item.dataset.step);
    item.classList.remove('active', 'done', 'future');
    if (s === n) item.classList.add('active');
    else if (s <= maxStepReached) item.classList.add('done'); // déjà atteintes : visibles et cliquables
    else item.classList.add('future'); // étapes jamais atteintes : pas encore affichées
  });

  currentPanel = n;
  trackAbandon(n);
  if (n === 2) renderProblems();
  if (n === 4) {
    syncDetailSections();
    wzStart();
    setTimeout(() => { if (leafletMap) leafletMap.invalidateSize(); }, 50);
  }
  if (n === 3) orderTravauxGrid();
  if (n === 5) updatePanel5Fields();
  if (n === 6) {
    document.querySelectorAll('.step-item').forEach(item => {
      item.classList.remove('active', 'future');
      item.classList.add('done');
    });
  }
  // On ne remonte que si le début de l'étape est hors de l'écran : on reste là où on lit
  const panelEl = document.getElementById('panel-' + n);
  const top = panelEl?.getBoundingClientRect().top ?? 0;
  if (top < 60 || top > window.innerHeight) window.scrollTo({ top: window.scrollY + top - 80, behavior: 'smooth' });
  computeEstimation();
}

async function trackAbandon(panel) {
  if (!db) return;
  const update = { last_panel: panel, updated_at: firebase.firestore.FieldValue.serverTimestamp() };
  if (abandonDocId) {
    db.collection('abandons').doc(abandonDocId).update(update).catch(() => {});
  } else {
    try {
      const docRef = await db.collection('abandons').add({
        session_id: sessionId,
        device:     sessionDevice,
        completed:  false,
        created_at: firebase.firestore.FieldValue.serverTimestamp(),
        ...sessionMeta,
        ...update,
      });
      abandonDocId = docRef.id;
      // Mise à jour géo en arrière-plan (non bloquant)
      geoPromise.then(geo => {
        if (abandonDocId && Object.keys(geo).length)
          db.collection('abandons').doc(abandonDocId).update(geo).catch(() => {});
      });
    } catch (e) { console.error('[Firebase] Abandon tracking:', e); }
  }
}

// ── ZONE CONFIG (problèmes affichés selon type de zone) ───────
const ZONE_CONFIG = {
  etang: {
    title: '🔎 Problèmes rencontrés sur votre étang',
    subtitle: 'Cochez tout ce que vous observez. Nous présélectionnerons les travaux adaptés — vous pourrez les ajuster.',
    problems: [
      { id: 'envase',    img: 'assets/img/problemes/prob-envase.jpg',     label: 'Manque de profondeur / envasement',       desc: 'Le fond remonte, l\'eau est peu profonde' },
      { id: 'vegetation',img: 'assets/img/problemes/prob-vegetation.jfif', label: 'Plantes aquatiques envahissantes',          desc: 'Nénuphars, herbiers, algues en surface' },
      { id: 'roseaux',   img: 'assets/img/problemes/prob-roseaux.jfif',    label: 'Roseaux qui colonisent les berges',        desc: 'Phragmites ou massettes qui s\'étendent' },
      { id: 'berges',    img: 'assets/img/problemes/prob-berges.jfif',     label: 'Berges qui s\'effondrent ou s\'érodent',    desc: 'Affaissements, éboulements de talus' },
      { id: 'boisement', img: 'assets/img/problemes/prob-boisement.jfif',  label: 'Végétation ligneuse envahissante',          desc: 'Arbres/arbustes qui empiètent sur les berges' },
      { id: 'inconnu',   img: 'assets/img/problemes/prob-diagnostic.jpg', label: 'Je ne sais pas — besoin d\'un expert',     desc: 'Diagnostic gratuit sur place' },
    ],
  },
  'etangs-multiples': {
    title: '🔎 Problèmes rencontrés sur vos étangs',
    subtitle: 'Cochez les problèmes observés — ils peuvent concerner un ou plusieurs étangs.',
    problems: [
      { id: 'envase',    img: 'assets/img/problemes/prob-envase.jpg',     label: 'Manque de profondeur / envasement',       desc: 'Un ou plusieurs bassins ensablés' },
      { id: 'vegetation',img: 'assets/img/problemes/prob-vegetation.jfif', label: 'Plantes aquatiques envahissantes',          desc: 'Nénuphars, herbiers, algues' },
      { id: 'roseaux',   img: 'assets/img/problemes/prob-roseaux.jfif',    label: 'Roseaux sur les berges',                   desc: 'Colonisation des bords' },
      { id: 'berges',    img: 'assets/img/problemes/prob-berges.jfif',     label: 'Berges dégradées',                         desc: 'Effondrements, érosion des talus' },
      { id: 'boisement', img: 'assets/img/problemes/prob-boisement.jfif',  label: 'Végétation ligneuse',                       desc: 'Arbres/arbustes à débroussailler' },
      { id: 'inconnu',   img: 'assets/img/problemes/prob-diagnostic.jpg', label: 'Besoin d\'un diagnostic global',           desc: 'Visite technique gratuite' },
    ],
  },
  riviere: {
    title: '🔎 Problèmes rencontrés sur votre cours d\'eau',
    subtitle: 'Cochez les problèmes observés sur la rivière ou le ruisseau.',
    problems: [
      { id: 'envase',    img: 'assets/img/problemes/prob-envase.jpg',     label: 'Lit encombré / envasé',                    desc: 'Accumulation de vase, manque de débit' },
      { id: 'vegetation',img: 'assets/img/problemes/prob-vegetation.jfif', label: 'Végétation aquatique dense',                desc: 'Plantes qui freinent l\'écoulement' },
      { id: 'roseaux',   img: 'assets/img/problemes/prob-roseaux.jfif',    label: 'Roseaux sur les berges',                   desc: 'Colonisation des rives' },
      { id: 'berges',    img: 'assets/img/problemes/prob-berges.jfif',     label: 'Berges qui s\'érodent',                    desc: 'Affouillement, éboulements de rive' },
      { id: 'boisement', img: 'assets/img/problemes/prob-boisement.jfif',  label: 'Embâcles / végétation ligneuse',           desc: 'Arbres tombés, branches obstruant le lit' },
      { id: 'inconnu',   img: 'assets/img/problemes/prob-diagnostic.jpg', label: 'Besoin d\'un diagnostic',                  desc: 'Visite technique gratuite' },
    ],
  },
  fosse: {
    title: '🔎 Problèmes rencontrés sur votre fossé / canal',
    subtitle: 'Cochez les problèmes observés.',
    // Photos de vrais fossés, sous licence libre (crédits affichés sous les cartes)
    problems: [
      { id: 'envase',    img: 'assets/img/problemes/fosse-envase.jpg',     label: 'Fossé colmaté / envasé',                   desc: 'Mauvaise évacuation des eaux',        credit: 'Schilling Thomas (CC BY-SA 4.0)' },
      { id: 'vegetation',img: 'assets/img/problemes/fosse-vegetation.jpg', label: 'Végétation qui obstrue',                    desc: 'Herbes, lentilles d\'eau, algues',     credit: 'Fons Heijnsbroek (CC0)' },
      { id: 'roseaux',   img: 'assets/img/problemes/fosse-roseaux.jpg',    label: 'Roseaux envahissants',                     desc: 'Colonisation des berges du fossé',    credit: 'Stephan van Helden (CC BY-SA 4.0)' },
      { id: 'berges',    img: 'assets/img/problemes/fosse-berges.jpg?v=2',     label: 'Talus abîmés',                             desc: 'Berges affaissées ou érodées',        credit: 'Alex A (CC BY 3.0)' },
      { id: 'boisement', img: 'assets/img/problemes/fosse-boisement.jpg',  label: 'Végétation ligneuse sur les bords',        desc: 'Broussailles, arbres à abattre',      credit: 'Flocci Nivis (CC BY 4.0)' },
      { id: 'inconnu',   img: 'assets/img/problemes/prob-diagnostic.jpg', label: 'Besoin d\'un diagnostic',                  desc: 'Visite technique gratuite' },
    ],
  },
  marais: {
    title: '🔎 Problèmes rencontrés sur votre zone humide',
    subtitle: 'Cochez les situations observées sur la zone marais.',
    problems: [
      { id: 'roseaux',   img: 'assets/img/problemes/prob-roseaux.jfif',    label: 'Roseaux / roselières trop denses',         desc: 'Extension incontrôlée des phragmites' },
      { id: 'boisement', img: 'assets/img/problemes/prob-boisement.jfif',  label: 'Lignification de la zone humide',           desc: 'Arbres/arbustes qui colonisent le marais' },
      { id: 'vegetation',img: 'assets/img/problemes/prob-vegetation.jfif', label: 'Plantes envahissantes (jussie, etc.)',       desc: 'Espèces invasives à contrôler' },
      { id: 'envase',    img: 'assets/img/problemes/prob-envase.jpg',     label: 'Atterrissement / envasement',              desc: 'Perte de surface en eau' },
      { id: 'berges',    img: 'assets/img/problemes/prob-berges.jfif',     label: 'Berges dégradées',                         desc: 'Effondrements de talus' },
      { id: 'inconnu',   img: 'assets/img/problemes/prob-diagnostic.jpg', label: 'Besoin d\'un diagnostic',                  desc: 'Visite technique gratuite' },
    ],
  },
  boisement: {
    title: '🔎 Travaux souhaités sur votre zone boisée',
    subtitle: 'Cochez les travaux ou problèmes identifiés sur la zone.',
    problems: [
      { id: 'boisement', img: 'assets/img/problemes/prob-boisement.jfif',  label: 'Débroussaillage / broyage forestier',      desc: 'Végétation ligneuse à abattre et broyer' },
      { id: 'roseaux',   img: 'assets/img/problemes/prob-roseaux.jfif',    label: 'Roseaux ou fougères envahissants',         desc: 'Végétation basse dense' },
      { id: 'berges',    img: 'assets/img/problemes/prob-berges.jfif',     label: 'Berges boisées à sécuriser',               desc: 'Talus à renforcer ou à stabiliser' },
      { id: 'inconnu',   img: 'assets/img/problemes/prob-diagnostic.jpg', label: 'Besoin d\'un diagnostic / devis',          desc: 'Visite technique gratuite' },
    ],
  },
  autre: {
    title: '🔎 Décrivez votre situation',
    subtitle: 'Cochez les problèmes les plus proches de votre situation — nous adapterons notre proposition.',
    problems: [
      { id: 'envase',    img: 'assets/img/problemes/prob-envase.jpg',     label: 'Envasement / accumulation de vase',       desc: 'Fond qui remonte, eau peu profonde' },
      { id: 'vegetation',img: 'assets/img/problemes/prob-vegetation.jfif', label: 'Végétation aquatique envahissante',         desc: 'Plantes qui couvrent la surface' },
      { id: 'roseaux',   img: 'assets/img/problemes/prob-roseaux.jfif',    label: 'Roseaux / végétation dense',               desc: 'Colonisation des berges' },
      { id: 'berges',    img: 'assets/img/problemes/prob-berges.jfif',     label: 'Berges dégradées',                         desc: 'Effondrements, érosion' },
      { id: 'boisement', img: 'assets/img/problemes/prob-boisement.jfif',  label: 'Végétation ligneuse',                       desc: 'Arbres/arbustes à gérer' },
      { id: 'inconnu',   img: 'assets/img/problemes/prob-diagnostic.jpg', label: 'Autre / besoin d\'un expert',              desc: 'Diagnostic gratuit sur place' },
    ],
  },
};

function renderProblems() {
  const cfg = ZONE_CONFIG[state.zoneType] || ZONE_CONFIG.etang;
  const grid = document.getElementById('problemes-grid');
  const title = document.getElementById('panel2-title');
  const subtitle = document.getElementById('panel2-subtitle');
  if (title) title.textContent = cfg.title;
  if (subtitle) subtitle.textContent = cfg.subtitle;
  if (!grid) return;
  grid.innerHTML = cfg.problems.map(p => `
    <div class="probleme-toggle">
      <input type="checkbox" id="p-${p.id}" name="problemes" value="${p.id}" />
      <label for="p-${p.id}">
        <img class="prob-img" src="${p.img}" alt="${p.label}" loading="lazy" />
        <span class="prob-text">${p.label}<span class="prob-desc">${p.desc}</span></span>
      </label>
    </div>
  `).join('')
    // Crédits des photos sous licence libre (Wikimedia Commons)
    + (cfg.problems.some(p => p.credit) ? `<p class="prob-credits">Photos : ${cfg.problems.filter(p => p.credit).map(p => p.credit).join(' · ')}, via Wikimedia Commons</p>` : '');
}

// ── PROBLÈMES → TRAVAUX ───────────────────────────────────────
const PROBLEM_MAP = {
  envase:     ['curage', 'hydrocurage'],
  vegetation: ['faucardage'],
  roseaux:    ['broyage-roseaux'],
  berges:     ['berges'],
  boisement:  ['broyage-forestier'],
  inconnu:    ['diagnostic'],
};
// Adaptations selon le type de plan d'eau : un fossé envasé se cure à la pelle, pas par aspiration
const PROBLEM_MAP_ZONE = {
  fosse: { envase: ['curage'] },
};
function problemWorks(id) {
  return (PROBLEM_MAP_ZONE[state.zoneType] || {})[id] || PROBLEM_MAP[id] || [];
}

// Travaux présélectionnés d'après les problèmes : affichés en premier (le diagnostic reste à la fin)
function orderTravauxGrid() {
  const grid = document.querySelector('.travaux-grid');
  if (!grid) return;
  const items = Array.from(grid.querySelectorAll(':scope > .travail-toggle'));
  const isDiag = el => el.querySelector('input')?.value === 'diagnostic';
  const others = items.filter(el => !isDiag(el));
  const sel = others.filter(el => el.querySelector('input')?.checked);
  const rest = others.filter(el => !el.querySelector('input')?.checked);
  [...sel, ...rest, ...items.filter(isDiag)].forEach(el => grid.appendChild(el));
}

window.applyProblems = function() {
  const checked = document.querySelectorAll('input[name="problemes"]:checked');
  const recommended = new Set();
  checked.forEach(cb => problemWorks(cb.value).forEach(t => recommended.add(t)));
  if (!recommended.size) recommended.add('diagnostic');

  document.querySelectorAll('input[name="travaux"]').forEach(cb => {
    const should = recommended.has(cb.value);
    cb.checked = should;
    if (should) state.travaux.add(cb.value);
    else state.travaux.delete(cb.value);
  });

  orderTravauxGrid();
  const note = document.getElementById('guided-note');
  if (note) note.style.display = checked.length ? '' : 'none';

  updateCurageCompare();
  computeEstimation();
  goToPanel(3);
};

// ── CHAMPS DYNAMIQUES PANEL 5 ─────────────────────────────────
const CLIENT_TYPE_OPTIONS = {
  professionnel: [['', 'Choisir…'], ['agriculteur', 'Agriculteur / éleveur'], ['pisciculture', 'Pisciculture / pêche'], ['paysagiste', 'Paysagiste / espaces verts'], ['autre-entreprise', 'Autre entreprise']],
  collectivite:  [['', 'Choisir…'], ['commune', 'Commune'], ['intercommunalite', 'Communauté de communes ou d’agglomération'], ['syndicat', 'Syndicat de rivière ou de bassin'], ['departement-region', 'Département ou région'], ['autre-collectivite', 'Autre']],
  association:   [['', 'Choisir…'], ['aappma', 'Association de pêche (AAPPMA)'], ['societe-chasse', 'Société de chasse'], ['association-environnement', 'Association environnementale'], ['asa', 'Association syndicale (ASA)'], ['autre-association', 'Autre']],
};

// Affiche seulement les champs utiles au type de client choisi
function updatePanel5Fields() {
  const tc = state.typeClient;
  document.querySelectorAll('#client-fields [data-for]').forEach(el => {
    el.hidden = !el.dataset.for.split(' ').includes(tc);
  });
  const labels = { professionnel: 'Nom de la société *', collectivite: 'Nom de la collectivité *', association: "Nom de l'association *" };
  const placeholders = { professionnel: 'Ex : SARL Martin Pêche, EARL Dupont…', collectivite: 'Ex : Mairie de Beaumont, CC du Ternois…', association: 'Ex : Association des pêcheurs du Ternois…' };
  const orgLabel = document.getElementById('c-org-label');
  const orgInput = document.getElementById('c-org');
  if (orgLabel) orgLabel.textContent = labels[tc] || 'Nom *';
  if (orgInput) orgInput.placeholder = placeholders[tc] || '';
  const typeLabel = document.getElementById('c-type-label');
  if (typeLabel) typeLabel.textContent = { professionnel: 'Activité', collectivite: 'Type de collectivité', association: "Type d'association" }[tc] || 'Type';
  const sel = document.getElementById('c-type-structure');
  if (sel && sel.dataset.for !== tc) {
    sel.dataset.for = tc;
    sel.innerHTML = (CLIENT_TYPE_OPTIONS[tc] || []).map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  }
  const titles = { particulier: '👤 Vos coordonnées', professionnel: '🏢 Coordonnées professionnelles', collectivite: '🏛️ Coordonnées de la collectivité', association: "🤝 Coordonnées de l'association" };
  const title = document.getElementById('panel5-title');
  if (title) title.textContent = titles[tc] || '👤 Vos coordonnées';
}

// Valeurs propres au type de client, envoyées avec la demande
function clientDetails() {
  const v = id => document.getElementById(id)?.value?.trim() || '';
  const selText = id => { const el = document.getElementById(id); return el && el.value ? el.options[el.selectedIndex].text : ''; };
  if (state.typeClient === 'particulier') {
    return { statut_occupant: selText('c-statut') };
  }
  const out = { type_structure: selText('c-type-structure'), siret: v('c-siret'), adresse_facturation: v('c-facturation') };
  if (state.typeClient === 'collectivite') { out.service = v('c-service'); out.reference_marche = v('c-marche'); }
  return out;
}
const CLIENT_DETAIL_LABELS = { statut_occupant: 'Statut', type_structure: 'Type', siret: 'SIRET', adresse_facturation: 'Adresse de facturation', service: 'Service', reference_marche: 'Référence de marché' };

// ── SYNC DETAIL SECTIONS ──────────────────────────────────────
// Hydrocurage et curage mécanique cochés ensemble : une seule série de questions (vase et destination)
// Nombre d'étangs à faucarder : zones de faucardage retenues sur la carte, sinon étangs mesurés
// (le simulateur de l'admin impose sa valeur avec state.faucEtangsForce)
function faucEtangsCount() {
  if (state.faucEtangsForce > 0) return Math.round(state.faucEtangsForce);
  const z = (state.zones || []).filter(x => x.type === 'faucardage').length;
  if (z) return z;
  return state.zoneType === 'etangs-multiples' && state.ponds?.length ? state.ponds.length : 1;
}
// Sous-totaux par travail pour le client : quantité utile et fourchette, sans le détail des postes
// (mobilisation, déplacement, mise en tas… sont fondus dans le sous-total du travail)
function workSubtotals() {
  const nb = v => Math.round(v).toLocaleString('fr-FR');
  const rangeOf = v => {
    if (/Gratuit|Incluse/i.test(v)) return [0, 0];
    const n = (String(v).replace(/[\s\u00a0\u202f]/g, '').match(/\d+(?:[.,]\d+)?/g) || []).map(x => Number(x.replace(',', '.')));
    return n.length >= 2 ? [n[0], n[1]] : n.length ? [n[0], n[0]] : [0, 0];
  };
  const sums = {};
  (lastEstLines || []).forEach(l => { const [a, b] = rangeOf(l.val); const g = l.group || 'autre'; sums[g] = sums[g] || { min: 0, max: 0 }; sums[g].min += a; sums[g].max += b; });
  const measured = state.surface > 0;
  const surf = surfOrDefault();   // même base que le calcul quand rien n'est mesuré
  const noSurf = measured ? '' : linearKind() ? ' (linéaire non mesuré : calcul sur 100 m)' : ' (plan d\'eau non mesuré : calcul sur 5 000 m²)';
  const both = bothCurage();
  const out = [];
  const push = (g, label, detail) => { if (sums[g]) out.push({ group: g, label, detail, min: sums[g].min, max: sums[g].max }); };
  if (state.travaux.has('curage') || both) {
    const vol = Math.round(surf * 10000 * ((state.pctCurage ?? 100) / 100) * ((state.profVase ?? 0) / 100));
    push('curage', curageLabel().replace(/^\S+\s/, ''), vol ? `≈ ${nb(vol)} m³ de vase à extraire${noSurf}` : '');
  }
  if (state.travaux.has('hydrocurage') && !both) {
    const vol = Math.round(surf * 10000 * (state.epaisseurHydro || 0) / 100);
    push('hydro', 'Curage par aspiration', vol ? `≈ ${nb(vol)} m³ de vase à extraire${noSurf}` : '');
  }
  if (state.travaux.has('faucardage')) {
    const ha = state.surfFaucMesure ?? (surf * (state.pctFauc / 100));
    push('faucardage', 'Faucardage', ha ? (ha >= 1 ? `${ha.toFixed(2).replace('.', ',')} ha` : `${nb(ha * 10000)} m²`) + (state.surfFaucMesure == null ? noSurf : '') : '');
  }
  if (state.travaux.has('berges')) {
    const ty = { enrochement: 'enrochement', palplanche: 'palplanches', gabion: 'gabions', vegetal: 'génie végétal', retalutage: 'reprofilage de berge à la pelle', conseil: 'solution à définir' }[state.typeBerge] || '';
    push('berges', 'Défenses de berges', [state.lgBerges ? `${nb(state.lgBerges)} ml` : '', ty].filter(Boolean).join(' · '));
  }
  if (state.travaux.has('broyage-roseaux')) push('roseaux', 'Broyage / fauche des roseaux', state.surfBroyageRoseaux ? `${String(state.surfBroyageRoseaux).replace('.', ',')} ha` : '');
  if (state.travaux.has('broyage-forestier')) push('forestier', 'Broyage forestier', state.surfBroyageForestier ? `${String(state.surfBroyageForestier).replace('.', ',')} ha` : '');
  if (state.travaux.has('diagnostic')) push('diagnostic', 'Diagnostic et visite technique', '');
  return out;
}

function bothCurage() {
  return state.travaux.has('hydrocurage') && state.travaux.has('curage');
}
// Nom du curage affiché au client : sans méthode imposée tant qu'il n'a pas choisi
function curageLabel() { return bothCurage() ? '🏗️ Curage mécanique ou par aspiration' : '🏗️ Curage mécanique'; }

function syncDetailSections() {
  ['hydrocurage', 'curage', 'faucardage', 'berges', 'broyage-forestier', 'broyage-roseaux', 'diagnostic'].forEach(t => {
    const sec = document.getElementById('detail-' + t);
    if (sec) sec.classList.toggle('visible', state.travaux.has(t));
  });
  // Fossé : c'est un linéaire, on cure toute sa longueur → pas de « % de la surface concernée »
  const pctGrp = document.getElementById('pct-curage')?.closest('.form-group');
  const fosse = state.zoneType === 'fosse' || state.zoneType === 'riviere';
  if (pctGrp) pctGrp.hidden = fosse;
  if (fosse && state.pctCurage !== 100) {
    state.pctCurage = 100;
    const r = document.getElementById('pct-curage'), v = document.getElementById('pct-curage-val');
    if (r) r.value = 100;
    if (v) v.textContent = '100 %';
  }
  const hydroSec = document.getElementById('detail-hydrocurage');
  if (hydroSec) hydroSec.classList.toggle('visible', state.travaux.has('hydrocurage') && !bothCurage());
  const curTitle = document.querySelector('#detail-curage .detail-section-title');
  if (curTitle) curTitle.innerHTML = '<span class="ico">🏗️</span> ' + curageLabel().replace('🏗️ ', '');
  // Sync épandage sections based on current destination selections
  if (state.travaux.has('hydrocurage'))
    toggleEpandageSection('hydro', state.destinationVaseHydro === 'sur-place');
  if (state.travaux.has('curage'))
    toggleEpandageSection('curage', state.destinationVase === 'sur-place');
  applyMapModeForTravaux();
}

// Photo illustrant le type de protection choisi (rien pour « Je ne sais pas »)
const BERGE_PHOTOS = {
  enrochement: { src: 'assets/img/berge-enrochement.jpg', cap: 'Enrochement : blocs de pierre posés au pied de la berge',
                 credit: 'Photo : HomeSpot HQ, CC BY 2.0, via Wikimedia Commons' },
  palplanche:  { src: 'assets/img/defense-de-berges-palplanches-bois.jpg', cap: 'Palplanches : paroi en bois, PVC ou acier posée le long de la berge' },
  gabion:      { src: 'assets/img/berge-gabions.jpg', cap: 'Gabions : cages grillagées remplies de pierres, posées le long de la berge',
                 credit: 'Photo : Lamiot, CC BY-SA 3.0, via Wikimedia Commons' },
  vegetal:     { src: 'assets/img/berge-fascines.jpg', cap: 'Génie végétal : tressage de saules vivants qui s’enracinent et tiennent la berge',
                 credit: 'Photo : KWynn42, CC BY-SA 3.0, via Wikimedia Commons' },
  retalutage:  { src: 'assets/img/curage-mecanique-8.jpg', cap: 'Reprofilage à la pelle : berge remodelée en pente douce, sans structure' },
};
function showBergePhoto(type) {
  const fig = document.getElementById('berge-photo');
  const img = document.getElementById('berge-photo-img');
  const cap = document.getElementById('berge-photo-cap');
  const p = BERGE_PHOTOS[type];
  if (!fig || !img) return;
  if (!p || !p.src) { fig.hidden = true; img.removeAttribute('src'); return; }
  img.src = p.src; img.alt = p.cap;
  if (cap) cap.innerHTML = p.cap.replace(/[<>&]/g, '') + (p.credit ? `<small class="berge-credit">${p.credit}</small>` : '');
  fig.hidden = false;
}

// Surface à broyer : soit tracée sur la carte (la mesure donne la surface), soit une surface indicative saisie. Jamais les deux.
const SURFACE_MEASURE_IDS = {
  forestier: { slider: 'surf-broyage-forestier', disp: 'surf-broyage-forestier-val', hint: 'surf-hint', txt: 'surf-mesure', key: 'surfBroyageForestier', mesure: 'surfBroyageMesure' },
  roseaux:   { slider: 'surf-broyage-roseaux',   disp: 'surf-broyage-roseaux-val',   hint: 'surf-roseaux-hint', txt: 'surf-roseaux-mesure', key: 'surfBroyageRoseaux', mesure: 'surfRoseauxMesure' },
};
function setSurfaceMeasure(which, ha) {
  const ids = SURFACE_MEASURE_IDS[which];
  const slider = document.getElementById(ids.slider);
  const wrap = slider?.closest('.range-wrap');
  const txt = document.getElementById(ids.txt);
  const hint = document.getElementById(ids.hint);
  const disp = document.getElementById(ids.disp);
  const question = slider?.closest('.form-group');
  if (ha) {
    const v = Math.round(Math.min(1000, Math.max(0.001, ha)) * 10000) / 10000;
    state[ids.mesure] = v;
    state[ids.key] = v;
    if (slider) { slider.value = Math.round(v * 10) / 10; if (disp) disp.textContent = (Math.round(v * 10) / 10).toFixed(1) + ' ha'; }
    // Surface mesurée : plus de question à remplir, la surface figure dans le bandeau du travail
    if (question) question.hidden = true;
  } else {
    state[ids.mesure] = null;
    if (question) question.hidden = false;
    if (hint) hint.hidden = false;
    if (txt) txt.hidden = true;
    if (slider) { state[ids.key] = parseFloat(slider.value); if (disp) disp.textContent = parseFloat(slider.value).toFixed(1) + ' ha'; }
  }
  computeEstimation();
}
function setBroyageMeasure(ha) { setSurfaceMeasure('forestier', ha); }

// Surface à traiter affichée dans le bandeau du travail (quand elle est mesurée sur la carte)
function workSurfaceSuffix(secId) {
  const fmt = v => v.toFixed(2).replace('.', ',') + ' ha';
  const cfg = {
    'detail-broyage-forestier': { mesure: state.surfBroyageMesure, type: 'forestier' },
    'detail-broyage-roseaux': { mesure: state.surfRoseauxMesure, type: 'roseaux' },
    'detail-faucardage': { mesure: state.surfFaucMesure, type: 'faucardage' },
  }[secId];
  if (!cfg || cfg.mesure == null) return '';
  const n = state.zones.filter(z => z.type === cfg.type && zoneWorkSelected(cfg.type)).length;
  return ` · surface à traiter : ${fmt(cfg.mesure)}${n ? ` (${n} zone${n > 1 ? 's' : ''})` : ''}`;
}

// Longueur de berges : soit mesurée sur la carte (affichée), soit saisie au curseur. Jamais les deux.
function setBergesMeasure(dist) {
  const slider = document.getElementById('lg-berges');
  const wrap = slider?.closest('.range-wrap');
  const txt = document.getElementById('lg-mesure');
  if (dist) {
    const v = Math.min(2000, Math.max(10, Math.round(dist)));
    state.lgMesure = v;
    state.lgBerges = v;
    if (slider) slider.value = Math.min(2000, Math.max(10, Math.round(dist / 10) * 10));
    if (wrap) wrap.hidden = true;
    if (txt) { txt.hidden = false; txt.textContent = `Longueur mesurée sur la carte : ${v.toLocaleString('fr')} ml`; }
  } else {
    state.lgMesure = null;
    if (wrap) wrap.hidden = false;
    if (txt) txt.hidden = true;
    if (slider) { state.lgBerges = parseFloat(slider.value); const d = document.getElementById('lg-berges-val'); if (d) d.textContent = parseInt(slider.value).toLocaleString('fr') + ' ml'; }
  }
  computeEstimation();
}

// Zones de travail : un type par travail, une couleur par type. Plusieurs zones par type sont possibles.
const ZONE_STYLE = {
  roseaux:            { color: '#4E7D68', label: 'Broyage / fauche des roseaux', work: 'broyage-roseaux' },
  faucardage:         { color: '#2563eb', label: 'Faucardage', work: 'faucardage' },
  forestier:          { color: '#92400e', label: 'Broyage forestier', work: 'broyage-forestier' },
  'roseaux-depot':    { color: '#2F4A3F', label: 'Zone de mise en tas des roseaux', work: 'broyage-roseaux' },
  'faucardage-depot': { color: '#1e3a8a', label: "Zone d'export du faucardage", work: 'faucardage' },
};
// Une zone existe pour un travail seulement si ce travail est sélectionné (et, pour les zones d'export, si l'export est choisi)
function zoneWorkSelected(t) {
  const z = ZONE_STYLE[t];
  if (!z || !state.travaux.has(z.work)) return false;
  if (t === 'roseaux-depot') return state.sortieRoseaux === 'tas' || state.sortieRoseaux === 'export';
  if (t === 'faucardage-depot') return state.faucExport === 'export-terrain' || state.faucExport === 'reprise-terrain';
  return true;
}
const isDepotZone = t => t === 'roseaux-depot' || t === 'faucardage-depot';
// Couleur et nom affichés en haut de la question pour chaque travail
const WORK_INFO = {
  'detail-broyage-roseaux':  { label: '🌾 Broyage de roseaux', color: '#4E7D68' },
  'detail-faucardage':       { label: '🌿 Faucardage', color: '#2563eb' },
  'detail-broyage-forestier':{ label: '🌲 Broyage forestier', color: '#92400e' },
  'detail-hydrocurage':      { label: '💧 Curage par aspiration', color: '#4E7D68' },
  // Les deux méthodes cochées (problème d'envasement) : le choix nous revient, on ne laisse pas croire au client qu'il a choisi
  'detail-curage':           { get label() { return curageLabel(); }, color: '#4E7D68' },
  'detail-berges':           { label: '🪨 Défenses de berges', color: '#8DBBA5' },
  'detail-diagnostic':       { label: '🔍 Diagnostic', color: '#6b7280' },
};
// Les questions suivent l'ordre des travaux affiché à l'étape 3
function orderDetailSections() {
  const first = document.getElementById('detail-hydrocurage') || document.querySelector('.detail-section');
  if (!first) return;
  const parent = first.parentElement;
  const infoGroup = document.getElementById('infos-sup')?.closest('.form-group');
  const anchor = infoGroup && infoGroup.parentElement === parent ? infoGroup : null;
  const gridWorks = Array.from(document.querySelectorAll('.travaux-grid input[name="travaux"]')).map(i => i.value);
  const others = gridWorks.filter(w => !ZONE_WORK_ORDER.includes(w));
  [...others, ...ZONE_WORK_ORDER].forEach(w => {
    const sec = document.getElementById('detail-' + w);
    if (sec && sec.parentElement === parent) parent.insertBefore(sec, anchor);
  });
}
function zoneTypesSelected() { return Object.keys(ZONE_STYLE).filter(zoneWorkSelected); }

// Ce que la carte sert à tracer : un linéaire (berges seules), un plan d'eau (contour), ou des zones de travail
function mapKind() {
  if (bergesOnly()) return 'linear';
  // Fossé à curer : on trace sa longueur (une ligne), sa largeur est demandée sous la carte
  if (state.zoneType === 'fosse' && ['curage', 'hydrocurage', 'faucardage'].some(t => state.travaux.has(t))) return 'ditch';
  // Cours d'eau : on sélectionne une portion de rivière sur la carte (longueur), la largeur est pré-remplie
  if (state.zoneType === 'riviere' && ['curage', 'hydrocurage', 'faucardage'].some(t => state.travaux.has(t))) return 'river';
  if (state.travaux.has('hydrocurage') || state.travaux.has('curage') || state.zoneType === 'etangs-multiples') return 'pond';
  if (zoneTypesSelected().length) return 'zones';
  return 'pond';
}

// Encadré dans la question concernée : « il reste à tracer la zone d'export » + bouton qui lance le tracé
function renderExportCallouts(items) {
  document.querySelectorAll('.export-callout').forEach(el => {
    if (!items.some(i => i.key === el.dataset.key)) el.remove();
  });
  items.forEach(it => {
    if (!it.anchor) return;
    let el = document.querySelector(`.export-callout[data-key="${it.key}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = 'export-callout';
      el.dataset.key = it.key;
      el.innerHTML = `<div class="ec-text">👉 Il reste à tracer la <strong>${it.label}</strong> sur la carte.</div><button type="button" class="btn btn-primary ec-btn">🗺️ Tracer la zone sur la carte</button>`;
      el.querySelector('button').addEventListener('click', () => it.start());
      it.anchor.appendChild(el);
    } else if (el.parentElement !== it.anchor) {
      it.anchor.appendChild(el);
    }
  });
}
function showMapForZone() {
  document.getElementById('leaflet-map')?.closest('.form-group')?.classList.add('map-tools-open');
  document.getElementById('leaflet-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// Guide vers la zone d'export ou de stockage encore à tracer
function updateExportGuide() {
  const missing = zoneTypesSelected().filter(isDepotZone).find(t => !state.zones.some(z => z.type === t));
  state.guideZone = missing || null;
  renderZoneButtons();
  const grp = document.getElementById('leaflet-map')?.closest('.form-group');
  const info = document.getElementById('map-info-bar');
  if (missing) {
    grp?.classList.add('map-tools-open');
    if (info) info.innerHTML = `👉 Tracez sur la carte : <strong>${ZONE_STYLE[missing].label.toLowerCase()}</strong>`;
  } else if (info && info.innerHTML.startsWith('👉')) {
    info.innerHTML = '';
  }
  // Zone de stockage de la vase (curage ou hydrocurage, sur place) : le bouton de la question clignote tant qu'elle n'est pas tracée
  const items = [];
  if (missing) {
    const anchor = document.querySelector(missing === 'roseaux-depot' ? 'input[name="sortie-roseaux"]' : 'input[name="fauc-export"]')?.closest('.form-group');
    items.push({ key: missing, label: ZONE_STYLE[missing].label.toLowerCase(), anchor, start: () => { showMapForZone(); window._setMapMode?.('zone-' + missing); } });
  }
  [['hydro', state.travaux.has('hydrocurage') && state.destinationVaseHydro === 'sur-place' && needsStorage('hydro')],
   ['curage', state.travaux.has('curage') && state.destinationVase === 'sur-place' && needsStorage('curage')]].forEach(([type, need]) => {
    const btn = document.querySelector(`button[onclick="startEpandageDraw('${type}')"]`);
    if (btn) btn.classList.toggle('pulse-zone', !!need);
    if (need && btn) items.push({ key: type + '-storage', label: 'zone de stockage de la vase', anchor: btn.closest('.form-group'), start: () => { showMapForZone(); window.startEpandageDraw(type); } });
  });
  renderExportCallouts(items);
}
window._updateExportGuide = updateExportGuide;

function zonesSummaryText() {
  return zoneTypesSelected().map(t => {
    const list = state.zones.filter(z => z.type === t);
    if (!list.length) return null;
    const m2 = list.reduce((x, z) => x + z.areaM2, 0);
    const val = isDepotZone(t) ? `${m2.toLocaleString('fr-FR')} m²` : `${(m2 / 10000).toFixed(2).replace('.', ',')} ha`;
    const dist = isDepotZone(t) && state.exportDist?.[t] ? ` · distance ${state.exportDist[t].toLocaleString('fr-FR')} m` : '';
    return `${ZONE_STYLE[t].label} : ${val} (${list.length} zone${list.length > 1 ? 's' : ''})${dist}`;
  }).filter(Boolean).join(' ; ');
}
function accesPointText() {
  return state.accesPoint ? `${state.accesPoint.lat.toFixed(5)},${state.accesPoint.lng.toFixed(5)}` : '';
}
function accesPointLink() {
  if (!state.accesPoint) return '';
  const { lat, lng } = state.accesPoint;
  return `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lng.toFixed(5)}#map=17/${lat.toFixed(5)}/${lng.toFixed(5)}`;
}
function zonesPayloadJson() {
  return JSON.stringify({ zones: state.zones.filter(z => zoneWorkSelected(z.type)).map(z => ({ type: z.type, area_m2: z.areaM2, geojson: z.geojson })), distances_m: state.exportDist || {} });
}

// Boutons « Tracer … » regroupés par travail : la zone d'export est dans le bloc de son travail
const ZONE_GROUPS = [
  { title: '🌿 Faucardage', color: '#2563eb', types: [['faucardage', 'Zone de travail'], ['faucardage-depot', "Zone d'export"]] },
  { title: '🌲 Broyage forestier', color: '#92400e', types: [['forestier', 'Zone de travail']] },
  { title: '🌾 Broyage de roseaux', color: '#4E7D68', types: [['roseaux', 'Zone de travail'], ['roseaux-depot', 'Zone de mise en tas']] },
];
// Ordre des travaux : celui des blocs de la carte, et donc celui des questions
const ZONE_WORK_ORDER = ['faucardage', 'broyage-forestier', 'broyage-roseaux'];
function renderZoneButtons() {
  const box = document.getElementById('zone-buttons');
  if (!box) return;
  const types = zoneTypesSelected();
  box.style.display = types.length ? '' : 'none';
  box.innerHTML = ZONE_GROUPS.map(g => {
    const active = g.types.filter(([t]) => types.includes(t));
    if (!active.length) return '';
    const btns = active.map(([t, label]) =>
      `<button type="button" class="map-tab zb-btn${state.guideZone === t ? ' pulse-zone' : ''}" data-zone="${t}" style="border-color:${ZONE_STYLE[t].color}; color:${ZONE_STYLE[t].color};">➕ ${label}</button>`).join('');
    const parts = active.map(([t, label]) => {
      const list = state.zones.map((z, i) => ({ z, i })).filter(({ z }) => z.type === t);
      if (!list.length) return '';
      const total = list.reduce((x, { z }) => x + z.areaM2, 0);
      const depot = isDepotZone(t);
      const tot = depot ? `${total.toLocaleString('fr-FR')} m²` : `${(total / 10000).toFixed(2).replace('.', ',')} ha`;
      const rows = list.map(({ z, i }, n) => `<div class="zone-row" style="--zc:${ZONE_STYLE[t].color}"><span>${label} ${n + 1} · ${z.areaM2.toLocaleString('fr-FR')} m²</span><button type="button" data-zi="${i}" aria-label="Supprimer cette zone">✕</button></div>`).join('');
      const dist = depot && state.exportDist?.[t] != null ? `<div class="zb-dist">📏 Distance zone de travail → export : <strong>${state.exportDist[t].toLocaleString('fr-FR')} m</strong></div>` : '';
      return `${rows}<div class="zb-total">${depot ? 'Surface' : 'Surface mesurée'} : <strong>${tot}</strong></div>${dist}`;
    }).join('');
    return `<div class="zb-group" style="border-color:${g.color};"><div class="zb-title" style="color:${g.color};">${g.title}</div><div class="zb-btns">${btns}</div>${parts}</div>`;
  }).join('');
  box.querySelectorAll('button[data-zone]').forEach(btn => { btn.onclick = () => window._setMapMode?.('zone-' + btn.dataset.zone); });
}

// Résumé affiché dans la barre réduite de la carte
function mapSummaryText() {
  const kind = mapKind();
  const nT = (state.lineaires || []).length, tT = nT > 1 ? `${nT} tronçons · ` : '';
  if (kind === 'ditch') return state.fosseLongueurM ? `🗺️ Fossé : ${tT}${state.fosseLongueurM.toLocaleString('fr-FR')} m · Modifier` : '🗺️ Fossé à sélectionner · Sélectionner';
  if (kind === 'river') return state.fosseLongueurM ? `🗺️ Cours d'eau : ${tT}${state.fosseLongueurM.toLocaleString('fr-FR')} m · Modifier` : "🗺️ Portion de cours d'eau à sélectionner · Sélectionner";
  if (kind === 'linear') return `🗺️ Linéaire de berges${state.lgMesure ? ' : ' + state.lgMesure + ' ml' : ''} · Modifier`;
  if (kind === 'zones') {
    const list = state.zones.filter(z => zoneWorkSelected(z.type));
    if (!list.length) return '🗺️ Aucune zone tracée · Tracer';
    const ha = list.filter(z => !isDepotZone(z.type)).reduce((x, z) => x + z.areaM2, 0) / 10000;
    return `🗺️ ${list.length} zone${list.length > 1 ? 's' : ''} tracée${list.length > 1 ? 's' : ''}${ha ? ' · ' + ha.toFixed(2).replace('.', ',') + ' ha' : ''} · Modifier`;
  }
  return state.geojson ? "🗺️ Plan d'eau tracé · Modifier" : "🗺️ Plan d'eau à tracer · Tracer";
}

// Surface de faucardage mesurée (remplace le % de couverture)
function setFaucMeasure(ha) {
  const pct = document.getElementById('pct-fauc');
  const group = pct?.closest('.form-group');
  const hint = document.getElementById('fauc-mesure');
  if (ha) {
    state.surfFaucMesure = Math.round(ha * 10000) / 10000;
    if (group) group.hidden = true;
    if (hint) { hint.hidden = false; hint.textContent = `Surface mesurée sur la carte : ${ha.toFixed(2).replace('.', ',')} ha`; }
  } else {
    state.surfFaucMesure = null;
    if (group) group.hidden = false;
    if (hint) hint.hidden = true;
  }
  computeEstimation();
}

// Affichage de la carte selon les travaux : libellé, bouton de surface ou de linéaire, zones
function applyMapModeForTravaux() {
  const kind = mapKind();
  const grp = document.getElementById('leaflet-map')?.closest('.form-group');
  const titles = {
    linear: '🗺️ Tracez le linéaire de vos berges',
    pond: zoneTypesSelected().length ? "🗺️ Sélectionnez votre plan d'eau et tracez vos zones de travail" : "🗺️ Sélectionnez ou tracez votre plan d'eau",
    zones: '🗺️ Tracez vos zones de travail',
    ditch: '🗺️ Sélectionnez ou tracez votre fossé',
    river: "🗺️ Sélectionnez la portion de cours d'eau",
  };
  if (grp) {
    grp.classList.toggle('map-linear-only', kind === 'linear');
    grp.classList.toggle('map-zones-only', kind === 'zones');
    const lbl = grp.querySelector(':scope > label');
    if (lbl) lbl.textContent = titles[kind];
    const ins = grp.querySelector('.map-instruction');
    if (ins) {
      if (!ins.dataset.orig) ins.dataset.orig = ins.innerHTML;
      ins.innerHTML = kind === 'ditch'
        ? "<strong>Fossé en trait bleu ?</strong> Cliquez dessus : une portion de 100 m se sélectionne, faites glisser ses poignées pour l'ajuster. <strong>Fossé non affiché ?</strong> Cliquez directement sur la carte le long du fossé, point après point, puis « Terminer le tracé ». Ajoutez autant de tronçons que nécessaire, puis indiquez la largeur : la surface se calcule toute seule."
        : kind === 'river'
        ? "<strong>Cliquez sur le cours d'eau</strong> (trait bleu) à l'endroit des travaux : une portion de 100 m se sélectionne. <strong>Faites glisser les deux poignées</strong> le long de la rivière pour l'agrandir ou la réduire. La longueur et la surface se calculent toutes seules."
        : ins.dataset.orig;
    }
    renderFosseBox(kind === 'ditch' || kind === 'river');
  }
  const btnBerges = document.getElementById('btn-draw-berges');
  if (btnBerges) btnBerges.style.display = state.travaux.has('berges') ? '' : 'none';
  window._syncBergesHint?.();
  // Surface / périmètre du contour ne concernent que le plan d'eau
  const surfRow = document.getElementById('surface')?.closest('.form-row');
  if (surfRow) surfRow.hidden = kind !== 'pond';
  renderZoneButtons();
  window._zonesRefresh?.();
  updateExportGuide();
  window._renderLegend?.();
  if (kind === 'linear') window._setMapMode?.('berges');
  else if (kind === 'ditch' || kind === 'river') window._setMapMode?.('river');
  else if (kind === 'pond') window._setMapMode?.('surface');
  else window._setMapMode?.('none');
}

// ── FOSSÉ : longueur tracée × largeur saisie = surface à curer ──
function renderFosseBox(show) {
  let box = document.getElementById('fosse-box');
  const mapBox = document.getElementById('leaflet-map')?.closest('.map-container');
  if (!box && show && mapBox) {
    box = document.createElement('div');
    box.id = 'fosse-box';
    box.className = 'fosse-box';
    box.innerHTML = `<div class="lin-list" id="lin-list" hidden></div><label for="fosse-largeur" id="fosse-largeur-lbl">Largeur moyenne du fossé (au niveau de l'eau)</label>
      <div class="fosse-row"><input type="number" id="fosse-largeur" min="0.5" max="200" step="0.5" value="${state.fosseLargeurM || 2}"><span>m</span>
      <span class="fosse-res" id="fosse-res"></span></div><p class="fosse-hint" id="fosse-hint" hidden></p>`;
    mapBox.after(box);
    box.querySelector('input').addEventListener('input', e => { state.fosseLargeurM = Math.max(0, parseFloat(e.target.value) || 0); state.fosseLargeurSaisie = true; applyFosseSurface(); });
  }
  if (box) {
    box.hidden = !show;
    const river = mapKind() === 'river';
    const lbl = box.querySelector('#fosse-largeur-lbl');
    if (lbl) lbl.textContent = river ? "Largeur moyenne du cours d'eau (au niveau de l'eau, pour tous les tronçons)" : "Largeur moyenne du fossé (au niveau de l'eau, pour tous les tronçons)";
  }
  if (show) applyFosseSurface();
}
function applyFosseSurface() {
  const L_ = state.fosseLongueurM || 0, l = state.fosseLargeurM || 2;
  const res = document.getElementById('fosse-res');
  if (!L_) {
    if (res) res.textContent = mapKind() === 'river' ? "Cliquez sur le cours d'eau pour calculer la surface." : 'Sélectionnez ou tracez le fossé sur la carte pour calculer la surface.';
    if (linearKind() && state.surface) { state.surface = 0; computeEstimation(); }
    return;
  }
  const m2 = Math.round(L_ * l);
  state.surface = m2 / 10000;
  state.perimetre = Math.round(L_);
  const surfEl = document.getElementById('surface');
  if (surfEl) surfEl.value = m2;
  if (res) res.innerHTML = `${L_.toLocaleString('fr-FR')} m × ${String(l).replace('.', ',')} m = <strong>${m2.toLocaleString('fr-FR')} m²</strong>`;
  computeEstimation();
}

// Défenses de berges seules : on trace un linéaire (longueur), pas une surface
// Fossé ou cours d'eau : un linéaire (longueur × largeur), pas un plan d'eau
function linearKind() { const k = mapKind(); return k === 'ditch' || k === 'river'; }
// Surface servant au calcul : mesurée, sinon une base par défaut (100 m de linéaire, ou un plan d'eau de 5 000 m²)
function surfOrDefault() {
  if (state.surface > 0) return state.surface;
  return linearKind() ? 100 * (state.fosseLargeurM || 2) / 10000 : 0.5;
}

function bergesOnly() {
  return state.travaux.has('berges') && [...state.travaux].every(t => t === 'berges');
}


// ── COMPARATIF CURAGE ─────────────────────────────────────────
function updateCurageCompare() {
  // Comparatif détaillé retiré : une seule phrase, la méthode est choisie par nos soins
  const el = document.getElementById('curage-compare');
  if (el) el.style.display = 'none';
  const block = document.getElementById('detail-curage');
  let note = document.getElementById('curage-both-note');
  if (!note && block) {
    note = document.createElement('div');
    note.id = 'curage-both-note';
    note.style.cssText = 'background:#f0faf4;border:1px solid #C5DDD1;border-radius:12px;padding:.8rem 1rem;font-size:.9rem;color:#2F4A3F;margin-bottom:1rem;';
    note.textContent = 'Curage mécanique ou par aspiration : répondez une seule fois. Nous choisirons la méthode la plus adaptée à votre étang.';
    block.prepend(note);
  }
  if (note) note.hidden = !bothCurage();
}

// ── TRAVAUX CHECKBOXES ────────────────────────────────────────
document.querySelectorAll('input[name="travaux"]').forEach(cb => {
  cb.addEventListener('change', () => {
    if (cb.checked) state.travaux.add(cb.value);
    else state.travaux.delete(cb.value);
    updateCurageCompare();
    computeEstimation();
  });
});

// ── RANGE SLIDERS ─────────────────────────────────────────────
function bindRange(id, stateKey, displayId, fmt) {
  const el = document.getElementById(id);
  const disp = document.getElementById(displayId);
  if (!el || !disp) return;
  el.addEventListener('input', () => {
    state[stateKey] = parseFloat(el.value);
    disp.textContent = fmt(el.value);
    computeEstimation();
  });
}

bindRange('ep-hydrocurage',         'epaisseurHydro',        'ep-hydrocurage-val',        v => parseInt(v) + ' cm');
bindRange('dist-depot-hydro',       'distanceDepotHydro',    'dist-depot-hydro-val',      v => parseInt(v) + ' m');
bindRange('prof-vase',              'profVase',               'prof-vase-val',               v => v + ' cm');
bindRange('pct-curage',             'pctCurage',              'pct-curage-val',              v => v + ' %');
bindRange('pct-fauc',               'pctFauc',                'pct-fauc-val',                v => v + ' %');
bindRange('lg-berges',              'lgBerges',               'lg-berges-val',               v => parseInt(v).toLocaleString('fr') + ' ml');
bindRange('surf-broyage-forestier', 'surfBroyageForestier',   'surf-broyage-forestier-val',  v => parseFloat(v).toFixed(1) + ' ha');
bindRange('surf-broyage-roseaux',   'surfBroyageRoseaux',     'surf-broyage-roseaux-val',    v => parseFloat(v).toFixed(1) + ' ha');

// ── INPUTS ────────────────────────────────────────────────────
function bindInput(id, stateKey, parse) {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('input', () => {
    state[stateKey] = parse(el.value);
    computeEstimation();
  });
}
function updateSurfaceHint(m2) {
  const hint = document.getElementById('surface-hint');
  if (!hint || !m2) return;
  const m2fmt = Math.round(m2).toLocaleString('fr');
  const hafmt = (m2 / 10000).toLocaleString('fr', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  if (m2 < 10000) {
    hint.textContent = `${m2fmt} m² (${hafmt} ha) · modifiable manuellement`;
  } else {
    hint.textContent = `${hafmt} ha (${m2fmt} m²) · modifiable manuellement`;
  }
}

bindInput('surface',   'surface',   v => (parseFloat(v) || 0) / 10000);
const surfInputEl = document.getElementById('surface');
if (surfInputEl) surfInputEl.addEventListener('input', () => updateSurfaceHint(parseFloat(surfInputEl.value) || 0));
bindInput('perimetre', 'perimetre', v => parseFloat(v) || 0);
bindInput('infos-sup', 'infosSup',  v => v);

document.querySelectorAll('input[name="zone-type"]').forEach(r => {
  r.addEventListener('change', () => {
    state.zoneType = r.value;
    syncDetailSections();
    applyMapModeForTravaux();
    const wrap = document.getElementById('autre-description-wrap');
    if (wrap) wrap.style.display = r.value === 'autre' ? '' : 'none';
  });
});

document.querySelectorAll('input[name="type-client"]').forEach(r => {
  r.addEventListener('change', () => {
    state.typeClient = r.value;
    updatePanel5Fields();
    computeEstimation();
  });
});

const accesEl = document.getElementById('acces');
if (accesEl) accesEl.addEventListener('change', () => { state.acces = accesEl.value || 'moyen'; computeEstimation(); });

const destVaseEl = document.getElementById('destination-vase');
if (destVaseEl) destVaseEl.addEventListener('change', () => {
  state.destinationVase = destVaseEl.value;
  toggleEpandageSection('curage', destVaseEl.value === 'sur-place');
  const noneCurage = document.getElementById('dest-curage-none');
  if (noneCurage) noneCurage.hidden = destVaseEl.value !== 'none';
  computeEstimation();
});

document.querySelectorAll('input[name="dest-vase-hydro"]').forEach(r => {
  r.addEventListener('change', () => {
    state.destinationVaseHydro = r.value;
    const stockDetails = document.getElementById('hydro-stock-details');
    if (stockDetails) stockDetails.style.display = r.value === 'sur-place' ? '' : 'none';
    const noneHydro = document.getElementById('dest-hydro-none');
    if (noneHydro) noneHydro.hidden = r.value !== 'none';
    toggleEpandageSection('hydro', r.value === 'sur-place');
    computeEstimation();
  });
});

const natureTerrainEl = document.getElementById('nature-terrain-hydro');
if (natureTerrainEl) natureTerrainEl.addEventListener('change', () => { state.natureTerrainHydro = natureTerrainEl.value; });

document.querySelectorAll('input[name="fauc-export"]').forEach(r => {
  r.addEventListener('change', () => { state.faucExport = r.value; applyMapModeForTravaux(); computeEstimation(); });
});

const jussieEl = document.getElementById('fauc-jussie');
if (jussieEl) jussieEl.addEventListener('change', () => { state.faucJussie = jussieEl.checked; computeEstimation(); });

document.querySelectorAll('input[name="type-berge"]').forEach(r => {
  r.addEventListener('change', () => { state.typeBerge = r.value; showBergePhoto(r.value); computeEstimation(); });
});

document.querySelectorAll('input[name="densite-broyage"]').forEach(r => {
  r.addEventListener('change', () => { state.densiteBroyage = r.value; computeEstimation(); });
});

document.querySelectorAll('input[name="sortie-roseaux"]').forEach(r => {
  r.addEventListener('change', () => { state.sortieRoseaux = r.value; state.avecRamassage = r.value !== 'broyage'; applyMapModeForTravaux(); computeEstimation(); });
});

// ── CALCUL ESTIMATION ─────────────────────────────────────────
// ── DÉPLACEMENT : mobilisation indexée sur la distance au dépôt de Tortefontaine ──
// Hypothèses de départ, à valider dans l'admin (tarifs « Déplacement »).
const DEPOT_POS = { lat: 50.317867, lng: 1.915533 };
const DEPLACEMENT_DEF = {
  routeFactor: 1.3,                  // distance par la route ≈ 1,3 × distance à vol d'oiseau
  franchiseKm: 50,                   // pas de facturation dans un rayon de 50 km
  tarifKm: { min: 1.8, max: 2.5 },   // € HT par km (aller-retour compté)
};
function haversineKm(a, b) {
  const R = 6371, toRad = x => x * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// Distance à vol d'oiseau du chantier au dépôt : adresse saisie, sinon contour tracé
function distanceDepotKm() {
  if (state.chantierKm != null) return state.chantierKm; // utilisé par l'audit des prix
  const p = selectedCoords ? { lat: selectedCoords[1], lng: selectedCoords[0] } : (state.lat ? { lat: state.lat, lng: state.lng } : null);
  return p ? haversineKm(DEPOT_POS, p) : 0;
}
function deplacementCost() {
  const p = { ...DEPLACEMENT_DEF, ...(TARIFS.deplacement || {}), tarifKm: { ...DEPLACEMENT_DEF.tarifKm, ...((TARIFS.deplacement || {}).tarifKm || {}) } };
  const km = distanceDepotKm();
  const billKm = Math.max(0, km * p.routeFactor - p.franchiseKm);
  return { km: Math.round(km * p.routeFactor), billKm, min: billKm * 2 * p.tarifKm.min, max: billKm * 2 * p.tarifKm.max };
}

// ── EXPORT DES MATIÈRES : volume, camions et coût ──
// Hypothèses de départ, à valider dans l'admin (tarifs « Export »).
const EXPORT_DEF = {
  volumeParHa: { roseaux: 80, faucardage: 60 },   // m³ de matière coupée par hectare (volume foisonné)
  camionM3: 20,                                   // capacité d'un camion benne (m³)
  tauxManutentionM3H: 30,                         // m³ chargés ou mis en tas par heure
  tauxHoraire: { min: 75, max: 95 },              // € HT / h, pelle et chauffeur
  coutRotation: { min: 150, max: 220 },           // € HT par rotation de camion (aller-retour, chargement exclu)
  depotM3: { min: 12, max: 20 },                  // € HT / m³ de dépôt en filière
};
function exportParams() {
  const e = TARIFS.export || {};
  return { ...EXPORT_DEF, ...e,
    volumeParHa: { ...EXPORT_DEF.volumeParHa, ...(e.volumeParHa || {}) },
    tauxHoraire: { ...EXPORT_DEF.tauxHoraire, ...(e.tauxHoraire || {}) },
    coutRotation: { ...EXPORT_DEF.coutRotation, ...(e.coutRotation || {}) },
    depotM3: { ...EXPORT_DEF.depotM3, ...(e.depotM3 || {}) } };
}
// mode 'tas' : mise en tas sur place (manutention seule) ; mode 'total' : manutention + transport + dépôt
function exportCost(volM3, mode) {
  const p = exportParams();
  const rot = Math.ceil(volM3 / p.camionM3);
  const hand = { min: volM3 / p.tauxManutentionM3H * p.tauxHoraire.min, max: volM3 / p.tauxManutentionM3H * p.tauxHoraire.max };
  if (mode !== 'total') return { volM3, rot, hand, trans: { min: 0, max: 0 }, dep: { min: 0, max: 0 } };
  const trans = { min: rot * p.coutRotation.min, max: rot * p.coutRotation.max };
  const dep = { min: volM3 * p.depotM3.min, max: volM3 * p.depotM3.max };
  return { volM3, rot, hand, trans, dep };
}
function accMod(t, acces) {
  if (acces === 'difficile') return 1 + (t.difficile || 0) / 100;
  if (acces === 'moyen')     return 1 + (t.moyen     || 0) / 100;
  return 1;
}

// Sacs filtrants : nombre à prévoir pour un volume de vase (usage interne : fiche de demande et simulateur)
let lastEstSacs = null;
// Bassin de décantation creusé à la pelle (hydrocurage, stockage sur un terrain)
// HYPOTHÈSES à valider : mobilisation pelle, tarif pelle/h, volume du bassin par rapport à la vase
const BASSIN_DEF = { mobilisation: { min: 600, max: 1200 }, tauxPelleH: { min: 75, max: 95 }, volumeFacteur: 1 };
let lastEstBassin = null;
function bassinEstimate(volHydroM3) {
  const b = { ...BASSIN_DEF, ...((TARIFS.hydrocurage || {}).bassin || {}) };
  const rd = (TARIFS.temps?.rendements || {}).bassin || {};
  const rMin = rd.jourMin ?? rd.jour ?? 100, rMax = rd.jourMax ?? rMin;   // m³ par journée
  const j = TARIFS.temps?.heuresJour || 7;
  const vB = Math.round(volHydroM3 * b.volumeFacteur);
  const hMin = rMax > 0 ? vB / rMax * j : 0;   // meilleur cas : rendement maxi
  const hMax = rMin > 0 ? vB / rMin * j : 0;
  return { vB, hMin, hMax, mob: b.mobilisation,
    cost: { min: hMin * b.tauxPelleH.min, max: hMax * b.tauxPelleH.max } };
}
// Tubes géotextiles (hydrocurage) : devis 2021 (1 100 € HT le tube, 225 € HT le transport de 6 tubes), indexé.
// volumeFiltrePct : volume de vase après filtration, en % du volume en place (choix de l'équipe : 30 %)
const SAC_DEF = { longueurM: 10, perimetreM: 10, remplissagePct: 100, prixTube: 1100, transportLot: 225, lot: 6, indexation: 1.14, volumeFiltrePct: 30 };
function sacParams() {
  const h = (TARIFS.hydrocurage || {}).sacFiltrant || {};
  return { ...SAC_DEF, ...h };
}
function sacsEstimate(volM3) {
  const sf = sacParams();
  const L = sf.longueurM, P = sf.perimetreM;
  const volTube = P * P / (4 * Math.PI) * L * sf.remplissagePct / 100;   // capacité utile d'un tube (section circulaire)
  const ratio = sf.volumeFiltrePct / 100;                                // volume après filtration / volume en place
  const volFiltre = volM3 * ratio;
  const n = volFiltre > 0 ? Math.ceil(volFiltre / volTube) : 0;
  const coutTube = (sf.prixTube + sf.transportLot / sf.lot) * sf.indexation;   // tube + part de transport
  return {
    n, volM3: Math.round(volM3), volFiltreM3: Math.round(volFiltre), reductionPct: Math.round(ratio * 100),
    volParSac: Math.round(volTube * 10) / 10, capaciteM3: Math.round(n * volTube), geotextileM2: Math.round(n * P * L),
    longueurM: L, circonferenceM: P, coutTube: Math.round(coutTube),
    cout: n > 0 ? { min: n * coutTube, max: n * coutTube } : null,
  };
}

// ── PRIX À LA JOURNÉE ─────────────────────────────────────────
// Prix des travaux = jours de travail (quantité ÷ rendement moyen par jour) × prix de la journée du profil.
// Le client ne voit qu'une fourchette globale. Réglages dans l'admin (grille : « Prix de journée », rendements).
const JOURNEE_DEF = {
  actif: true,
  particulier:   { min: 750,  max: 2000 },   // TTC : fourchette large pour ne pas surprendre
  professionnel: { min: 1000, max: 2700 },   // HT : fourchette élargie comme celle du particulier
  minJours: 0.5,                             // au moins une demi-journée de travail facturée
  densite: { legere: 0.75, moyenne: 1, dense: 1.4 },   // broyage forestier : temps selon la densité
};
const RENDEMENT_DEF = { hydro: 150, curage: 100, faucSans: 0.5, faucRamassage: 0.4, broyageSans: 0.6, broyageRamassage: 0.4, forestier: 0.6, retalutage: 84 };
function journeeCfg() {
  const j = TARIFS.journee || {};
  const pro = { ...JOURNEE_DEF.professionnel, ...(j.professionnel || {}) };
  return {
    actif: j.actif !== false,
    particulier: { ...JOURNEE_DEF.particulier, ...(j.particulier || {}) },
    professionnel: pro,
    collectivite: j.collectivite?.max > 0 ? j.collectivite : { min: pro.min * 1.1, max: pro.max * 1.1 },
    association: j.association?.max > 0 ? j.association : pro,
    minJours: j.minJours ?? JOURNEE_DEF.minJours,
    densite: { ...JOURNEE_DEF.densite, ...(j.densite || {}) },
  };
}
// Rendement moyen par journée (milieu de la fourchette saisie dans l'admin)
function rendMoyen(key) {
  const r = (TARIFS.temps?.rendements || {})[key] || {};
  const a = r.jourMin > 0 ? r.jourMin : (r.jour > 0 ? r.jour : RENDEMENT_DEF[key]);
  const b = r.jourMax > 0 ? r.jourMax : a;
  return (a + b) / 2;
}
// Prix d'une quantité au temps passé ; null si le mode journée est coupé (anciens prix unitaires)
function prixJournee(qty, rendKey, mult = 1) {
  const J = journeeCfg();
  if (!J.actif) return null;
  const r = rendMoyen(rendKey);
  if (!(r > 0)) return null;
  const rate = J[state.typeClient] || J.particulier;
  const jours = Math.max(J.minJours, (qty / r) * mult);
  return { min: jours * rate.min, max: jours * rate.max, jours };
}

function computeEstimation() {
  lastEstSacs = null;
  lastEstBassin = null;
  const acces = state.acces || 'moyen';
  const lines = [];
  let totalMin = 0, totalMax = 0;
  let hasTravaux = false;
  let curGroup = null; // travail en cours de calcul : sert à regrouper les lignes
  // Frais communs (mobilisation, déplacement, bassin, sacs, export, mise à l'eau) : montants HT de la grille.
  // Seuls les particuliers voient des prix TTC : on y ajoute la TVA (associations alignées sur les pros, en HT).
  // Les prix des prestations, eux, sont saisis par profil.
  const kTva = state.typeClient === 'particulier' ? 1.2 : 1;

  function addMobi(t) {
    if (!t?.mobilisation) return;
    totalMin += t.mobilisation.min * kTva;
    totalMax += t.mobilisation.max * kTva;
    lines.push({ group: curGroup, label: 'Mobilisation du matériel', val: fmtRange(t.mobilisation.min * kTva, t.mobilisation.max * kTva) });
    const dep = deplacementCost();
    if (dep.billKm > 0) {
      totalMin += dep.min * kTva; totalMax += dep.max * kTva;
      lines.push({ group: curGroup, label: `Déplacement depuis Tortefontaine (≈ ${dep.km.toLocaleString('fr-FR')} km de route, aller-retour)`, val: fmtRange(dep.min * kTva, dep.max * kTva) });
    }
  }

  const tc_ = svc => TARIFS[svc][state.typeClient] ?? TARIFS[svc].particulier;

  // Hydrocurage et curage mécanique : une seule estimation (fourchette des deux méthodes)
  let curageAlt = null;
  // HYDROCURAGE
  if (state.travaux.has('hydrocurage')) {
    hasTravaux = true; curGroup = 'hydro';
    const t = TARIFS.hydrocurage;
    const tc = tc_('hydrocurage');
    if (!bothCurage()) addMobi(t);
    // Deux méthodes proposées : même volume que le curage mécanique (part de surface à curer comprise)
    const surfM2 = surfOrDefault() * 10000 * (bothCurage() ? (state.pctCurage ?? 100) / 100 : 1);
    const epaisseur = bothCurage() ? state.profVase : state.epaisseurHydro;
    const vol = Math.max(1, Math.round(surfM2 * (epaisseur / 100)));
    const m = accMod(t, acces);
    const pj = prixJournee(vol, 'hydro');
    let cMin = (pj ? pj.min : vol * tc.base.min) * m;
    let cMax = (pj ? pj.max : vol * tc.base.max) * m;
    const destHydro = bothCurage() ? state.destinationVase : state.destinationVaseHydro;
    if (destHydro === 'evacuation' && tc.evacuation) {
      cMin += vol * tc.evacuation.min;
      cMax += vol * tc.evacuation.max;
    }
    if (bothCurage()) {
      curageAlt = { min: cMin, max: cMax };
    } else {
      totalMin += cMin; totalMax += cMax;
      // Deux postes séparés : le curage, puis l'évacuation si elle est demandée
      const evacMin = destHydro === 'evacuation' && tc.evacuation ? vol * tc.evacuation.min : 0;
      const evacMax = destHydro === 'evacuation' && tc.evacuation ? vol * tc.evacuation.max : 0;
      lines.push({ group: curGroup, label: `Curage par aspiration (${vol.toLocaleString('fr')} m³)`, val: fmtRange(cMin - evacMin, cMax - evacMax) });
      if (evacMax > 0) lines.push({ group: curGroup, label: `Évacuation de la vase par nos soins (${vol.toLocaleString('fr')} m³)`, val: fmtRange(evacMin, evacMax) });
      // Bassin de décantation : systématique quand la vase est stockée sur un terrain
      if (destHydro === 'sur-place' && STOCK_TERRAIN.includes(state.stockTypeHydro)) {
        const bs = bassinEstimate(vol);
        lastEstBassin = bs;
        const fH = h => (Math.round(h * 10) / 10).toString().replace('.', ',');
        const bm = { min: bs.mob.min * kTva, max: bs.mob.max * kTva }, bc = { min: bs.cost.min * kTva, max: bs.cost.max * kTva };
        lines.push({ group: curGroup, label: 'Mobilisation pelle (bassin de décantation)', val: fmtRange(bm.min, bm.max) });
        lines.push({ group: curGroup, label: `Création du bassin de décantation à la pelle (≈ ${bs.vB.toLocaleString('fr')} m³ · ${fH(bs.hMin)} à ${fH(bs.hMax)} h de pelle)`, val: fmtRange(bc.min, bc.max) });
        // Remise à plat de la parcelle une fois la vase sèche : même temps de pelle que la création du bassin
        lines.push({ group: curGroup, label: `Remise à plat de la parcelle de stockage à la pelle (${fH(bs.hMin)} à ${fH(bs.hMax)} h de pelle)`, val: fmtRange(bc.min, bc.max) });
        totalMin += bm.min + 2 * bc.min; totalMax += bm.max + 2 * bc.max;
      }
      if (destHydro === 'none') lines.push({ group: curGroup, label: 'Devenir de la vase (pas de surface de stockage) : sacs filtrants ou évacuation, à définir ensemble', val: 'Sur devis' });
      if (destHydro === 'sur-place' && state.stockTypeHydro === 'sac') {
        const sa = sacsEstimate(vol);
        lastEstSacs = Object.assign(lastEstSacs || {}, { hydro: sa });
        lines.push({ group: curGroup, label: 'Sac filtrant (surcoût, en cas de manque de place)', val: sa.cout ? (sa.cout.min === sa.cout.max ? Math.round(sa.cout.min * kTva).toLocaleString('fr') + ' €' : fmtRange(sa.cout.min * kTva, sa.cout.max * kTva)) : 'Sur devis' });
        if (sa.cout) { totalMin += sa.cout.min * kTva; totalMax += sa.cout.max * kTva; }
      }
    }
  }

  // CURAGE MÉCANIQUE
  if (state.travaux.has('curage')) {
    hasTravaux = true; curGroup = 'curage';
    const t = TARIFS.curage;
    const tc = tc_('curage');
    addMobi(t);
    const surf = surfOrDefault();
    const surfM2 = surf * 10000 * (state.pctCurage / 100);
    const profM = state.profVase / 100;
    const volM3 = surfM2 * profM;
    const m = accMod(t, acces);
    const pj = prixJournee(volM3, 'curage');
    let cMin = (pj ? pj.min : volM3 * tc.base.min) * m;
    let cMax = (pj ? pj.max : volM3 * tc.base.max) * m;
    if ((state.destinationVase === 'evacuation' || state.destinationVase === 'valorisation') && tc.evacuation) {
      cMin += volM3 * tc.evacuation.min;
      cMax += volM3 * tc.evacuation.max;
    }
    if (curageAlt) {
      const minAll = Math.min(curageAlt.min, cMin), maxAll = Math.max(curageAlt.max, cMax);
      totalMin += minAll; totalMax += maxAll;
      lines.push({ group: curGroup, label: `Curage de l'étang (~${Math.round(volM3).toLocaleString('fr')} m³, méthode choisie par nos soins)`, val: fmtRange(minAll, maxAll) });
    } else {
      totalMin += cMin; totalMax += cMax;
      // Deux postes séparés, comme pour l'aspiration : le curage, puis l'évacuation si elle est demandée
      const ev = (state.destinationVase === 'evacuation' || state.destinationVase === 'valorisation') && tc.evacuation;
      const eMin = ev ? volM3 * tc.evacuation.min : 0, eMax = ev ? volM3 * tc.evacuation.max : 0;
      lines.push({ group: curGroup, label: `Curage mécanique (~${Math.round(volM3).toLocaleString('fr')} m³)`, val: fmtRange(cMin - eMin, cMax - eMax) });
      if (eMax > 0) lines.push({ group: curGroup, label: `${state.destinationVase === 'valorisation' ? 'Valorisation de la vase (transport)' : 'Évacuation de la vase par nos soins'} (~${Math.round(volM3).toLocaleString('fr')} m³)`, val: fmtRange(eMin, eMax) });
    }
    if (state.destinationVase === 'none') lines.push({ group: curGroup, label: 'Devenir de la vase (pas de surface de stockage) : sacs filtrants ou évacuation, à définir ensemble', val: 'Sur devis' });
    if (state.destinationVase === 'sur-place' && state.stockTypeCurage === 'sac') {
      const sa = sacsEstimate(volM3);
      lastEstSacs = Object.assign(lastEstSacs || {}, { curage: sa });
      lines.push({ group: curGroup, label: 'Sac filtrant (surcoût, en cas de manque de place)', val: sa.cout ? (sa.cout.min === sa.cout.max ? Math.round(sa.cout.min * kTva).toLocaleString('fr') + ' €' : fmtRange(sa.cout.min * kTva, sa.cout.max * kTva)) : 'Sur devis' });
      if (sa.cout) { totalMin += sa.cout.min * kTva; totalMax += sa.cout.max * kTva; }
    }
  }

  // FAUCARDAGE
  if (state.travaux.has('faucardage')) {
    hasTravaux = true; curGroup = 'faucardage';
    const t = TARIFS.faucardage;
    const tc = tc_('faucardage');
    addMobi(t);
    const surf = state.surfFaucMesure ?? (surfOrDefault() * (state.pctFauc / 100));
    const m = accMod(t, acces);
    // Avec ramassage de la végétation : la faucardeuse avance environ trois fois moins vite → majoration (%)
    const ramF = !!state.faucExport && state.faucExport !== 'sur-place';
    const kRam = ramF ? 1 + (t.ramassage || 0) / 100 : 1;
    // Au temps passé : le ramassage est compté par son propre rendement (plus lent), pas par une majoration
    const pjF = prixJournee(surf, ramF ? 'faucRamassage' : 'faucSans');
    const bMin = pjF ? pjF.min * m : surf * tc.base.min * m * kRam;
    const bMax = pjF ? pjF.max * m : surf * tc.base.max * m * kRam;
    totalMin += bMin; totalMax += bMax;
    lines.push({ group: curGroup, label: `Faucardage${ramF ? ' avec ramassage' : ''} (~${surf.toFixed(2)} ha)`, val: fmtRange(bMin, bMax) });
    // Plusieurs étangs : une mise à l'eau de la faucardeuse par étang en plus du premier, au taux horaire
    const nEtangs = faucEtangsCount();
    if (nEtangs > 1) {
      const tp = TARIFS.temps || {};
      const th = { min: 100, max: 125, ...(tp.tauxHoraire || {}) };
      const hEau = (nEtangs - 1) * (tp.miseEauH ?? 1);
      // Au temps passé : heures de mise à l'eau au prix de la journée ; sinon au taux horaire (HT, TVA ajoutée)
      const J = journeeCfg(), jr = J[state.typeClient] || J.particulier, hJ = tp.heuresJour || 7;
      const eMin = J.actif ? hEau / hJ * jr.min : hEau * th.min * kTva;
      const eMax = J.actif ? hEau / hJ * jr.max : hEau * th.max * kTva;
      totalMin += eMin; totalMax += eMax;
      const fH = h => (Math.round(h * 10) / 10).toString().replace('.', ',');
      lines.push({ group: curGroup, label: `Mise à l'eau de la faucardeuse sur ${nEtangs - 1} étang${nEtangs > 2 ? 's' : ''} de plus (≈ ${fH(hEau)} h)`, val: fmtRange(eMin, eMax) });
    }
    if (state.faucExport === 'export-terrain' || state.faucExport === 'reprise-terrain' || state.faucExport === 'export-complet') {
      const vol = surf * exportParams().volumeParHa.faucardage;
      const ec = exportCost(vol, state.faucExport === 'export-complet' ? 'total' : 'tas');
      if (state.faucExport === 'export-terrain' || state.faucExport === 'reprise-terrain') {
        // Reprise : deux manipulations (depuis les berges, puis mise en tas ailleurs sur le terrain)
        const k = state.faucExport === 'reprise-terrain' ? 2 : 1;
        const kk = k * kTva;
        totalMin += ec.hand.min * kk; totalMax += ec.hand.max * kk;
        const lbl = k === 2 ? 'Reprise depuis les berges et mise en tas sur un autre point du terrain' : 'Mise en tas sur un point du terrain';
        lines.push({ group: curGroup, label: `${lbl} (≈ ${Math.round(vol).toLocaleString('fr')} m³)`, val: fmtRange(ec.hand.min * kk, ec.hand.max * kk) });
      } else {
        totalMin += (ec.hand.min + ec.trans.min + ec.dep.min) * kTva; totalMax += (ec.hand.max + ec.trans.max + ec.dep.max) * kTva;
        lines.push({ group: curGroup, label: `Chargement et mise en tas (≈ ${Math.round(vol).toLocaleString('fr')} m³)`, val: fmtRange(ec.hand.min * kTva, ec.hand.max * kTva) });
        lines.push({ group: curGroup, label: `Transport : ${ec.rot} camion${ec.rot > 1 ? 's' : ''} de ${exportParams().camionM3} m³`, val: fmtRange(ec.trans.min * kTva, ec.trans.max * kTva) });
        lines.push({ group: curGroup, label: `Dépôt en filière (≈ ${Math.round(vol).toLocaleString('fr')} m³)`, val: fmtRange(ec.dep.min * kTva, ec.dep.max * kTva) });
      }
    }
  }

  // DÉFENSES DE BERGES
  if (state.travaux.has('berges')) {
    hasTravaux = true; curGroup = 'berges';
    const t = TARIFS.berges;
    const tc = tc_('berges');
    // Reprofilage, enrochement ou gabions avec un curage mécanique : même pelle, déjà sur place → pas de 2e mobilisation
    if (['retalutage', 'enrochement', 'gabion'].includes(state.typeBerge) && state.travaux.has('curage')) {
      lines.push({ group: curGroup, label: 'Mobilisation : pelle déjà sur place pour le curage', val: 'Incluse' });
    } else addMobi(t);
    let tp = tc[state.typeBerge] || tc.conseil;
    // Prix non renseigné pour ce profil (0 €) : règle pro = prix particulier TTC + 12 % (collectivité + 10 % en plus),
    // à défaut « Sur devis »
    if (!(tp?.max > 0) && state.typeClient !== 'particulier') {
      const pp = (t.particulier || {})[state.typeBerge];
      const k = 1.12 * (state.typeClient === 'collectivite' ? 1.1 : 1);
      if (pp?.max > 0) tp = { min: pp.min * k, max: pp.max * k };
    }
    const lg = state.lgBerges;
    // Reprofilage à la pelle : au temps passé (les autres défenses gardent un prix au mètre, fournitures comprises)
    const pjB = state.typeBerge === 'retalutage' ? prixJournee(lg, 'retalutage') : null;
    if (pjB) tp = { min: pjB.min / lg, max: pjB.max / lg };
    if (tp?.max > 0) {
      const cMin = lg * tp.min;
      const cMax = lg * tp.max;
      totalMin += cMin; totalMax += cMax;
      lines.push({ group: curGroup, label: `Défenses berges (${lg.toLocaleString('fr')} ml)`, val: fmtRange(cMin, cMax) });
    } else lines.push({ group: curGroup, label: `Défenses berges (${lg.toLocaleString('fr')} ml)`, val: 'Sur devis' });
  }

  // BROYAGE FORESTIER
  if (state.travaux.has('broyage-forestier')) {
    hasTravaux = true; curGroup = 'forestier';
    const t = TARIFS['broyage-forestier'];
    const tc = tc_('broyage-forestier');
    addMobi(t);
    const tp = tc[state.densiteBroyage] || tc.moyenne;
    const surf = state.surfBroyageForestier;
    const pjFo = prixJournee(surf, 'forestier', journeeCfg().densite[state.densiteBroyage] ?? 1);
    const cMin = pjFo ? pjFo.min : surf * tp.min;
    const cMax = pjFo ? pjFo.max : surf * tp.max;
    totalMin += cMin; totalMax += cMax;
    lines.push({ group: curGroup, label: `Broyage forestier (${surf.toLocaleString('fr')} ha)`, val: fmtRange(cMin, cMax) });
  }

  // BROYAGE DE ROSEAUX
  if (state.travaux.has('broyage-roseaux')) {
    hasTravaux = true; curGroup = 'roseaux';
    const t = TARIFS['broyage-roseaux'];
    const tc = tc_('broyage-roseaux');
    addMobi(t);
    const surf = state.surfBroyageRoseaux;
    const sortie = state.sortieRoseaux;
    const m = accMod(t, acces);
    // Fauche avec ramassage : la machine avance bien moins vite qu'en broyage simple → majoration (%)
    const kRam = sortie !== 'broyage' ? 1 + (t.ramassage || 0) / 100 : 1;
    const pjR = prixJournee(surf, sortie === 'broyage' ? 'broyageSans' : 'broyageRamassage');
    const bMin = pjR ? pjR.min * m : surf * tc.base.min * m * kRam;
    const bMax = pjR ? pjR.max * m : surf * tc.base.max * m * kRam;
    totalMin += bMin; totalMax += bMax;
    lines.push({ group: curGroup, label: sortie === 'broyage' ? `Broyage des roseaux (${surf.toLocaleString('fr')} ha)` : `Fauche et ramassage des roseaux (${surf.toLocaleString('fr')} ha)`, val: fmtRange(bMin, bMax) });
    if (sortie === 'tas' || sortie === 'export') {
      const vol = surf * exportParams().volumeParHa.roseaux;
      const ec = exportCost(vol, sortie === 'export' ? 'total' : 'tas');
      totalMin += ec.hand.min * kTva; totalMax += ec.hand.max * kTva;
      lines.push({ group: curGroup, label: `${sortie === 'export' ? 'Mise en tas pour le chargement' : 'Mise en tas à proximité'} (≈ ${Math.round(vol).toLocaleString('fr')} m³)`, val: fmtRange(ec.hand.min * kTva, ec.hand.max * kTva) });
      if (sortie === 'export') {
        totalMin += (ec.trans.min + ec.dep.min) * kTva; totalMax += (ec.trans.max + ec.dep.max) * kTva;
        lines.push({ group: curGroup, label: `Transport : ${ec.rot} camion${ec.rot > 1 ? 's' : ''} de ${exportParams().camionM3} m³`, val: fmtRange(ec.trans.min * kTva, ec.trans.max * kTva) });
        lines.push({ group: curGroup, label: `Dépôt en filière (≈ ${Math.round(vol).toLocaleString('fr')} m³)`, val: fmtRange(ec.dep.min * kTva, ec.dep.max * kTva) });
      }
    }
  }

  // DIAGNOSTIC
  if (state.travaux.has('diagnostic')) {
    hasTravaux = true; curGroup = 'diagnostic';
    lines.push({ group: curGroup, label: 'Diagnostic & visite technique', val: 'Gratuit' });
  }

  // Particuliers : prix d'appel. Le prix bas de chaque ligne est réduit de X % (réglage admin
  // « affichage.particulierBasPct ») ; le prix haut reste affiché en entier.
  const kBas = state.typeClient === 'particulier'
    ? Math.min(50, Math.max(0, Number(TARIFS.affichage?.particulierBasPct ?? 0) || 0)) / 100 : 0;
  if (kBas > 0) {
    totalMin = 0; totalMax = 0;
    lines.forEach(l => {
      if (/Gratuit|Incluse|devis/i.test(l.val)) return;
      const n = (String(l.val).replace(/[\s\u00a0\u202f]/g, '').match(/\d+(?:[.,]\d+)?/g) || []).map(x => Number(x.replace(',', '.')));
      if (!n.length) return;
      const a = n[0], b = n.length > 1 ? n[1] : n[0];
      const lo = Math.round(a * (1 - kBas));
      totalMin += lo; totalMax += b;
      l.val = fmtRange(lo, b);
    });
  }

  const isTtcNote = state.typeClient !== 'particulier';

  // Render
  const linesEl = document.getElementById('result-lines');
  const totalEl = document.getElementById('result-total-amount');
  if (!linesEl || !totalEl) return;

  if (!hasTravaux) {
    linesEl.innerHTML = '<p class="result-empty">Sélectionnez vos travaux pour voir l\'estimation.</p>';
    totalEl.textContent = '– €';
    return;
  }

  const GROUP_META = {
    hydro:      { label: '💧 Curage par aspiration', color: '#4E7D68' },
    curage:     { label: curageLabel(), color: '#4E7D68' },
    faucardage: { label: '🌿 Faucardage', color: '#2563eb' },
    berges:     { label: '🪨 Défenses de berges', color: '#8DBBA5' },
    forestier:  { label: '🌲 Broyage forestier', color: '#92400e' },
    roseaux:    { label: '🌾 Broyage / fauche des roseaux', color: '#4E7D68' },
    diagnostic: { label: '🔍 Diagnostic', color: '#6b7280' },
  };
  const groupOrder = [];
  lines.forEach(l => { if (!groupOrder.includes(l.group)) groupOrder.push(l.group); });
  linesEl.innerHTML = groupOrder.map(g => {
    const meta = GROUP_META[g] || { label: 'Travaux', color: '#6b7280' };
    const rows = lines.filter(l => l.group === g).map(l =>
      `<div class="result-line">
        <span class="result-line-label">${l.label}</span>
        <span class="result-line-val">${l.val}</span>
      </div>`).join('');
    return `<div class="result-group">
      <div class="result-group-title" style="border-left:4px solid ${meta.color};">${meta.label}</div>
      ${rows}
    </div>`;
  }).join('');

  lastEstMin = totalMin;
  lastEstMax = totalMax;
  lastEstLines = lines;
  totalEl.textContent = fmtRange(totalMin, totalMax);

  const tvaNote = document.getElementById('result-tva-note');
  if (tvaNote) tvaNote.style.display = isTtcNote ? '' : 'none';

  updateEpandageInfo('hydro');
  updateEpandageInfo('curage');
}

function fmtRange(min, max) {
  if (min === 0 && max === 0) return 'Gratuit';
  const f = v => Math.round(v).toLocaleString('fr') + ' €';
  return f(min) + ' – ' + f(max);
}

// ── AUTOCOMPLETE ADRESSE (API Base Adresse Nationale) ─────────
const adresseInput = document.getElementById('adresse');
const adresseDropdown = document.getElementById('adresse-dropdown');
let selectedCoords = null;
let acDebounce = null;
let acFocusIndex = -1;
let acResults = [];

function renderDropdown(features) {
  acResults = features;
  acFocusIndex = -1;
  if (!features.length) {
    adresseDropdown.classList.remove('open');
    adresseDropdown.innerHTML = '';
    return;
  }
  adresseDropdown.innerHTML = features.map((f, i) => {
    const p = f.properties;
    const type = p.type === 'municipality' ? '🏘️' : p.type === 'street' ? '🛣️' : '📍';
    return `<li role="option" data-idx="${i}">
      <span class="ac-icon">${type}</span>
      <span>
        <span class="ac-main">${p.name || p.label}</span><br/>
        <span class="ac-sub">${p.postcode || ''} ${p.city || ''}</span>
      </span>
    </li>`;
  }).join('');
  adresseDropdown.classList.add('open');

  adresseDropdown.querySelectorAll('li').forEach(li => {
    li.addEventListener('mousedown', e => {
      e.preventDefault();
      selectResult(parseInt(li.dataset.idx));
    });
  });
}

function selectResult(idx) {
  const f = acResults[idx];
  if (!f) return;
  const label = f.properties.label;
  adresseInput.value = label;
  selectedCoords = f.geometry.coordinates;
  adresseDropdown.classList.remove('open');
  adresseDropdown.innerHTML = '';
  acResults = [];
  if (typeof window.centerMapOn === 'function') {
    window.centerMapOn(selectedCoords[0], selectedCoords[1]);
  }
}

function updateFocus() {
  const items = adresseDropdown.querySelectorAll('li');
  items.forEach((li, i) => li.classList.toggle('focused', i === acFocusIndex));
  if (acFocusIndex >= 0 && items[acFocusIndex]) {
    items[acFocusIndex].scrollIntoView({ block: 'nearest' });
  }
}

if (adresseInput) {
  adresseInput.addEventListener('input', () => {
    const q = adresseInput.value.trim();
    clearTimeout(acDebounce);
    if (q.length < 3) {
      adresseDropdown.classList.remove('open');
      adresseDropdown.innerHTML = '';
      return;
    }
    adresseDropdown.innerHTML = '<li class="autocomplete-loading">Recherche en cours…</li>';
    adresseDropdown.classList.add('open');
    acDebounce = setTimeout(async () => {
      try {
        const url = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=6&autocomplete=1`;
        const res = await fetch(url);
        const data = await res.json();
        renderDropdown(data.features || []);
      } catch {
        adresseDropdown.classList.remove('open');
        adresseDropdown.innerHTML = '';
      }
    }, 280);
  });

  adresseInput.addEventListener('keydown', e => {
    const items = adresseDropdown.querySelectorAll('li');
    if (!adresseDropdown.classList.contains('open') || !items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      acFocusIndex = Math.min(acFocusIndex + 1, items.length - 1);
      updateFocus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      acFocusIndex = Math.max(acFocusIndex - 1, 0);
      updateFocus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (acFocusIndex >= 0) selectResult(acFocusIndex);
      else if (acResults.length) selectResult(0);
    } else if (e.key === 'Escape') {
      adresseDropdown.classList.remove('open');
      adresseDropdown.innerHTML = '';
    }
  });

  document.addEventListener('click', e => {
    if (!adresseInput.contains(e.target) && !adresseDropdown.contains(e.target)) {
      adresseDropdown.classList.remove('open');
    }
  });
}

// ── CARTE LEAFLET ─────────────────────────────────────────────
let leafletMap = null;
let epandageHydroLayer = null;
let epandageCurageLayer = null;
const mapEl = document.getElementById('leaflet-map');
if (mapEl && typeof L !== 'undefined') {

  const map = L.map('leaflet-map', { zoomControl: true }).setView([46.8, 2.3], 6);
  leafletMap = map;

  const ignOrtho = L.tileLayer(
    'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
    '&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}' +
    '&FORMAT=image%2Fjpeg&STYLE=normal',
    { attribution: '© IGN – Géoplateforme', maxZoom: 21, maxNativeZoom: 19 }
  ).addTo(map);

  const ignPlan = L.tileLayer(
    'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
    '&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}' +
    '&FORMAT=image%2Fpng&STYLE=normal',
    { attribution: '© IGN – Géoplateforme', maxZoom: 19 }
  );

  const planOSM = L.tileLayer(
    'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    { attribution: '© OpenStreetMap contributors', maxZoom: 19 }
  );

  L.control.layers(
    { '🛰️ Orthophoto IGN': ignOrtho, '🗺️ Plan IGN': ignPlan, '📍 OpenStreetMap': planOSM },
    null, { position: 'topright' }
  ).addTo(map);

  const drawnItems = new L.FeatureGroup().addTo(map);
  const pondsLayer = new L.FeatureGroup().addTo(map);

  // ── PLUSIEURS ÉTANGS : on mesure un étang après l'autre ──
  function isMultiPonds() { return state.zoneType === 'etangs-multiples'; }

  // Recalcule surface, périmètre et contour à partir de tous les étangs
  function syncPondTotals() {
    const total = state.ponds.reduce((t, p) => t + p.surfM2, 0);
    const perim = state.ponds.reduce((t, p) => t + p.perim, 0);
    state.surface = total / 10000;
    state.perimetre = perim;
    const surfEl = document.getElementById('surface');
    const perimEl = document.getElementById('perimetre');
    if (surfEl) { surfEl.value = Math.round(total); updateSurfaceHint(Math.round(total)); }
    if (perimEl) perimEl.value = perim;
    state.geojson = state.ponds.length
      ? { type: 'FeatureCollection', features: state.ponds.map(p => p.geojson) }
      : null;
    if (state.ponds.length) {
      state.lat = state.ponds.reduce((t, p) => t + p.lat, 0) / state.ponds.length;
      state.lng = state.ponds.reduce((t, p) => t + p.lng, 0) / state.ponds.length;
    }
    computeEstimation();
  }

  // Liste des étangs + question « un autre étang ? »
  function renderPonds() {
    labelPonds();
    const box = document.getElementById('ponds-box');
    if (!box) return;
    const n = state.ponds.length;
    box.hidden = !(isMultiPonds() && n > 0);
    if (box.hidden) return;
    const list = document.getElementById('ponds-list');
    const total = state.ponds.reduce((t, p) => t + p.surfM2, 0);
    // Le bouton « Ajouter » vit dans la liste : on le met de côté avant de la reconstruire
    const addBtn = document.getElementById('btn-ponds-add');
    addBtn?.remove();
    list.innerHTML = state.ponds.map((p, i) => `
      <div class="pond-row"><span>Étang ${i + 1} · ${p.surfM2.toLocaleString('fr-FR')} m²</span>
      <button type="button" data-i="${i}" aria-label="Supprimer l'étang ${i + 1}" title="Retirer l'étang ${i + 1}">✕</button></div>`).join('');
    // « Ajouter un étang » se place à la suite des pastilles
    if (addBtn) list.appendChild(addBtn);
    const tot = document.getElementById('ponds-total');
    if (tot) tot.textContent = n > 1 ? `Total : ${(total / 10000).toFixed(2).replace('.', ',')} ha · ${n} étangs` : '';
    document.getElementById('ponds-ask').hidden = !state.pondsAsking;
    document.getElementById('btn-ponds-add').hidden = state.pondsAsking;
  }

  // Ajoute un étang tracé à la main à la liste : même aspect et mêmes poignées de retouche qu'un étang
  // sélectionné sur la carte. Pas de retrait par clic : on le supprime depuis la liste sous la carte.
  function addPondFromLayer(layer) {
    layer.setStyle({ color: '#DB2777', fillColor: '#F472B6', fillOpacity: 0.5, weight: 2.5 });
    pondsLayer.addLayer(layer);
    const pond = { layer, manual: true, ...measurePond(layer) };
    state.ponds.push(pond);
    pond.editor = new L.Edit.Poly(layer);
    layer.on('edit', () => refreshPond(pond));
    syncPondTotals();
    state.pondsAsking = true;
    renderPonds();
    updatePondEditors();
    window._renderLegend?.();
    if (infoBar) infoBar.innerHTML = `✅ Étang ${state.ponds.length} mesuré : <strong>${pond.surfM2.toLocaleString('fr-FR')} m²</strong>`
      + (map.getZoom() < 15 ? ' · zoomez pour ajuster son contour' : ' · déplacez les carrés pour ajuster son contour');
    checkEnvironmentalZones(pond.lat, pond.lng, pond.geojson?.geometry?.type === 'Polygon' ? pond.geojson.geometry : null);
  }

  document.getElementById('btn-ponds-yes')?.addEventListener('click', () => {
    state.pondsAsking = false; renderPonds(); setMode('surface');
  });
  document.getElementById('btn-ponds-add')?.addEventListener('click', () => {
    state.pondsAsking = false; renderPonds(); setMode('surface');
  });
  document.getElementById('btn-ponds-no')?.addEventListener('click', () => {
    state.pondsAsking = false; renderPonds();
    const n = state.ponds.length;
    const total = state.ponds.reduce((t, p) => t + p.surfM2, 0);
    if (infoBar) infoBar.innerHTML = `✅ ${n} étang${n > 1 ? 's' : ''} mesuré${n > 1 ? 's' : ''} · total <strong>${(total / 10000).toFixed(2).replace('.', ',')} ha</strong>`;
  });
  document.getElementById('ponds-list')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-i]');
    if (!btn) return;
    const i = +btn.dataset.i;
    const [removed] = state.ponds.splice(i, 1);
    if (removed?.editor?.enabled()) removed.editor.disable();
    if (removed) pondsLayer.removeLayer(removed.layer);
    syncWaterSelection();
    if (!state.ponds.length) state.pondsAsking = false;
    syncPondTotals();
    renderPonds();
  });
  epandageHydroLayer  = new L.FeatureGroup().addTo(map);
  epandageCurageLayer = new L.FeatureGroup().addTo(map);
  let currentDrawMode = 'surface';

  const drawPolygon = new L.Draw.Polygon(map, {
    allowIntersection: false,
    showArea: true,
    shapeOptions: { color: '#DB2777', fillColor: '#F472B6', fillOpacity: 0.25, weight: 2 },
    metric: true, feet: false,
  });

  const drawFosse = new L.Draw.Polyline(map, {
    shapeOptions: { color: '#DB2777', weight: 5 },
    metric: true, feet: false,
  });
  const fosseLayer = new L.FeatureGroup().addTo(map);
  const drawPolyline = new L.Draw.Polyline(map, {
    shapeOptions: { color: '#EAB308', weight: 4 },
    metric: true, feet: false,
  });

  const drawEpandageHydro = new L.Draw.Polygon(map, {
    allowIntersection: false, showArea: true, metric: true, feet: false,
    shapeOptions: { color: '#F59E0B', fillColor: '#F59E0B', fillOpacity: 0.15, weight: 2, dashArray: '6,4' },
  });

  const drawEpandageCurage = new L.Draw.Polygon(map, {
    allowIntersection: false, showArea: true, metric: true, feet: false,
    shapeOptions: { color: '#F59E0B', fillColor: '#F59E0B', fillOpacity: 0.15, weight: 2, dashArray: '6,4' },
  });

  // ── POINT D'ACCÈS : un repère posé sur la carte à l'entrée du terrain ──
  const accessLayer = new L.FeatureGroup().addTo(map);
  function setAccessPoint(ll) {
    state.accesPoint = { lat: ll.lat, lng: ll.lng };
    accessLayer.clearLayers();
    const marker = L.marker(ll, { draggable: true, icon: L.divIcon({ className: 'acces-pin-wrap', html: '<span class="acces-dot">🚪</span><span class="acces-pin">Accès</span>', iconSize: [30, 30], iconAnchor: [15, 15] }) });
    marker.on('dragend', ev => {
      const p = ev.target.getLatLng();
      state.accesPoint = { lat: p.lat, lng: p.lng };
    });
    marker.addTo(accessLayer);
    const st = document.getElementById('acces-point-status');
    if (st) st.textContent = "✅ Point d'accès placé. Vous pouvez le glisser sur la carte pour le déplacer.";
    const btn = document.getElementById('btn-acces-point');
    if (btn) btn.textContent = "📍 Déplacer le point d'accès";
    if (infoBar && infoBar.innerHTML.startsWith('📍')) infoBar.innerHTML = '';
    currentDrawMode = 'surface';
    setMode('none');
  }
  document.getElementById('btn-acces-point')?.addEventListener('click', () => {
    document.getElementById('leaflet-map')?.closest('.form-group')?.classList.add('map-tools-open');
    setMode('access');
    document.getElementById('leaflet-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  map.on('click', e => { if (currentDrawMode === 'access') setAccessPoint(e.latlng); });
  // Fossé : un clic hors d'un tracé IGN commence un nouveau tronçon à la main, à cet endroit
  // (on continue de cliquer le long du fossé, puis « Terminer le tracé » ou un 2e clic sur le dernier point)
  map.on('click', e => {
    if (currentDrawMode !== 'river' || mapKind() !== 'ditch' || bergeCut) return;
    setMode('fosse');
    drawFosse.addVertex(e.latlng);
    if (infoBar) infoBar.innerHTML = "✏️ Continuez à cliquer le long du fossé, puis « ✅ Terminer le tracé » (ou cliquez une 2e fois sur le dernier point).";
  });
  // ── ZONES DE TRAVAIL : plusieurs zones par type, chacune calculée et ajoutée ──
  const zonesLayer = new L.FeatureGroup().addTo(map);
  // Nom et surface écrits sur chaque zone de stockage de la vase (« Stockage / 1 200 m² »), comme les étangs
  function labelStorageZones(group) {
    const ls = group.getLayers();
    ls.forEach((l, i) => {
      const raw = l.getLatLngs();
      const a = Math.round(L.GeometryUtil.geodesicArea(Array.isArray(raw[0]) ? raw[0] : raw));
      const txt = `Stockage${ls.length > 1 ? ' ' + (i + 1) : ''}<span class="pond-area">${a.toLocaleString('fr-FR')} m²</span>`;
      if (l.getTooltip()) l.setTooltipContent(txt);
      else l.bindTooltip(txt, { permanent: true, direction: 'center', className: 'pond-label work-zone-label' });
      const paint = () => { const el = l.getTooltip()?.getElement(); if (el) { el.style.borderColor = '#D97706'; el.style.color = '#B45309'; } };
      paint(); l.off('tooltipopen', paint); l.on('tooltipopen', paint);
    });
    window._placeSmartLabels?.();
  }
  const exportLinkLayer = new L.FeatureGroup().addTo(map);
  // Pointillé entre la zone de travail et la zone d'export la plus proche, avec la distance
  function drawExportLinks() {
    exportLinkLayer.clearLayers();
    state.exportDist = {};
    const verts = layer => { const raw = layer.getLatLngs(); return Array.isArray(raw[0]) ? raw[0] : raw; };
    [['roseaux-depot', 'roseaux'], ['faucardage-depot', 'faucardage']].forEach(([dt, st]) => {
      if (!zoneWorkSelected(dt)) return;
      const deps = state.zones.filter(z => z.type === dt);
      const srcs = state.zones.filter(z => z.type === st);
      if (!deps.length || !srcs.length) return;
      let best = null;
      srcs.forEach(sz => verts(sz.layer).forEach(p => deps.forEach(dz => verts(dz.layer).forEach(q => {
        const d = p.distanceTo(q);
        if (!best || d < best.d) best = { d, p, q };
      }))));
      if (!best) return;
      const m = Math.round(best.d);
      state.exportDist[dt] = m;
      // Trait en pointillé de la couleur du travail, distance écrite à côté, sans fond
      const workColor = dt === 'roseaux-depot' ? ZONE_STYLE.roseaux.color : ZONE_STYLE.faucardage.color;
      L.polyline([best.p, best.q], { color: workColor, weight: 3, dashArray: '6 6' })
        .bindTooltip(`${m.toLocaleString('fr-FR')} m`, { permanent: true, direction: 'center', className: `zone-tip zt-${dt}` })
        .addTo(exportLinkLayer);
    });
  }
  const drawZone = new L.Draw.Polygon(map, {
    allowIntersection: false, showArea: true, metric: true, feet: false,
    shapeOptions: { color: '#4E7D68', weight: 2 },
  });
  drawZone._finishShape = function() {
    const pts = (this._markers || []).map(m => m.getLatLng());
    if (pts.length < 3) return;
    this.disable();
    const o = this.options.shapeOptions;
    const layer = L.polygon([pts], { color: o.color, fillColor: o.color, fillOpacity: 0.2, weight: 2 });
    map.fire(L.Draw.Event.CREATED, { layer, layerType: 'polygon' });
  };
  function zoneAreaM2(layer) {
    const raw = layer.getLatLngs();
    const rings = Array.isArray(raw[0]) ? raw : [raw];
    return Math.round(Math.abs(rings.reduce((a, r, i) => a + (i ? -1 : 1) * L.GeometryUtil.geodesicArea(r), 0)));
  }
  // Affiche seulement les zones des travaux sélectionnés, recalcule les surfaces et la liste
  function syncZones() {
    state.zones.forEach(z => {
      if (zoneWorkSelected(z.type)) { if (!zonesLayer.hasLayer(z.layer)) zonesLayer.addLayer(z.layer); }
      else if (zonesLayer.hasLayer(z.layer)) zonesLayer.removeLayer(z.layer);
    });
    ['roseaux', 'forestier', 'faucardage'].forEach(t => {
      const list = state.zones.filter(z => z.type === t && zoneWorkSelected(t));
      const ha = list.reduce((x, z) => x + z.areaM2, 0) / 10000;
      if (t === 'faucardage') setFaucMeasure(list.length ? ha : null);
      else if (zoneWorkSelected(t) || list.length === 0) setSurfaceMeasure(t, list.length ? ha : null);
    });
    drawExportLinks();
    labelZones();
    try { updatePondEditors(); } catch (e) { /* carte pas encore prête au premier appel */ }
    renderZonesList();
    window._renderLegend?.();
    window._updateExportGuide?.();
  }
  window._zonesRefresh = syncZones;

  // Nom et surface écrits sur chaque zone, comme les étangs (« Faucardage 1 / 3 500 m² »), dans la couleur du travail
  const ZONE_MAP_NAME = { faucardage: 'Faucardage', 'faucardage-depot': 'Export', forestier: 'Broyage', roseaux: 'Roseaux', 'roseaux-depot': 'Mise en tas' };
  function labelZones() {
    Object.keys(ZONE_MAP_NAME).forEach(t => {
      const list = state.zones.filter(z => z.type === t);
      list.forEach((z, i) => {
        const txt = `${ZONE_MAP_NAME[t]}${list.length > 1 ? ' ' + (i + 1) : ''}<span class="pond-area">${(z.areaM2 || 0).toLocaleString('fr-FR')} m²</span>`;
        if (z.layer.getTooltip()) z.layer.setTooltipContent(txt);
        else z.layer.bindTooltip(txt, { permanent: true, direction: 'center', className: 'pond-label work-zone-label' });
        const c = ZONE_STYLE[t]?.color;
        const paint = () => { const el = z.layer.getTooltip()?.getElement(); if (el && c) { el.style.borderColor = c; el.style.color = c; } };
        paint();
        if (!z._paintBound) { z.layer.on('tooltipopen', paint); z._paintBound = true; }
      });
    });
    scheduleSmartLabels();
  }

  // Poignées de retouche d'une zone (mêmes règles de zoom que les étangs) : déplacer un point recalcule la surface
  function attachZoneEditor(zone) {
    zone.editor = new L.Edit.Poly(zone.layer);
    zone.layer.on('edit', () => {
      zone.areaM2 = zoneAreaM2(zone.layer);
      zone.geojson = zone.layer.toGeoJSON();
      syncZones();
    });
  }
  function dropZoneEditor(zone) {
    if (zone?.editor && zone.editor.enabled()) zone.editor.disable();
  }
  function renderZonesList() { /* les zones sont listées dans le bloc de chaque travail */ }
  document.getElementById('map-tools-toggle')?.addEventListener('click', () => {
    document.getElementById('leaflet-map')?.closest('.form-group')?.classList.toggle('map-tools-open');
  });
  document.getElementById('zone-buttons')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-zi]');
    if (!btn) return;
    const i = +btn.dataset.zi;
    const z = state.zones[i];
    if (!z) return;
    dropZoneEditor(z);
    zonesLayer.removeLayer(z.layer);
    state.zones.splice(i, 1);
    syncZones();
    syncWaterSelection();
  });
  function handleZoneCreated(e) {
    const type = currentDrawMode.slice(5);
    const color = ZONE_STYLE[type]?.color || '#4E7D68';
    e.layer.setStyle({ color, fillColor: color, fillOpacity: 0.2, weight: 2 });
    const areaM2 = zoneAreaM2(e.layer);
    const zone = { type, layer: e.layer, geojson: e.layer.toGeoJSON(), areaM2 };
    state.zones.push(zone);
    attachZoneEditor(zone);
    setMode('none');
    syncZones();
    if (infoBar) infoBar.innerHTML = '';
  }

  // Fossé tracé : longueur, position, ligne modifiable (déplacer un point recalcule tout)
  // Longueur d'une ligne (m) et point situé à mi-longueur
  function polyLen(ll) { let d = 0; for (let i = 0; i < ll.length - 1; i++) d += ll[i].distanceTo(ll[i + 1]); return d; }
  function lineMid(ll) {
    let half = polyLen(ll) / 2;
    for (let i = 0; i < ll.length - 1; i++) {
      const seg = ll[i].distanceTo(ll[i + 1]);
      if (half <= seg) { const t = seg ? half / seg : 0; return L.latLng(ll[i].lat + (ll[i + 1].lat - ll[i].lat) * t, ll[i].lng + (ll[i + 1].lng - ll[i].lng) * t); }
      half -= seg;
    }
    return ll[ll.length - 1];
  }
  // Étiquette de longueur posée au milieu du tronçon
  function setLenLabel(layer, txt, at) {
    if (layer.getTooltip()) layer.setTooltipContent(txt);
    else layer.bindTooltip(txt, { permanent: true, direction: 'center', className: 'river-len' });
    layer.openTooltip(at);
  }
  // Tronçon tracé à la main : ajouté à la liste, points faciles à attraper (tirer le premier ou le dernier allonge)
  function handleFosseCreated(layer) {
    fosseLayer.addLayer(layer);
    const vIcon = L.divIcon({ className: 'fosse-vertex', iconSize: [18, 18] });
    layer.options.poly = Object.assign({}, layer.options.poly, { icon: vIcon, touchIcon: L.divIcon({ className: 'fosse-vertex', iconSize: [24, 24] }) });
    layer.on('click', ev => L.DomEvent.stop(ev));   // un clic sur le tronçon ne commence pas un nouveau tracé
    const it = { type: 'manual', layer, editor: new L.Edit.Poly(layer) };
    it.editor.enable();
    lins.push(it);
    layer.on('edit', () => linSync());
    layer.on('editdrag', () => linSync());
    linSync();
    setMode('river');   // on peut aussitôt ajouter un autre tronçon
    linMsg(`✅ Tronçon ${lins.length} tracé : <strong>${Math.round(linLen(it)).toLocaleString('fr-FR')} m</strong>. Tirez ses points pour l'ajuster.`);
    checkEnvironmentalZones(state.lat, state.lng, null);
  }

  const btnSurface = document.getElementById('btn-draw-surface');
  const btnBerges  = document.getElementById('btn-draw-berges');
  const btnReset   = document.getElementById('btn-draw-reset');
  const btnFinish  = document.getElementById('btn-draw-finish');
  const infoBar    = document.getElementById('map-info-bar');
  // Effacer, Terminer et le message sont posés sur la carte pour libérer de la place
  const overlay = document.getElementById('map-overlay-ctrls');
  if (overlay) { overlay.appendChild(btnReset); overlay.appendChild(btnFinish); }
  const mapBox = document.getElementById('leaflet-map')?.parentElement;
  if (infoBar && mapBox) mapBox.appendChild(infoBar);

  // ── PLANS D'EAU CLIQUABLES (BD TOPO « surface hydrographique », IGN) ──
  // Cliquer sur un plan d'eau l'ajoute aux étangs à mesurer ; cliquer à nouveau le retire.
  // Mares, retenues et bassins piscicoles seulement : bassins d'orage et cours d'eau sont exclus.
  const WATER_NATURES = ['Mare', 'Retenue', 'Réservoir-bassin', 'Réservoir-bassin piscicole'];
  const waterLayer = L.featureGroup().addTo(map);
  let waterCandidates = [];
  let waterOn = false, waterTimer = null, waterReq = 0, waterMsgWanted = false;
  let keepWater = false;
  let waterUserOff = false;   // l'utilisateur a masqué les plans d'eau : on ne les réaffiche pas d'office   // vrai pendant le passage en « plusieurs étangs » déclenché par un clic
  // ✂️ Garder une partie de la berge (déclaré avant la commande de la carte qui l'affiche)
  let bergeCut = null;               // null, ou { step: 1 | 2, first: { b, s, ll } }
  const cutMarks = L.featureGroup().addTo(map);
  const btnCut = document.createElement('button');
  btnCut.type = 'button';
  btnCut.className = 'map-tab';
  btnCut.textContent = '✂️';
  btnCut.title = 'Berges : ne garder qu\'une partie du contour';
  btnCut.setAttribute('aria-label', btnCut.title);
  btnCut.style.display = 'none';
  const btnWater = document.createElement('button');
  btnWater.type = 'button';
  btnWater.className = 'map-tab';
  btnWater.id = 'btn-water-view';
  btnWater.textContent = '💧';
  btnWater.title = "Afficher ou masquer les plans d'eau";
  btnWater.setAttribute('aria-label', "Afficher ou masquer les plans d'eau");
  // Commande Leaflet : elle reste au-dessus de la carte et n'est pas masquée
  const ToolsControl = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const div = L.DomUtil.create('div', 'leaflet-bar est-map-tools');
      div.appendChild(btnWater);
      // Boutons « Tracer la surface » et « Tracer le linéaire » : masqués pour ne pas surcharger la carte
      // (gardés dans la page pour plus tard). Le tracé à la main reste possible : masquer les plans d'eau (💧)
      // le lance, et le mode berges le lance tout seul.
      const tabsRow = btnSurface?.parentElement;
      if (tabsRow) tabsRow.style.display = 'none';
      // Exception : 📏 reste disponible quand les berges sont cochées (son affichage suit le choix des travaux)
      if (btnBerges) {
        btnBerges.textContent = '📏 Berges';
        btnBerges.classList.add('berges-tab');
        btnBerges.title = 'Berges : mesurer le périmètre des plans d\'eau, ou tracer le linéaire';
        btnBerges.setAttribute('aria-label', btnBerges.title);
        div.appendChild(btnBerges);
        div.appendChild(btnCut);
      }
      L.DomEvent.disableClickPropagation(div);
      return div;
    }
  });
  new ToolsControl().addTo(map);

  function ensureMultiPonds() {
    if (isMultiPonds()) return;
    const r = document.getElementById('z-etangs-multiples');
    if (!r) return;
    // Le changement de type relance la carte en tracé à la main : on garde le calque des plans d'eau
    keepWater = true;
    r.checked = true;
    r.dispatchEvent(new Event('change'));
    keepWater = false;
    if (waterOn) setMode('water');
  }

  // Réduit le nombre de sommets d'un contour (Douglas-Peucker sur la projection de la carte)
  function simplifyRing(ring, maxPts) {
    if (ring.length <= maxPts) return ring;
    const z = 18;
    const pts = ring.map(ll => map.project(ll, z));
    let tol = 1, out = pts;
    for (let k = 0; k < 16 && out.length > maxPts; k++) { out = L.LineUtil.simplify(pts, tol); tol *= 1.5; }
    return out.map(pt => map.unproject(pt, z));
  }

  function waterSelected(cand) {
    return (!!cand.pond && state.ponds.includes(cand.pond)) || (!!cand.zone && state.zones.includes(cand.zone));
  }
  // Faucardage sans curage : la carte trace des zones de travail, un plan d'eau cliqué devient une zone de faucardage
  function waterAsZone() { return mapKind() === 'zones' && zoneWorkSelected('faucardage'); }

  // ── BERGES SUR LES PLANS D'EAU : un clic sur un étang trace une ligne le long de son périmètre ──
  // Mode berges : carte des berges seules, ou bouton 📏 quand les berges s'ajoutent à d'autres travaux
  let bergesPick = false;
  const bergesLines = [];          // { layer, key, len, editor }
  const bergesLinesLayer = L.featureGroup().addTo(map);
  let bergesManualLen = 0;         // linéaire tracé à la main, ajouté aux périmètres cliqués
  function waterTarget() {
    if (bergesPick && !state.travaux.has('berges')) bergesPick = false;
    if (mapKind() === 'linear' || bergesPick) return 'berges';
    return waterAsZone() ? 'zone' : 'pond';
  }
  function lineLength(layer) {
    const ll = layer.getLatLngs();
    let d = 0;
    for (let i = 0; i < ll.length - 1; i++) d += ll[i].distanceTo(ll[i + 1]);
    return Math.round(d);
  }
  function bergesTotal() { return bergesLines.reduce((t, b) => t + b.len, 0) + bergesManualLen; }
  function applyBergesTotal() {
    const total = bergesTotal();
    setBergesMeasure(total || null);
    bergesLines.forEach((b, i) => {
      const txt = `Berge ${i + 1}<span class="pond-area">${b.len.toLocaleString('fr-FR')} ml</span>`;
      if (b.layer.getTooltip()) b.layer.setTooltipContent(txt);
      else b.layer.bindTooltip(txt, { permanent: true, direction: 'center', className: 'pond-label berge-label' });
    });
    scheduleSmartLabels();
    if (bergesLines.length && !state.lat) { const c = bergesLines[0].layer.getBounds().getCenter(); state.lat = c.lat; state.lng = c.lng; }
    computeEstimation();
    syncCutButton();
    syncBergesHint();
    if (infoBar) infoBar.innerHTML = bergesLines.length
      ? `✅ Linéaire de berges : <strong>${total.toLocaleString('fr-FR')} ml</strong>. Une partie seulement ? Utilisez ✂️ puis cliquez sur le début et la fin. Zoomez pour ajuster les points.`
      : "📏 Cliquez sur un plan d'eau pour mesurer ses berges (son périmètre).";
  }
  function removeBerge(b) {
    if (b.editor && b.editor.enabled()) b.editor.disable();
    const i = bergesLines.indexOf(b);
    if (i >= 0) bergesLines.splice(i, 1);
    bergesLinesLayer.removeLayer(b.layer);
    syncWaterSelection();
    applyBergesTotal();
  }
  function toggleBerge(cand) {
    if (cand.berge && bergesLines.includes(cand.berge)) { removeBerge(cand.berge); cand.berge = null; return; }
    const raw = cand.layer.getLatLngs();
    const outer = Array.isArray(raw[0]) ? raw[0] : raw;
    let ring = simplifyRing(outer, 40).slice();
    // La ligne fait le tour complet : on referme sur le premier point
    if (ring.length > 1 && !ring[0].equals(ring[ring.length - 1])) ring.push(ring[0]);
    // Contour détaillé gardé à part : il sert à découper une portion de berge (✂️)
    const full = simplifyRing(outer, 160).slice();
    if (full.length > 1 && !full[0].equals(full[full.length - 1])) full.push(full[0]);
    const line = L.polyline(ring, { color: '#EAB308', weight: 4, opacity: 0.95 });
    const b = { layer: line, key: cand.key, len: lineLength(line), full, cut: null };
    b.editor = new L.Edit.Poly(line);
    line.on('edit', () => { b.len = lineLength(line); applyBergesTotal(); });
    bergesLinesLayer.addLayer(line);
    bergesLines.push(b);
    cand.berge = b;
    syncWaterSelection();
    updatePondEditors();
    applyBergesTotal();
  }
  // ── ✂️ GARDER UNE PARTIE DE LA BERGE : clic sur le début, clic sur la fin ──
  // La portion la plus courte entre les deux points est gardée ; « l'autre côté » prend le reste du tour.
  function cumLengths(pts) { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + pts[i - 1].distanceTo(pts[i])); return c; }
  // Point du contour le plus proche d'un clic : position le long du tour (m) et distance à l'écran (px)
  function projectOnRing(b, ll) {
    const pts = b.full, cum = cumLengths(pts), p = map.latLngToLayerPoint(ll);
    let best = null;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = map.latLngToLayerPoint(pts[i]), c = map.latLngToLayerPoint(pts[i + 1]);
      const dx = c.x - a.x, dy = c.y - a.y, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
      const q = L.point(a.x + t * dx, a.y + t * dy), d = q.distanceTo(p);
      if (!best || d < best.px) best = { px: d, s: cum[i] + t * pts[i].distanceTo(pts[i + 1]), ll: map.layerPointToLatLng(q) };
    }
    return best;
  }
  // Morceau du tour entre deux positions, en avançant (et en repassant par le départ si besoin)
  function ringSlice(pts, s1, s2) {
    const cum = cumLengths(pts), total = cum[cum.length - 1];
    const at = s => { s = ((s % total) + total) % total; for (let i = 0; i < pts.length - 1; i++) if (s <= cum[i + 1]) { const t = (s - cum[i]) / Math.max(cum[i + 1] - cum[i], 1e-9); return L.latLng(pts[i].lat + t * (pts[i + 1].lat - pts[i].lat), pts[i].lng + t * (pts[i + 1].lng - pts[i].lng)); } return pts[pts.length - 1]; };
    const len = ((s2 - s1) % total + total) % total;
    const out = [at(s1)];
    for (let k = 0; k < 2 * pts.length; k++) {
      const i = k % (pts.length - 1), sv = cum[i] + Math.floor(k / (pts.length - 1)) * total;
      const rel = sv - s1;
      if (rel > 0 && rel < len) out.push(pts[i]);
    }
    out.push(at(s2));
    return out;
  }
  function applyCut(b, keepOther = false) {
    const total = cumLengths(b.full).slice(-1)[0];
    const { s1, s2 } = b.cut;
    const fwd = ((s2 - s1) % total + total) % total;
    const shortFwd = fwd <= total - fwd;
    const forward = keepOther ? !shortFwd : shortFwd;
    const pts = forward ? ringSlice(b.full, s1, s2) : ringSlice(b.full, s2, s1);
    b.cut.other = keepOther;
    setBergeLine(b, simplifyRing(pts, 40));
    updatePondEditors();
    applyBergesTotal();
    if (infoBar) infoBar.innerHTML = `✂️ Portion gardée : <strong>${b.len.toLocaleString('fr-FR')} ml</strong> · <a href="#" data-berge-act="other">↔️ Prendre l'autre côté</a> · <a href="#" data-berge-act="full">Rétablir le tour complet</a>`;
    infoBar.dataset.bergeIdx = String(bergesLines.indexOf(b));
  }
  // Remplace le tracé d'une berge : l'outil de retouche est recréé (il garde sinon les anciens points)
  function setBergeLine(b, latlngs) {
    if (b.editor && b.editor.enabled()) b.editor.disable();
    b.layer.setLatLngs(latlngs);
    b.len = lineLength(b.layer);
    b.editor = new L.Edit.Poly(b.layer);
  }
  function endCut() {
    bergeCut = null;
    cutMarks.clearLayers();
    btnCut.classList.remove('active-berges');
  }
  function startCut() {
    if (bergeCut) { endCut(); applyBergesTotal(); return; }
    if (!bergesLines.length) return;
    bergeCut = { step: 1, first: null };
    btnCut.classList.add('active-berges');
    if (infoBar) infoBar.innerHTML = '✂️ Cliquez sur le <strong>début</strong> de la berge à traiter, sur le trait jaune.';
  }
  // Clic pendant la découpe (sur la carte, un plan d'eau ou un étang) : renvoie vrai s'il a été utilisé
  function cutClick(ll) {
    if (!bergeCut) return false;
    let best = null;
    bergesLines.forEach(b => { if (!b.full) return; const r = projectOnRing(b, ll); if (r && (!best || r.px < best.px)) best = { ...r, b }; });
    if (!best || best.px > 40) {
      if (infoBar) infoBar.innerHTML = '✂️ Cliquez plus près du trait jaune de la berge.';
      return true;
    }
    if (bergeCut.step === 1 || bergeCut.first.b !== best.b) {
      bergeCut = { step: 2, first: best };
      cutMarks.clearLayers();
      L.circleMarker(best.ll, { radius: 7, color: '#111827', weight: 2, fillColor: '#EAB308', fillOpacity: 1 }).addTo(cutMarks);
      if (infoBar) infoBar.innerHTML = '✂️ Cliquez maintenant sur la <strong>fin</strong> de la berge à traiter.';
      return true;
    }
    const b = best.b;
    b.cut = { s1: bergeCut.first.s, s2: best.s, other: false };
    endCut();
    applyCut(b);
    return true;
  }
  btnCut.addEventListener('click', startCut);
  map.on('click', e => { if (bergeCut) cutClick(e.latlng); });
  infoBar?.addEventListener('click', e => {
    const a = e.target.closest('[data-berge-act]');
    if (!a) return;
    e.preventDefault();
    const b = bergesLines[+infoBar.dataset.bergeIdx];
    if (!b) return;
    if (a.dataset.bergeAct === 'other' && b.cut) applyCut(b, !b.cut.other);
    if (a.dataset.bergeAct === 'full') {
      b.cut = null;
      setBergeLine(b, simplifyRing(b.full, 40));
      updatePondEditors();
      applyBergesTotal();
    }
  });
  // Berges : pulsation du bouton tant que rien n'est mesuré, encadré « mesurez sur la carte » à jour
  function syncBergesHint() {
    const want = state.travaux.has('berges');
    const has = bergesLines.length > 0 || bergesManualLen > 0;
    btnBerges?.classList.toggle('pulse-berges', want && !has && !bergesPick && mapKind() !== 'linear');
    const cta = document.getElementById('berges-cta');
    if (!cta) return;
    cta.classList.toggle('is-done', has);
    const txt = cta.querySelector('.berges-cta-txt'), btn = cta.querySelector('.berges-cta-btn');
    if (has) {
      if (txt) txt.innerHTML = `<strong>✅ Berges mesurées : ${bergesTotal().toLocaleString('fr-FR')} ml.</strong> Une partie seulement à protéger ? Sur la carte, ✂️ puis cliquez sur le début et la fin. Pour un autre étang, cliquez dessus en mode 📏 Berges.`;
      if (btn) btn.textContent = '📏 Mesurer un autre étang';
    } else {
      if (txt) txt.innerHTML = "<strong>Mesurez vos berges sur la carte</strong> : cliquez sur le bouton, puis sur l'étang concerné. Tout le tour de l'étang est mesuré ; s'il n'y a qu'une partie à protéger, utilisez ensuite ✂️ (cliquez sur le début puis sur la fin).";
      if (btn) btn.textContent = '📏 Mesurer mes berges sur la carte';
    }
  }
  window._syncBergesHint = () => { try { syncBergesHint(); } catch (e) {} };
  // Bouton de l'encadré : remonte à la carte et passe en mode berges
  window._startBergesPick = () => {
    document.getElementById('leaflet-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    waterUserOff = false;
    if (mapKind() === 'linear') setWaterOn(true);
    else if (!(bergesPick && waterOn)) toggleBergesPick();
    syncWaterSelection();
    syncBergesHint();
    if (infoBar) infoBar.innerHTML = "📏 Cliquez sur l'étang dont vous voulez protéger les berges : son contour est mesuré.";
  };

  function syncCutButton() {
    btnCut.style.display = state.travaux.has('berges') && bergesLines.some(b => b.full) ? '' : 'none';
    if (btnCut.style.display === 'none' && bergeCut) endCut();
  }

  // Bouton 📏 : passe en mode berges (ou en sort) quand les berges s'ajoutent à d'autres travaux
  function toggleBergesPick() {
    if (mapKind() === 'linear') { waterUserOff = false; setWaterOn(true); return; }
    bergesPick = !(bergesPick && waterOn);
    if (bergesPick) { waterUserOff = false; setWaterOn(true); }
    btnBerges?.classList.toggle('active-berges', bergesPick);
    syncBergesHint();
    syncWaterSelection();
    if (infoBar) infoBar.innerHTML = bergesPick
      ? "📏 Mode berges : cliquez sur un plan d'eau pour mesurer ses berges. Cliquez à nouveau sur 📏 pour revenir aux étangs."
      : "Cliquez sur un plan d'eau pour l'ajouter ou le retirer.";
  }

  // Hachures pour le plan d'eau complet, quand seule une partie est retenue (motif ajouté une fois dans le SVG de la carte)
  function ensureHatch() {
    const svg = map.getPanes().overlayPane.querySelector('svg');
    if (!svg || svg.querySelector('#est-hatch')) return;
    const NS = 'http://www.w3.org/2000/svg';
    const defs = document.createElementNS(NS, 'defs');
    const pat = document.createElementNS(NS, 'pattern');
    pat.setAttribute('id', 'est-hatch');
    pat.setAttribute('patternUnits', 'userSpaceOnUse');
    pat.setAttribute('width', '7');
    pat.setAttribute('height', '7');
    pat.setAttribute('patternTransform', 'rotate(45)');
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', '0'); line.setAttribute('y1', '0'); line.setAttribute('x2', '0'); line.setAttribute('y2', '7');
    line.setAttribute('stroke', '#DB2777'); line.setAttribute('stroke-width', '2'); line.setAttribute('stroke-opacity', '0.6');
    pat.appendChild(line); defs.appendChild(pat); svg.insertBefore(defs, svg.firstChild);
  }

  function syncWaterSelection() {
    ensureHatch();
    waterCandidates.forEach(c => {
      if (c.pond && !state.ponds.includes(c.pond)) c.pond = null;
      if (c.zone && !state.zones.includes(c.zone)) c.zone = null;
      if (c.berge && !bergesLines.includes(c.berge)) c.berge = null;
      const berge = !!c.berge && waterTarget() === 'berges';
      c.layer.setStyle(berge
        ? { color: '#1E88E5', fillColor: '#42A5F5', fillOpacity: 0.2, weight: 1, dashArray: '4,4' }   // seul le trait jaune = berge retenue
        : waterSelected(c)
          ? { color: '#DB2777', fillColor: 'url(#est-hatch)', fillOpacity: 1, weight: 1.5, dashArray: '5,4' }
          : { color: '#1E88E5', fillColor: '#42A5F5', fillOpacity: 0.25, weight: 1, dashArray: null });
    });
  }

  function pondsMessage() {
    const n = state.ponds.length;
    if (infoBar) infoBar.innerHTML = `✅ ${n} étang${n > 1 ? 's' : ''} à mesurer. Cliquez sur un plan d'eau pour l'ajouter ou le retirer.`
      + (n && map.getZoom() < 15 ? ' Zoomez pour ajuster un contour.' : '');
  }

  // Numéro affiché sur chaque étang, dans l'ordre de la liste
  function labelPonds() {
    state.ponds.forEach((p, i) => {
      if (!p.layer) return;
      const txt = `Étang ${i + 1}<span class="pond-area">${(p.surfM2 || 0).toLocaleString('fr-FR')} m²</span>`;
      if (p.layer.getTooltip()) p.layer.setTooltipContent(txt);
      else p.layer.bindTooltip(txt, { permanent: true, direction: 'center', className: 'pond-label' });
    });    scheduleSmartLabels();
  }

  // Poignées de retouche : seulement quand on est assez près ; plus loin, elles recouvriraient les petits étangs
  const EDIT_ZOOM = 15;
  // Écart moyen, en pixels à l'écran, entre deux points du contour d'un étang
  function pondHandleSpacing(layer) {
    const raw = layer.getLatLngs();
    const ring = Array.isArray(raw[0]) ? raw[0] : raw;
    if (ring.length < 2) return 0;
    let len = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = map.latLngToLayerPoint(ring[i]);
      const b = map.latLngToLayerPoint(ring[(i + 1) % ring.length]);
      len += a.distanceTo(b);
    }
    return len / ring.length;
  }
  function updatePondEditors() {
    const z = map.getZoom();
    // Taille des poignées selon le zoom : petites de loin, plus grandes de près (un peu plus sur écran tactile)
    const size = (z >= 19 ? 12 : z >= 18 ? 10 : z >= 17 ? 7 : z >= 16 ? 5 : 4) + (L.Browser.touch ? 2 : 0);
    map.getContainer().style.setProperty('--edit-handle', size + 'px');
    // Points intermédiaires (pour ajouter un point) seulement de près : sinon ils doublent le nombre de carrés
    map.getContainer().classList.toggle('edit-no-middle', z < 17);
    state.ponds.forEach(p => {
      if (!p.editor || !p.layer) return;
      // Pas de poignées sur un étang trop petit à l'écran : elles se chevaucheraient en un amas de carrés
      const on = z >= EDIT_ZOOM && pondHandleSpacing(p.layer) >= size * 2.5;
      if (on && !p.editor.enabled()) p.editor.enable();
      if (!on && p.editor.enabled()) p.editor.disable();
    });
    state.zones.forEach(zn => {
      if (!zn.editor) return;
      const on = zonesLayer.hasLayer(zn.layer) && z >= EDIT_ZOOM && pondHandleSpacing(zn.layer) >= size * 2.5;
      if (on && !zn.editor.enabled()) zn.editor.enable();
      if (!on && zn.editor.enabled()) zn.editor.disable();
    });
    bergesLines.forEach(b => {
      const on = z >= EDIT_ZOOM && pondHandleSpacing(b.layer) >= size * 2.5;
      if (on && !b.editor.enabled()) b.editor.enable();
      if (!on && b.editor.enabled()) b.editor.disable();
    });
  }
  map.on('zoomend', updatePondEditors);

  // Retire un étang ajouté par clic (clic sur l'étang lui-même ou sur son contour)
  function removeWaterPond(pond) {
    if (pond.editor && pond.editor.enabled()) pond.editor.disable();
    const i = state.ponds.indexOf(pond);
    if (i >= 0) state.ponds.splice(i, 1);
    pondsLayer.removeLayer(pond.layer);
    state.pondsAsking = false;
    syncWaterSelection();
    syncPondTotals();
    renderPonds();
    pondsMessage();
    window._renderLegend?.();
  }

  function zonesMessage() {
    const n = state.zones.filter(z => z.type === 'faucardage').length;
    if (infoBar) infoBar.innerHTML = `✅ ${n} zone${n > 1 ? 's' : ''} de faucardage. Cliquez sur un plan d'eau pour l'ajouter ou le retirer.`;
  }

  function removeWaterZone(zone) {
    dropZoneEditor(zone);
    const i = state.zones.indexOf(zone);
    if (i >= 0) state.zones.splice(i, 1);
    zonesLayer.removeLayer(zone.layer);
    syncZones();
    syncWaterSelection();
    zonesMessage();
  }

  function toggleWaterZone(cand) {
    if (cand.zone && state.zones.includes(cand.zone)) { removeWaterZone(cand.zone); cand.zone = null; return; }
    const raw = cand.layer.getLatLngs();
    const rings = (Array.isArray(raw[0]) ? raw : [raw]).map((r, i) => simplifyRing(r, i === 0 ? 24 : 12));
    const color = ZONE_STYLE.faucardage.color;
    const zl = L.polygon(rings, { color, fillColor: color, fillOpacity: 0.2, weight: 2 });
    const zone = { type: 'faucardage', layer: zl, geojson: zl.toGeoJSON(), areaM2: zoneAreaM2(zl), key: cand.key };
    attachZoneEditor(zone);
    // La zone se dessine au-dessus de son contour : c'est elle qui reçoit le clic de retrait
    zl.on('click', ev => {
      if (!waterOn) return;
      if (ev.originalEvent) L.DomEvent.stop(ev.originalEvent);
      removeWaterZone(zone);
    });
    state.zones.push(zone);
    cand.zone = zone;
    syncZones();
    syncWaterSelection();
    zonesMessage();
  }

  function toggleWater(cand) {
    const target = waterTarget();
    if (target === 'berges') { toggleBerge(cand); return; }
    if (target === 'zone') { toggleWaterZone(cand); return; }
    if (waterSelected(cand)) {
      removeWaterPond(cand.pond);
      cand.pond = null;
      return;
    } else {
      ensureMultiPonds();
      // Contour simplifié (24 sommets au plus) : assez précis pour la surface, et des poignées utilisables
      const raw = cand.layer.getLatLngs();
      const rings = (Array.isArray(raw[0]) ? raw : [raw]).map((r, i) => simplifyRing(r, i === 0 ? 24 : 12));
      const pl = L.polygon(rings, { color: '#DB2777', fillColor: '#F472B6', fillOpacity: 0.5, weight: 2.5 });
      pondsLayer.addLayer(pl);
      const pond = { layer: pl, key: cand.key, ...measurePond(pl) };
      state.ponds.push(pond);
      // Contour réglable (poignées visibles à partir du zoom 15) : déplacer un point recalcule la surface
      pond.editor = new L.Edit.Poly(pl);
      pl.on('edit', () => refreshPond(pond));
      // L'étang retenu se dessine au-dessus de son contour : c'est lui qui reçoit le clic de retrait
      pl.on('click', ev => {
        if (bergeCut) { if (ev.originalEvent) L.DomEvent.stop(ev.originalEvent); cutClick(ev.latlng); return; }
        if (!waterOn) return;
        if (ev.originalEvent) L.DomEvent.stop(ev.originalEvent);
        // En mode berges, un clic sur un étang retenu mesure ses berges au lieu de le retirer
        if (waterTarget() === 'berges') { const c = waterCandidates.find(x => x.key === pond.key); if (c) toggleBerge(c); return; }
        removeWaterPond(pond);
      });
      cand.pond = pond;
      updatePondEditors();
      checkEnvironmentalZones(pond.lat, pond.lng, pond.geojson?.geometry?.type === 'Polygon' ? pond.geojson.geometry : null);
    }
    state.pondsAsking = false;
    syncWaterSelection();
    syncPondTotals();
    renderPonds();
    pondsMessage();
    window._renderLegend?.();
  }

  // Mesure un contour : surface (trous retirés), périmètre, centre
  function measurePond(layer) {
    const raw = layer.getLatLngs();
    const rings = Array.isArray(raw[0]) ? raw : [raw];
    const outer = rings[0];
    const areaM2 = rings.reduce((a, ring, i) => a + (i === 0 ? 1 : -1) * L.GeometryUtil.geodesicArea(ring), 0);
    let perim = 0;
    for (let i = 0; i < outer.length; i++) perim += outer[i].distanceTo(outer[(i + 1) % outer.length]);
    const lat = outer.reduce((t, ll) => t + ll.lat, 0) / outer.length;
    const lng = outer.reduce((t, ll) => t + ll.lng, 0) / outer.length;
    return { surfM2: Math.round(Math.abs(areaM2)), perim: Math.round(perim), lat, lng, geojson: layer.toGeoJSON() };
  }

  function refreshPond(pond) {
    Object.assign(pond, measurePond(pond.layer));
    syncPondTotals();
    renderPonds();
    syncWaterSelection();
  }

  async function refreshWaterView() {
    const req = ++waterReq;
    const ref = linearKind() && !waterOn;   // fossé / cours d'eau : étangs visibles, non cliquables
    if (!waterOn && !ref) return;
    if (map.getZoom() < 11) {
      waterLayer.clearLayers();
      waterCandidates = [];
      btnWater.title = 'Zoomez pour afficher les plans d\'eau';
      return;
    }
    btnWater.title = '';
    if (waterMsgWanted && infoBar) infoBar.innerHTML = "⏳ Chargement des plans d'eau…";
    const b = map.getBounds();
    const url = 'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature'
      + '&typeNames=BDTOPO_V3:surface_hydrographique&outputFormat=application/json&srsName=EPSG:4326&count=800'
      + '&bbox=' + [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].join(',') + ',urn:ogc:def:crs:EPSG::4326';
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok || req !== waterReq) return;
      const data = await res.json();
      if (req !== waterReq || (!waterOn && !(linearKind() && !waterOn))) return;
      waterLayer.clearLayers();
      waterCandidates = [];
      (data.features || []).forEach(f => {
        const props = f.properties || {};
        if (!WATER_NATURES.includes(props.nature)) return;
        const g = f.geometry;
        if (!g) return;
        const parts = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : [];
        parts.forEach((rings, idx) => {
          const latlngs = rings.map(ring => ring.map(([x, y]) => [y, x]));
          if (ref) {   // simple repère : pas de clic, pas de sélection
            waterLayer.addLayer(L.polygon(latlngs, { color: '#1E88E5', weight: 1, fillColor: '#42A5F5', fillOpacity: 0.2, interactive: false }));
            return;
          }
          const layer = L.polygon(latlngs, { color: '#1E88E5', weight: 1, fillColor: '#42A5F5', fillOpacity: 0.25 });
          const cand = { key: (props.cleabs || f.id) + '#' + idx, layer, pond: null, zone: null, berge: null };
          // Ce plan d'eau est-il déjà retenu ?
          cand.pond = state.ponds.find(p => p.key === cand.key) || null;
          cand.zone = state.zones.find(z => z.key === cand.key) || null;
          cand.berge = bergesLines.find(b => b.key === cand.key) || null;
          layer.on('click', ev => { if (ev.originalEvent) L.DomEvent.stop(ev.originalEvent); if (cutClick(ev.latlng)) return; toggleWater(cand); });
          waterLayer.addLayer(layer);
          waterCandidates.push(cand);
        });
      });
      if (ref) return;
      syncWaterSelection();
      if (waterMsgWanted && infoBar) {
        waterMsgWanted = false;
        infoBar.innerHTML = waterCandidates.length
          ? `💧 ${waterCandidates.length} plan(s) d'eau dans la vue. Cliquez dessus pour les ajouter ou les retirer.`
          : "💧 Aucun plan d'eau dans cette vue. Déplacez la carte ou élargissez la zone.";
      }
    } catch (err) {
      console.warn("[plans d'eau] calque indisponible :", err);
      if (waterMsgWanted && infoBar) {
        waterMsgWanted = false;
        infoBar.innerHTML = "⚠️ Le calque des plans d'eau est indisponible pour le moment.";
      }
    }
  }

  // Deux modes qui s'excluent : sélection des plans d'eau par clic, ou tracé à la main (« Tracer la surface »)
  function setWaterOn(on, opts = {}) {
    if (on) {
      setMode('water');          // coupe l'outil de tracé à la main, sinon il capte les clics
      waterOn = true;
      btnWater.classList.add('active-surface');
      if (!opts.auto) {
        if (map.getZoom() < 11) map.setZoom(12);
        waterMsgWanted = true;
      } else if (infoBar && /Cliquez sur un plan d'eau/.test(infoBar.textContent)) {
        infoBar.innerHTML = '';   // le message de l'autre mode (étangs ou zones) n'a plus lieu d'être
      }
      refreshWaterView();
    } else {
      waterOn = false;
      waterReq++;   // une requête encore en cours ne doit pas redessiner le calque
      btnWater.classList.remove('active-surface');
      waterLayer.clearLayers();
      waterCandidates = [];
      const target = waterTarget();
      setMode(target === 'berges' ? 'berges' : mapKind() === 'pond' ? 'surface' : 'none');   // on revient au tracé à la main
    }
  }
  btnWater.addEventListener('click', () => { waterUserOff = waterOn; setWaterOn(!waterOn); });
  map.on('moveend', () => { clearTimeout(waterTimer); waterTimer = setTimeout(refreshWaterView, 400); });
  refreshWaterView();

  // ── COURS D'EAU (IGN BD TOPO) ──
  // Toujours affichés comme repères (non cliquables) ; en mode « rivière », un clic sélectionne une portion
  // que l'on allonge ou raccourcit en faisant glisser ses deux poignées le long du cours d'eau.
  const riverLayer = L.featureGroup().addTo(map);
  const riverSelLayer = L.featureGroup().addTo(map);
  let riverFeats = [], riverReq = 0, riverTimer = null;
  const RIVER_WIDTH = { 'Entre 0 et 5 m': 3, 'Entre 5 et 15 m': 10, 'Entre 15 et 50 m': 25, 'Plus de 50 m': 60 };
  function renderRivers() {
    const pick = currentDrawMode === 'river';
    window._riverPick = pick;
    riverLayer.clearLayers();
    riverFeats.forEach(f => {
      const line = L.polyline(f.ll, { color: '#1E88E5', weight: pick ? 4 : 2.5, opacity: pick ? 0.95 : 0.7,
        dashArray: f.p.persistance === 'Intermittent' ? '6 5' : null, interactive: false });
      riverLayer.addLayer(line);
      if (!pick) return;
      // Zone de clic plus large que le trait, pour viser facilement (doigt sur mobile)
      const hit = L.polyline(f.ll, { color: '#0D47A1', opacity: 0, weight: 22 });
      hit.on('mouseover', () => line.setStyle({ color: '#0D47A1', weight: 6 }));
      hit.on('mouseout', () => line.setStyle({ color: '#1E88E5', weight: 4 }));
      if (f.name) hit.bindTooltip(f.name, { sticky: true, direction: 'top', className: 'river-tip' });
      hit.on('click', ev => { L.DomEvent.stop(ev); pickRiver(f, ev.latlng); });
      riverLayer.addLayer(hit);
    });
  }
  async function refreshRivers() {
    const req = ++riverReq;
    if (map.getZoom() < 13) { riverFeats = []; renderRivers(); return; }
    const b = map.getBounds().pad(0.6);
    const url = 'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature'
      + '&typeNames=BDTOPO_V3:troncon_hydrographique&outputFormat=application/json&srsName=EPSG:4326&count=2000'
      + '&bbox=' + [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].join(',') + ',urn:ogc:def:crs:EPSG::4326';
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok || req !== riverReq) return;
      const data = await res.json();
      if (req !== riverReq) return;
      const out = [];
      (data.features || []).forEach(ft => {
        const p = ft.properties || {}, g = ft.geometry;
        if (!g || String(p.position_par_rapport_au_sol || '0').startsWith('-')) return;   // tronçons souterrains
        const parts = g.type === 'MultiLineString' ? g.coordinates : g.type === 'LineString' ? [g.coordinates] : [];
        parts.forEach(c => {
          if (c.length < 2) return;
          out.push({ p, ll: c.map(([x, y]) => L.latLng(y, x)), cde: p.liens_vers_cours_d_eau || null, name: p.cpx_toponyme_de_cours_d_eau || '' });
        });
      });
      riverFeats = out;
      renderRivers();
    } catch (err) { console.warn("[cours d'eau] calque indisponible :", err); }
  }
  window._renderRivers = renderRivers;
  map.on('moveend', () => { clearTimeout(riverTimer); riverTimer = setTimeout(refreshRivers, 450); });
  refreshRivers();

  // Suit le cours d'eau de part et d'autre du tronçon cliqué (même cours d'eau, bras principal aux embranchements)
  function riverPath(f) {
    const near = (a, b) => a.distanceTo(b) < 3;
    const same = x => f.cde ? x.cde === f.cde : f.name ? x.name === f.name : (!x.cde && !x.name);
    let pts = f.ll.slice();
    const used = new Set([f]);
    [true, false].forEach(atEnd => {
      for (let guard = 0; guard < 120; guard++) {
        const tip = atEnd ? pts[pts.length - 1] : pts[0];
        const cand = riverFeats.filter(x => !used.has(x) && same(x) && (near(x.ll[0], tip) || near(x.ll[x.ll.length - 1], tip)));
        if (!cand.length) break;
        const nx = cand.length === 1 ? cand[0] : (cand.find(x => x.p.type_de_bras === 'Principal' && !x.p.fictif) || cand.find(x => x.p.type_de_bras === 'Principal'));
        if (!nx) break;
        used.add(nx);
        const seg = near(nx.ll[0], tip) ? nx.ll.slice() : nx.ll.slice().reverse();
        pts = atEnd ? pts.concat(seg.slice(1)) : seg.slice(1).reverse().concat(pts);
      }
    });
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i - 1].distanceTo(pts[i]));
    return { pts, cum, total: cum[cum.length - 1] };
  }
  // Point situé à s mètres du début du chemin
  function pathPoint(P, s) {
    s = Math.max(0, Math.min(P.total, s));
    let i = 1;
    while (i < P.cum.length - 1 && P.cum[i] < s) i++;
    const seg = P.cum[i] - P.cum[i - 1] || 1, t = (s - P.cum[i - 1]) / seg;
    const a = P.pts[i - 1], b = P.pts[i];
    return L.latLng(a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t);
  }
  // Abscisse (en mètres le long du chemin) du point du cours d'eau le plus proche de ll
  function pathProject(P, ll) {
    const z = 18, q = map.project(ll, z);
    let best = { d: Infinity, s: 0 };
    for (let i = 1; i < P.pts.length; i++) {
      const a = map.project(P.pts[i - 1], z), b = map.project(P.pts[i], z);
      const c = L.LineUtil.closestPointOnSegment(q, a, b);
      const d = c.distanceTo(q);
      if (d < best.d) {
        const ab = a.distanceTo(b) || 1;
        best = { d, s: P.cum[i - 1] + (P.cum[i] - P.cum[i - 1]) * (c.distanceTo(a) / ab) };
      }
    }
    return best.s;
  }
  function pathSlice(P, s0, s1) {
    const out = [pathPoint(P, s0)];
    for (let i = 1; i < P.pts.length - 1; i++) if (P.cum[i] > s0 && P.cum[i] < s1) out.push(P.pts[i]);
    out.push(pathPoint(P, s1));
    return out;
  }
  // Tronçons retenus (fossé ou cours d'eau) : portions du tracé IGN ou tracés à la main, dans l'ordre d'ajout
  const lins = [];
  const linLen = it => it.type === 'pick' ? it.s1 - it.s0 : polyLen(it.layer.getLatLngs());
  const linPts = it => it.type === 'pick' ? pathSlice(it.P, it.s0, it.s1) : it.layer.getLatLngs();
  function pickRiver(f, ll) {
    const P = riverPath(f);
    const sc = pathProject(P, ll);
    let s0 = Math.max(0, sc - 50), s1 = Math.min(P.total, sc + 50);
    if (s1 - s0 < 100) { if (s0 === 0) s1 = Math.min(P.total, 100); else s0 = Math.max(0, s1 - 100); }
    const R = { type: 'pick', P, s0, s1, name: f.name, classe: f.p.classe_de_largeur || null };
    lins.push(R);
    state.riviereNom = f.name || state.riviereNom || null;
    state.riviereClasse = R.classe || state.riviereClasse || null;
    // Largeur pré-remplie d'après la classe de largeur IGN du premier tronçon, tant que le client ne l'a pas saisie
    if (!state.fosseLargeurSaisie && lins.filter(x => x.type === 'pick').length === 1) {
      state.fosseLargeurM = mapKind() === 'ditch' ? Math.min(RIVER_WIDTH[R.classe] || 2, 2) : (RIVER_WIDTH[R.classe] || 3);
      const inp = document.getElementById('fosse-largeur');
      if (inp) inp.value = state.fosseLargeurM;
      const hint = document.getElementById('fosse-hint');
      if (hint) {
        hint.hidden = !R.classe;
        hint.textContent = R.classe ? `Largeur indiquée par l'IGN pour ${f.name || (mapKind() === 'ditch' ? 'ce tracé' : 'ce cours d\'eau')} : ${R.classe.toLowerCase()}. Corrigez-la si besoin.` : '';
      }
    }
    drawRiverSel(R, lins.length === 1);
    linSync();
    linMsg(`✅ Tronçon ${lins.length}${R.name ? ' (' + R.name + ')' : ''} : <strong>${Math.round(linLen(R)).toLocaleString('fr-FR')} m</strong>. Faites glisser les poignées ⇔ pour l'ajuster.${mapKind() === 'ditch' ? ' Un clic ailleurs sur la carte commence un autre tronçon.' : ''}`);
    checkEnvironmentalZones(state.lat, state.lng, null);
  }
  function drawRiverSel(R, first) {
    R.group = L.featureGroup().addTo(riverSelLayer);
    R.line = L.polyline(linPts(R), { color: '#DB2777', weight: 9, opacity: 0.9, lineCap: 'round' }).addTo(R.group);
    R.line.on('click', ev => L.DomEvent.stop(ev));   // un clic sur le tronçon ne commence pas un nouveau tracé
    const icon = L.divIcon({ className: 'river-handle', html: '<span>⇔</span>', iconSize: [30, 30], iconAnchor: [15, 15] });
    const handle = which => {
      const m = L.marker(pathPoint(R.P, which ? R.s1 : R.s0), { draggable: true, icon, zIndexOffset: 1000, title: 'Faites glisser le long du tracé' }).addTo(R.group);
      m.on('drag', () => {
        const s = pathProject(R.P, m.getLatLng());
        if (which) R.s1 = Math.max(R.s0 + 5, s); else R.s0 = Math.min(R.s1 - 5, s);
        R.line.setLatLngs(linPts(R));
        linSync();
      });
      m.on('dragend', () => { m.setLatLng(pathPoint(R.P, which ? R.s1 : R.s0)); });
    };
    handle(false); handle(true);
    if (first) map.fitBounds(R.line.getBounds().pad(0.8), { maxZoom: 17 });
  }
  // Recalcule le total, la surface, les étiquettes (longueur au milieu de chaque tronçon) et la liste sous la carte
  function linSync() {
    const many = lins.length > 1;
    const feats = [];
    let tot = 0;
    lins.forEach((it, i) => {
      const len = linLen(it), pts = linPts(it);
      tot += len;
      const layer = it.type === 'pick' ? it.line : it.layer;
      const at = it.type === 'pick' ? pathPoint(it.P, (it.s0 + it.s1) / 2) : lineMid(pts);
      setLenLabel(layer, `${many ? (i + 1) + ' · ' : ''}${Math.round(len).toLocaleString('fr-FR')} m`, at);
      feats.push({ type: 'Feature', properties: { troncon: i + 1, longueur_m: Math.round(len), cours_d_eau: it.name || null },
        geometry: { type: 'LineString', coordinates: pts.map(p => [p.lng, p.lat]) } });
    });
    state.fosseLongueurM = lins.length ? Math.round(tot) : null;
    state.lineaires = lins.map((it, i) => ({ troncon: i + 1, longueur_m: Math.round(linLen(it)), nom: it.name || null, trace: it.type === 'pick' ? 'IGN' : 'main' }));
    state.geojson = feats.length ? { type: 'FeatureCollection', features: feats } : null;
    if (lins.length) {
      const f0 = lins[0], c = f0.type === 'pick' ? pathPoint(f0.P, (f0.s0 + f0.s1) / 2) : lineMid(linPts(f0));
      state.lat = c.lat; state.lng = c.lng;
    }
    if (!lins.length) state.surface = 0;
    applyFosseSurface();
    renderLinList();
    window._renderLegend?.();
  }
  function removeLin(it) {
    const i = lins.indexOf(it);
    if (i < 0) return;
    if (it.type === 'pick') riverSelLayer.removeLayer(it.group);
    else { if (it.editor?.enabled()) it.editor.disable(); fosseLayer.removeLayer(it.layer); }
    lins.splice(i, 1);
    linSync();
  }
  function clearRiverSel() { [...lins].forEach(removeLin); }
  // Liste des tronçons sous la carte : longueur, ✕ pour retirer, total, « Ajouter un tronçon »
  function renderLinList() {
    const box = document.getElementById('lin-list');
    if (!box) return;
    const ditch = mapKind() === 'ditch';
    if (!lins.length) { box.innerHTML = ''; box.hidden = true; return; }
    box.hidden = false;
    const tot = lins.reduce((t, it) => t + linLen(it), 0);
    box.innerHTML = `<div class="lin-rows">${lins.map((it, i) => `<div class="pond-row lin-row"><span>Tronçon ${i + 1} · ${Math.round(linLen(it)).toLocaleString('fr-FR')} m${it.name ? ' · ' + it.name : ''}</span>`
      + `<button type="button" data-i="${i}" aria-label="Retirer le tronçon ${i + 1}" title="Retirer le tronçon ${i + 1}">✕</button></div>`).join('')}
      <button type="button" class="lin-add" id="lin-add">➕ Ajouter un tronçon</button></div>
      <div class="lin-total">${lins.length > 1 ? `Total : <strong>${lins.length} tronçons · ${Math.round(tot).toLocaleString('fr-FR')} m</strong>` : `Longueur : <strong>${Math.round(tot).toLocaleString('fr-FR')} m</strong>`}${ditch ? '' : ''}</div>`;
    box.querySelectorAll('button[data-i]').forEach(b => b.onclick = () => removeLin(lins[+b.dataset.i]));
    box.querySelector('#lin-add').onclick = () => {
      setMode('river');
      linMsg(ditch ? '➕ Cliquez sur un fossé en trait bleu, ou cliquez sur la carte le long du fossé pour le tracer point par point.'
        : '➕ Cliquez sur un cours d\'eau (trait bleu) pour ajouter un tronçon, ou <a href="#" id="river-manual">tracez-le à la main</a>.');
      document.getElementById('leaflet-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
  }
  function linMsg(html) {
    if (!infoBar) return;
    infoBar.innerHTML = html;
    document.getElementById('river-manual')?.addEventListener('click', e => { e.preventDefault(); setMode('fosse'); });
  }
  window._riverSel = () => { const R = [...lins].reverse().find(x => x.type === 'pick'); return R && { s0: R.s0, s1: R.s1, total: R.P.total, pts: R.P.pts.map(p => [p.lat, p.lng]), cum: R.P.cum }; };   // tests
  window._lins = () => lins.map(it => Math.round(linLen(it)));   // tests

  function setMode(mode) {
    // Tout autre outil de la carte masque les plans d'eau cliquables
    if (mode !== 'water' && waterOn && !keepWater) {
      waterOn = false;
      waterReq++;   // une requête encore en cours ne doit pas redessiner le calque
      btnWater.classList.remove('active-surface');
      waterLayer.clearLayers();
      waterCandidates = [];
    }
    drawPolygon.disable();
    drawPolyline.disable();
    drawFosse.disable();
    drawEpandageHydro.disable();
    drawEpandageCurage.disable();
    drawZone.disable();
    currentDrawMode = mode;
    if (window._riverPick !== undefined && window._riverPick !== (mode === 'river')) window._renderRivers?.();
    btnSurface && btnSurface.classList.remove('active-surface');
    btnBerges  && btnBerges.classList.remove('active-berges');
    if (btnFinish) btnFinish.style.display = 'none';

    if (mode === 'surface') {
      drawPolygon.enable();
      btnSurface && btnSurface.classList.add('active-surface');
      if (btnFinish) btnFinish.style.display = '';
      if (infoBar) infoBar.innerHTML = '';
    } else if (mode === 'berges') {
      drawPolyline.enable();
      btnBerges && btnBerges.classList.add('active-berges');
      if (btnFinish) btnFinish.style.display = '';
      if (infoBar) infoBar.innerHTML = '';
    } else if (mode === 'fosse') {
      // Tracé à la main d'un nouveau tronçon (les tronçons déjà retenus sont gardés)
      drawFosse.enable();
      if (btnFinish) btnFinish.style.display = '';
      if (infoBar) infoBar.innerHTML = "✏️ Cliquez le long du tronçon, d'un bout à l'autre, puis « ✅ Terminer le tracé ».";
    } else if (mode === 'epandage-hydro') {
      drawEpandageHydro.enable();
      if (btnFinish) btnFinish.style.display = '';
      if (infoBar) infoBar.innerHTML = '';
    } else if (mode === 'epandage-curage') {
      drawEpandageCurage.enable();
      if (btnFinish) btnFinish.style.display = '';
      if (infoBar) infoBar.innerHTML = '';
    } else if (mode === 'river') {
      const quoi = mapKind() === 'ditch' ? 'le fossé' : "le cours d'eau";
      if (infoBar && !lins.length && mapKind() === 'ditch') infoBar.innerHTML = "💧 Cliquez sur un fossé en trait bleu, ou <strong>cliquez sur la carte le long de votre fossé</strong> pour le tracer point par point.";
      else if (infoBar && !lins.length) infoBar.innerHTML = map.getZoom() < 13
        ? `🔎 Zoomez sur votre terrain, puis cliquez sur ${quoi} (trait bleu) à l'endroit des travaux, ou <a href="#" id="river-manual">tracez-le à la main</a>.`
        : `💧 Cliquez sur ${quoi} (trait bleu) à l'endroit des travaux. Pas de trait bleu à cet endroit ? <a href="#" id="river-manual">Tracez-le à la main</a>.`;
      document.getElementById('river-manual')?.addEventListener('click', e => { e.preventDefault(); setMode('fosse'); });
    } else if (mode === 'access') {
      if (infoBar) infoBar.innerHTML = "📍 Cliquez sur la carte à l'entrée de votre terrain";
    } else if (mode.startsWith('zone-')) {
      const c = ZONE_STYLE[mode.slice(5)]?.color || '#4E7D68';
      drawZone.options.shapeOptions = { color: c, fillColor: c, fillOpacity: 0.2, weight: 2 };
      drawZone.enable();
      if (btnFinish) btnFinish.style.display = '';
      if (infoBar) infoBar.innerHTML = '';
    }
  }
  // En mode étang, les plans d'eau cliquables sont affichés d'office (sauf si l'utilisateur les a masqués)
  window._setMapMode = mode => {
    if (mode === 'fosse') { setMode('fosse'); return; }   // fossé : pas de plans d'eau affichés
    if (mode === 'river') {   // fossé ou cours d'eau : sélection d'une portion (ou tracé à la main)
      if (waterOn) setWaterOn(false);
      btnWater.style.display = 'none';
      if (state.ponds.length) {   // un étang retenu avant ne compte pas dans un devis de fossé ou de rivière
        state.ponds.forEach(p => { if (p.editor?.enabled()) p.editor.disable(); pondsLayer.removeLayer(p.layer); });
        state.ponds = [];
        syncPondTotals(); renderPonds(); syncWaterSelection();
        linSync();
      }
      setMode('river');
      refreshWaterView();
      return;
    }
    btnWater.style.display = '';
    if (!waterOn) { waterLayer.clearLayers(); waterCandidates = []; }
    if (mode === 'surface' && !waterUserOff) { setWaterOn(true, { auto: true }); return; }
    if (mode === 'none' && waterAsZone() && !waterUserOff) { setWaterOn(true, { auto: true }); return; }
    if (mode === 'berges' && !waterUserOff) { setWaterOn(true, { auto: true }); return; }
    setMode(mode);
  };

  // ── TERMINER LE TRACÉ (bouton "Terminer") ──────────────────────
  function finishCurrentDrawing() {
    if (drawFosse._enabled) {
      if ((drawFosse._markers || []).length < 2) {
        if (infoBar) infoBar.innerHTML = '⚠️ Cliquez au moins 2 points le long du fossé.';
        return;
      }
      drawFosse._finishShape();
      return;
    }
    if (drawZone._enabled) {
      if ((drawZone._markers || []).length < 3) {
        if (infoBar) infoBar.innerHTML = '⚠️ Tracez au moins 3 points pour délimiter la zone.';
        return;
      }
      drawZone._finishShape();
      return;
    }
    if (drawPolygon._enabled) {
      if ((drawPolygon._markers || []).length < 3) {
        if (infoBar) infoBar.innerHTML = '⚠️ Tracez au moins 3 points pour créer une surface.';
        return;
      }
      drawPolygon._finishShape();
      return;
    }
    if (drawPolyline._enabled) {
      if ((drawPolyline._markers || []).length < 2) {
        if (infoBar) infoBar.innerHTML = '⚠️ Tracez au moins 2 points pour mesurer les berges.';
        return;
      }
      drawPolyline._finishShape();
      return;
    }
    if (drawEpandageHydro._enabled) {
      if ((drawEpandageHydro._markers || []).length < 3) {
        if (infoBar) infoBar.innerHTML = '⚠️ Tracez au moins 3 points pour délimiter la zone.';
        return;
      }
      drawEpandageHydro._finishShape();
      return;
    }
    if (drawEpandageCurage._enabled) {
      if ((drawEpandageCurage._markers || []).length < 3) {
        if (infoBar) infoBar.innerHTML = '⚠️ Tracez au moins 3 points pour délimiter la zone.';
        return;
      }
      drawEpandageCurage._finishShape();
    }
  }

  // Remet l'UI en état neutre sans ré-activer le dessin
  function resetDrawingUI() {
    drawPolygon.disable();
    drawPolyline.disable();
    drawFosse.disable();
    drawZone.disable();
    btnSurface && btnSurface.classList.remove('active-surface');
    btnBerges  && btnBerges.classList.remove('active-berges');
    if (btnFinish) btnFinish.style.display = 'none';
  }

  // Override _finishShape on both draw tools so disable() (which clears guide dashes)
  // runs BEFORE draw:created fires, regardless of how the drawing is finished.
  drawPolygon._finishShape = function() {
    const pts = (this._markers || []).map(m => m.getLatLng());
    if (pts.length < 3) return;
    this.disable();
    const layer = L.polygon([pts], { color: '#DB2777', fillColor: '#F472B6', fillOpacity: 0.25, weight: 2 });
    map.fire(L.Draw.Event.CREATED, { layer, layerType: 'polygon' });
  };

  drawFosse._finishShape = function() {
    const pts = (this._markers || []).map(m => m.getLatLng());
    if (pts.length < 2) return;
    this.disable();
    const layer = L.polyline(pts, { color: '#DB2777', weight: 5 });
    map.fire(L.Draw.Event.CREATED, { layer, layerType: 'polyline' });
  };

  drawPolyline._finishShape = function() {
    const pts = (this._markers || []).map(m => m.getLatLng());
    if (pts.length < 2) return;
    this.disable();
    const layer = L.polyline(pts, { color: '#EAB308', weight: 4 });
    map.fire(L.Draw.Event.CREATED, { layer, layerType: 'polyline' });
  };

  drawEpandageHydro._finishShape = function() {
    const pts = (this._markers || []).map(m => m.getLatLng());
    if (pts.length < 3) return;
    this.disable();
    const layer = L.polygon([pts], { color: '#F59E0B', fillColor: '#F59E0B', fillOpacity: 0.15, weight: 2, dashArray: '6,4' });
    map.fire(L.Draw.Event.CREATED, { layer, layerType: 'polygon' });
  };

  drawEpandageCurage._finishShape = function() {
    const pts = (this._markers || []).map(m => m.getLatLng());
    if (pts.length < 3) return;
    this.disable();
    const layer = L.polygon([pts], { color: '#F59E0B', fillColor: '#F59E0B', fillOpacity: 0.15, weight: 2, dashArray: '6,4' });
    map.fire(L.Draw.Event.CREATED, { layer, layerType: 'polygon' });
  };

  if (btnSurface) btnSurface.addEventListener('click', () => setMode('surface'));
  if (btnBerges)  btnBerges.addEventListener('click', toggleBergesPick);
  if (btnReset)   btnReset.addEventListener('click', () => {
    if (mapKind() === 'river' || mapKind() === 'ditch') {
      clearRiverSel();   // retire tous les tronçons
      drawnItems.clearLayers();
      state.geojson = null;
      setMode('river');
      return;
    }
    if (mapKind() === 'ditch') {
      drawnItems.clearLayers();
      state.geojson = null;
      setMode('fosse');
      if (infoBar) infoBar.innerHTML = "✏️ Tracé effacé. Cliquez le long du fossé, d'un bout à l'autre, puis « ✅ Terminer le tracé ».";
      return;
    }
    drawPolygon.disable(); drawPolyline.disable();
    drawEpandageHydro.disable(); drawEpandageCurage.disable();
    currentDrawMode = 'surface';
    drawnItems.clearLayers();
    if (state.travaux.has('berges')) setBergesMeasure(null);
    drawZone.disable();
    state.zones.forEach(dropZoneEditor);
    zonesLayer.clearLayers();
    state.zones = [];
    syncZones();
    if (isMultiPonds()) {
      // Les poignées de retouche sont dans une couche à part : on les retire avant les étangs
      state.ponds.forEach(p => { if (p.editor && p.editor.enabled()) p.editor.disable(); });
      pondsLayer.clearLayers();
      state.ponds = [];
      state.pondsAsking = false;
      syncPondTotals();
      renderPonds();
    }
    bergesLines.slice().forEach(b => { if (b.editor && b.editor.enabled()) b.editor.disable(); });
    bergesLines.length = 0;
    bergesLinesLayer.clearLayers();
    bergesManualLen = 0;
    endCut(); syncCutButton();
    syncWaterSelection();   // les plans d'eau retenus redeviennent bleus
    btnSurface && btnSurface.classList.remove('active-surface');
    btnBerges  && btnBerges.classList.remove('active-berges');
    if (btnFinish) btnFinish.style.display = 'none';
    const zoneEl = document.getElementById('zone-info');
    if (zoneEl) { zoneEl.innerHTML = ''; zoneEl.style.display = 'none'; }
    state.demandeAccompagnement = false;
    if (infoBar) infoBar.innerHTML = 'ℹ️ Dessin effacé. Choisissez un mode pour recommencer.';
  });

  if (btnFinish) btnFinish.addEventListener('click', finishCurrentDrawing);

  // Intercepte le clic sur le 1er sommet dès que ≥3 points existent.
  // On remplace le handler natif Leaflet.draw (_finishShape) par notre
  // finishCurrentDrawing() qui désactive l'outil AVANT de créer le polygone,
  // ce qui garantit la suppression des guides avant l'événement draw:created.
  map.on('draw:drawvertex', () => {
    [drawPolygon, drawEpandageHydro, drawEpandageCurage, drawZone].forEach(tool => {
      if (!tool._enabled || !tool._markers || tool._markers.length < 3) return;
      const firstMarker = tool._markers[0];
      firstMarker.off('click').on('click', ev => { L.DomEvent.stop(ev); finishCurrentDrawing(); });
    });
  });

  map.on(L.Draw.Event.CREATED, e => {
    resetDrawingUI();
    if (currentDrawMode.startsWith('zone-')) { handleZoneCreated(e); return; }
    if (currentDrawMode === 'fosse') { handleFosseCreated(e.layer); return; }

    // Route épandage draws to their own layer : chaque tracé est une zone, on peut en ajouter
    if (currentDrawMode === 'epandage-hydro' || currentDrawMode === 'epandage-curage') {
      const type = currentDrawMode === 'epandage-hydro' ? 'hydro' : 'curage';
      const layerGroup = type === 'hydro' ? epandageHydroLayer : epandageCurageLayer;
      layerGroup.addLayer(e.layer);
      try {
        const lls = e.layer.getLatLngs()[0];
        const area = Math.round(L.GeometryUtil.geodesicArea(lls));
        const center = e.layer.getBounds().getCenter();
        storageZones(type).push({ area, centroid: { lat: center.lat, lng: center.lng }, geojson: e.layer.toGeoJSON() });
        labelStorageZones(layerGroup);
        syncStorageState(type);
        refreshStorageUI(type);
        if (infoBar) infoBar.innerHTML = '';   // pas de bandeau pour une zone de stockage
        checkEpandageZones(type, center.lat, center.lng);
        // La distance est un plus : si elle échoue, la zone reste bien enregistrée
        try { updateStorageDistance(type); } catch (e2) { console.error('[distance stockage]', e2); }
      } catch(err) {
        if (infoBar) infoBar.innerHTML = '⚠️ Erreur lors du tracé — recommencez.';
        console.error('[epandage draw:created]', err);
      }
      currentDrawMode = 'surface';
      return;
    }

    // Étang(s) : chaque polygone tracé à la main s'ajoute à la liste, retouchable comme un étang cliqué
    if (e.layerType === 'polygon' && (isMultiPonds() || state.zoneType === 'etang')) {
      try { ensureMultiPonds(); addPondFromLayer(e.layer); }
      catch (err) { if (infoBar) infoBar.innerHTML = '⚠️ Erreur lors du calcul — veuillez retracer cet étang.'; console.error('[pond:add]', err); }
      return;
    }

    // Pond / berges drawing
    drawnItems.clearLayers();
    drawnItems.addLayer(e.layer);

    if (e.layerType === 'polygon') {
      try {
        const raw = e.layer.getLatLngs();
        const lls = Array.isArray(raw[0]) ? raw[0] : raw;
        const areaM2 = L.GeometryUtil.geodesicArea(lls);
        const areaHa = (areaM2 / 10000).toFixed(4);
        let perim = 0;
        for (let i = 0; i < lls.length; i++) perim += lls[i].distanceTo(lls[(i + 1) % lls.length]);
        perim = Math.round(perim);

        const surfEl  = document.getElementById('surface');
        const perimEl = document.getElementById('perimetre');
        if (surfEl)  { const m2 = Math.round(areaM2); surfEl.value = m2; state.surface = m2 / 10000; updateSurfaceHint(m2); }
        if (perimEl) { perimEl.value = perim;  state.perimetre = perim; }
        state.geojson = e.layer.toGeoJSON();
        state.lat = lls.reduce((s, ll) => s + ll.lat, 0) / lls.length;
        state.lng = lls.reduce((s, ll) => s + ll.lng, 0) / lls.length;
        computeEstimation();

        const areaM2display = Math.round(areaM2).toLocaleString('fr');
        const areaHaDisplay = parseFloat(areaHa).toLocaleString('fr', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
        if (infoBar) infoBar.innerHTML =
          `✅ Surface : <strong>${areaHaDisplay} ha</strong> <span style="color:rgba(29,78,216,.6);font-size:.85em;">(${areaM2display} m²)</span> &nbsp;·&nbsp; Périmètre : <strong>${perim.toLocaleString('fr')} m</strong> &nbsp;·&nbsp; <span style="font-size:.85em;">⬇️ Vérification des zones en cours…</span>`;
        resetDrawingUI();
        checkEnvironmentalZones(state.lat, state.lng, state.geojson?.geometry?.type === 'Polygon' ? state.geojson.geometry : null);
      } catch(err) {
        if (infoBar) infoBar.innerHTML = '⚠️ Erreur lors du calcul — veuillez retracez le polygone.';
        console.error('[draw:created]', err);
        resetDrawingUI();
      }
    }

    if (e.layerType === 'polyline') {
      const lls = e.layer.getLatLngs();
      let dist = 0;
      for (let i = 0; i < lls.length - 1; i++) dist += lls[i].distanceTo(lls[i + 1]);
      dist = Math.round(dist);
      // Contour de l'étang et périmètre : seulement quand la carte ne sert qu'aux berges
      if (mapKind() === 'linear') {
        const perimEl = document.getElementById('perimetre');
        if (perimEl) { perimEl.value = dist; state.perimetre = dist; }
        state.geojson = e.layer.toGeoJSON();
      }
      bergesManualLen = dist;
      if (state.travaux.has('berges')) setBergesMeasure(bergesTotal());
      syncBergesHint();
      const mid = Math.floor(lls.length / 2);
      state.lat = lls[mid].lat;
      state.lng = lls[mid].lng;
      computeEstimation();
      if (infoBar) infoBar.innerHTML = `✅ Longueur tracée : <strong>${dist.toLocaleString('fr')} m</strong> &nbsp;·&nbsp; <span style="font-size:.85em;">⬇️ Vérification des zones en cours…</span>`;
      resetDrawingUI();
      checkEnvironmentalZones(state.lat, state.lng);
    }
  });

  window.centerMapOn = (lng, lat) => {
    map.setView([lat, lng], 17);
    map.invalidateSize();
  };

  // Légende : seulement ce qui correspond aux travaux sélectionnés
  let legendEl = null;
  const mapLegend = L.control({ position: 'bottomleft' });
  mapLegend.onAdd = function() { legendEl = L.DomUtil.create('div', 'map-legend'); return legendEl; };
  mapLegend.addTo(map);
  // ── IMAGE DE LA CARTE (récapitulatif PDF) ──
  // Redessine sur un canvas le fond de carte et les tracés du client, cadrés sur ces tracés.
  // Les noms sont remplacés par de petites pastilles codées (É1, B2, S…) écartées les unes des autres ;
  // le détail de chaque pastille est renvoyé dans « legend » pour être listé sous la carte.
  window._mapSnapshot = async function(W = 1400, H = 760) {
    const base = [ignOrtho, ignPlan, planOSM].find(l => map.hasLayer(l)) || ignOrtho;
    const groups = [pondsLayer, drawnItems, zonesLayer, bergesLinesLayer, fosseLayer, riverSelLayer, epandageHydroLayer, epandageCurageLayer, exportLinkLayer];
    const paths = [], labels = [], pins = [];
    const collect = l => {
      if (l instanceof L.FeatureGroup) { l.eachLayer(collect); const t = l.getTooltip && l.getTooltip(); if (t && t.options.permanent && t._latlng) labels.push({ ll: t._latlng, html: t._content, color: t.getElement()?.style.color || '' }); return; }
      if (!(l instanceof L.Path) || typeof l.getLatLngs !== 'function' || !map.hasLayer(l)) return;
      paths.push(l);
      const t = l.getTooltip && l.getTooltip();
      if (t && t.options.permanent) labels.push({ ll: t._latlng || (l.getCenter ? l.getCenter() : null), html: t._content, color: t.getElement()?.style.color || '' });
    };
    groups.forEach(g => g && map.hasLayer(g) && g.eachLayer(collect));
    accessLayer.eachLayer(l => { if (l instanceof L.Marker) pins.push(l.getLatLng()); });
    // Cadrage sur les tracés (et l'accès), sinon la vue actuelle
    let bounds = null;
    paths.forEach(l => { try { const b = l.getBounds(); if (b.isValid()) bounds = bounds ? bounds.extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast()); } catch (e) {} });
    pins.forEach(ll => { bounds = bounds ? bounds.extend(ll) : L.latLngBounds(ll, ll); });
    // Zoom ajusté au plus près des tracés (pas seulement par paliers entiers) : tuiles du palier
    // inférieur, agrandies du facteur restant
    const pad = 45;
    let zf = map.getZoom();
    if (bounds) {
      const a0 = map.project(bounds.getNorthWest(), 0), b0 = map.project(bounds.getSouthEast(), 0);
      const ex = Math.max(1e-9, b0.x - a0.x), ey = Math.max(1e-9, b0.y - a0.y);
      zf = Math.log2(Math.min((W - 2 * pad) / ex, (H - 2 * pad) / ey));
      zf = Math.max(5, Math.min(19.6, zf));
    }
    const z = Math.min(19, Math.floor(zf));
    const sc = Math.pow(2, zf - z);                 // agrandissement de 1 à 2
    const center = bounds ? bounds.getCenter() : map.getCenter();
    const c = map.project(center, z).multiplyBy(sc);
    const tl = L.point(c.x - W / 2, c.y - H / 2);   // coin haut-gauche, en pixels agrandis
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#dfe7e2'; ctx.fillRect(0, 0, W, H);
    // Tuiles (zoom natif au plus), 6 à la fois ; une tuile qui ne vient pas est remplacée par la tuile
    // du niveau supérieur, agrandie (pas de trou gris)
    const nzMax = base.options.maxNativeZoom ?? base.options.maxZoom ?? 19;
    const nz = Math.min(z, nzMax);
    const ts = 256 * Math.pow(2, z - nz) * sc;      // taille d'une tuile à l'écran
    const x0 = Math.floor(tl.x / ts), x1 = Math.floor((tl.x + W) / ts), y0 = Math.floor(tl.y / ts), y1 = Math.floor((tl.y + H) / ts);
    const tiles = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push({ x, y });
    const tileUrl = (x, y, zz) => {
      const sub = base.options.subdomains ? base.options.subdomains[Math.abs(x + y) % base.options.subdomains.length] : '';
      return L.Util.template(base._url, L.extend({}, base.options, { s: sub, x, y, z: zz, r: '' }));
    };
    const getImg = url => new Promise(res => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      let done = false;
      const end = v => { if (!done) { done = true; res(v); } };
      img.onload = () => end(img); img.onerror = () => end(null);
      setTimeout(() => end(null), 9000);
      img.src = url;
    });
    const loadTile = async t => {
      let img = await getImg(tileUrl(t.x, t.y, nz));
      if (!img) { await new Promise(r => setTimeout(r, 900)); img = await getImg(tileUrl(t.x, t.y, nz)); }
      if (img) { try { ctx.drawImage(img, t.x * ts - tl.x, t.y * ts - tl.y, ts, ts); } catch (e) {} return; }
      // Repli : quart de la tuile du niveau supérieur
      const px = Math.floor(t.x / 2), py = Math.floor(t.y / 2);
      const parent = await getImg(tileUrl(px, py, nz - 1));
      if (parent) { try { ctx.drawImage(parent, (t.x % 2) * 128, (t.y % 2) * 128, 128, 128, t.x * ts - tl.x, t.y * ts - tl.y, ts, ts); } catch (e) {} }
    };
    for (let i = 0; i < tiles.length; i += 6) await Promise.all(tiles.slice(i, i + 6).map(loadTile));
    const P = ll => { const p = map.project(ll, z).multiplyBy(sc); return [p.x - tl.x, p.y - tl.y]; };
    const rings = ll => (Array.isArray(ll[0]) ? (Array.isArray(ll[0][0]) ? ll.flat() : ll) : [ll]);
    // Tracés : surfaces puis lignes, avec un liseré blanc pour ressortir sur la photo aérienne
    paths.sort((a, b) => (a instanceof L.Polygon ? 0 : 1) - (b instanceof L.Polygon ? 0 : 1)).forEach(l => {
      const o = l.options;
      if (o.opacity === 0 || (!o.stroke && !o.fill)) return;
      const trace = () => {
        ctx.beginPath();
        rings(l.getLatLngs()).forEach(r => {
          r.forEach((ll, i) => { const [x, y] = P(ll); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
          if (l instanceof L.Polygon) ctx.closePath();
        });
      };
      trace();
      if (l instanceof L.Polygon && o.fill !== false && o.fillColor && !String(o.fillColor).startsWith('url')) {
        ctx.globalAlpha = 0.42; ctx.fillStyle = o.fillColor; ctx.fill('evenodd'); ctx.globalAlpha = 1;
      }
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.setLineDash([]); ctx.lineWidth = Math.max(2, (o.weight || 2) * 1.6) + 3; ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.stroke();
      ctx.setLineDash(o.dashArray ? String(o.dashArray).split(/[ ,]+/).map(Number).map(n => n * 1.6) : []);
      ctx.lineWidth = Math.max(2, (o.weight || 2) * 1.6); ctx.strokeStyle = o.color || '#333'; ctx.stroke();
      ctx.setLineDash([]);
    });
    // Point d'accès
    pins.forEach(ll => {
      const [x, y] = P(ll);
      ctx.beginPath(); ctx.arc(x, y, 12, 0, 2 * Math.PI); ctx.fillStyle = '#1e3a8a'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.font = 'bold 20px sans-serif'; const t = 'Accès', w = ctx.measureText(t).width;
      ctx.fillStyle = '#1e3a8a'; ctx.fillRect(x + 18, y - 14, w + 14, 28); ctx.fillStyle = '#fff'; ctx.fillText(t, x + 25, y + 7);
    });
    // Pastilles codées, écartées les unes des autres (trait de rappel quand elles sont décalées)
    const legend = [], placed = [];
    const R = 17;
    const codeOf = name => {
      const m = name.match(/^(.*?)(?:\s+(\d+))?$/); const base_ = (m[1] || name).trim(), num = m[2] || '';
      const prefix = { 'Étang': 'É', 'Berge': 'B', 'Stockage': 'S', 'Faucardage': 'F', 'Export': 'X', 'Roseaux': 'R', 'Broyage': 'BF', 'Mise en tas': 'T' }[base_] || base_.slice(0, 2);
      return prefix + num;
    };
    labels.forEach(lb => {
      if (!lb.ll) return;
      const parts = String(lb.html).replace(/<span[^>]*>/g, '\n').replace(/<[^>]+>/g, '').split('\n').map(x => x.trim()).filter(Boolean);
      if (!parts.length) return;
      const [ax, ay] = P(lb.ll);
      const isDist = parts.length === 1 && /^\d[\d\s ]*m$/.test(parts[0]);
      const col = lb.color || '#9D174D';
      if (isDist) {   // distance travail → export : petit texte posé sur le trait
        ctx.font = 'bold 18px sans-serif'; const w = ctx.measureText(parts[0]).width;
        ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(ax - w / 2 - 6, ay - 12, w + 12, 24);
        ctx.fillStyle = '#1f2937'; ctx.textAlign = 'center'; ctx.fillText(parts[0], ax, ay + 6); ctx.textAlign = 'left';
        return;
      }
      const code = codeOf(parts[0]);
      let bx = ax, by = ay;
      const free = (x, y) => x > R + 4 && y > R + 4 && x < W - R - 4 && y < H - R - 4 && placed.every(p => Math.hypot(p[0] - x, p[1] - y) > 2 * R + 6);
      if (!free(bx, by)) {
        outer: for (let rad = 40; rad <= 200; rad += 30) for (let a = 0; a < 16; a++) {
          const x = ax + rad * Math.cos(a / 16 * 2 * Math.PI - Math.PI / 2), y = ay + rad * Math.sin(a / 16 * 2 * Math.PI - Math.PI / 2);
          if (free(x, y)) { bx = x; by = y; break outer; }
        }
      }
      placed.push([bx, by]);
      if (bx !== ax || by !== ay) {
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.beginPath(); ctx.arc(ax, ay, 4, 0, 2 * Math.PI); ctx.fillStyle = '#fff'; ctx.fill();
      }
      ctx.beginPath(); ctx.arc(bx, by, R, 0, 2 * Math.PI); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.stroke();
      ctx.fillStyle = col; ctx.font = `bold ${code.length > 2 ? 14 : 17}px sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(code, bx, by + 6); ctx.textAlign = 'left';
      legend.push({ code, name: parts[0], detail: parts.slice(1).join(' · '), color: col });
    });
    // Mention des sources
    ctx.font = '16px sans-serif';
    const src = base === planOSM ? '© OpenStreetMap' : '© IGN – Géoplateforme';
    const sw = ctx.measureText(src).width;
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(W - sw - 16, H - 26, sw + 16, 26);
    ctx.fillStyle = '#333'; ctx.fillText(src, W - sw - 8, H - 8);
    return { img: canvas.toDataURL('image/jpeg', 0.88), legend, W, H };
  };

  // ── ÉTIQUETTES QUI NE MASQUENT PAS LES PETITS ÉTANGS ──
  // Étiquette au centre quand l'étang (ou la zone, la berge) est assez grand à l'écran ;
  // sinon elle passe à côté, en plus petit, avec une flèche vers lui. Recalculé à chaque zoom.
  function placeSmartLabels() {
    const size = map.getSize();
    const placed = [];
    const over = (r, p, m) => r.x < p.x + p.w + m && p.x < r.x + r.w + m && r.y < p.y + p.h + m && p.y < r.y + r.h + m;
    // Une étiquette sortie évite les autres étiquettes et les autres étangs (contours)
    const shapes = [];
    const hit = r => r.x < 2 || r.y < 2 || r.x + r.w > size.x - 2 || r.y + r.h > size.y - 2 || placed.some(p => over(r, p, 3)) || shapes.some(p => over(r, p, 1));
    const items = [];
    map.eachLayer(l => {
      const t = l.getTooltip && l.getTooltip();
      if (!t || !t.options.permanent || !/pond-label/.test(t.options.className || '') || !l.getBounds) return;
      const el = t.getElement();
      if (!el || !t._latlng) return;
      let b; try { b = l.getBounds(); } catch (e) { return; }
      if (!b || !b.isValid()) return;
      const nw = map.latLngToContainerPoint(b.getNorthWest()), se = map.latLngToContainerPoint(b.getSouthEast());
      items.push({ t, el, nw, se, a: map.latLngToContainerPoint(t._latlng), area: (se.x - nw.x) * (se.y - nw.y) });
      shapes.push({ x: nw.x, y: nw.y, w: se.x - nw.x, h: se.y - nw.y });
    });
    // Les grands d'abord : leurs étiquettes centrées sont posées en premier
    items.sort((p, q) => q.area - p.area).forEach(({ t, el, nw, se, a }) => {
      const w = se.x - nw.x, h = se.y - nw.y;
      el.classList.remove('label-out');
      const lw0 = el.offsetWidth, lh0 = el.offsetHeight;
      if (w > lw0 * 1.2 && h > lh0 * 1.5) {
        t.options.direction = 'center'; t.options.offset = L.point(0, 0); t.update();
        placed.push({ x: a.x - lw0 / 2, y: a.y - lh0 / 2, w: lw0, h: lh0 });
        return;
      }
      el.classList.add('label-out');
      const lw = el.offsetWidth, lh = el.offsetHeight;
      // Côtés essayés à distance croissante (la flèche reste pointée vers l'étang)
      const opts = [];
      [0, 22, 44, 70].forEach(d => {
        const g = 8 + d;
        opts.push(['right', L.point(se.x - a.x + 2 + d, 0), { x: se.x + g, y: a.y - lh / 2, w: lw, h: lh }]);
        opts.push(['left', L.point(nw.x - a.x - 2 - d, 0), { x: nw.x - g - lw, y: a.y - lh / 2, w: lw, h: lh }]);
        opts.push(['top', L.point(0, nw.y - a.y - 2 - d), { x: a.x - lw / 2, y: nw.y - g - lh, w: lw, h: lh }]);
        opts.push(['bottom', L.point(0, se.y - a.y + 2 + d), { x: a.x - lw / 2, y: se.y + g, w: lw, h: lh }]);
      });
      const pick = opts.find(o => !hit(o[2])) || opts[0];
      t.options.direction = pick[0]; t.options.offset = pick[1]; t.update();
      placed.push(pick[2]);
    });
  }
  let smartLabelsRaf = 0;
  function scheduleSmartLabels() { cancelAnimationFrame(smartLabelsRaf); smartLabelsRaf = requestAnimationFrame(() => setTimeout(placeSmartLabels, 0)); }
  map.on('zoomend moveend resize', scheduleSmartLabels);
  window._placeSmartLabels = scheduleSmartLabels;

  window._renderLegend = function() {
    if (!legendEl) return;
    const rows = [];
    if (mapKind() === 'pond' || isMultiPonds()) {
      const fromWater = state.ponds.some(p => p.key);
      rows.push(`<div class="legend-item"><span class="legend-swatch" style="background:#DB2777;"></span> ${fromWater ? 'Étang retenu (compté)' : 'Étang'}</div>`);
      if (fromWater) rows.push(`<div class="legend-item"><span class="legend-swatch legend-hatch"></span> Reste du plan d'eau (non compté)</div>`);
    }
    if (mapKind() === 'ditch') rows.push(`<div class="legend-item"><span class="legend-swatch" style="background:#DB2777; height:4px;"></span> Fossé à curer</div>`);
    if (mapKind() === 'river') rows.push(`<div class="legend-item"><span class="legend-swatch" style="background:#DB2777; height:6px;"></span> Portion de cours d'eau retenue</div>`);
    rows.push(`<div class="legend-item"><span class="legend-swatch" style="background:#1E88E5; height:3px;"></span> Cours d'eau (repère)</div>`);
    if (state.travaux.has('berges')) rows.push(`<div class="legend-item"><span class="legend-swatch" style="background:#EAB308; height:4px;"></span> Berges (linéaire)</div>`);
    zoneTypesSelected().forEach(t => rows.push(`<div class="legend-item"><span class="legend-swatch" style="background:${ZONE_STYLE[t].color};"></span> ${ZONE_STYLE[t].label}</div>`));
    if ((state.travaux.has('hydrocurage') && state.destinationVaseHydro === 'sur-place') || (state.travaux.has('curage') && state.destinationVase === 'sur-place'))
      rows.push(`<div class="legend-item"><span class="legend-swatch legend-dashed" style="border-color:#F59E0B;background:rgba(245,158,11,.2);"></span> Zone de stockage de la vase</div>`);
    legendEl.innerHTML = rows.join('');
    legendEl.style.display = rows.length ? '' : 'none';
  };
  window._renderLegend();

  setMode('surface');
  setTimeout(() => map.invalidateSize(), 100);
  setTimeout(() => map.invalidateSize(), 400);
}

// ── ÉPANDAGE ───────────────────────────────────────────────────

function calcEpandageVol(type) {
  const surfM2 = (state.surface > 0 ? state.surface : 0) * 10000;
  if (!surfM2) return 0;
  if (type === 'hydro')
    return Math.round(surfM2 * state.epaisseurHydro / 100);
  return Math.round(surfM2 * (state.pctCurage / 100) * (state.profVase / 100));
}

function updateEpandageInfo(type) {
  const vol = calcEpandageVol(type);
  // Règle : 1,5 m² de stockage par m³ de vase (arrondi à 10 m² supérieurs)
  const minSurf = vol > 0 ? Math.ceil(vol * 1.5 / 10) * 10 : 0;
  const volEl  = document.getElementById(`epandage-vol-${type}`);
  const minEl  = document.getElementById(`epandage-min-${type}`);
  if (volEl) volEl.textContent = vol > 0 ? `${vol.toLocaleString('fr-FR')} m³` : '–';
  if (minEl) minEl.textContent = minSurf > 0
    ? `${minSurf.toLocaleString('fr-FR')} m² (${(minSurf / 10000).toFixed(2)} ha)`
    : '–';
}

function toggleEpandageSection(type, show) {
  if (type === 'curage') {
    const wrap = document.getElementById('curage-epandage-wrap');
    if (wrap) wrap.hidden = !show;
  }
  if (show) updateEpandageInfo(type);
}

window.geocodeEpandage = async function(type) {
  const inputId = type === 'hydro' ? 'adresse-stockage-hydro' : 'adresse-stockage-curage';
  const query = document.getElementById(inputId)?.value?.trim();
  if (!query) return;
  try {
    const res = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(query)}&limit=1`);
    const json = await res.json();
    const feat = json.features?.[0];
    if (!feat) { showToast('Adresse introuvable, essayez une formulation différente.', 'error'); return; }
    const [lng, lat] = feat.geometry.coordinates;
    if (leafletMap) { leafletMap.setView([lat, lng], 16); leafletMap.invalidateSize(); }
    document.getElementById('leaflet-map')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch {
    showToast('Erreur de géocodage, vérifiez votre connexion.', 'error');
  }
};

window.startEpandageDraw = function(type) {
  document.getElementById('leaflet-map')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  window._setMapMode?.('epandage-' + type);
};

function storageZones(type) { return type === 'hydro' ? state.epandageZonesHydro : state.epandageZonesCurage; }
// Un terrain est demandé mais aucune zone n'est encore tracée
function needsStorage(type) {
  const v = type === 'hydro' ? state.stockTypeHydro : state.stockTypeCurage;
  return STOCK_TERRAIN.includes(v) && storageZones(type).length === 0;
}
// État global du stockage : surface totale et géométrie unique (MultiPolygon si plusieurs zones)
function syncStorageState(type) {
  const zones = storageZones(type);
  const k = type === 'hydro' ? 'Hydro' : 'Curage';
  if (!zones.length) {
    state['epandageSurface' + k] = null; state['epandageCentroid' + k] = null; state['epandageGeojson' + k] = null;
    return;
  }
  const last = zones[zones.length - 1];
  state['epandageSurface' + k] = zones.reduce((t, z) => t + z.area, 0);
  state['epandageCentroid' + k] = last.centroid;
  if (zones.length === 1) {
    state['epandageGeojson' + k] = last.geojson;
  } else {
    state['epandageGeojson' + k] = { type: 'Feature', properties: {}, geometry: {
      type: 'MultiPolygon', coordinates: zones.map(z => z.geojson.geometry.coordinates) } };
  }
}
// Boutons, résultat et surface affichés selon les zones tracées
function refreshStorageUI(type) {
  const zones = storageZones(type);
  const total = zones.reduce((t, z) => t + z.area, 0);
  const drawBtn = document.getElementById(`epandage-draw-${type}`);
  const addBtn  = document.getElementById(`epandage-add-${type}`);
  const resEl   = document.getElementById(`epandage-result-${type}`);
  const valEl   = document.getElementById(`epandage-surface-${type}-val`);
  if (drawBtn) drawBtn.hidden = zones.length > 0;   // déjà tracée : plus de bouton « tracer »
  if (addBtn)  addBtn.hidden  = zones.length === 0;  // on propose d'en ajouter une autre
  if (resEl)   resEl.hidden   = zones.length === 0;
  if (valEl)   valEl.textContent = zones.length
    ? `${total.toLocaleString('fr-FR')} m² (${(total / 10000).toFixed(2)} ha)` + (zones.length > 1 ? ` · ${zones.length} zones` : '')
    : '–';
  window._updateExportGuide?.();
}

// Choix du type de stockage : terrain → carte et tracé tout de suite ; sac filtrant ; pas de surface
window.stockTypeChosen = function(type, value) {
  if (type === 'hydro') { state.stockTypeHydro = value; state.natureTerrainHydro = value; }
  else state.stockTypeCurage = value;
  const isTerrain = STOCK_TERRAIN.includes(value);
  const isSac = value === 'sac';
  const wrap = document.getElementById(`epandage-map-wrap-${type}`);
  const sac  = document.getElementById(`epandage-sac-${type}`);
  const none = document.getElementById(`epandage-no-terrain-${type}`);
  const drawBtn = document.getElementById(`epandage-draw-${type}`);
  if (wrap) wrap.hidden = !(isTerrain || isSac);
  if (sac)  sac.hidden  = !isSac;
  if (none) none.hidden = value !== 'none';
  if (drawBtn) drawBtn.textContent = isSac ? '🟠 Dessiner la zone des sacs (facultatif)' : '🟠 Tracer la zone de stockage';
  if (isTerrain || isSac) refreshStorageUI(type);
  if (isTerrain && !storageZones(type).length) window.startEpandageDraw(type);   // terrain : on trace tout de suite
  // sac filtrant : le tracé est proposé mais facultatif, on ne le lance pas d'office
  computeEstimation();
  window._updateExportGuide?.();
};

// Pas de surface : alternative choisie à l'étape destination (sacs filtrants ou évacuation)
window.chooseStockAlternative = function(type, alt) {
  if (type === 'hydro') {
    const dest = document.querySelector(`input[name="dest-vase-hydro"][value="${alt === 'sac' ? 'sur-place' : 'evacuation'}"]`);
    if (dest) { dest.checked = true; dest.dispatchEvent(new Event('change')); }
    if (alt === 'sac') {
      const tile = document.querySelector('input[name="stock-type-hydro"][value="sac"]');
      if (tile) { tile.checked = true; }
      window.stockTypeChosen('hydro', 'sac');
    }
  } else {
    const sel = document.getElementById('destination-vase');
    if (sel) { sel.value = alt === 'sac' ? 'sur-place' : 'evacuation'; sel.dispatchEvent(new Event('change')); }
    if (alt === 'sac') {
      const tile = document.querySelector('input[name="stock-type-curage"][value="sac"]');
      if (tile) { tile.checked = true; }
      window.stockTypeChosen('curage', 'sac');
    }
  }
};

// Pas de surface : passer à l'évacuation par nos soins
window.chooseEvacuation = function(type) {
  if (type === 'hydro') {
    const r = document.querySelector('input[name="dest-vase-hydro"][value="evacuation"]');
    if (r) { r.checked = true; r.dispatchEvent(new Event('change')); }
  } else {
    const sel = document.getElementById('destination-vase');
    if (sel) { sel.value = 'evacuation'; sel.dispatchEvent(new Event('change')); }
  }
};

window.resetEpandageMap = function(type) {
  (type === 'hydro' ? epandageHydroLayer : epandageCurageLayer)?.clearLayers();
  storageZones(type).length = 0;
  syncStorageState(type);
  if (storageLinkLayer) { storageLinkLayer.remove(); storageLinkLayer = null; }
  document.getElementById('storage-distance')?.remove();
  const zoneEl = document.getElementById(`epandage-zone-${type}`);
  if (zoneEl) { zoneEl.hidden = true; zoneEl.innerHTML = ''; }
  refreshStorageUI(type);
};

function ensureAccompagnementCheckbox() {
  if (document.getElementById('cb-accompagnement')) return;
  const zoneEl = document.getElementById('zone-info');
  if (!zoneEl) return;
  zoneEl.style.display = 'block';
  const wrap = document.createElement('label');
  wrap.className = 'zone-accomp-label';
  wrap.style.marginTop = '.5rem';
  wrap.innerHTML = `<input type="checkbox" id="cb-accompagnement" />
    <span class="zone-accomp-box" aria-hidden="true"></span>
    <span class="zone-accomp-text">
      <span class="zone-accomp-q">🤝 Besoin d'aide pour les démarches ?</span>
      <strong>Je souhaite être accompagné(e) dans les démarches administratives</strong>
      <em>Dossier Loi sur l'eau · évaluation d'incidences Natura 2000 · déclaration préfectorale… Nous prenons en charge les démarches à votre place.</em>
    </span>`;
  zoneEl.appendChild(wrap);
  wrap.querySelector('input').addEventListener('change', e => {
    state.demandeAccompagnement = e.target.checked;
    wrap.classList.toggle('is-checked', e.target.checked);
  });
}

// ── VÉRIFICATION ZONES ENVIRONNEMENTALES : moteur dans js/env-zones.js ──
const ENV_ZH_NOTE = `<div class="zone-indispo" style="margin-top:.6rem">💧 <strong>Zones humides :</strong> l'inventaire national n'est pas exhaustif. Un étang, une mare ou leurs abords peuvent être en zone humide sans y figurer : un contrôle sur le terrain reste indispensable avant tout travaux.</div>`;

function envMissing(failed) {
  if (!failed.length) return '';
  return `<div class="zone-indispo" style="margin-top:.6rem">⚠️ <strong>Vérification incomplète :</strong> ${failed.map(d => d.short).join(', ')} n'ont pas pu être contrôlées (service momentanément indisponible). Ne considérez pas ce résultat comme définitif.</div>`;
}

function envItems(list) {
  return list.map(z => `
        <div class="zone-item">
          <div class="zone-item-name">${z.icon} ${z.name}${z.siteName ? ` — <em>${z.siteName}</em>` : ''}</div>
          <div class="zone-item-impact">${z.impact}</div>
        </div>`).join('');
}

async function checkEpandageZones(type, lat, lng) {
  const zoneEl = document.getElementById(`epandage-zone-${type}`);
  if (!zoneEl || !lat || !lng) return;
  zoneEl.hidden = false;
  zoneEl.innerHTML = '<div class="zone-checking">🔍 Vérification des zones réglementaires en cours…</div>';
  const { found, failed } = await envQuery(lat, lng, null);
  if (failed.length === ENV_LAYERS.length) {
    zoneEl.innerHTML = '<div class="zone-indispo">⚠️ Vérification impossible pour le moment (service IGN indisponible). Nous la ferons lors de la visite technique.</div>';
    return;
  }
  const regl = found.filter(z => z.type !== 'info');
  zoneEl.innerHTML = regl.length
    ? `<div class="zone-alert">
        <div class="zone-alert-title">⚠️ Zone(s) réglementaire(s) sur la parcelle de stockage</div>${envItems(regl)}
      </div>`
    : '<div class="zone-ok">✅ Aucune zone protégée ni zone humide recensée sur cette parcelle.</div>';
  zoneEl.insertAdjacentHTML('beforeend', envMissing(failed));
  if (regl.length) ensureAccompagnementCheckbox();
}

let envCheckSeq = 0;
async function checkEnvironmentalZones(lat, lng, geometry) {
  const zoneEl = document.getElementById('zone-info');
  if (!zoneEl || !lat || !lng) return;
  const seq = ++envCheckSeq;

  zoneEl.style.display = 'block';
  zoneEl.innerHTML = '<div class="zone-checking">🔍 Vérification des zones environnementales en cours…</div>';

  const { found, failed } = await envQuery(lat, lng, geometry);
  if (seq !== envCheckSeq) return;   // un autre étang a été mesuré entre-temps

  if (failed.length === ENV_LAYERS.length) {
    zoneEl.innerHTML = `
      <div class="zone-indispo">
        ⚠️ La vérification automatique des zones environnementales n'a pas abouti (service IGN momentanément indisponible).<br>
        <span>Nous effectuerons ce contrôle lors du rendez-vous technique.</span>
      </div>`;
    return;
  }

  const zhFound   = found.filter(z => z.type === 'zh' || z.type === 'eau');
  const ecoFound  = found.filter(z => z.type === 'eco');
  const infoFound = found.filter(z => z.type === 'info');
  const zhOnly    = found.some(z => z.type === 'zh');

  if (!zhFound.length && !ecoFound.length) {
    const info = infoFound.length ? `<div class="zone-ok" style="margin-top:.6rem">ℹ️ <strong>À savoir</strong>${envItems(infoFound)}</div>` : '';
    zoneEl.innerHTML = `
      <div class="zone-ok">
        ${failed.length ? '⚠️ <strong>Rien de détecté sur les contrôles qui ont pu être faits</strong>' : '✅ <strong>Aucune zone protégée ni zone humide recensée</strong>'}
        (Natura 2000, ${ENV_ABBR.ZNIEFF}, zones humides, cours d'eau, réserves, biotopes) à cet endroit.<br>
        <span>Ces données sont indicatives — vérification définitive lors de la visite technique.</span>
      </div>` + info + ENV_ZH_NOTE + envMissing(failed);
    return;
  }

  const zhHtml = zhFound.length ? `
    <div class="zone-alert zone-alert-zh">
      <div class="zone-alert-title">💧 ${zhOnly ? 'Zone humide recensée — loi sur l\'eau applicable' : 'Cours d\'eau — loi sur l\'eau applicable'}</div>${envItems(zhFound)}
    </div>` : '';
  const ecoHtml = ecoFound.length ? `
    <div class="zone-alert${zhFound.length ? ' zone-alert-mt' : ''}">
      <div class="zone-alert-title">⚠️ Zone(s) écologique(s) protégée(s) — réglementation spécifique</div>${envItems(ecoFound)}
    </div>` : '';

  const infoHtml = infoFound.length ? `
    <div class="zone-ok zone-alert-mt">ℹ️ <strong>À savoir</strong>${envItems(infoFound)}</div>` : '';

  zoneEl.innerHTML = zhHtml + ecoHtml + infoHtml + `
    <div class="zone-alert-footer-global">
      Données officielles à titre indicatif : INPN et BD TOPO (IGN), inventaires de zones humides (Réseau partenarial des données sur les zones humides). La vérification définitive est faite lors de la visite technique.
    </div>
    <div class="zone-glossaire">
      <strong>Sigles</strong> :
      ${ENV_ABBR.EIN} ·
      <abbr title="Zone Spéciale de Conservation">ZSC</abbr> ·
      <abbr title="Site d'Importance Communautaire">SIC</abbr> ·
      <abbr title="Zone de Protection Spéciale">ZPS</abbr> ·
      ${ENV_ABBR.ZNIEFF} ·
      <abbr title="Direction Départementale des Territoires (et de la Mer)">DDT(M)</abbr>
    </div>`
    + (zhOnly ? '' : ENV_ZH_NOTE) + envMissing(failed);
  ensureAccompagnementCheckbox();
  // Pas de défilement automatique : le résultat arrive pendant qu'on mesure ou sélectionne un autre étang
}

// ── BUILD DETAILS (pour Supabase) ─────────────────────────────
function buildDetails() {
  const d = { typeClient: state.typeClient };
  if (state.zoneType === 'fosse' && state.fosseLongueurM) d.fosse = { longueur_ml: state.fosseLongueurM, largeur_m: state.fosseLargeurM || 2, troncons: state.lineaires || [] };
  if (state.zoneType === 'riviere' && state.fosseLongueurM) d.riviere = { longueur_ml: state.fosseLongueurM, largeur_m: state.fosseLargeurM || 2, nom: state.riviereNom || null, classe_largeur_ign: state.riviereClasse || null, troncons: state.lineaires || [] };
  if (state.travaux.has('hydrocurage')) {
    const vol = Math.max(1, Math.round(surfOrDefault() * 10000 * state.epaisseurHydro / 100));
    const sacH = state.destinationVaseHydro === 'sur-place' && state.stockTypeHydro === 'sac' ? sacsEstimate(vol) : null;
    d.hydrocurage = {
      epaisseur_cm:          state.epaisseurHydro,
      volume_m3:             vol,
      destination_vase:      state.destinationVaseHydro,
      nature_terrain:        state.destinationVaseHydro === 'sur-place' ? (state.stockTypeHydro || null) : null,
      distance_depot_m:      state.destinationVaseHydro === 'sur-place' ? state.distanceDepotHydro : null,
      denivele_stockage:     state.destinationVaseHydro === 'sur-place' ? (state.deniveleHydro || null) : null,
      epandage_surface_m2:   state.destinationVaseHydro === 'sur-place' ? state.epandageSurfaceHydro : null,
      sacs_nombre:           sacH ? sacH.n : null,
      sacs_volume_m3:        sacH ? sacH.volM3 : null,
    };
  }
  const sacC = state.destinationVase === 'sur-place' && state.stockTypeCurage === 'sac'
    ? sacsEstimate(surfOrDefault() * 10000 * (state.pctCurage / 100) * (state.profVase / 100)) : null;
  if (state.travaux.has('curage'))
    d.curage = {
      prof_vase_cm:        state.profVase,
      pct_surface:         state.pctCurage,
      destination_vase:    state.destinationVase,
      epandage_surface_m2: state.destinationVase === 'sur-place' ? state.epandageSurfaceCurage : null,
      denivele_stockage:   state.destinationVase === 'sur-place' ? (state.deniveleCurage || null) : null,
      sacs_nombre:         sacC ? sacC.n : null,
      sacs_volume_m3:      sacC ? sacC.volM3 : null,
    };
  if (state.travaux.has('faucardage'))
    d.faucardage = {
      pct_couverture: state.pctFauc, jussie: state.faucJussie, vegetation_coupee: state.faucExport,
      surface_ha: state.surfFaucMesure ?? null, mesure: state.surfFaucMesure != null,
      especes: {
        roseaux: !!document.getElementById('fauc-roseaux')?.checked,
        jussie: !!document.getElementById('fauc-jussie')?.checked,
        nenuphars: !!document.getElementById('fauc-nenuphars')?.checked,
        autres: !!document.getElementById('fauc-autres')?.checked,
      },
    };
  if (state.travaux.has('berges'))
    d.berges = { longueur_ml: state.lgBerges, type: state.typeBerge, mesure: state.lgMesure != null };
  if (state.travaux.has('broyage-forestier'))
    d['broyage-forestier'] = { surface_ha: state.surfBroyageForestier, densite: state.densiteBroyage, mesure: state.surfBroyageMesure != null };
  if (state.travaux.has('broyage-roseaux'))
    d['broyage-roseaux'] = { surface_ha: state.surfBroyageRoseaux, avec_ramassage: state.avecRamassage, devenir: state.sortieRoseaux, mesure: state.surfRoseauxMesure != null };
  if (state.demandeAccompagnement) d.demandeAccompagnement = true;
  return d;
}

// ── VALIDATION & AFFICHAGE RÉSULTAT ──────────────────────────
function prepareEstimationResult() {
  const prenom = document.getElementById('c-prenom')?.value?.trim();
  const nom    = document.getElementById('c-nom')?.value?.trim();
  const email  = document.getElementById('c-email')?.value?.trim();
  const tel    = document.getElementById('c-tel')?.value?.trim();
  const rgpd   = document.getElementById('c-rgpd')?.checked;

  if (!nom || !email || !tel) {   // le prénom est facultatif
    showToast('Merci de remplir tous les champs obligatoires.', 'error');
    return;
  }
  if (!rgpd) {
    showToast('Veuillez accepter la politique de confidentialité.', 'error');
    return;
  }

  computeEstimation();
  const p6Lines = document.getElementById('p6-result-lines');
  const p6Total = document.getElementById('p6-total-amount');
  // Le client voit la fourchette globale et les travaux pris en compte, pas le détail du chiffrage
  if (p6Lines) {
    // Un sous-total par travail (quantité + fourchette), la fourchette globale reste au-dessus
    const subs = workSubtotals();
    const ht = state.typeClient !== 'particulier';
    p6Lines.innerHTML = subs.length > 0 ? subs.map(w => `<div class="p6-work">
        <div class="p6-work-name">${w.label}${w.detail ? `<small>${w.detail}</small>` : ''}</div>
        <div class="p6-work-val">${fmtRange(w.min, w.max)}${w.min || w.max ? (ht ? ' HT' : ' TTC') : ''}</div>
      </div>`).join('') : '';
  }
  if (p6Total) {
    const ht = state.typeClient !== 'particulier';
    const txt = document.getElementById('result-total-amount')?.textContent || '– €';
    p6Total.textContent = txt + (/€/.test(txt) ? (ht ? ' HT' : ' TTC') : '');
  }

  saveDemandeToFirestore();
  goToPanel(6);
}

async function saveDemandeToFirestore() {
  if (!db) return;
  const prenom     = document.getElementById('c-prenom')?.value?.trim();
  const nom        = document.getElementById('c-nom')?.value?.trim();
  const email      = document.getElementById('c-email')?.value?.trim();
  const tel        = document.getElementById('c-tel')?.value?.trim();
  const estimation = document.getElementById('result-total-amount')?.textContent || 'Non calculée';
  const geo = await geoPromise;
  try {
    const docRef = await db.collection('demandes').add({
      type: 'estimation',
      prenom, nom, email, telephone: tel,
      type_client:     state.typeClient,
      zone_type:       state.zoneType,
      recontact:       null,
      organisation:    document.getElementById('c-org')?.value?.trim() || '',
      fonction:        document.getElementById('c-fonction')?.value?.trim() || '',
      ...clientDetails(),
      zones_json: zonesPayloadJson(),
      acces_point: accesPointText(),
      delai:           document.getElementById('c-delai')?.value  || '',
      adresse:         document.getElementById('adresse')?.value  || '',
      surface_ha:      state.surface   || null,
      perimetre_ml:    state.perimetre || null,
      acces:           state.acces,
      travaux:         [...state.travaux],
      estimation_min:   lastEstMin || null,
      estimation_max:   lastEstMax || null,
      estimation_text:  estimation,
      estimation_lines: lastEstLines.map(l => ({ label: l.label, val: l.val, group: l.group || null })),
      details:         buildDetails(),
      infos_sup:       state.infosSup || null,
      geojson:         state.geojson ? JSON.stringify(state.geojson) : null,
      lat:             state.lat  || (selectedCoords ? selectedCoords[1] : null),
      lng:             state.lng  || (selectedCoords ? selectedCoords[0] : null),
      geojson_epandage_hydro:  state.epandageGeojsonHydro  ? JSON.stringify(state.epandageGeojsonHydro)  : null,
      lat_epandage_hydro:      state.epandageCentroidHydro?.lat  || null,
      lng_epandage_hydro:      state.epandageCentroidHydro?.lng  || null,
      geojson_epandage_curage: state.epandageGeojsonCurage ? JSON.stringify(state.epandageGeojsonCurage) : null,
      lat_epandage_curage:     state.epandageCentroidCurage?.lat || null,
      lng_epandage_curage:     state.epandageCentroidCurage?.lng || null,
      statut:          'nouveau',
      created_at:      firebase.firestore.FieldValue.serverTimestamp(),
      ...sessionMeta,
      ...geo,
    });
    currentDocId     = docRef.id;
    sessionCompleted = true;
    if (abandonDocId) {
      db.collection('abandons').doc(abandonDocId).update({ completed: true }).catch(() => {});
    }
  } catch (e) {
    console.error('[Firebase] Sauvegarde demande échouée :', e.code, e.message);
  }
}

// ── SOUMISSION ────────────────────────────────────────────────
const WEB3FORMS_KEY = 'd6047275-07ab-4b26-8be7-3b39b661f43b';

async function submitEstimation(recontact) {
  const prenom = document.getElementById('c-prenom')?.value?.trim();
  const nom    = document.getElementById('c-nom')?.value?.trim();
  const email  = document.getElementById('c-email')?.value?.trim();
  const tel    = document.getElementById('c-tel')?.value?.trim();

  const btnOui = document.getElementById('btn-oui-recontact');
  const btnNon = document.getElementById('btn-non-recontact');
  if (btnOui) { btnOui.disabled = true; }
  if (btnNon) { btnNon.disabled = true; btnNon.textContent = 'Envoi en cours…'; }

  const travaux = [...state.travaux].join(', ') || 'Non précisé';
  const estimation = document.getElementById('result-total-amount')?.textContent || 'Non calculée';

  const body = {
    access_key:  WEB3FORMS_KEY,
    _cc:         'vandaelemarcel@orange.fr',
    subject:      'contact@curagevandaele.fr',
    from_name:    'Site Curage Vandaele',
    redirect:     'false',
    _autoresponse: 'false',
    Prénom:      prenom,
    Nom:         nom,
    Email:       email,
    Téléphone:   tel,
    'Type client': state.typeClient,
    'Zone de travaux': state.zoneType,
    ...(state.zoneType === 'autre' ? { 'Description situation': document.getElementById('autre-description')?.value?.trim() || '' } : {}),
    ...(state.travaux.has('hydrocurage') && state.destinationVaseHydro === 'sur-place' ? { 'Adresse stockage hydrocurage': document.getElementById('adresse-stockage-hydro')?.value?.trim() || '' } : {}),
    ...(state.travaux.has('curage') && state.destinationVase === 'sur-place' ? { 'Adresse stockage curage': document.getElementById('adresse-stockage-curage')?.value?.trim() || '' } : {}),
    'Souhaite être recontacté': recontact ? 'Oui' : 'Non',
    ...(state.typeClient !== 'particulier' ? {
      Organisation: document.getElementById('c-org')?.value?.trim() || '',
      Fonction:     document.getElementById('c-fonction')?.value?.trim() || '',
      ...Object.fromEntries(Object.entries(clientDetails()).filter(([, v]) => v).map(([k, v]) => [CLIENT_DETAIL_LABELS[k] || k, v])),
    } : {}),
    Délai:       document.getElementById('c-delai')?.value || '',
    'Adresse chantier':       document.getElementById('adresse')?.value || 'Non renseignée',
    'Zones tracées sur la carte': zonesSummaryText() || 'Aucune',
    'Point d’accès (carte)': accesPointLink() || 'Non placé',
    'Surface (ha)':           state.surface  || 'Non mesurée',
    'Périmètre (ml)':         state.perimetre || 'Non mesuré',
    'Accès chantier':         state.acces,
    'Type de travaux':        travaux,
    'Estimation indicative':  estimation,
    ...(state.travaux.has('hydrocurage') ? (() => {
      const dispoHydro = document.querySelector('input[name="epandage-dispo-hydro"]:checked')?.value || 'oui';
      const vol = Math.max(1, Math.round(surfOrDefault() * 10000 * state.epaisseurHydro / 100));
      return {
        'Hydrocurage – épaisseur vase estimée (cm)': state.epaisseurHydro,
        'Hydrocurage – volume estimé (m³)': vol,
        'Hydrocurage – destination vase': state.destinationVaseHydro === 'evacuation' ? 'Évacuation par nos soins' : state.destinationVaseHydro === 'none' ? 'Pas de surface de stockage (alternative à définir)' : `Stockage sur terrain (${state.stockTypeHydro || 'type non précisé'}, ${state.distanceDepotHydro} m)`,
        ...(state.destinationVaseHydro === 'sur-place' ? {
          'Hydrocurage – terrain de stockage disponible': dispoHydro === 'oui' ? 'Oui' : 'Non – pas de terrain disponible',
          ...(state.epandageSurfaceHydro ? { 'Hydrocurage – surface de stockage mesurée (m²)': state.epandageSurfaceHydro } : {}),
          ...(state.deniveleHydro ? { 'Hydrocurage – dénivelé eau → stockage (m)': `${state.deniveleHydro.denivele_m} (eau ${state.deniveleHydro.z_eau} m, point haut ${state.deniveleHydro.z_stockage_max} m${state.deniveleHydro.z_trajet_max != null ? ', trajet max ' + state.deniveleHydro.z_trajet_max + ' m' : ''})` } : {}),
        } : {}),
      };
    })() : {}),
    ...(state.travaux.has('curage') ? (() => {
      const dispoCurage = document.querySelector('input[name="epandage-dispo-curage"]:checked')?.value || 'oui';
      return {
        'Curage – prof. vase (cm)':   state.profVase,
        'Curage – % surface':         state.pctCurage,
        'Curage – destination vase':  state.destinationVase,
        ...(state.destinationVase === 'sur-place' ? {
          'Curage – terrain de stockage disponible': dispoCurage === 'oui' ? 'Oui' : 'Non – pas de terrain disponible',
          ...(state.epandageSurfaceCurage ? { 'Curage – surface de stockage mesurée (m²)': state.epandageSurfaceCurage } : {}),
        } : {}),
      };
    })() : {}),
    ...(state.travaux.has('faucardage') ? {
      'Faucardage – % couverture':  state.pctFauc,
      'Faucardage – jussie':        state.faucJussie ? 'Oui' : 'Non',
      'Faucardage – végétation coupée': ({ 'sur-place': 'Laissée sur place', 'export-terrain': 'Exportée sur un point du terrain', 'reprise-terrain': 'Reprise et mise en tas sur un autre point du terrain', 'export-complet': 'Export complet hors du terrain' })[state.faucExport] || state.faucExport,
    } : {}),
    ...(state.travaux.has('berges') ? {
      'Berges – longueur (ml)':     state.lgBerges,
      'Berges – type':              state.typeBerge,
    } : {}),
    ...(state.travaux.has('broyage-forestier') ? {
      'Broyage forestier – surface (ha)': state.surfBroyageForestier,
      'Broyage forestier – densité':      state.densiteBroyage,
    } : {}),
    ...(state.travaux.has('broyage-roseaux') ? {
      'Broyage roseaux – surface (ha)':    state.surfBroyageRoseaux,
      'Broyage roseaux – devenir des roseaux': ({ broyage: 'Broyage seul, sur place', tas: 'Fauche, ramassage et mise en tas', export: 'Fauche, ramassage, mise en tas et export total' })[state.sortieRoseaux] || state.sortieRoseaux,
    } : {}),
    ...(state.infosSup ? { 'Informations complémentaires': state.infosSup } : {}),
  };

  // Mise à jour du champ recontact dans le doc Firestore existant
  if (db) {
    if (currentDocId) {
      db.collection('demandes').doc(currentDocId).update({
        recontact: recontact === true,
        updated_at: firebase.firestore.FieldValue.serverTimestamp(),
      }).catch(e => console.error('[Firebase] Recontact update failed:', e));
    } else {
      // Fallback si la sauvegarde initiale n'a pas encore abouti
      try {
        await db.collection('demandes').add({
          type: 'estimation',
          prenom, nom, email, telephone: tel,
          type_client:     state.typeClient,
          zone_type:       state.zoneType,
          recontact:       recontact === true,
          organisation:    document.getElementById('c-org')?.value?.trim() || '',
          fonction:        document.getElementById('c-fonction')?.value?.trim() || '',
          ...clientDetails(),
          zones_json: zonesPayloadJson(),
          acces_point: accesPointText(),
          delai:           document.getElementById('c-delai')?.value  || '',
          adresse:         document.getElementById('adresse')?.value  || '',
          surface_ha:      state.surface   || null,
          perimetre_ml:    state.perimetre || null,
          acces:           state.acces,
          travaux:         [...state.travaux],
          estimation_min:   lastEstMin || null,
          estimation_max:   lastEstMax || null,
          estimation_text:  estimation,
          estimation_lines: lastEstLines.map(l => ({ label: l.label, val: l.val, group: l.group || null })),
          details:         buildDetails(),
          infos_sup:       state.infosSup || null,
          geojson:         state.geojson ? JSON.stringify(state.geojson) : null,
          lat:             state.lat  || (selectedCoords ? selectedCoords[1] : null),
          lng:             state.lng  || (selectedCoords ? selectedCoords[0] : null),
          geojson_epandage_hydro:  state.epandageGeojsonHydro  ? JSON.stringify(state.epandageGeojsonHydro)  : null,
          lat_epandage_hydro:      state.epandageCentroidHydro?.lat  || null,
          lng_epandage_hydro:      state.epandageCentroidHydro?.lng  || null,
          geojson_epandage_curage: state.epandageGeojsonCurage ? JSON.stringify(state.epandageGeojsonCurage) : null,
          lat_epandage_curage:     state.epandageCentroidCurage?.lat || null,
          lng_epandage_curage:     state.epandageCentroidCurage?.lng || null,
          statut:          'nouveau',
          created_at:      firebase.firestore.FieldValue.serverTimestamp(),
        });
      } catch (e) {
        console.error('[Firebase] Sauvegarde demande échouée (fallback) :', e.code, e.message);
      }
    }
  }

  try {
    const res  = await fetch('https://api.web3forms.com/submit', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body:    JSON.stringify(body),
    });
    const data = await res.json();

    if (data.success) {
      document.querySelectorAll('.est-panel').forEach(p => p.classList.remove('active'));
      document.getElementById('stepper').style.display = 'none';
      const confirmPanel = document.getElementById('confirm-panel');
      const confirmTitle = document.getElementById('confirm-title');
      const confirmMsg   = document.getElementById('confirm-msg');
      if (recontact) {
        if (confirmTitle) confirmTitle.textContent = 'Demande envoyée !';
        if (confirmMsg) confirmMsg.innerHTML = 'Merci ! Notre équipe a bien reçu votre dossier et vous recontactera dans les <strong>48h ouvrées</strong> pour affiner le chiffrage et, si vous le souhaitez, convenir d\'une visite sur site gratuite.';
      } else {
        if (confirmTitle) confirmTitle.textContent = 'Estimation transmise !';
        if (confirmMsg) confirmMsg.innerHTML = 'Votre estimation a bien été enregistrée. Si vous souhaitez aller plus loin ou obtenir un devis précis, n\'hésitez pas à nous contacter au <strong>06 32 44 11 17</strong> ou à revenir sur cet outil.';
      }
      if (confirmPanel) confirmPanel.classList.add('active');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      showToast('Erreur lors de l\'envoi. Appelez-nous au 06 32 44 11 17.', 'error');
      if (btnOui) { btnOui.disabled = false; }
      if (btnNon) { btnNon.disabled = false; btnNon.textContent = 'Non, j\'ai juste besoin de l\'estimation indicative'; }
    }
  } catch {
    showToast('Erreur réseau. Appelez-nous au 06 32 44 11 17.', 'error');
    if (btnOui) { btnOui.disabled = false; }
    if (btnNon) { btnNon.disabled = false; btnNon.textContent = 'Non, j\'ai juste besoin de l\'estimation indicative'; }
  }
}

function showToast(msg, type) {
  const t = document.createElement('div');
  t.className = 'toast' + (type ? ' toast--' + type : '');
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 4500);
}

computeEstimation();
trackAbandon(1); // Enregistre la session dès l'ouverture de l'outil

// ── DÉTECTION RAISON D'ABANDON ────────────────────────────────
function markAbandonReason(reason) {
  if (sessionCompleted || abandonReasonSaved || !db || !abandonDocId) return;
  abandonReasonSaved = true;
  db.collection('abandons').doc(abandonDocId).update({
    reason,
    updated_at: firebase.firestore.FieldValue.serverTimestamp(),
  }).catch(() => {});
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') markAbandonReason('Onglet masqué / fermeture');
});
window.addEventListener('pagehide', () => {
  markAbandonReason('Navigation / changement de page');
});

// ── VIDÉOS DES TRAVAUX (étape 3) ──────────────────────────────
// Lues dès qu'elles sont visibles, mises en pause quand elles sortent de l'écran
// (le navigateur ne lance pas les vidéos hors champ et ne les relance pas toujours).
(function () {
  const vids = document.querySelectorAll('.travail-toggle video');
  if (!vids.length || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => {
      const v = e.target;
      if (e.isIntersecting) {
        v.muted = true;
        const p = v.play();
        if (p && p.catch) p.catch(() => {});
      } else {
        v.pause();
      }
    });
  }, { threshold: 0.25 });
  vids.forEach(v => io.observe(v));
})();
