/* ============================================================
   CURAGE VANDAELE – ADMIN JS (Firebase)
   ============================================================ */

const FIREBASE_CONFIG = {
  apiKey:            'AIzaSyCedrdegva_01oxW1zqhMX-qrRdn_Xczjc',
  authDomain:        'curage-vandaele.firebaseapp.com',
  projectId:         'curage-vandaele',
  storageBucket:     'curage-vandaele.firebasestorage.app',
  messagingSenderId: '391514836726',
  appId:             '1:391514836726:web:357672b95b8af8275426d7',
};

firebase.initializeApp(FIREBASE_CONFIG);
const auth = firebase.auth();
const db      = firebase.firestore();
const storage = firebase.storage();

const DEPOT_LAT = 50.317867;
const DEPOT_LNG = 1.915533;

let allDemandes   = [];
let currentFilter = 'all';
let currentSearch = '';
let adminMap      = null;
let routeMap      = null;
let currentSort   = 'desc';
let openId               = null;
let unsubscribe          = null;
let unsubscribeAbandons  = null;

// ── Interrupteur de l'outil d'estimation (config/estimation : active, message) ──
let estimActive = true;
let estimMessage = '';
function renderEstimToggle() {
  const b = document.getElementById('btn-estim-toggle');
  if (!b) return;
  b.textContent = estimActive ? '🧮 Estimation : active' : '⏸ Estimation : désactivée';
  b.classList.toggle('is-off', !estimActive);
}
db.collection('config').doc('estimation').onSnapshot(snap => {
  const d = snap.exists ? snap.data() : {};
  estimActive = d.active !== false;
  estimMessage = d.message || '';
  renderEstimToggle();
}, err => console.error('[Estimation] lecture de l\'interrupteur :', err.code, err.message));
document.getElementById('btn-estim-toggle')?.addEventListener('click', async () => {
  const ref = db.collection('config').doc('estimation');
  try {
    if (estimActive) {
      const msg = prompt("Message affiché aux visiteurs à la place de l'outil :",
        estimMessage || "L'outil d'estimation est en cours d'ajustement.");
      if (msg === null) return;
      await ref.set({ active: false, message: msg.trim().slice(0, 300), updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
    } else {
      await ref.set({ active: true, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
    }
  } catch (e) {
    alert("Impossible de modifier l'outil d'estimation : " + (e.code || e.message));
  }
});

// ── AUTH ─────────────────────────────────────────────────────
const loginScreen = document.getElementById('login-screen');
const dashboard   = document.getElementById('dashboard');
const detailPane  = document.getElementById('detail-pane');

// Identifiants (UID) des comptes autorisés à utiliser l'admin : Firebase Console > Authentication > Users
const ADMIN_UIDS = ['F7FYvcY1PAfx3PyAi8FGrX7U8Z13', 'KxXjiLnolHPGLRxBTK2CaBnrJ3y1'];

auth.onAuthStateChanged(user => {
  document.body.style.visibility = 'visible';
  if (user && !ADMIN_UIDS.includes(user.uid)) {
    // Compte connecté mais non autorisé : on le déconnecte et on le signale
    auth.signOut();
    const err = document.getElementById('login-error');
    if (err) { err.textContent = 'Ce compte n’a pas accès à l’administration.'; err.hidden = false; }
    return;
  }
  if (user) {
    // Cet appareil sert à l'administration : ses visites du site sont comptées « équipe », pas comme des visiteurs
    try { localStorage.setItem('cv_equipe', '1'); } catch (e) { /* stockage indisponible */ }
    loginScreen.hidden = true;
    dashboard.hidden   = false;
    set('user-email', user.email);
    startListener();
    showEmailsSection();
  } else {
    loginScreen.hidden = false;
    dashboard.hidden   = true;
    stopListener();
    allDemandes = [];
  }
});

document.getElementById('toggle-pwd')?.addEventListener('click', () => {
  const input = document.getElementById('l-password');
  const icon  = document.getElementById('eye-icon');
  const show  = input.type === 'password';
  input.type  = show ? 'text' : 'password';
  icon.innerHTML = show
    ? '<path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>'
    : '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
});

document.getElementById('login-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  const btn        = document.getElementById('login-btn');
  const errEl      = document.getElementById('login-error');
  const email      = document.getElementById('l-email').value.trim();
  const pass       = document.getElementById('l-password').value;
  const rememberMe = document.getElementById('remember-me')?.checked ?? true;

  btn.disabled    = true;
  btn.textContent = 'Connexion…';
  errEl.hidden    = true;

  try {
    await auth.setPersistence(rememberMe ? 'local' : 'session');
    await auth.signInWithEmailAndPassword(email, pass);
  } catch {
    errEl.textContent = 'Email ou mot de passe incorrect.';
    errEl.hidden      = false;
    btn.disabled      = false;
    btn.textContent   = 'Se connecter';
  }
});

document.getElementById('btn-google')?.addEventListener('click', async () => {
  const btn  = document.getElementById('btn-google');
  const errEl = document.getElementById('login-error');
  btn.disabled    = true;
  btn.textContent = 'Connexion…';
  errEl.hidden    = true;
  try {
    const provider = new firebase.auth.GoogleAuthProvider();
    await auth.signInWithPopup(provider);
  } catch (err) {
    const msgs = {
      'auth/popup-closed-by-user': 'Fenêtre fermée. Réessayez.',
      'auth/popup-blocked':        'Popup bloqué par le navigateur. Autorisez les popups pour ce site.',
      'auth/operation-not-allowed':'Google non activé dans Firebase Console (Authentication → Sign-in method).',
      'auth/unauthorized-domain':  'Domaine non autorisé dans Firebase Console (Authentication → Settings → Authorized domains).',
    };
    errEl.textContent = msgs[err.code] || `Erreur : ${err.code}`;
    errEl.hidden = false;
    btn.disabled    = false;
    btn.innerHTML   = `<svg width="18" height="18" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg"><path fill="#4285F4" d="M47.5 24.5c0-1.6-.1-3.2-.4-4.7H24v9h13.2c-.6 3-2.3 5.5-4.9 7.2v6h7.9c4.6-4.3 7.3-10.6 7.3-17.5z"/><path fill="#34A853" d="M24 48c6.5 0 12-2.2 16-5.9l-7.9-6c-2.2 1.5-5 2.3-8.1 2.3-6.2 0-11.5-4.2-13.4-9.9H2.5v6.2C6.5 42.9 14.7 48 24 48z"/><path fill="#FBBC05" d="M10.6 28.5c-.5-1.5-.8-3.1-.8-4.5s.3-3 .8-4.5v-6.2H2.5C.9 16.5 0 20.1 0 24s.9 7.5 2.5 10.7l8.1-6.2z"/><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.8-6.8C35.9 2.3 30.4 0 24 0 14.7 0 6.5 5.1 2.5 13.3l8.1 6.2C12.5 13.7 17.8 9.5 24 9.5z"/></svg> Continuer avec Google`;
  }
});

document.getElementById('logout-btn')?.addEventListener('click', () => auth.signOut());

// ── LISTENER TEMPS RÉEL ───────────────────────────────────────
function startListener() {
  stopListener();
  const listEl = document.getElementById('requests-list');
  if (listEl) listEl.innerHTML = '<div class="state-msg">Chargement…</div>';

  unsubscribe = db.collection('demandes')
    .orderBy('created_at', 'desc')
    .onSnapshot(snap => {
      allDemandes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      renderStats();
      renderList();
      // Mise à jour légère du panneau ouvert sans réécrire le HTML entier
      // (évite de détruire la carte Leaflet en cours d'initialisation)
      if (openId) {
        const d = allDemandes.find(x => x.id === openId);
        if (d) {
          const metaEl = document.getElementById('detail-meta');
          if (metaEl) metaEl.textContent = `Reçu le ${fmtDate(d.created_at)} · ${statutLabel(d.statut || 'nouveau')}`;
          const sel = document.getElementById('detail-statut');
          if (sel && document.activeElement !== sel) sel.value = d.statut || 'nouveau';
        }
      }
    }, err => {
      console.error('[Firebase] onSnapshot erreur :', err.code, err.message);
      const listEl = document.getElementById('requests-list');
      if (listEl) listEl.innerHTML = `
        <div class="state-msg" style="color:var(--red)">
          ⚠️ Erreur Firestore : <strong>${esc(err.code || err.message)}</strong><br>
          <small>Vérifiez les règles de sécurité dans la Firebase Console.</small>
        </div>`;
    });
}

function stopListener() {
  if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  stopAbandonsListener();
}

// ── GRILLE TARIFAIRE ─────────────────────────────────────────
// Rendements par activité : à saisir à l'heure ou à la journée (l'autre se calcule, journée de 7 h)
const RENDEMENT_LIST = [
  { key: 'hydro', label: 'Curage par aspiration (hydrocurage)', unit: 'm³', jour: 150 },
  { key: 'curage', label: 'Curage mécanique', unit: 'm³', jour: 100 },
  { key: 'bassin', label: 'Création de bassin de décantation (pelle)', unit: 'm³', jour: 100 },
  { key: 'broyageSans', label: 'Broyage roseaux sans ramassage', unit: 'ha', jour: 0.6 },
  { key: 'forestier', label: 'Broyage forestier', unit: 'ha', jour: 0.6 },
  { key: 'broyageRamassage', label: 'Broyage roseaux avec ramassage', unit: 'ha', jour: 0.4 },
  { key: 'faucSans', label: 'Faucardage sans ramassage', unit: 'ha', jour: 0.5 },
  { key: 'faucRamassage', label: 'Faucardage avec ramassage', unit: 'ha', jour: 0.4 },
  { key: 'enrochement', label: 'Berges : enrochement', unit: 'ml', jour: 42 },
  { key: 'palplanche', label: 'Berges : palplanches', unit: 'ml', jour: 35 },
  { key: 'gabion', label: 'Berges : gabions', unit: 'ml', jour: 42 },
  { key: 'vegetal', label: 'Berges : génie végétal', unit: 'ml', jour: 56 },
  { key: 'retalutage', label: 'Berges : reprofilage à la pelle', unit: 'ml', jour: 84 },
];
const JOUR_HEURES = 7;
const RDX_GROUPS = [
  { title: '🧪 Curage', keys: ['hydro', 'curage', 'bassin'] },
  { title: '🌿 Végétation', keys: ['broyageSans', 'broyageRamassage', 'forestier', 'faucSans', 'faucRamassage'] },
  { title: '🪨 Défenses de berges', keys: ['enrochement', 'palplanche', 'gabion', 'vegetal', 'retalutage'] },
];
function rdxHourText(jMin, jMax, mode, unit) {
  const fr = x => (Math.round(x * 100) / 100).toString().replace('.', ',');
  const h = JOUR_HEURES;
  if (mode === 'moyenne') return `≈ ${fr(((jMin + jMax) / 2) / h)} ${unit} / h`;
  return `${fr(jMin / h)} à ${fr(jMax / h)} ${unit} / h`;
}
function rendementsCardHtml(t) {
  const row = r => {
    const rd = (t.temps?.rendements || {})[r.key] || {};
    const jMin = rd.jourMin ?? rd.jour ?? r.jour;
    const jMax = rd.jourMax ?? jMin;
    const mode = rd.mode === 'moyenne' ? 'moyenne' : 'fourchette';
    return `<div class="rdx-row" data-unit="${r.unit}">
      <div class="rdx-name"><span>${r.label}</span><em>${r.unit} / journée</em></div>
      <input type="number" step="0.1" class="rdx-in rd-jmin" data-field="temps.rendements.${r.key}.jourMin" value="${jMin}" aria-label="Mini ${r.label}">
      <input type="number" step="0.1" class="rdx-in rd-jmax" data-field="temps.rendements.${r.key}.jourMax" value="${jMax}" aria-label="Maxi ${r.label}"${mode === 'moyenne' ? ' disabled' : ''}>
      <div class="rdx-mode" role="group">
        <button type="button" class="rdx-seg${mode === 'fourchette' ? ' on' : ''}" data-mode="fourchette">Fourchette</button>
        <button type="button" class="rdx-seg${mode === 'moyenne' ? ' on' : ''}" data-mode="moyenne">Moyenne</button>
        <input type="hidden" class="rd-mode" data-field="temps.rendements.${r.key}.mode" data-text="true" value="${mode}">
      </div>
      <div class="rdx-hour rd-heure">${rdxHourText(jMin, jMax, mode, r.unit)}</div>
    </div>`;
  };
  const groups = RDX_GROUPS.map(g => `<section class="rdx-group">
      <div class="rdx-gt">${g.title}</div>
      <div class="rdx-head"><span>Activité</span><span>Mini</span><span>Maxi</span><span>Mode</span><span>Par heure (7 h)</span></div>
      ${g.keys.map(k => row(RENDEMENT_LIST.find(r => r.key === k))).join('')}
    </section>`).join('');
  return `<style>
      .rdx{font-size:.85rem}
      .rdx-help{font-size:.8rem;color:var(--gray-600);margin:0 0 .7rem;line-height:1.45}
      .rdx-group{background:#fff;border:1px solid var(--gray-200);border-radius:12px;overflow:hidden;margin-bottom:.7rem}
      .rdx-gt{background:#F3F7F5;color:#2F4A3F;font-size:.78rem;font-weight:800;padding:.5rem .8rem;letter-spacing:.02em}
      .rdx-head,.rdx-row{display:grid;grid-template-columns:minmax(170px,1.6fr) 84px 84px minmax(170px,auto) minmax(150px,1fr);gap:.6rem;align-items:center;padding:.5rem .8rem}
      .rdx-head{font-size:.66rem;font-weight:700;color:var(--gray-500);text-transform:uppercase;letter-spacing:.05em;padding-top:.4rem;padding-bottom:.35rem;border-bottom:1px solid var(--gray-100,#f3f4f6)}
      .rdx-row+.rdx-row{border-top:1px solid var(--gray-100,#f3f4f6)}
      .rdx-row:hover{background:#fafdfb}
      .rdx-name span{display:block;font-weight:700;color:var(--gray-800);line-height:1.3}
      .rdx-name em{font-style:normal;font-size:.72rem;color:var(--gray-500)}
      .rdx-in{width:100%;padding:.4rem .5rem;border:1.5px solid var(--gray-300);border-radius:8px;font-weight:700;text-align:right;font-size:.9rem;background:#fff;box-sizing:border-box}
      .rdx-in:focus{outline:none;border-color:#4E7D68;box-shadow:0 0 0 3px rgba(78,125,104,.15)}
      .rdx-in:disabled{background:var(--gray-50,#f9fafb);color:var(--gray-400);border-style:dashed}
      .rdx-mode{display:inline-flex;border:1.5px solid var(--gray-300);border-radius:999px;padding:2px;background:#f9fafb;justify-self:start}
      .rdx-seg{border:0;background:transparent;padding:.3rem .7rem;border-radius:999px;font-size:.75rem;font-weight:600;color:var(--gray-600);cursor:pointer;white-space:nowrap}
      .rdx-seg.on{background:#2F4A3F;color:#fff;box-shadow:0 1px 3px rgba(0,0,0,.15)}
      .rdx-hour{font-size:.74rem;font-weight:700;color:#1e3a8a;background:#eff6ff;border-radius:999px;padding:.3rem .7rem;white-space:nowrap;justify-self:start}
      .rdx-rot{display:flex;justify-content:space-between;align-items:center;gap:.6rem;padding:.6rem .8rem;background:#fffbeb;border:1px solid #fde68a;border-radius:12px;font-weight:600;color:#78350f}
      .rdx-rot input{width:90px;padding:.4rem .5rem;border:1.5px solid #fcd34d;border-radius:8px;font-weight:700;text-align:right;background:#fff}
      @media (max-width:820px){
        .rdx-head{display:none}
        .rdx-row{grid-template-columns:1fr 1fr;row-gap:.45rem}
        .rdx-name{grid-column:1/-1}
        .rdx-mode{grid-column:1/-1}
        .rdx-hour{grid-column:1/-1;justify-self:start}
      }
    </style>
    <div class="rdx">
      <p class="rdx-help">Rendement par activité, <b>par journée de 7 h</b>. Une seule valeur ? Mets-la dans Mini et Maxi.
        <b>Fourchette</b> : l'audit prend le meilleur et le moins bon cas. <b>Moyenne</b> : il prend le milieu (Maxi ignoré).</p>
      ${groups}
      <div class="rdx-rot"><span>🚚 Un aller-retour de camion (heures)</span><input type="number" step="0.1" data-field="temps.rotationH" value="${t.temps?.rotationH ?? 1.5}"></div>
      <div class="rdx-rot"><span>🛶 Faucardage : mise à l'eau par étang supplémentaire (heures)</span><input type="number" step="0.25" min="0" data-field="temps.miseEauH" value="${t.temps?.miseEauH ?? 1}"></div>
    </div>`;
}

const TARIFS_DEFAULTS = {
  // Prix des travaux au temps passé : jours (quantité ÷ rendement moyen) × prix de la journée
  journee: {
    particulier:   { min: 750,  max: 2000 },
    professionnel: { min: 1000, max: 2700 },
    collectivite:  { min: 1100, max: 3000 },
    association:   { min: 1000, max: 2700 },
    minJours: 0.5,
    densite: { legere: 0.75, moyenne: 1, dense: 1.4 },
  },
  deplacement: {
    routeFactor: 1.3,
    franchiseKm: 50,
    tarifKm: { min: 1.8, max: 2.5 },
  },
  temps: {
    heuresJour: JOUR_HEURES,
    rotationH: 1.5,
    miseEauH: 1,
    tauxHoraire: { min: 100, max: 125 },
    rendements: Object.fromEntries(RENDEMENT_LIST.map(r => [r.key, { jourMin: r.jour, jourMax: r.jour, mode: 'fourchette' }])),
  },
  export: {
    volumeParHa: { roseaux: 80, faucardage: 60 },
    camionM3: 20,
    tauxManutentionM3H: 30,
    tauxHoraire: { min: 100, max: 125 },
    coutRotation: { min: 150, max: 220 },
    depotM3: { min: 12, max: 20 },
  },
  hydrocurage: {
    mobilisation:  { min: 800,  max: 2000 },
    moyen:         20,
    difficile:     40,
    bassin:        { mobilisation: { min: 600, max: 1200 }, tauxPelleH: { min: 75, max: 95 }, volumeFacteur: 1 },
    sacFiltrant:   { longueurM: 10, perimetreM: 10, remplissagePct: 100, prixTube: 1100, transportLot: 225, indexation: 1.14, volumeFiltrePct: 30 },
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
    ramassage:     100,
    particulier:   { base: { min: 700, max: 1200 } },
    professionnel: { base: { min: 700, max: 1200 } },
    collectivite:  { base: { min: 770, max: 1320 } },
    association:   { base: { min: 700, max: 1200 } },
  },
  berges: {
    mobilisation:  { min: 800,  max: 2000 },
    particulier:   { enrochement: { min: 150, max: 280 }, palplanche: { min: 200, max: 400 }, gabion: { min: 120, max: 220 }, vegetal: { min: 50,  max: 100 }, conseil: { min: 150, max: 280 } },
    professionnel: { enrochement: { min: 150, max: 280 }, palplanche: { min: 200, max: 400 }, gabion: { min: 120, max: 220 }, vegetal: { min: 50,  max: 100 }, conseil: { min: 150, max: 280 } },
    collectivite:  { enrochement: { min: 165, max: 308 }, palplanche: { min: 220, max: 440 }, gabion: { min: 132, max: 242 }, vegetal: { min: 55,  max: 110 }, conseil: { min: 165, max: 308 } },
    association:   { enrochement: { min: 150, max: 280 }, palplanche: { min: 200, max: 400 }, gabion: { min: 120, max: 220 }, vegetal: { min: 50,  max: 100 }, conseil: { min: 150, max: 280 } },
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
    ramassage:     200,
    particulier:   { base: { min: 500, max: 800 } },
    professionnel: { base: { min: 500, max: 800 } },
    collectivite:  { base: { min: 550, max: 880 } },
    association:   { base: { min: 500, max: 800 } },
  },
  diagnostic: { min: 0, max: 0 },
};

document.getElementById('btn-tarifs')?.addEventListener('click', () => {
  const content = document.querySelector('.admin-content');
  const panel   = document.getElementById('tarifs-panel');
  const btn     = document.getElementById('btn-tarifs');
  const isOpen  = !panel.hidden;
  if (isOpen && !tarifsLeaveOk()) return;
  hideSimuSection();
  document.querySelector('.admin-content').style.display = '';
  content.hidden = !isOpen;
  panel.hidden   = isOpen;
  btn.classList.toggle('active', !isOpen);
  if (!isOpen) loadTarifsPanel();
});

// ── Tarifs : état (valeurs enregistrées, modifications non enregistrées) ──
let tarifsBase = null;   // dernières valeurs enregistrées (fusionnées avec les défauts)
let tarifsDirty = false; // modifications non enregistrées dans le panneau
let tarifsEditSeq = 0;   // compteur des modifications (détecte une frappe pendant une sauvegarde)
let tarifsSaveTimer = null;
let tarifsSaving = false;
const isPlainObj = x => x && typeof x === 'object' && !Array.isArray(x);
const cloneJson = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
// Fusion profonde : les valeurs de b remplacent celles de a ; les clés absentes de b viennent de a
function deepMerge(a, b) {
  if (b === undefined) return cloneJson(a);
  if (!isPlainObj(b)) return cloneJson(b);
  const out = isPlainObj(a) ? cloneJson(a) : {};
  for (const k of Object.keys(b)) out[k] = deepMerge(out[k], b[k]);
  return out;
}
function markTarifsDirty() {
  tarifsDirty = true;
  tarifsEditSeq++;
  document.getElementById('tarifs-dirty')?.removeAttribute('hidden');
}
// Enregistrement automatique : 0,9 s après la dernière modification
function scheduleTarifsSave() {
  clearTimeout(tarifsSaveTimer);
  tarifsSaveTimer = setTimeout(() => saveTarifs({ auto: true }), 900);
}
// Met à jour le formulaire pour les champs changés ailleurs (audit), sans toucher aux autres saisies
function refreshTarifFields(nested, paths) {
  const panel = document.getElementById('tarifs-panel');
  if (!panel || panel.hidden) return;
  panel.querySelectorAll('[data-field]').forEach(input => {
    if (!paths.has(input.dataset.field)) return;
    const v = tarifFieldValue(input, nested);
    if (v !== undefined) input.value = v;
  });
}
function clearTarifsDirty() {
  tarifsDirty = false;
  document.getElementById('tarifs-dirty')?.setAttribute('hidden', '');
}
// Quitter le panneau tarifs (fermer, ou ouvrir une autre section) : confirmation s'il reste des modifications
function tarifsLeaveOk() {
  if (!tarifsDirty) return true;
  if (!confirm('Des modifications de tarifs ne sont pas enregistrées. Quitter sans enregistrer ?')) return false;
  clearTarifsDirty();
  return true;
}
window.addEventListener('beforeunload', e => { if (tarifsDirty) { e.preventDefault(); e.returnValue = ''; } });
// Valeur d'un champ tarifs lue dans une source ; undefined si absente (jamais écrite comme texte « undefined »)
function tarifFieldValue(input, src) {
  let obj = src;
  for (const k of input.dataset.field.split('.')) { if (obj === undefined || obj === null) return undefined; obj = obj[k]; }
  if (obj === undefined || obj === null) return undefined;
  if (input.dataset.text === 'true') return String(obj);
  return input.dataset.ha2m2 === 'true' ? (obj / 10000).toFixed(4) : obj;
}
// Remet les champs du panneau à partir d'une source (valeurs enregistrées)
function restoreTarifsFrom(src) {
  const panel = document.getElementById('tarifs-panel');
  panel.querySelectorAll('[data-field]').forEach(input => {
    const v = tarifFieldValue(input, src);
    if (v !== undefined) input.value = v;
  });
  panel.querySelectorAll('.rdx-row').forEach(syncRdxRow);
}
// Ligne de rendement : synchronise les boutons Fourchette/Moyenne, la case Maxi et la pastille horaire
function syncRdxRow(row) {
  const mn = row.querySelector('.rd-jmin'), mx = row.querySelector('.rd-jmax');
  const out = row.querySelector('.rd-heure'), hidden = row.querySelector('.rd-mode');
  const mode = hidden?.value === 'moyenne' ? 'moyenne' : 'fourchette';
  row.querySelectorAll('.rdx-seg').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  if (mx) mx.disabled = mode === 'moyenne';
  if (out) out.textContent = rdxHourText(parseFloat(mn?.value) || 0, parseFloat(mx?.value) || 0, mode, row.dataset.unit || '');
}

// À titre indicatif : ce que le prix de journée donne au m³, à l'hectare (et au m²) ou au mètre linéaire,
// d'après les rendements saisis. Recalculé à chaque saisie dans la grille.
function renderJourneeEquiv(panel) {
  const box = panel.querySelector('#jr-equiv');
  if (!box) return;
  const num = f => parseFloat(panel.querySelector(`[data-field="${f}"]`)?.value);
  const rate = p => ({ min: num(`journee.${p}.min`), max: num(`journee.${p}.max`) });
  const rend = k => { const a = num(`temps.rendements.${k}.jourMin`), b = num(`temps.rendements.${k}.jourMax`); const m = panel.querySelector(`[data-field="temps.rendements.${k}.mode"]`)?.value; return a > 0 ? (m === 'moyenne' || !(b > 0) ? (b > 0 ? (a + b) / 2 : a) : (a + b) / 2) : NaN; };
  const dens = d => num(`journee.densite.${d}`) || 1;
  const profs = [['particulier', 'Particulier TTC'], ['professionnel', 'Pro HT'], ['collectivite', 'Collectivité HT'], ['association', 'Association HT']];
  const rows = [
    ['💧 Curage par aspiration', 'hydro', 'm³', 1], ['🏗️ Curage à la pelle', 'curage', 'm³', 1],
    ['🌿 Faucardage sans ramassage', 'faucSans', 'ha', 1], ['🌿 Faucardage avec ramassage', 'faucRamassage', 'ha', 1],
    ['🌾 Broyage de roseaux', 'broyageSans', 'ha', 1], ['🌾 Roseaux avec ramassage', 'broyageRamassage', 'ha', 1],
    ['🌲 Broyage forestier léger', 'forestier', 'ha', dens('legere')], ['🌲 Broyage forestier moyen', 'forestier', 'ha', dens('moyenne')], ['🌲 Broyage forestier dense', 'forestier', 'ha', dens('dense')],
    ['🪨 Reprofilage de berge', 'retalutage', 'ml', 1],
  ];
  const f = (v, u) => !isFinite(v) ? '–' : u === 'm³' || u === 'ml' ? (Math.round(v * 10) / 10).toString().replace('.', ',') : Math.round(v).toLocaleString('fr-FR');
  const cell = (r, k, u, mult) => { const rd = rend(k); if (!(rd > 0) || !(r.max > 0)) return '<td>–</td>'; const a = r.min * mult / rd, b = r.max * mult / rd;
    return `<td><b>${f(a, u)} – ${f(b, u)}</b> €/${u}${u === 'ha' ? `<small>${(a / 10000).toFixed(3).replace('.', ',')} – ${(b / 10000).toFixed(3).replace('.', ',')} €/m²</small>` : ''}</td>`; };
  box.innerHTML = `<div class="jr-t">À titre indicatif : équivalent au m³ / à l'hectare / au mètre <small>(prix de journée ÷ rendement moyen, hors accès, mobilisation et frais annexes)</small></div>
    <div style="overflow-x:auto"><table class="jr-tab"><tr><th>Travail</th><th>Rendement moyen</th>${profs.map(p => `<th>${p[1]}</th>`).join('')}</tr>
    ${rows.map(([lbl, k, u, mult]) => { const rd = rend(k); return `<tr><td>${lbl}</td><td>${isFinite(rd) ? (Math.round(rd / mult * 100) / 100).toString().replace('.', ',') + ' ' + u + '/jour' : '–'}</td>${profs.map(p => cell(rate(p[0]), k, u, mult)).join('')}</tr>`; }).join('')}
    </table></div>`;
}

async function loadTarifsPanel() {
  const panel = document.getElementById('tarifs-panel');
  panel.innerHTML = '<div class="state-msg">Chargement…</div>';

  let t = deepMerge(TARIFS_DEFAULTS, {});
  try {
    const snap = await db.collection('config').doc('tarifs').get();
    if (snap.exists) t = deepMerge(TARIFS_DEFAULTS, snap.data());
  } catch (e) { console.error('[Firebase] Tarifs load failed:', e.code, e.message); }
  tarifsBase = deepMerge(t, {});
  clearTarifsDirty();

  const CLIENT_TYPES = [
    { key: 'particulier',   icon: '🏠', label: 'Particulier' },
    { key: 'professionnel', icon: '🏢', label: 'Pro' },
    { key: 'collectivite',  icon: '🏛️', label: 'Coll.' },
    { key: 'association',   icon: '🤝', label: 'Asso' },
  ];

  // min–max field row
  // haToM2 : stocké en €/ha, affiché en €/m² (÷10000 à l'affichage, ×10000 à la sauvegarde)
  const base = (field, label, unit, val, haToM2 = false) => {
    const fmt  = v => haToM2 ? ((v ?? 0) / 10000).toFixed(4) : (v ?? 0);
    const step = haToM2 ? '0.0001' : '1';
    const ha   = haToM2 ? ' data-ha2m2="true"' : '';
    return `
    <div class="tg-row">
      <span class="tg-label">${label} <span class="tg-unit">${unit}</span></span>
      <input type="number" class="tg-input" data-field="${field}.min"${ha} value="${fmt(val?.min)}" min="0" step="${step}">
      <span class="tg-sep">–</span>
      <input type="number" class="tg-input" data-field="${field}.max"${ha} value="${fmt(val?.max)}" min="0" step="${step}">
    </div>`;
  };

  // % modifier row (skipped by global coefficient apply)
  const mod = (field, label, val) => `
    <div class="tg-mod">
      <span class="tg-mod-lbl">↳ ${label}</span>
      <input type="number" class="tg-mod-input" data-field="${field}" data-mod="true" value="${val ?? 0}" min="0" max="300" step="1">
      <span class="tg-pct">%</span>
    </div>`;

  // tab section for per-client prices
  const tabs = (svc, contentFn) => `
    <div class="tg-tabs" data-svc="${svc}">
      <div class="tg-tab-lbl">Tarifs par profil client</div>
      <div class="tg-tab-bar">
        ${CLIENT_TYPES.map((c, i) => `<button type="button" class="tg-tab-btn${i === 0 ? ' active' : ''}" data-svc="${svc}" data-client="${c.key}">${c.icon} ${c.label}</button>`).join('')}
      </div>
      ${CLIENT_TYPES.map((c, i) => `
        <div class="tg-tab-pane${i === 0 ? ' active' : ''}" data-svc="${svc}" data-pane="${c.key}">
          ${contentFn(svc, c.key)}
        </div>`).join('')}
    </div>`;

  // helpers to get per-client value safely
  const tc = (svc, client) => (t[svc]?.[client]) ?? (TARIFS_DEFAULTS[svc]?.[client]) ?? {};

  const card = (title, shared, tabsFn = '') => `
    <div class="tg-card">
      <div class="tg-title">${title}</div>
      ${shared}
      ${tabsFn}
    </div>`;

  panel.innerHTML = `
    <div class="tarifs-panel-header" style="position:sticky;top:0;z-index:20;background:#fff;">
      <div>
        <h2>⚙️ Grille tarifaire</h2>
        <p>Mobilisation + modificateurs partagés tous profils · Prix de prestation par profil client.</p>
      </div>
      <div style="display:flex;align-items:center;gap:.6rem;flex-wrap:wrap;justify-content:flex-end;">
        <span id="tarifs-status" class="tarifs-status"></span>
        <span id="tarifs-dirty" hidden style="color:#b45309;font-weight:700;font-size:.8rem;">● Modifications non enregistrées</span>
        <button id="btn-tarifs-save" class="btn-tarifs-save">💾 Sauvegarder</button>
      </div>
    </div>

    <div class="coeff-bar">
      <span class="coeff-label">Ajuster les bases de</span>
      <input type="range" id="coeff-slider" min="-50" max="100" value="0" step="1" class="coeff-slider">
      <span class="coeff-sign" id="coeff-sign">+</span>
      <input type="number" id="coeff-pct" value="0" min="-50" max="100" step="1" class="coeff-input">
      <span class="coeff-unit">%</span>
      <button id="coeff-apply" class="btn-coeff-apply">Appliquer</button>
      <button id="coeff-reset" class="btn-coeff-reset" title="Revenir aux valeurs enregistrées">Réinitialiser</button>
    </div>

    <div class="tarifs-grid">
      <div style="grid-column:1/-1;">${card('📅 Prix de journée (curage, aspiration, faucardage, roseaux, broyage forestier, reprofilage)',
        `<p class="jr-help">Prix des travaux = <b>nombre de jours</b> (quantité ÷ rendement moyen de la grille « Rendements ») × <b>prix de la journée</b> du profil, puis accès, mobilisation et frais annexes. Le client ne voit que la fourchette globale. Les défenses de berges avec fournitures gardent leur prix au mètre.</p>` +
        base('journee.particulier', '🏠 Particulier (TTC)', '€/jour', t.journee?.particulier) +
        base('journee.professionnel', '🏢 Professionnel (HT)', '€/jour', t.journee?.professionnel) +
        base('journee.collectivite', '🏛️ Collectivité (HT)', '€/jour', t.journee?.collectivite) +
        base('journee.association', '🤝 Association (HT)', '€/jour', t.journee?.association) +
        `<div class="tg-row"><span class="tg-label">Durée minimale facturée <span class="tg-unit">jour</span></span><input type="number" step="0.25" min="0" class="tg-input" data-field="journee.minJours" value="${t.journee?.minJours ?? 0.5}"></div>` +
        `<div class="tg-row"><span class="tg-label">Broyage forestier : temps selon la densité <span class="tg-unit">× légère / moyenne / dense</span></span>
          <input type="number" step="0.05" min="0" class="tg-input" data-field="journee.densite.legere" value="${t.journee?.densite?.legere ?? 0.75}">
          <input type="number" step="0.05" min="0" class="tg-input" data-field="journee.densite.moyenne" value="${t.journee?.densite?.moyenne ?? 1}">
          <input type="number" step="0.05" min="0" class="tg-input" data-field="journee.densite.dense" value="${t.journee?.densite?.dense ?? 1.4}"></div>` +
        `<div class="jr-equiv" id="jr-equiv"></div>
        <style>.jr-help{font-size:.8rem;color:var(--gray-600);margin:0 0 .5rem;line-height:1.5}.jr-equiv{margin-top:.7rem}.jr-t{font-weight:700;font-size:.82rem;margin-bottom:.35rem}.jr-t small{font-weight:400;color:var(--gray-500)}
        .jr-tab{width:100%;border-collapse:collapse;font-size:.78rem}.jr-tab th,.jr-tab td{border-bottom:1px solid var(--gray-200,#e5e7eb);padding:.3rem .4rem;text-align:left;vertical-align:top}.jr-tab th{background:var(--gray-50,#f9fafb);color:var(--gray-600)}.jr-tab td small{display:block;color:var(--gray-500);font-size:.68rem}</style>`
      )}</div>
      ${card('🚐 Déplacement depuis le dépôt (Tortefontaine)',
        `<div class="tg-row"><span class="tg-label">Distance par la route <span class="tg-unit">× vol d'oiseau</span></span><input type="number" step="0.1" class="tg-input" data-field="deplacement.routeFactor" value="${t.deplacement?.routeFactor ?? 1.3}"></div>` +
        `<div class="tg-row"><span class="tg-label">Rayon sans facturation <span class="tg-unit">km</span></span><input type="number" class="tg-input" data-field="deplacement.franchiseKm" value="${t.deplacement?.franchiseKm ?? 50}"></div>` +
        base('deplacement.tarifKm', 'Par km facturé (aller-retour)', '€/km', t.deplacement?.tarifKm)
      )}
      <div style="grid-column:1/-1;">${card('⏱ Rendements par activité', rendementsCardHtml(t))}</div>
      ${card('🚚 Export des matières',
        `<div class="tg-row"><span class="tg-label">Volume foisonné faucardage <span class="tg-unit">m³/ha</span></span><input type="number" class="tg-input" data-field="export.volumeParHa.faucardage" value="${t.export?.volumeParHa?.faucardage ?? 60}"></div>` +
        `<div class="tg-row"><span class="tg-label">Volume foisonné roseaux <span class="tg-unit">m³/ha</span></span><input type="number" class="tg-input" data-field="export.volumeParHa.roseaux" value="${t.export?.volumeParHa?.roseaux ?? 80}"></div>` +
        `<div class="tg-row"><span class="tg-label">Capacité du camion benne <span class="tg-unit">m³</span></span><input type="number" class="tg-input" data-field="export.camionM3" value="${t.export?.camionM3 ?? 20}"></div>` +
        `<div class="tg-row"><span class="tg-label">Chargement / mise en tas <span class="tg-unit">m³/h</span></span><input type="number" class="tg-input" data-field="export.tauxManutentionM3H" value="${t.export?.tauxManutentionM3H ?? 30}"></div>` +
        base('export.tauxHoraire', 'Pelle et chauffeur', '€/h', t.export?.tauxHoraire) +
        base('export.coutRotation', 'Camion (par rotation)', '€', t.export?.coutRotation) +
        base('export.depotM3', 'Dépôt en filière', '€/m³', t.export?.depotM3)
      )}
      ${card('💧 Hydrocurage',
        base('hydrocurage.mobilisation', '🚛 Mobilisation pompe', '€', t.hydrocurage.mobilisation) +
        mod('hydrocurage.moyen',     'Accès moyen',     t.hydrocurage.moyen     ?? 20) +
        mod('hydrocurage.difficile', 'Accès difficile', t.hydrocurage.difficile ?? 40) +
        base('hydrocurage.bassin.mobilisation', 'Bassin : mobilisation pelle', '€', t.hydrocurage?.bassin?.mobilisation) +
        base('hydrocurage.bassin.tauxPelleH', 'Bassin : pelle et chauffeur', '€/h', t.hydrocurage?.bassin?.tauxPelleH) +
        `<div class="tg-row"><span class="tg-label">Bassin : volume par rapport à la vase <span class="tg-unit">×</span></span><input type="number" step="0.1" min="0" data-field="hydrocurage.bassin.volumeFacteur" value="${t.hydrocurage?.bassin?.volumeFacteur ?? 1}"></div>` +
        `<div class="tg-row"><span class="tg-label">Tubes géotextiles : longueur d'un tube <span class="tg-unit">m</span></span><input type="number" step="0.5" min="0" data-field="hydrocurage.sacFiltrant.longueurM" value="${t.hydrocurage?.sacFiltrant?.longueurM ?? 10}"></div>` +
        `<div class="tg-row"><span class="tg-label">Tubes géotextiles : périmètre d'un tube <span class="tg-unit">m</span></span><input type="number" step="0.5" min="0" data-field="hydrocurage.sacFiltrant.perimetreM" value="${t.hydrocurage?.sacFiltrant?.perimetreM ?? 10}"></div>` +
        `<div class="tg-row"><span class="tg-label">Tubes géotextiles : taux de remplissage <span class="tg-unit">%</span></span><input type="number" step="5" min="0" data-field="hydrocurage.sacFiltrant.remplissagePct" value="${t.hydrocurage?.sacFiltrant?.remplissagePct ?? 100}"></div>` +
        `<div class="tg-row"><span class="tg-label">Tubes géotextiles : prix d'un tube HT (devis 2021) <span class="tg-unit">€</span></span><input type="number" step="10" min="0" data-field="hydrocurage.sacFiltrant.prixTube" value="${t.hydrocurage?.sacFiltrant?.prixTube ?? 1100}"></div>` +
        `<div class="tg-row"><span class="tg-label">Tubes géotextiles : transport HT pour un lot de 6 tubes (2021) <span class="tg-unit">€</span></span><input type="number" step="5" min="0" data-field="hydrocurage.sacFiltrant.transportLot" value="${t.hydrocurage?.sacFiltrant?.transportLot ?? 225}"></div>` +
        `<div class="tg-row"><span class="tg-label">Tubes géotextiles : coefficient d'indexation depuis 2021 <span class="tg-unit">×</span></span><input type="number" step="0.01" min="0" data-field="hydrocurage.sacFiltrant.indexation" value="${t.hydrocurage?.sacFiltrant?.indexation ?? 1.14}"></div>` +
        `<div class="tg-row"><span class="tg-label">Tubes géotextiles : volume après filtration <span class="tg-unit">% du volume en place</span></span><input type="number" step="1" min="1" max="100" data-field="hydrocurage.sacFiltrant.volumeFiltrePct" value="${t.hydrocurage?.sacFiltrant?.volumeFiltrePct ?? 30}"></div>` +
        tabs('hydrocurage', (svc, cl) =>
          base(`${svc}.${cl}.base`,       'Prestation',       '€/m³', tc(svc,cl).base) +
          base(`${svc}.${cl}.evacuation`, 'Suppl. évacuation','€/m³', tc(svc,cl).evacuation)
        )
      )}
      ${card('🏗️ Curage mécanique',
        base('curage.mobilisation', '🚛 Mobilisation matériel', '€', t.curage.mobilisation) +
        mod('curage.moyen',     'Accès moyen',     t.curage.moyen     ?? 20) +
        mod('curage.difficile', 'Accès difficile', t.curage.difficile ?? 40),
        tabs('curage', (svc, cl) =>
          base(`${svc}.${cl}.base`,       'Prestation',       '€/m³', tc(svc,cl).base) +
          base(`${svc}.${cl}.evacuation`, 'Suppl. évacuation','€/m³', tc(svc,cl).evacuation)
        )
      )}
      ${card('🌿 Faucardage',
        base('faucardage.mobilisation', '🚛 Mobilisation bateau', '€', t.faucardage.mobilisation) +
        mod('faucardage.moyen',     'Accès moyen',     t.faucardage.moyen     ?? 20) +
        mod('faucardage.difficile', 'Accès difficile', t.faucardage.difficile ?? 40) +
        mod('faucardage.ramassage', 'Avec ramassage de la végétation', t.faucardage.ramassage ?? 100) +
        base('temps.tauxHoraire', '🛶 Mise à l\'eau sur un étang de plus (taux horaire)', '€/h', t.temps?.tauxHoraire),
        tabs('faucardage', (svc, cl) =>
          base(`${svc}.${cl}.base`, 'Prestation', '€/m²', tc(svc,cl).base, true)
        )
      )}
      ${card('🪨 Défenses de berges',
        base('berges.mobilisation', '🚛 Mobilisation pelle', '€', t.berges.mobilisation),
        tabs('berges', (svc, cl) =>
          base(`${svc}.${cl}.enrochement`, 'Enrochement',   '€/ml', tc(svc,cl).enrochement) +
          base(`${svc}.${cl}.palplanche`,  'Palplanches',   '€/ml', tc(svc,cl).palplanche)  +
          base(`${svc}.${cl}.gabion`,      'Gabions',       '€/ml', tc(svc,cl).gabion)      +
          base(`${svc}.${cl}.vegetal`,     'Génie végétal', '€/ml', tc(svc,cl).vegetal)     +
          base(`${svc}.${cl}.retalutage`,  'Reprofilage à la pelle', '€/ml', tc(svc,cl).retalutage ?? 0) +
          base(`${svc}.${cl}.conseil`,     'À définir',     '€/ml', tc(svc,cl).conseil)
        )
      )}
      ${card('🌲 Broyage forestier',
        base('broyage-forestier.mobilisation', '🚛 Mobilisation broyeur', '€', t['broyage-forestier'].mobilisation),
        tabs('broyage-forestier', (svc, cl) =>
          base(`${svc}.${cl}.legere`,  'Végétation légère', '€/m²', tc(svc,cl).legere,  true) +
          base(`${svc}.${cl}.moyenne`, 'Végétation moyenne','€/m²', tc(svc,cl).moyenne, true) +
          base(`${svc}.${cl}.dense`,   'Végétation dense',  '€/m²', tc(svc,cl).dense,   true)
        )
      )}
      ${card('🎯 Affichage pour les particuliers',
        mod('affichage.particulierBasPct', 'Réduction du prix bas affiché aux particuliers (prix haut inchangé, 0 = aucune)', t.affichage?.particulierBasPct ?? 0)
      )}
      ${card('🌾 Broyage roseaux',
        base('broyage-roseaux.mobilisation', '🚛 Mobilisation bateau', '€', t['broyage-roseaux'].mobilisation) +
        mod('broyage-roseaux.moyen',     'Accès moyen',     t['broyage-roseaux'].moyen     ?? 30) +
        mod('broyage-roseaux.difficile', 'Accès difficile', t['broyage-roseaux'].difficile ?? 60) +
        mod('broyage-roseaux.ramassage', 'Fauche avec ramassage (mise en tas ou export)', t['broyage-roseaux'].ramassage ?? 200),
        tabs('broyage-roseaux', (svc, cl) =>
          base(`${svc}.${cl}.base`, 'Prestation', '€/m²', tc(svc,cl).base, true)
        )
      )}
    </div>
    <div class="audit-box" style="margin-top:1.25rem;">
      <h3 style="margin:0 0 .4rem;">🧪 Audit des prix</h3>
      <p style="font-size:.85rem;color:var(--gray-600);margin:0 0 .6rem;">Lance une série de scénarios dans l'outil d'estimation, avec les tarifs enregistrés ci-dessus, puis propose des ajustements que tu valides ou refuses.</p>
      <button type="button" class="btn-coeff-apply" id="btn-audit-run">Lancer l'audit</button>
      <div id="audit-status" style="font-size:.85rem;margin-top:.5rem;"></div>
      <div id="audit-results" style="margin-top:.75rem;"></div>
    </div>`;

  document.getElementById('btn-tarifs-save')?.addEventListener('click', () => saveTarifs());
  document.getElementById('btn-audit-run')?.addEventListener('click', runAudit);
  panel.oninput = panel.onchange = e => { if (e.target?.dataset?.field) { markTarifsDirty(); scheduleTarifsSave(); renderJourneeEquiv(panel); } };
  renderJourneeEquiv(panel);
  panel.querySelectorAll('.rdx-row').forEach(row => {
    const mn = row.querySelector('.rd-jmin'), mx = row.querySelector('.rd-jmax'), hidden = row.querySelector('.rd-mode');
    mn?.addEventListener('input', () => { if (mx && !(parseFloat(mx.value) > 0)) mx.value = mn.value; syncRdxRow(row); });
    mx?.addEventListener('input', () => syncRdxRow(row));
    row.querySelectorAll('.rdx-seg').forEach(btn => btn.addEventListener('click', () => {
      if (hidden) hidden.value = btn.dataset.mode;
      syncRdxRow(row);
      markTarifsDirty();
      scheduleTarifsSave();
    }));
  });

  // Tab switching
  panel.querySelectorAll('.tg-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const svc    = btn.dataset.svc;
      const client = btn.dataset.client;
      const tabsEl = panel.querySelector(`.tg-tabs[data-svc="${svc}"]`);
      if (!tabsEl) return;
      tabsEl.querySelectorAll('.tg-tab-btn').forEach(b => b.classList.remove('active'));
      tabsEl.querySelectorAll('.tg-tab-pane').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      tabsEl.querySelector(`.tg-tab-pane[data-pane="${client}"]`)?.classList.add('active');
    });
  });

  const slider   = document.getElementById('coeff-slider');
  const pctInput = document.getElementById('coeff-pct');
  const sign     = document.getElementById('coeff-sign');
  function updateSign(v) { sign.textContent = v >= 0 ? '+' : ''; sign.style.color = v < 0 ? 'var(--red)' : 'var(--green-600)'; }
  slider?.addEventListener('input',  () => { pctInput.value = slider.value;  updateSign(+slider.value); });
  pctInput?.addEventListener('input', () => { slider.value  = pctInput.value; updateSign(+pctInput.value); });

  document.getElementById('coeff-apply')?.addEventListener('click', () => {
    const factor = 1 + (parseFloat(pctInput.value) || 0) / 100;
    panel.querySelectorAll('.tg-input[data-field]').forEach(input => {
      const newVal = (parseFloat(input.value) || 0) * factor;
      input.value = input.dataset.ha2m2 === 'true'
        ? newVal.toFixed(4)
        : Math.round(newVal);
    });
    markTarifsDirty();
    scheduleTarifsSave();
  });

  // Réinitialiser : revient aux valeurs enregistrées (pas aux valeurs par défaut du code)
  document.getElementById('coeff-reset')?.addEventListener('click', () => {
    slider.value = 0; pctInput.value = 0; updateSign(0);
    restoreTarifsFrom(tarifsBase);
    if (tarifsBase) clearTarifsDirty();
  });
}

async function saveTarifs(opts = {}) {
  const auto   = !!opts.auto;
  const panel  = document.getElementById('tarifs-panel');
  const btn    = document.getElementById('btn-tarifs-save');
  const status = document.getElementById('tarifs-status');
  if (tarifsSaving) { scheduleTarifsSave(); return; }

  // Un champ vide ne doit jamais être enregistré comme 0
  if ([...panel.querySelectorAll('input[type="number"][data-field]')].some(i => i.value.trim() === '')) {
    status.className = auto ? 'tarifs-status' : 'tarifs-status err';
    status.textContent = auto ? 'Champ vide : enregistrement en attente…' : 'Un champ est vide : remplis-le avant d\'enregistrer.';
    return;
  }

  const seq = tarifsEditSeq;
  // Base : valeurs enregistrées + défauts pour les clés absentes ; les champs du panneau écrasent
  const tarifs = deepMerge(TARIFS_DEFAULTS, tarifsBase || {});
  panel.querySelectorAll('[data-field]').forEach(input => {
    const keys = input.dataset.field.split('.');
    let value;
    if (input.dataset.text === 'true') {
      value = keys[keys.length - 1] === 'mode' ? (input.value === 'moyenne' ? 'moyenne' : 'fourchette') : input.value;
    } else {
      const raw = parseFloat(input.value) || 0;
      value = input.dataset.ha2m2 === 'true' ? raw * 10000 : raw;
    }
    let obj = tarifs;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!isPlainObj(obj[keys[i]])) obj[keys[i]] = {};
      obj = obj[keys[i]];
    }
    obj[keys[keys.length - 1]] = value;
  });

  tarifsSaving = true;
  btn.disabled    = true;
  btn.textContent = 'Sauvegarde…';
  status.className = 'tarifs-status';
  status.textContent = auto ? 'Enregistrement…' : '';

  try {
    await db.collection('config').doc('tarifs').set(tarifs, { merge: true });
    tarifsBase = deepMerge(tarifs, {});
    if (tarifsEditSeq === seq) clearTarifsDirty();
    status.textContent = '✓ Enregistré' + (auto ? ' automatiquement' : '') + ' · les nouvelles estimations utilisent ces tarifs.';
  } catch (err) {
    status.className   = 'tarifs-status err';
    status.textContent = 'Erreur : ' + err.message;
  } finally {
    tarifsSaving = false;
    btn.disabled    = false;
    btn.textContent = '💾 Sauvegarder';
  }
  // Modifié pendant l'envoi : on renvoie
  if (tarifsEditSeq !== seq) scheduleTarifsSave();
}

// ── STATS ────────────────────────────────────────────────────
function renderStats() {
  const active = allDemandes.filter(d => !d.archived);
  set('stat-total',   active.length);
  set('stat-nouveau', active.filter(d => (d.statut || 'nouveau') === 'nouveau').length);  // uniquement jamais vus
  set('stat-encours', active.filter(d => ['contacte', 'devis_envoye'].includes(d.statut)).length);
  set('stat-gagne',   active.filter(d => d.statut === 'chantier_gagne').length);
}

// ── FILTRES ──────────────────────────────────────────────────
document.querySelectorAll('.fnav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.fnav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.status;
    renderList();
  });
});

document.getElementById('search-input')?.addEventListener('input', e => {
  currentSearch = e.target.value.toLowerCase().trim();
  renderList();
});

document.getElementById('sort-select')?.addEventListener('change', e => {
  currentSort = e.target.value;
  renderList();
});

// ── LISTE ────────────────────────────────────────────────────
function renderList() {
  const listEl = document.getElementById('requests-list');
  if (!listEl) return;

  if (currentFilter === 'abandons') {
    startAbandonsListener(listEl);
    return;
  }

  stopAbandonsListener();

  let items = [...allDemandes];
  if (currentFilter === 'archived') {
    items = items.filter(d => d.archived === true);
  } else {
    items = items.filter(d => !d.archived);
    if (currentFilter !== 'all') items = items.filter(d => (d.statut || 'nouveau') === currentFilter);
  }
  if (currentSearch) {
    items = items.filter(d => {
      const hay = [d.prenom, d.nom, d.email, d.telephone, d.adresse, d.message].join(' ').toLowerCase();
      return hay.includes(currentSearch);
    });
  }
  if (currentSort === 'asc') items = items.slice().reverse();

  if (!items.length) {
    listEl.innerHTML = '<div class="state-msg">Aucune demande trouvée.</div>';
    return;
  }

  listEl.innerHTML = items.map(renderCard).join('');
  listEl.querySelectorAll('.req-card').forEach(card => {
    card.addEventListener('click', () => openDetail(card.dataset.id));
  });
}

const PANEL_LABELS = ['', 'Zone de travaux', 'Problèmes rencontrés', 'Choix des travaux', 'Détails du chantier', 'Vos coordonnées', 'Résultat'];

function stopAbandonsListener() {
  if (unsubscribeAbandons) { unsubscribeAbandons(); unsubscribeAbandons = null; }
}

function startAbandonsListener(listEl) {
  if (unsubscribeAbandons) {
    // Listener déjà actif — juste re-render si le contenu a changé entre-temps
    return;
  }
  listEl.innerHTML = '<div class="state-msg">Chargement des sessions…</div>';

  unsubscribeAbandons = db.collection('abandons')
    .orderBy('created_at', 'desc')
    .limit(500)
    .onSnapshot(snap => {
      if (snap.empty) {
        listEl.innerHTML = '<div class="state-msg">Aucune session enregistrée.</div>';
        return;
      }
      const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      listEl.innerHTML = buildAbandonsHtml(docs);
    }, err => {
      console.error('[Firebase] Abandons listener error:', err);
      listEl.innerHTML = '<div class="state-msg">Erreur de chargement.</div>';
    });
}

function buildAbandonsHtml(docs) {
  const total          = docs.length;
  const completedDocs  = docs.filter(d => d.completed);
  const abandonedDocs  = docs.filter(d => !d.completed);
  const completionRate = total ? Math.round((completedDocs.length / total) * 100) : 0;
  const abandonRate    = 100 - completionRate;

  // Entonnoir : sessions ayant atteint AU MOINS chaque étape
  const funnelCounts = [1, 2, 3, 4, 5].map(p => docs.filter(d => (d.last_panel || 1) >= p).length);
  funnelCounts.push(completedDocs.length); // étape 6 = finalisées

  // Abandons par étape (où s'arrêtent ceux qui ne finalisent pas)
  const stopByPanel = {};
  abandonedDocs.forEach(d => {
    const p = d.last_panel || 1;
    stopByPanel[p] = (stopByPanel[p] || 0) + 1;
  });

  // Raisons
  const reasonCounts = {};
  abandonedDocs.filter(d => d.reason).forEach(d => {
    reasonCounts[d.reason] = (reasonCounts[d.reason] || 0) + 1;
  });
  const reasonEntries   = Object.entries(reasonCounts).sort((a, b) => b[1] - a[1]);
  const totalWithReason = reasonEntries.reduce((s, [, v]) => s + v, 0);
  const unknownAbandon  = abandonedDocs.length - totalWithReason;

  // Appareils
  const mobile  = docs.filter(d => d.device === 'mobile').length;
  const desktop = docs.filter(d => d.device === 'desktop').length;
  const unknownDev = total - mobile - desktop;

  // Sources de trafic
  const sourceCounts = {};
  docs.filter(d => d.referrer_source).forEach(d => {
    sourceCounts[d.referrer_source] = (sourceCounts[d.referrer_source] || 0) + 1;
  });
  const sourceEntries = Object.entries(sourceCounts).sort((a, b) => b[1] - a[1]);

  // Pays
  const countryCounts = {};
  docs.filter(d => d.geo_country).forEach(d => {
    countryCounts[d.geo_country] = (countryCounts[d.geo_country] || 0) + 1;
  });
  const countryEntries = Object.entries(countryCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // Nouveaux vs revenants
  const firstTimers  = docs.filter(d => d.visit_count === 1).length;
  const returning    = docs.filter(d => d.visit_count > 1).length;
  const unknownVisit = total - firstTimers - returning;

  return `
    <div class="ab-stats-block">

      <div class="ab-kpi-row">
        <div class="ab-kpi">
          <div class="ab-kpi-val">${total}</div>
          <div class="ab-kpi-lbl">Sessions</div>
        </div>
        <div class="ab-kpi ab-kpi-ok">
          <div class="ab-kpi-val">${completedDocs.length} <span class="ab-kpi-pct">${completionRate}%</span></div>
          <div class="ab-kpi-lbl">Finalisées</div>
        </div>
        <div class="ab-kpi ab-kpi-warn">
          <div class="ab-kpi-val">${abandonedDocs.length} <span class="ab-kpi-pct">${abandonRate}%</span></div>
          <div class="ab-kpi-lbl">Abandons</div>
        </div>
      </div>

      <div class="ab-section-title">Entonnoir de conversion</div>
      ${[1,2,3,4,5,6].map((p, i) => {
        const count    = funnelCounts[i];
        const pct      = total ? Math.round((count / total) * 100) : 0;
        const stopHere = p < 6 ? (stopByPanel[p] || 0) : 0;
        return `
          <div class="ab-funnel-row">
            <div class="ab-funnel-lbl">${p === 6 ? '✅' : p + '.'} ${PANEL_LABELS[p]}</div>
            <div class="ab-funnel-bar-wrap">
              <div class="ab-funnel-bar${p === 6 ? ' ab-bar-ok' : ''}" style="width:${pct}%"></div>
            </div>
            <div class="ab-funnel-meta">
              ${pct}% <span class="ab-fn">(${count})</span>
              ${stopHere ? `<span class="ab-stop-here">−${stopHere} ici</span>` : ''}
            </div>
          </div>`;
      }).join('')}

      <div class="ab-section-title">Raisons d'abandon</div>
      ${reasonEntries.length ? reasonEntries.map(([reason, count]) => {
        const pct = totalWithReason ? Math.round((count / totalWithReason) * 100) : 0;
        return `
          <div class="ab-funnel-row">
            <div class="ab-funnel-lbl">${esc(reason)}</div>
            <div class="ab-funnel-bar-wrap">
              <div class="ab-funnel-bar ab-bar-reason" style="width:${pct}%"></div>
            </div>
            <div class="ab-funnel-meta">${pct}% <span class="ab-fn">(${count})</span></div>
          </div>`;
      }).join('') + (unknownAbandon > 0 ? `
        <div class="ab-funnel-row">
          <div class="ab-funnel-lbl" style="color:var(--gray-400)">Non capturée</div>
          <div class="ab-funnel-bar-wrap">
            <div class="ab-funnel-bar ab-bar-reason" style="width:${Math.round((unknownAbandon / abandonedDocs.length) * 100)}%;opacity:.35"></div>
          </div>
          <div class="ab-funnel-meta" style="color:var(--gray-400)">${Math.round((unknownAbandon / abandonedDocs.length) * 100)}% <span class="ab-fn">(${unknownAbandon})</span></div>
        </div>` : '')
      : `<div class="ab-empty-hint">Aucune raison capturée pour l'instant — les données arrivent au fil des nouvelles sessions.</div>`}

      <div class="ab-section-title">Appareils</div>
      <div class="ab-device-row">
        ${[['📱 Mobile', mobile], ['🖥️ PC / Tablette', desktop], ['❓ Inconnu', unknownDev]].map(([label, count]) => {
          const pct = total ? Math.round((count / total) * 100) : 0;
          return `
            <div class="ab-device-card">
              <div class="ab-device-val">${count}</div>
              <div class="ab-device-lbl">${label}</div>
              <div class="ab-device-pct">${pct}%</div>
            </div>`;
        }).join('')}
      </div>

      ${sourceEntries.length ? `
      <div class="ab-section-title">Sources de trafic</div>
      ${sourceEntries.map(([src, count]) => {
        const pct = Math.round((count / total) * 100);
        return `
          <div class="ab-funnel-row">
            <div class="ab-funnel-lbl">${esc(src)}</div>
            <div class="ab-funnel-bar-wrap">
              <div class="ab-funnel-bar ab-bar-source" style="width:${pct}%"></div>
            </div>
            <div class="ab-funnel-meta">${pct}% <span class="ab-fn">(${count})</span></div>
          </div>`;
      }).join('')}` : ''}

      ${countryEntries.length ? `
      <div class="ab-section-title">Pays</div>
      ${countryEntries.map(([country, count]) => {
        const pct = Math.round((count / total) * 100);
        return `
          <div class="ab-funnel-row">
            <div class="ab-funnel-lbl">${esc(country)}</div>
            <div class="ab-funnel-bar-wrap">
              <div class="ab-funnel-bar ab-bar-source" style="width:${pct}%"></div>
            </div>
            <div class="ab-funnel-meta">${pct}% <span class="ab-fn">(${count})</span></div>
          </div>`;
      }).join('')}` : ''}

      ${(firstTimers + returning) > 0 ? `
      <div class="ab-section-title">Nouveaux vs revenants</div>
      <div class="ab-device-row">
        <div class="ab-device-card">
          <div class="ab-device-val">${firstTimers}</div>
          <div class="ab-device-lbl">🆕 1ère visite</div>
          <div class="ab-device-pct">${total ? Math.round((firstTimers/total)*100) : 0}%</div>
        </div>
        <div class="ab-device-card">
          <div class="ab-device-val">${returning}</div>
          <div class="ab-device-lbl">🔁 Déjà venu(s)</div>
          <div class="ab-device-pct">${total ? Math.round((returning/total)*100) : 0}%</div>
        </div>
        ${unknownVisit > 0 ? `<div class="ab-device-card">
          <div class="ab-device-val">${unknownVisit}</div>
          <div class="ab-device-lbl">❓ Inconnu</div>
          <div class="ab-device-pct">${total ? Math.round((unknownVisit/total)*100) : 0}%</div>
        </div>` : ''}
      </div>` : ''}

      <div class="ab-section-title">Sessions récentes</div>
    </div>

    ${docs.slice(0, 50).map(d => {
      const panel      = d.last_panel || 1;
      const panelLabel = PANEL_LABELS[panel] || `Étape ${panel}`;
      const done       = d.completed === true;
      const dateStr    = d.created_at?.toDate ? fmtRelative(d.created_at) : '–';
      const deviceIcon = d.device === 'mobile' ? '📱' : d.device === 'desktop' ? '🖥️' : '';
      return `
        <div class="abandon-card ${done ? 'ab-completed' : 'ab-abandoned'}">
          <div class="ab-main">
            <div class="ab-step">${deviceIcon} Étape ${panel} — ${esc(panelLabel)}</div>
            <div class="ab-date">${dateStr}${d.reason ? ` · ${esc(d.reason)}` : ''}</div>
          </div>
          <div class="ab-badge">${done ? '✅ Finalisé' : '⚠️ Abandonné'}</div>
        </div>`;
    }).join('')}
  `;
}

function renderCard(d) {
  const statut    = d.statut || 'nouveau';
  const isContact = d.type === 'contact';
  const isActive  = d.id === openId;

  const name = isContact
    ? esc(d.nom || '–')
    : `${esc(d.prenom || '')} ${esc(d.nom || '')}`.trim() || '–';

  const tags = isContact
    ? `<span class="ctag ctag-contact">💬 Contact</span>`
    : travauxAffiches(d).map(t => `<span class="ctag">${travailShort(t)}</span>`).join('');

  const preview = isContact && d.message
    ? `<div class="card-preview">${esc(d.message)}</div>`
    : '';

  const metric = !isContact ? cardMetric(d) : '';

  const distKm = !isContact && d.lat && d.lng
    ? Math.round(haversineKm(DEPOT_LAT, DEPOT_LNG, d.lat, d.lng))
    : null;

  return `
    <div class="req-card s-${statut}${isActive ? ' is-active' : ''}" data-id="${esc(d.id)}">
      <div class="card-main">
        <div class="card-name">${name}</div>
        <div class="card-addr">${esc(d.email || '–')}</div>
        <div class="card-tags">${tags}</div>
        ${metric ? `<div class="card-metric">${esc(metric)}</div>` : ''}
        ${preview}
      </div>
      <div class="card-right">
        <div class="card-badge"><span class="badge b-${statut}">${statutLabel(statut)}</span></div>
        ${distKm !== null ? `<div class="card-dist">📍 ${distKm} km</div>` : ''}
        <div class="card-date">${fmtRelative(d.created_at)}</div>
        ${!isContact && d.estimation_text ? `<div class="card-amount">${esc(d.estimation_text)}</div>` : ''}
        ${!isContact && d.recontact === true  ? `<div class="card-recontact rc-oui">📞 À rappeler</div>` : ''}
        ${!isContact && d.recontact === false ? `<div class="card-recontact rc-non">✉️ Pas de rappel</div>` : ''}
        ${!isContact && d.recontact === null  ? `<div class="card-recontact rc-pending">⏳ En attente</div>` : ''}
      </div>
    </div>`;
}

// ── DETAIL PANE ───────────────────────────────────────────────
function openDetail(id) {
  const d = allDemandes.find(x => x.id === id);
  if (!d) return;
  openId = id;
  document.querySelectorAll('.req-card').forEach(c => c.classList.toggle('is-active', c.dataset.id === id));
  renderDetailPane(d);
  // Passage automatique nouveau → a_traiter à la première ouverture
  if ((d.statut || 'nouveau') === 'nouveau') {
    db.collection('demandes').doc(id).update({
      statut: 'a_traiter',
      updated_at: firebase.firestore.FieldValue.serverTimestamp(),
    }).catch(err => console.error('Statut update failed:', err));
  }
}

function renderDetailPane(d) {
  const statut    = d.statut || 'nouveau';
  const isContact = d.type === 'contact';
  const name      = isContact
    ? esc(d.nom || '–')
    : `${esc(d.prenom || '')} ${esc(d.nom || '')}`.trim() || '–';

  let contentHtml = '';

  if (isContact) {
    contentHtml = `
      <div class="dsec">
        <h3>Coordonnées</h3>
        <div class="info-grid">
          <div>
            <div class="info-label">Nom</div>
            <div class="info-value">${esc(d.nom || '–')}</div>
          </div>
          <div>
            <div class="info-label">Email</div>
            <div class="info-value"><a href="mailto:${esc(d.email || '')}">${esc(d.email || '–')}</a></div>
          </div>
          <div>
            <div class="info-label">Téléphone</div>
            <div class="info-value">${d.telephone ? `<a href="tel:${esc(d.telephone)}">${esc(d.telephone)}</a>` : '–'}</div>
          </div>
        </div>
      </div>
      <div class="dsec">
        <h3>Message</h3>
        ${d.message
          ? `<p style="font-size:.88rem;color:var(--gray-700);line-height:1.75;white-space:pre-wrap;">${esc(d.message)}</p>`
          : `<p style="color:var(--gray-400);font-size:.85rem;font-style:italic;">Aucun message.</p>`}
      </div>`;

  } else {
    const travaux = travauxAffiches(d);
    const details = d.details || {};

    const profilMap = { particulier:'Particulier', association:'Association', collectivite:'Collectivité', agriculteur:'Agriculteur', autre:'Autre' };
    const delaiMap  = { urgent:'Urgent – dès que possible', '3mois':'Dans 3 mois', '6mois':'Dans 6 mois', '1an':'Dans l\'année', indefini:'Non défini' };
    const accesMap  = { facile:'Facile', moyen:'Moyen', difficile:'Difficile' };
    const typeMap   = { enrochement:'Enrochement', palplanche:'Palplanches', gabion:'Gabions', vegetal:'Génie végétal', retalutage:'Reprofilage à la pelle', conseil:'À définir' };
    const densMap   = { legere:'Légère', moyenne:'Moyenne', dense:'Dense' };

    const zonesObj = parseZonesJson(d.zones_json);
    const accessPt = parseAccessPoint(d.acces_point);
    const workHtml = workBlocksHtml(d, details, zonesObj);


    contentHtml = `
      ${d.recontact === true ? `
      <div class="adm-recontact-banner adm-recontact-oui">
        📞 <strong>Le client souhaite être recontacté</strong> — à rappeler dans les 48h pour affiner le chiffrage.
      </div>` : d.recontact === false ? `
      <div class="adm-recontact-banner adm-recontact-non">
        ✉️ <strong>Pas de demande de rappel</strong> — le client a consulté l'estimation sans suite.
      </div>` : d.recontact === null ? `
      <div class="adm-recontact-banner adm-recontact-pending">
        ⏳ <strong>En attente de réponse</strong> — le client n'a pas encore choisi.
      </div>` : ''}

      ${details.demandeAccompagnement ? `
      <div class="adm-accomp-banner">
        <strong>✋ Accompagnement administratif demandé</strong>
        Le client souhaite que Vandaele prenne en charge les démarches (Loi sur l'eau, Natura 2000, dossier préfectoral…).
      </div>` : ''}

      <div class="dsec">
        <h3>Contact</h3>
        <div class="info-grid">
          <div>
            <div class="info-label">Prénom / Nom</div>
            <div class="info-value">${esc(d.prenom || '')} ${esc(d.nom || '')}</div>
          </div>
          <div>
            <div class="info-label">Email</div>
            <div class="info-value"><a href="mailto:${esc(d.email || '')}">${esc(d.email || '–')}</a></div>
          </div>
          <div>
            <div class="info-label">Téléphone</div>
            <div class="info-value">${d.telephone ? `<a href="tel:${esc(d.telephone)}">${esc(d.telephone)}</a>` : '–'}</div>
          </div>
          <div>
            <div class="info-label">Profil</div>
            <div class="info-value">${esc(profilMap[d.profil] || d.profil || '–')}</div>
          </div>
          <div>
            <div class="info-label">Délai envisagé</div>
            <div class="info-value">${esc(delaiMap[d.delai] || d.delai || '–')}</div>
          </div>
          ${details.typeClient ? `<div>
            <div class="info-label">Type client (tarification)</div>
            <div class="info-value">${esc({ particulier:'Particulier', professionnel:'Professionnel', collectivite:'Collectivité', association:'Association' }[details.typeClient] || details.typeClient)}</div>
          </div>` : ''}
        </div>
      </div>

      ${clientDetailsHtml(d, details)}

      <div class="dsec">
        <h3>📍 Chantier ${d.lat && d.lng
          ? `<span class="dist-badge">🚚 ${Math.round(haversineKm(DEPOT_LAT, DEPOT_LNG, d.lat, d.lng))} km du dépôt</span>`
          : ''}</h3>
        ${d.adresse || (d.lat && d.lng) ? `<div class="ch-addr">
          <span>${esc(d.adresse || `${Number(d.lat).toFixed(5)}, ${Number(d.lng).toFixed(5)}`)}</span>
          ${d.lat && d.lng ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}" target="_blank" rel="noopener">Itinéraire ↗</a>` : ''}
        </div>` : ''}
        ${chantierTilesHtml(d, details)}
        ${pondWidthsHtml(d)}
        ${travaux.length ? `<div class="work-chips ch-works">${travaux.map(t => `<span class="work-chip">${travailLabel(t)}</span>`).join('')}</div>` : ''}
        ${(d.geojson || (d.lat && d.lng) || d.lat_epandage_hydro || d.lat_epandage_curage || zonesObj.zones.length || accessPt) ? `<div id="admin-map" style="height:300px;margin-top:.8rem;border-radius:8px;overflow:hidden;background:var(--gray-200);"></div>` : ''}
        ${accessPt ? `<div class="ch-access">🚪 Point d'accès indiqué par le client · <a href="https://www.google.com/maps/dir/?api=1&destination=${accessPt.lat},${accessPt.lng}" target="_blank" rel="noopener">itinéraire jusqu'à l'accès ↗</a></div>` : ''}
      </div>

      ${workHtml ? `<div class="dsec">
        <h3>🛠️ Paramètres des travaux</h3>
        <div class="wk-list">${workHtml}</div>
      </div>` : ''}



      ${d.infos_sup ? `
      <div class="dsec">
        <h3>Informations complémentaires</h3>
        <p style="font-size:.85rem;color:var(--gray-700);line-height:1.6;white-space:pre-wrap;">${esc(d.infos_sup)}</p>
      </div>` : ''}

      ${d.lat && d.lng ? `
      <details class="dsec dsec-fold" id="dsec-zones">
        <summary><h3>🌿 Zones environnementales &amp; démarches</h3><span class="dsec-fold-sum" id="dsec-zones-sum">vérification…</span>${details.demandeAccompagnement ? '<span class="dsec-fold-flag">✋ accompagnement demandé</span>' : ''}</summary>
        ${details.demandeAccompagnement ? '<div class="adm-accomp-badge">✋ Accompagnement administratif demandé par le client</div>' : ''}
        <div id="admin-zones-content"><div class="adm-zones-loading">🔍 Vérification en cours…</div></div>
      </details>` : ''}

      ${(d.geo_city || d.referrer_source || d.visit_count) ? `
      <details class="dsec dsec-session dsec-fold">
        <summary><h3>🔍 Session</h3><span class="dsec-fold-sum">${esc([d.geo_city, d.device === 'mobile' ? 'mobile' : d.device ? 'PC' : '', d.referrer_source].filter(Boolean).join(' · '))}</span></summary>
        <div class="info-grid">
          ${(d.geo_city || d.geo_region || d.geo_country) ? `<div style="grid-column:1/-1">
            <div class="info-label">Localisation</div>
            <div class="info-value">📍 ${[d.geo_city, d.geo_region, d.geo_country].filter(Boolean).join(', ')}</div>
          </div>` : ''}
          ${d.referrer_source ? `<div>
            <div class="info-label">Source</div>
            <div class="info-value">${esc(d.referrer_source)}</div>
          </div>` : ''}
          ${d.visit_count ? `<div>
            <div class="info-label">Visites outil</div>
            <div class="info-value">${d.visit_count === 1 ? '1ère visite' : `${d.visit_count}ème visite`}</div>
          </div>` : ''}
          ${d.device ? `<div>
            <div class="info-label">Appareil</div>
            <div class="info-value">${d.device === 'mobile' ? '📱 Mobile' : '🖥️ PC / Tablette'}</div>
          </div>` : ''}
          ${d.screen ? `<div>
            <div class="info-label">Résolution</div>
            <div class="info-value">${esc(d.screen)}</div>
          </div>` : ''}
          ${d.language ? `<div>
            <div class="info-label">Langue</div>
            <div class="info-value">${esc(d.language)}</div>
          </div>` : ''}
          ${d.timezone ? `<div>
            <div class="info-label">Fuseau</div>
            <div class="info-value">${esc(d.timezone)}</div>
          </div>` : ''}
          ${d.connection ? `<div>
            <div class="info-label">Connexion</div>
            <div class="info-value">${esc(d.connection)}</div>
          </div>` : ''}
        </div>
      </details>` : ''}

      <div class="dsec">
        <h3>📊 Estimation indicative</h3>
        <div class="est-total">
          <div class="est-total-label">Total indicatif donné au client</div>
          <div class="est-total-val">${esc(d.estimation_text || '–')}</div>
        </div>
        ${estimationGroupsHtml(d.estimation_lines || [], d)}
      </div>`;
  }

  detailPane.innerHTML = `
    <div class="detail-header">
      <div>
        <h2>${name}</h2>
        <div class="detail-meta" id="detail-meta">Reçu le ${fmtDate(d.created_at)} · ${statutLabel(statut)}</div>
      </div>
      <div style="display:flex;gap:.5rem;flex-shrink:0;">
        ${d.archived
          ? `<button class="btn-unarchive" id="btn-archive-toggle">↩ Désarchiver</button>`
          : `<button class="btn-archive" id="btn-archive-toggle">📦 Archiver</button>`}
        <button class="btn-delete" id="btn-delete" title="Supprimer cette demande">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/>
          </svg>
          Supprimer
        </button>
      </div>
    </div>
    <div class="detail-scroll">
      ${contentHtml}
      <div class="admin-sec">
        <h3>Suivi</h3>
        <select class="statut-sel" id="detail-statut">
          <option value="nouveau"        ${statut==='nouveau'        ?'selected':''}>🔴 Non lu</option>
          <option value="a_traiter"      ${statut==='a_traiter'      ?'selected':''}>🟠 À traiter</option>
          <option value="contacte"       ${statut==='contacte'       ?'selected':''}>🟡 Contacté</option>
          <option value="devis_envoye"   ${statut==='devis_envoye'   ?'selected':''}>🔵 Devis envoyé</option>
          <option value="chantier_gagne" ${statut==='chantier_gagne' ?'selected':''}>🟢 Chantier gagné</option>
          <option value="sans_suite"     ${statut==='sans_suite'     ?'selected':''}>⚫ Sans suite</option>
        </select>
        <div class="note-lbl">Note interne</div>
        <textarea class="note-ta" id="detail-note" placeholder="Ajouter une note…">${esc(d.note_admin || '')}</textarea>
        <div class="note-saved" id="note-saved"></div>
      </div>
    </div>`;

  document.getElementById('btn-archive-toggle')?.addEventListener('click', () =>
    d.archived ? unarchiveDetail(d.id) : archiveDetail(d.id)
  );
  document.getElementById('btn-delete')?.addEventListener('click', () => deleteDetail(d.id, name));

  document.getElementById('detail-statut')?.addEventListener('change', async e => {
    const newStatut = e.target.value;
    try {
      await db.collection('demandes').doc(d.id).update({
        statut: newStatut,
        updated_at: firebase.firestore.FieldValue.serverTimestamp(),
      });
      const metaEl = document.getElementById('detail-meta');
      if (metaEl) metaEl.textContent = `Reçu le ${fmtDate(d.created_at)} · ${statutLabel(newStatut)}`;
    } catch (err) {
      console.error('Update statut failed:', err);
    }
  });

  let noteSaveTimer = null;
  document.getElementById('detail-note')?.addEventListener('input', () => {
    clearTimeout(noteSaveTimer);
    noteSaveTimer = setTimeout(async () => {
      const note = document.getElementById('detail-note')?.value || '';
      try {
        await db.collection('demandes').doc(d.id).update({
          note_admin: note,
          updated_at: firebase.firestore.FieldValue.serverTimestamp(),
        });
        const el = document.getElementById('note-saved');
        if (el) { el.textContent = '✓ Sauvegardé'; el.style.opacity = '1'; setTimeout(() => { if (el) el.style.opacity = '0'; }, 2000); }
      } catch (err) {
        console.error('Update note failed:', err);
      }
    }, 800);
  });

  if (!isContact && d.lat && d.lng) checkAdminZones(d.lat, d.lng, d);

  // Carte du tracé client — setTimeout pour laisser le navigateur calculer le layout
  if (d.geojson || (d.lat && d.lng) || d.lat_epandage_hydro || d.lat_epandage_curage) {
    let geojson = null;
    try {
      geojson = d.geojson
        ? (typeof d.geojson === 'string' ? JSON.parse(d.geojson) : d.geojson)
        : null;
    } catch (e) { console.error('GeoJSON parse error:', e); }

    const epandageOverlays = [];
    if (d.lat_epandage_hydro && d.lng_epandage_hydro)
      epandageOverlays.push({ geojsonStr: d.geojson_epandage_hydro, eLat: d.lat_epandage_hydro, eLng: d.lng_epandage_hydro, label: 'Zone de stockage' });
    if (d.lat_epandage_curage && d.lng_epandage_curage)
      epandageOverlays.push({ geojsonStr: d.geojson_epandage_curage, eLat: d.lat_epandage_curage, eLng: d.lng_epandage_curage, label: 'Zone de stockage (curage)' });

    const zonesForMap = parseZonesJson(d.zones_json);
    const accessForMap = parseAccessPoint(d.acces_point);
    loadLeaflet(() => setTimeout(() => renderAdminMap(geojson, d.lat, d.lng, epandageOverlays, zonesForMap, accessForMap), 80));
  }
}

function loadLeaflet(cb) {
  if (window.L) { cb(); return; }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
  document.head.appendChild(link);
  const script = document.createElement('script');
  script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
  script.onload = cb;
  document.head.appendChild(script);
}

// Largeurs d'un plan d'eau à partir de son contour GeoJSON (Polygon / MultiPolygon, coordonnées [lng, lat]).
// maxD = distance du point le plus éloigné des berges (portée de pelle nécessaire en travaillant des deux rives),
// maxW = 2 × maxD (largeur à l'endroit le plus large), meanW = largeur moyenne le long de l'axe central.
function pondWidths(g) {
  const polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
  const all = polys.flat();
  if (!all.length || !all[0].length) return null;
  const lat0 = all[0].reduce((a, p) => a + p[1], 0) / all[0].length, lng0 = all[0][0][0];
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  const rings = all.map(r => r.map(([x, y]) => [(x - lng0) * kx, (y - lat0) * ky]));
  const segs = [];
  rings.forEach(r => { for (let i = 0; i < r.length - 1; i++) segs.push([r[i], r[i + 1]]); if (r.length > 2 && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1])) segs.push([r[r.length - 1], r[0]]); });
  const xs = rings.flat().map(p => p[0]), ys = rings.flat().map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const area = Math.abs(rings.reduce((t, r, i) => { let a = 0; for (let j = 0; j < r.length; j++) { const p = r[j], q = r[(j + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return t + (i ? -1 : 1) * Math.abs(a) / 2; }, 0));
  const step = Math.max(0.5, Math.sqrt(area) / 90);
  const inside = (x, y) => { let c = false; rings.forEach(r => { for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } }); return c; };
  const dist = (x, y) => { let m = Infinity; for (const [a, b] of segs) { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; const t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0; const ex = x - a[0] - t * dx, ey = y - a[1] - t * dy; const d = ex * ex + ey * ey; if (d < m) m = d; } return Math.sqrt(m); };
  const nx = Math.ceil((maxX - minX) / step) + 1, ny = Math.ceil((maxY - minY) / step) + 1;
  const D = new Float32Array(nx * ny);
  let best = { d: 0, x: 0, y: 0 };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = minX + i * step, y = minY + j * step;
    if (!inside(x, y)) continue;
    const d = dist(x, y); D[j * nx + i] = d;
    if (d > best.d) best = { d, x, y };
  }
  // Axe central : points plus éloignés des berges que leurs voisins (crête de la carte des distances),
  // sans les branches qui filent vers les coins (là où la distance aux berges grimpe juste à côté)
  let sum = 0, n = 0;
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const d = D[j * nx + i]; if (d <= step) continue;
    let ridge = 0;
    [[1, 0], [0, 1], [1, 1], [1, -1]].forEach(([a, b]) => { if (d >= D[(j + b) * nx + i + a] && d >= D[(j - b) * nx + i - a]) ridge++; });
    if (ridge < 2) continue;
    const rc = Math.ceil(d / step);
    let near = d;
    for (let jj = Math.max(0, j - rc); jj <= Math.min(ny - 1, j + rc); jj++) for (let ii = Math.max(0, i - rc); ii <= Math.min(nx - 1, i + rc); ii++) {
      if ((ii - i) * (ii - i) + (jj - j) * (jj - j) > rc * rc) continue;
      const v = D[jj * nx + ii]; if (v > near) near = v;
    }
    if (d >= 0.85 * near) { sum += d; n++; }
  }
  const meanD = n ? sum / n : best.d;
  return { maxW: 2 * best.d, meanW: 2 * meanD, maxD: best.d, center: [best.y / ky + lat0, best.x / kx + lng0], area };
}

// Surface géodésique d'un polygone GeoJSON en m² (même calcul que Leaflet.draw), trous déduits
function adminRingArea(ring) {
  const d2r = Math.PI / 180, R = 6378137;
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p1 = ring[i], p2 = ring[(i + 1) % ring.length];
    a += (p2[0] - p1[0]) * d2r * (2 + Math.sin(p1[1] * d2r) + Math.sin(p2[1] * d2r));
  }
  return Math.abs(a * R * R / 2);
}
function adminGeoArea(g) {
  const polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
  return Math.round(polys.reduce((t, rings) => t + rings.reduce((u, r, i) => u + (i ? -1 : 1) * adminRingArea(r), 0), 0));
}
function adminGeoLength(g) {
  const lines = g.type === 'MultiLineString' ? g.coordinates : [g.coordinates];
  let len = 0;
  lines.forEach(l => { for (let i = 1; i < l.length; i++) len += L.latLng(l[i - 1][1], l[i - 1][0]).distanceTo(L.latLng(l[i][1], l[i][0])); });
  return len;
}

// ── ÉTIQUETTES QUI NE MASQUENT PAS LES PETITS ÉTANGS ──
// Étiquette au centre quand l'étang (ou la zone, la berge) est assez grand à l'écran ;
// sinon elle passe à côté, en plus petit, avec une flèche vers lui. Recalculé à chaque zoom.
function placeAdminSmartLabels() {
  const map = adminMap; if (!map) return;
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
let adminLabelsRaf = 0;
function scheduleAdminSmartLabels() { cancelAnimationFrame(adminLabelsRaf); adminLabelsRaf = requestAnimationFrame(() => setTimeout(placeAdminSmartLabels, 0)); }

function renderAdminMap(geojson, lat, lng, epandageOverlays = [], zonesObj = { zones: [], distances: {} }, accessPt = null) {
  const el = document.getElementById('admin-map');
  if (!el) return;
  try {
    if (adminMap) { adminMap.remove(); adminMap = null; }
    adminMap = L.map(el, { zoomControl: true, scrollWheelZoom: true, wheelPxPerZoomLevel: 90, attributionControl: false });
    L.tileLayer(
      'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
      '&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}' +
      '&FORMAT=image%2Fjpeg&STYLE=normal',
      { attribution: '© IGN', maxZoom: 21, maxNativeZoom: 19 }
    ).addTo(adminMap);

    adminMap.invalidateSize();

    const allBounds = [];

    if (geojson) {
      // Même rendu que l'outil d'estimation : étangs en rose, numérotés, surface écrite dessus ;
      // linéaire de berges en jaune avec sa longueur
      const polys = (geojson.type === 'FeatureCollection' ? geojson.features : [geojson])
        .filter(f => /Polygon/.test((f.geometry || f).type || ''));
      let n = 0;
      const layer = L.geoJSON(geojson, {
        style: f => /LineString/.test(f.geometry.type)
          ? { color: '#EAB308', weight: 4 }
          : { color: '#DB2777', weight: 2.5, fillColor: '#F472B6', fillOpacity: 0.45 },
        onEachFeature: (f, l) => {
          if (/Polygon/.test(f.geometry.type)) {
            n++;
            const m2 = adminGeoArea(f.geometry);
            const name = polys.length > 1 ? `Étang ${n}` : 'Étang';
            const wd = pondWidths(f.geometry);
            const wTxt = wd ? `<span class="pond-area">↔ moy. ${Math.round(wd.meanW)} m · max ${Math.round(wd.maxW)} m</span>` : '';
            l.bindTooltip(`${name}<span class="pond-area">${m2.toLocaleString('fr-FR')} m²</span>${wTxt}`, { permanent: true, direction: 'center', className: 'pond-label' });
            // Endroit le plus large : cercle en pointillés (son rayon = distance à la berge la plus proche)
            if (wd && wd.maxD > 1) {
              L.circle(wd.center, { radius: wd.maxD, color: '#fff', weight: 1.5, dashArray: '4 4', fill: false, interactive: false }).addTo(adminMap);
              L.circleMarker(wd.center, { radius: 3, color: '#fff', weight: 1, fillColor: '#DB2777', fillOpacity: 1 })
                .bindTooltip(`${name} — endroit le plus large : ${Math.round(wd.maxW)} m<br>${Math.round(wd.maxD)} m jusqu'à la berge la plus proche`).addTo(adminMap);
            }
          } else if (/LineString/.test(f.geometry.type)) {
            const len = Math.round(adminGeoLength(f.geometry));
            l.bindTooltip(`Berges · ${len.toLocaleString('fr-FR')} m`, { permanent: true, direction: 'center', className: 'pond-label berge-label' });
          }
        },
      }).addTo(adminMap);
      try { allBounds.push(layer.getBounds()); } catch(e) {}
    } else if (lat && lng) {
      L.circleMarker([lat, lng], { radius: 7, color: '#4E7D68', fillColor: '#8DBBA5', fillOpacity: 0.8, weight: 2 }).addTo(adminMap);
      allBounds.push(L.latLngBounds([[lat - 0.001, lng - 0.001], [lat + 0.001, lng + 0.001]]));
    }

    const epandageColors = ['#f59e0b', '#3b82f6'];
    epandageOverlays.forEach(({ geojsonStr, eLat, eLng }, idx) => {
      const color = epandageColors[idx] || '#f59e0b';
      let eGeo = null;
      try { eGeo = geojsonStr ? (typeof geojsonStr === 'string' ? JSON.parse(geojsonStr) : geojsonStr) : null; } catch(e) {}
      if (eGeo) {
        const eLayer = L.geoJSON(eGeo, {
          style: { color, weight: 2, fillColor: color, fillOpacity: 0.15, dashArray: '5 5' },
          // Nom et surface écrits sur la zone, comme les étangs
          onEachFeature: (f, l) => {
            if (!/Polygon/.test(f.geometry?.type || '')) return;
            l.bindTooltip(`Stockage<span class="pond-area">${adminGeoArea(f.geometry).toLocaleString('fr-FR')} m²</span>`,
              { permanent: true, direction: 'center', className: 'pond-label zone-label' });
            const paint = () => { const el = l.getTooltip()?.getElement(); if (el) { el.style.borderColor = color; el.style.color = '#B45309'; } };
            l.on('tooltipopen', paint); setTimeout(paint, 0);
          },
        }).addTo(adminMap);
        try { allBounds.push(eLayer.getBounds()); } catch(e) {}
      } else if (eLat && eLng) {
        L.circleMarker([eLat, eLng], { radius: 7, color, fillColor: color, fillOpacity: 0.8, weight: 2 }).addTo(adminMap);
        allBounds.push(L.latLngBounds([[eLat - 0.001, eLng - 0.001], [eLat + 0.001, eLng + 0.001]]));
      }
    });

    // Zones de travail (couleur par type) et distance zone de travail → export
    const zlist = zonesObj.zones || [];
    zlist.forEach(z => {
      const c = ZONE_ADMIN[z.type]?.color || '#4E7D68';
      let zg = null;
      try { zg = z.geojson ? (typeof z.geojson === 'string' ? JSON.parse(z.geojson) : z.geojson) : null; } catch (e) {}
      if (!zg) return;
      const zl = L.geoJSON(zg, { style: { color: c, weight: 2.5, fillColor: c, fillOpacity: 0.2 } }).addTo(adminMap);
      // Nom et surface écrits sur la zone, comme pour les étangs (numérotés quand il y en a plusieurs)
      const same = zlist.filter(x => x.type === z.type);
      const nom = (ZONE_SHORT[z.type] || ZONE_ADMIN[z.type]?.label || z.type) + (same.length > 1 ? ` ${same.indexOf(z) + 1}` : '');
      zl.bindTooltip(`${esc(nom)}<span class="pond-area">${Number(z.area_m2 || 0).toLocaleString('fr-FR')} m²</span>`,
        { permanent: true, direction: 'center', className: 'pond-label zone-label' });
      // Étiquette dans la couleur du travail (bleu faucardage, vert roseaux…)
      const tipColor = () => { const el = zl.getTooltip()?.getElement(); if (el) { el.style.borderColor = c; el.style.color = c; } };
      tipColor(); zl.on('tooltipopen', tipColor);
      try { allBounds.push(zl.getBounds()); } catch (e) {}
    });
    [['roseaux-depot', 'roseaux'], ['faucardage-depot', 'faucardage']].forEach(([dt, st]) => {
      const deps = zlist.filter(z => z.type === dt), srcs = zlist.filter(z => z.type === st);
      if (!deps.length || !srcs.length) return;
      const verts = g => { try { const geo = typeof g === 'string' ? JSON.parse(g) : g; const ring = geo.geometry.type === 'Polygon' ? geo.geometry.coordinates[0] : geo.geometry.coordinates; return ring.map(p => L.latLng(p[1], p[0])); } catch (e) { return []; } };
      let best = null;
      srcs.forEach(sz => verts(sz.geojson).forEach(p => deps.forEach(dz => verts(dz.geojson).forEach(q => { const dd = p.distanceTo(q); if (!best || dd < best.d) best = { d: dd, p, q }; }))));
      if (best) {
        const m = Math.round(best.d);
        L.polyline([best.p, best.q], { color: ZONE_ADMIN[dt].color, weight: 3, dashArray: '6 6' })
          .bindTooltip(`${m.toLocaleString('fr-FR')} m`, { permanent: true, direction: 'center' }).addTo(adminMap);
      }
    });
    if (accessPt) {
      // Même marqueur que l'outil : le rond est exactement sur le point choisi, l'étiquette à côté
      L.marker([accessPt.lat, accessPt.lng], { icon: L.divIcon({ className: 'acces-pin-wrap', html: '<span class="acces-dot">🚪</span><span class="acces-pin">Accès</span>', iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(adminMap);
      allBounds.push(L.latLngBounds([[accessPt.lat, accessPt.lng], [accessPt.lat, accessPt.lng]]));
    }

    adminMap.on('zoomend moveend resize', scheduleAdminSmartLabels);
    if (allBounds.length > 0) {
      try {
        const combined = allBounds.reduce((acc, b) => acc.extend(b));
        adminMap.fitBounds(combined, { padding: [28, 28] });
        scheduleAdminSmartLabels();
      } catch(e) {
        if (lat && lng) adminMap.setView([lat, lng], 15);
      }
    }

    // Légende si étang + épandage visibles ensemble
    if ((geojson || (lat && lng)) && epandageOverlays.length > 0) {
      const legend = L.control({ position: 'bottomleft' });
      legend.onAdd = () => {
        const div = L.DomUtil.create('div');
        div.style.cssText = 'background:rgba(255,255,255,.92);padding:4px 8px;border-radius:6px;font-size:11px;line-height:1.8;box-shadow:0 1px 4px rgba(0,0,0,.2);pointer-events:none;';
        const rows = [`<div><span style="display:inline-block;width:11px;height:11px;background:#F472B6;border:1.5px solid #DB2777;border-radius:2px;margin-right:5px;vertical-align:middle;"></span>Étang</div>`];
        epandageOverlays.forEach(({ label }, idx) => {
          const c = epandageColors[idx] || '#f59e0b';
          rows.push(`<div><span style="display:inline-block;width:11px;height:11px;background:${c};border:1.5px solid ${c};border-radius:2px;margin-right:5px;vertical-align:middle;opacity:.7;"></span>${esc(label)}</div>`);
        });
        div.innerHTML = rows.join('');
        return div;
      };
      legend.addTo(adminMap);
    }

    setTimeout(() => { if (adminMap) adminMap.invalidateSize(); }, 300);
  } catch (err) {
    console.error('Map render error:', err);
  }
}

async function archiveDetail(id) {
  try {
    await db.collection('demandes').doc(id).update({
      archived: true,
      updated_at: firebase.firestore.FieldValue.serverTimestamp(),
    });
    openId = null;
    if (adminMap) { adminMap.remove(); adminMap = null; }
    detailPane.innerHTML = `
      <div class="detail-empty">
        <div class="detail-empty-icon">📦</div>
        <p>Demande archivée.<br><small>Retrouvez-la dans le filtre "Archivées".</small></p>
      </div>`;
  } catch (err) {
    console.error('Archive failed:', err);
  }
}

async function unarchiveDetail(id) {
  try {
    await db.collection('demandes').doc(id).update({
      archived: false,
      updated_at: firebase.firestore.FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.error('Unarchive failed:', err);
  }
}

async function deleteDetail(id, name) {
  if (!confirm(`Supprimer la demande de ${name} ?\n\nCette action est irréversible.`)) return;
  try {
    await db.collection('demandes').doc(id).delete();
    openId = null;
    if (adminMap) { adminMap.remove(); adminMap = null; }
    detailPane.innerHTML = `
      <div class="detail-empty">
        <div class="detail-empty-icon">🗑️</div>
        <p>Demande supprimée.</p>
      </div>`;
  } catch (err) {
    alert('Erreur lors de la suppression. Vérifiez les règles Firestore.');
    console.error(err);
  }
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function cardMetric(d) {
  const details = d.details || {};
  const parts   = [];
  if (d.surface_ha)   parts.push(fmtSurface(d.surface_ha));
  if (d.perimetre_ml) parts.push(`${d.perimetre_ml} ml`);
  if (details.curage && d.surface_ha) {
    const vol = Math.round(d.surface_ha * 10000 * (details.curage.pct_surface / 100) * (details.curage.prof_vase_cm / 100));
    if (vol > 0) parts.push(`≈ ${vol.toLocaleString('fr')} m³`);
  }
  if (details.hydrocurage) {
    const vol = details.hydrocurage.volume_m3 ?? details.hydrocurage.longueur_ml;
    if (vol) parts.push(`${vol} m³ hydro.`);
  }
  if (details.berges && !d.perimetre_ml)    parts.push(`${details.berges.longueur_ml} ml berges`);
  return parts.join(' · ');
}

// Zones de travail : couleurs et libellés (identiques à ceux de l'outil)
// Noms courts écrits sur la carte de la demande
const ZONE_SHORT = { faucardage: 'Faucardage', 'faucardage-depot': 'Export faucardage', roseaux: 'Roseaux', 'roseaux-depot': 'Tas de roseaux', forestier: 'Broyage forestier' };
const ZONE_ADMIN = {
  roseaux:            { color: '#4E7D68', label: 'Broyage / fauche des roseaux' },
  'roseaux-depot':    { color: '#2F4A3F', label: 'Zone de mise en tas des roseaux' },
  faucardage:         { color: '#2563eb', label: 'Faucardage' },
  'faucardage-depot': { color: '#1e3a8a', label: "Zone d'export du faucardage" },
  forestier:          { color: '#92400e', label: 'Broyage forestier' },
};
function parseZonesJson(raw) {
  if (!raw) return { zones: [], distances: {} };
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(o)) return { zones: o, distances: {} };
    return { zones: o.zones || [], distances: o.distances_m || {} };
  } catch (e) { return { zones: [], distances: {} }; }
}
function parseAccessPoint(raw) {
  if (!raw) return null;
  const [lat, lng] = String(raw).split(',').map(parseFloat);
  return (isFinite(lat) && isFinite(lng)) ? { lat, lng } : null;
}
function clientDetailsHtml(d, details) {
  const rows = [
    ['Statut', ({ proprietaire: 'Propriétaire de l\'étang ou du terrain', exploitant: 'Locataire ou exploitant', gestionnaire: 'Gestionnaire ou syndic', autre: 'Autre' })[d.statut_occupant] || d.statut_occupant],
    ['Organisation', d.organisation],
    ['Fonction', d.fonction],
    ['Type de structure', d.type_structure],
    ['SIRET / RNA', d.siret],
    ['Service', d.service],
    ['Référence de marché', d.reference_marche],
    ['Adresse de facturation', d.adresse_facturation],
  ].filter(([, v]) => v);
  if (!rows.length) return '';
  return `
      <div class="dsec">
        <h3>Informations client</h3>
        ${rows.map(([k, v]) => drow(k, v)).join('')}
      </div>`;
}
// Estimation indicative : lignes regroupées par travail, comme dans le résultat client
const ESTIM_GROUP_META = {
  hydro:      { label: '💧 Hydrocurage', color: '#4E7D68' },
  curage:     { label: '🏗️ Curage mécanique', color: '#4E7D68' },
  faucardage: { label: '🌿 Faucardage', color: '#2563eb' },
  berges:     { label: '🪨 Défenses de berges', color: '#8DBBA5' },
  forestier:  { label: '🌲 Broyage forestier', color: '#92400e' },
  roseaux:    { label: '🌾 Broyage / fauche des roseaux', color: '#4E7D68' },
  diagnostic: { label: '🔍 Diagnostic', color: '#6b7280' },
};
function estimationGroupsHtml(lines, d = null) {
  if (!lines.length) return '';
  if (!lines.some(l => l.group)) {
    return `<table style="width:100%;border-collapse:collapse;font-size:.83rem;margin-bottom:.75rem;">
      ${lines.map(l => `<tr style="border-bottom:1px solid var(--gray-100);">
        <td style="padding:.35rem .1rem;color:var(--gray-600);">${esc(l.label)}</td>
        <td style="padding:.35rem .1rem;text-align:right;font-weight:600;color:var(--gray-800);white-space:nowrap;">${esc(l.val)}</td>
      </tr>`).join('')}
    </table>`;
  }
  const order = [];
  lines.forEach(l => { if (!order.includes(l.group)) order.push(l.group); });
  // Montant d'une ligne « 600 € – 1 500 € » (ou « Gratuit ») : fourchette min / max
  const rangeOf = v => {
    if (/Gratuit/i.test(v)) return [0, 0];
    const n = (String(v).replace(/[\s\u00a0\u202f]/g, '').match(/\d+/g) || []).map(Number);
    return n.length >= 2 ? [n[0], n[1]] : n.length ? [n[0], n[0]] : [0, 0];
  };
  const fmtEur = x => Math.round(x).toLocaleString('fr-FR') + ' €';
  return order.map(g => {
    let meta = ESTIM_GROUP_META[g] || { label: 'Travaux', color: '#6b7280' };
    if (g === 'curage' && curageIndecis(d)) meta = { ...meta, label: '🏗️ Curage mécanique ou par aspiration' };
    const gl = lines.filter(l => l.group === g);
    const sub = gl.reduce((acc, l) => { const [a, b] = rangeOf(l.val); acc.min += a; acc.max += b; return acc; }, { min: 0, max: 0 });
    const rows = gl.map(l => `<div class="eg-line"><span>${esc(l.label)}</span><b>${esc(l.val)}</b></div>`).join('');
    return `<div class="eg" style="--eg:${meta.color};">
      <div class="eg-head"><span>${meta.label}</span><b>${fmtEur(sub.min)} – ${fmtEur(sub.max)}</b></div>
      ${rows}
    </div>`;
  }).join('');
}

// Un bloc par travail : surfaces (mesurées ou indicatives), options, zones, distance et prix du travail
// Tuile « libellé / valeur » des blocs de travaux
function fact(key, val, wide = false) {
  return `<div class="fact${wide ? ' fact-wide' : ''}"><span class="fk">${esc(key)}</span><span class="fv">${esc(String(val))}</span></div>`;
}

// Paramètres de la vase (curage mécanique ou par aspiration) : épaisseur, volume, destination, stockage
function vaseFacts(d, v, kind, hydroAlt = null) {
  const destMap = { 'sur-place': 'Stockage sur place', evacuation: 'Évacuée par nos soins', valorisation: 'Valorisation agricole' };
  const terrainMap = { pature: 'pâture', culture: 'culture', bois: 'bois', sac: 'tubes géotextiles', bassin: 'bassin' };
  let h = '';
  if (kind === 'hydro') {
    if (v.epaisseur_cm != null) h += fact('Épaisseur de vase', `${v.epaisseur_cm} cm`);
    const vol = v.volume_m3 ?? v.longueur_ml;
    if (vol) h += fact('Volume estimé', `${Number(vol).toLocaleString('fr-FR')} m³`);
  } else {
    if (v.prof_vase_cm != null) h += fact('Épaisseur de vase', `${v.prof_vase_cm} cm`);
    if (v.pct_surface != null) h += fact('Surface à curer', `${v.pct_surface} %`);
    if (d.surface_ha && v.pct_surface != null && v.prof_vase_cm != null) {
      const vol = Math.round(d.surface_ha * 10000 * (v.pct_surface / 100) * (v.prof_vase_cm / 100));
      if (vol > 0) h += fact('Volume estimé', `≈ ${vol.toLocaleString('fr-FR')} m³`);
    }
  }
  if (v.destination_vase) h += fact('Destination de la vase', (destMap[v.destination_vase] || v.destination_vase) + (v.destination_vase === 'sur-place' && terrainMap[v.nature_terrain] ? ` (${terrainMap[v.nature_terrain]})` : ''));
  if (v.destination_vase === 'sur-place') {
    if (v.epandage_surface_m2) h += fact('Zone de stockage', `${Math.round(v.epandage_surface_m2).toLocaleString('fr-FR')} m²`);
    const la = kind === 'hydro' ? d.lat_epandage_hydro : d.lat_epandage_curage;
    const ln = kind === 'hydro' ? d.lng_epandage_hydro : d.lng_epandage_curage;
    if (d.lat && d.lng && la && ln) h += fact('Étang → stockage', `${Math.round(haversineKm(d.lat, d.lng, la, ln) * 1000).toLocaleString('fr-FR')} m`);
  }
  if (v.denivele_stockage && v.destination_vase === 'sur-place') {
    const dn = v.denivele_stockage, f = x => String(x).replace('.', ',');
    h += fact('Dénivelé eau → stockage', `${dn.denivele_m > 0 ? '+' : ''}${f(dn.denivele_m)} m`);
    h += fact('Altitudes (IGN)', `eau ${f(dn.z_eau)} m · zone ${f(dn.z_stockage_max)} m max` + (dn.z_trajet_max != null && dn.z_trajet_max > dn.z_stockage_max + 0.5 ? ` · trajet ${f(dn.z_trajet_max)} m (+${f(dn.hauteur_max_m)} m)` : ''));
  }
  if (v.sacs_nombre) h += fact('Tubes géotextiles (interne)', `${v.sacs_nombre} · ≈ ${v.sacs_volume_m3} m³`);
  if (hydroAlt?.volume_m3) h += fact('Volume si aspiration', `${Number(hydroAlt.volume_m3).toLocaleString('fr-FR')} m³`);
  return h;
}

// Largeurs des étangs tracés : pour juger si le curage se fait depuis les berges (portée de la pelle)
function pondWidthsHtml(d) {
  let g = null;
  try { g = d.geojson ? (typeof d.geojson === 'string' ? JSON.parse(d.geojson) : d.geojson) : null; } catch (e) {}
  if (!g) return '';
  const polys = (g.type === 'FeatureCollection' ? g.features : [g]).map(f => f.geometry || f).filter(x => x && /Polygon/.test(x.type));
  if (!polys.length) return '';
  const rows = polys.map((p, i) => {
    const w = pondWidths(p);
    if (!w) return '';
    const name = polys.length > 1 ? `Étang ${i + 1}` : 'Étang';
    return `<div class="pw-row"><b>${name}</b>
      <span>moyenne <strong>${Math.round(w.meanW)} m</strong></span>
      <span>maximum <strong>${Math.round(w.maxW)} m</strong></span>
      <span class="pw-reach">point le plus éloigné des berges : <strong>${Math.round(w.maxD)} m</strong></span></div>`;
  }).join('');
  return rows ? `<div class="pw-box"><div class="pw-title">↔ Largeur des étangs <small>· portée de pelle nécessaire depuis les deux rives = point le plus éloigné des berges</small></div>${rows}</div>` : '';
}

// Chiffres clés du chantier en tuiles
function chantierTilesHtml(d, details) {
  const accesMap = { facile: ['Facile', '#16a34a'], moyen: ['Moyen', '#d97706'], difficile: ['Difficile', '#dc2626'] };
  let n = 0;
  try { const g = d.geojson ? (typeof d.geojson === 'string' ? JSON.parse(d.geojson) : d.geojson) : null; n = g?.type === 'FeatureCollection' ? g.features.filter(f => /Polygon/.test(f.geometry?.type || '')).length : (g ? 1 : 0); } catch (e) {}
  let vol = 0;
  if (details.hydrocurage?.volume_m3 && !curageIndecis(d)) vol += Number(details.hydrocurage.volume_m3);
  if (details.curage && d.surface_ha) vol += Math.round(d.surface_ha * 10000 * (details.curage.pct_surface / 100) * (details.curage.prof_vase_cm / 100)) || 0;
  const tiles = [];
  if (d.surface_ha) tiles.push(['Surface en eau', fmtSurface(d.surface_ha), n > 1 ? `${n} étangs` : '']);
  // Cours d'eau ou fossé : la longueur tracée et la largeur remplacent le périmètre
  const lin = details.riviere || details.fosse;
  if (lin?.longueur_ml) tiles.push([details.riviere ? "Portion de cours d'eau" : 'Fossé', `${Number(lin.longueur_ml).toLocaleString('fr-FR')} m × ${String(lin.largeur_m).replace('.', ',')} m`,
    [(lin.troncons || []).length > 1 ? `${lin.troncons.length} tronçons (${lin.troncons.map(t => t.longueur_m + ' m').join(', ')})` : '',
      details.riviere?.nom || '', details.riviere?.classe_largeur_ign ? 'IGN : ' + details.riviere.classe_largeur_ign.toLowerCase() : ''].filter(Boolean).join(' · ')]);
  else if (d.perimetre_ml) tiles.push(['Périmètre', `${Number(d.perimetre_ml).toLocaleString('fr-FR')} ml`, '']);
  if (vol > 0) tiles.push(['Vase à extraire', `≈ ${vol.toLocaleString('fr-FR')} m³`, '']);
  else if (details.berges?.longueur_ml && !d.perimetre_ml) tiles.push(['Berges', `${details.berges.longueur_ml} ml`, '']);
  if (d.acces) { const [l, c] = accesMap[d.acces] || [d.acces, '#6b7280']; tiles.push(['Accès engins', `<span class="acc-dot" style="background:${c}"></span>${esc(l)}`, '', true]); }
  if (!tiles.length) return '';
  return `<div class="ch-tiles">${tiles.map(([k, v, sub, raw]) => `<div class="ch-tile"><span class="ch-tk">${k}</span><span class="ch-tv">${raw ? v : esc(v)}</span>${sub ? `<span class="ch-ts">${esc(sub)}</span>` : ''}</div>`).join('')}</div>`;
}

function workBlocksHtml(d, details, zonesObj) {
  const zones = zonesObj.zones || [];
  const dist = zonesObj.distances || {};
  const lines = d.estimation_lines || [];
  const groupOf = { hydrocurage: 'hydro', curage: 'curage', faucardage: 'faucardage', 'broyage-forestier': 'forestier', 'broyage-roseaux': 'roseaux', berges: 'berges', diagnostic: 'diagnostic' };
  const order = [
    ['faucardage', '🌿 Faucardage', '#2563eb'],
    ['broyage-forestier', '🌲 Broyage forestier', '#92400e'],
    ['broyage-roseaux', '🌾 Broyage / fauche des roseaux', '#4E7D68'],
    ['hydrocurage', '💧 Hydrocurage', '#4E7D68'],
    ['curage', '🏗️ Curage mécanique', '#4E7D68'],
    ['berges', '🪨 Défenses de berges', '#8DBBA5'],
    ['diagnostic', '🔍 Diagnostic', '#6b7280'],
  ];
  const mesure = m => m ? ' · mesurée' : ' · indicative';
  const zoneRows = (types) => {
    return types.map(t => {
      const list = zones.filter(z => z.type === t);
      if (!list.length) return '';
      const tot = list.reduce((x, z) => x + Number(z.area_m2 || 0), 0);
      const depot = t.endsWith('-depot');
      const rows = list.map((z, i) => fact(`${ZONE_ADMIN[t]?.label || t} ${i + 1}`, `${Number(z.area_m2 || 0).toLocaleString('fr-FR')} m²`)).join('');
      const total = list.length > 1 ? fact('Total', depot ? `${tot.toLocaleString('fr-FR')} m²` : fmtSurface(tot / 10000)) : '';
      const distRow = depot && dist[t] != null ? fact('Distance travail → export', `${Number(dist[t]).toLocaleString('fr-FR')} m`) : '';
      return rows + total + distRow;
    }).join('');
  };
  const linesFor = key => lines.filter(l => l.group === groupOf[key]);
  const linesHtml = () => '';
  const indecis = curageIndecis(d);
  const blocks = order.filter(([k]) => (d.travaux || []).includes(k) && !(indecis && k === 'hydrocurage')).map(([k, title, color]) => {
    if (indecis && k === 'curage') title = '🏗️ Curage mécanique ou par aspiration';
    let body = '';
    if (k === 'faucardage') {
      const f = details.faucardage || {};
      const esp = f.especes || {};
      const especes = [['roseaux', 'Roseaux (Phragmites)'], ['jussie', 'Jussie'], ['nenuphars', 'Nénuphars'], ['autres', 'Autres / inconnues']].filter(([x]) => esp[x]).map(([, l]) => l);
      body += f.surface_ha != null
        ? fact('Surface', fmtSurface(f.surface_ha) + mesure(f.mesure))
        : fact('Couverture', `${f.pct_couverture ?? '–'} % de la surface (indicatif)`);
      body += fact('Espèces', especes.length ? especes.join(', ') : 'Non précisé');
      body += fact('Végétation coupée', ({ 'sur-place': 'Laissée sur place, sur les berges', 'export-terrain': 'Exportée sur un point du terrain', 'export-complet': 'Export complet hors du terrain' })[f.vegetation_coupee] || f.vegetation_coupee || '–');
      body += zoneRows(['faucardage', 'faucardage-depot']);
    }
    if (k === 'broyage-forestier') {
      const b = details['broyage-forestier'] || {};
      body += fact('Surface', fmtSurface(b.surface_ha ?? 0) + mesure(b.mesure));
      body += fact('Densité de la végétation', ({ legere: 'Légère', moyenne: 'Moyenne', dense: 'Dense' })[b.densite] || b.densite || '–');
      body += zoneRows(['forestier']);
    }
    if (k === 'broyage-roseaux') {
      const r = details['broyage-roseaux'] || {};
      body += fact('Surface', fmtSurface(r.surface_ha ?? 0) + mesure(r.mesure));
      body += fact('Devenir des roseaux', ({ broyage: 'Broyage seul, matière sur place', tas: 'Fauche, ramassage et mise en tas à proximité', export: 'Fauche, ramassage, mise en tas puis export total de la zone' })[r.devenir] || (r.avec_ramassage ? 'Avec ramassage' : 'Broyage seul'));
      body += zoneRows(['roseaux', 'roseaux-depot']);
    }
    if (k === 'berges') {
      const b = details.berges || {};
      body += fact('Type de protection', ({ enrochement: 'Enrochement naturel', palplanche: 'Palplanches (bois / PVC / acier)', gabion: 'Gabions', vegetal: 'Génie végétal', retalutage: 'Reprofilage de berge à la pelle', conseil: 'Je ne sais pas, conseil souhaité' })[b.type] || b.type || '–');
      body += fact('Longueur', `${b.longueur_ml ?? '–'} ml` + mesure(b.mesure));
    }
    if (k === 'diagnostic') body += fact('Diagnostic', 'Visite technique gratuite');
    if (k === 'hydrocurage') body += vaseFacts(d, details.hydrocurage || {}, 'hydro');
    if (k === 'curage') body += vaseFacts(d, details.curage || {}, 'curage', indecis ? details.hydrocurage : null);
    return `<div class="wk" style="--wk:${color};">
        <div class="wk-title">${title}</div>
        ${body ? `<div class="facts">${body}</div>` : '<div class="wk-empty">Pas de paramètre particulier.</div>'}
      </div>`;
  }).join('');
  return blocks;
}

function drow(key, val) {
  return `<div class="drow"><span class="dk">${esc(key)}</span><span class="dv">${esc(String(val))}</span></div>`;
}

function fmtSurface(ha) {
  const m2 = Math.round(parseFloat(ha) * 10000);
  if (m2 < 10000) return `${m2.toLocaleString('fr')} m²`;
  return `${parseFloat(ha).toLocaleString('fr', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ha`;
}

// ── EMAILS CLIENTS (synchronisés depuis la boîte Orange) ─────
let allEmails = [];
let emailsUnsubscribe = null;
let openEmailId = null;

const EMAIL_STATUTS = ['nouveau', 'contacte', 'devis_envoye', 'chantier_gagne', 'sans_suite', 'lu'];

document.getElementById('btn-emails-section')?.addEventListener('click', showEmailsSection);
document.querySelectorAll('.fnav-btn[data-status], #btn-real-section, #btn-tarifs')
  .forEach(el => el.addEventListener('click', hideEmailsSection));
document.getElementById('em-search')?.addEventListener('input', renderEmailList);

function showEmailsSection() {
  if (!tarifsLeaveOk()) return;
  hideSimuSection();
  document.getElementById('emails-section').classList.add('active');
  document.querySelector('.admin-content').style.display = 'none';
  document.getElementById('realisations-panel').classList.remove('active');
  document.getElementById('btn-real-section').classList.remove('active');
  const tp = document.getElementById('tarifs-panel');
  if (!tp.hidden) { tp.hidden = true; document.getElementById('btn-tarifs')?.classList.remove('active'); }
  document.getElementById('btn-emails-section').classList.add('active');
  if (!emailsUnsubscribe) startEmailsListener();
}

function hideEmailsSection() {
  const section = document.getElementById('emails-section');
  if (!section.classList.contains('active')) return;
  section.classList.remove('active');
  document.getElementById('btn-emails-section').classList.remove('active');
  if (!document.getElementById('realisations-panel').classList.contains('active')) {
    document.querySelector('.admin-content').style.display = '';
  }
}

// Demande de rafraîchissement de la synchro Orange : écrit une demande ; le PC la traite (script --watch)
function syncOrangeDoc() {
  return db.collection('config').doc('sync-orange');
}

let syncStatusUnsub = null;
function startSyncStatusListener() {
  if (syncStatusUnsub) return;
  syncStatusUnsub = syncOrangeDoc().onSnapshot(snap => {
    const st = document.getElementById('em-refresh-status');
    if (!st) return;
    const d = snap.data() || {};
    const req = d.requested_at?.toDate?.();
    const done = d.last_done_at?.toDate?.();
    if (req && (!done || done < req)) {
      st.textContent = 'Synchro demandée à ' + fmtDate(req) + ', en attente du PC (allumé et connecté ?)';
    } else if (done) {
      st.textContent = 'Dernière synchro : ' + fmtDate(done) + (d.last_error ? ' · erreur : ' + d.last_error : '');
    } else {
      st.textContent = '';
    }
  }, () => {});
}

document.getElementById('em-refresh')?.addEventListener('click', async () => {
  const st = document.getElementById('em-refresh-status');
  if (st) st.textContent = 'Demande envoyée…';
  try {
    await syncOrangeDoc().set({ requested_at: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
  } catch (err) {
    console.error('[Emails] refresh error:', err);
    if (st) st.textContent = 'Erreur : ' + (err.code || err.message);
  }
});

function startEmailsListener() {
  startSyncStatusListener();
  emailsUnsubscribe = db.collection('emails-contacts')
    .orderBy('date', 'desc')
    .limit(500)
    .onSnapshot(snap => {
      allEmails = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      renderEmailList();
      // Carte affichée d'office au premier chargement (pas à chaque mise à jour)
      if (!emMapAutoShown) { emMapAutoShown = true; toggleEmailMap(true); }
    }, err => {
      console.error('[Emails] listener error:', err);
      document.getElementById('em-list').innerHTML = `<div class="state-msg" style="color:var(--red)">⚠️ Erreur Firestore : ${esc(err.code || err.message)}<br><small>Vérifiez les règles de sécurité (collection <strong>emails-contacts</strong>).</small></div>`;
    });
}

const EMAIL_CATEGORIES = [
  { key: 'client', label: 'Clients',          icon: '👥', color: '#4E7D68' },
  { key: 'compta', label: 'Facture et compta', icon: '🧾', color: '#b45309' },
  { key: 'autre',  label: 'Autres',           icon: '✉️', color: '#6b7280' },
];
const EMAIL_STATUT_CHIPS = [
  ['all', 'Tous'],
  ['nouveau', 'Non lus'],
  ['contacte', 'Contactés'],
  ['devis_envoye', 'Devis envoyé'],
  ['chantier_gagne', 'Gagnés'],
  ['sans_suite', 'Sans suite'],
  ['lu', 'Lus'],
];

let emailStatusFilter = 'all';
let emailCategoryFilter = 'all';

// Mots qui montrent une demande de travaux, de location ou un appel d'offres
const EMAIL_JOB_WORDS = /curage|étang|etang|\bmare|bief|douve|berge|drague|dragage|travaux|chantier|devis|location|louer|\bloue\b|pelle|broyage|fauch|faucard|enrochement|aspiration|haie|appel d.offre|consultation|march[ée]s?\b|\bao\b|mémoire technique|présélection|lot \d|désenvas|hydrocurage|débroussaill/;
// Fournisseurs, cabinets et organismes de comptabilité, facturation et administration
const EMAIL_COMPTA_SENDERS = /execo|cardans|btimmerman|districompta|scr-recouvrement|dgflexservices|nlub|virginiegdp|bfh-equipements|provigis|sfnp|pne\.totalenergies|hatz-diesel|multimeca|ibex|atline|atradius|moronval|chambagri|socgen|urssaf|impots|dgfip|facturation|isanetfact|gan@|courriel\.gan/;
// Objets typiques des factures, relevés et démarches comptables
const EMAIL_COMPTA_SUBJECT = /facture|relance|bilan|extrait de compte|\bpaies?\b|impayé|proforma|virement|\btva\b|chorus|comptab|règlement|échue|duplicata|avoir n|\bcfe\b|relevé|releve|dossier\s*\d|mutuelle|cotisation|avis d.imposition/;

function emailCategory(m) {
  const subject = (m.subject || '').toLowerCase();
  const from = (m.from_email || '').toLowerCase();
  const text = `${subject} ${m.snippet || ''} ${m.texte || ''}`.toLowerCase();
  // Tout ce qui vient du formulaire du site est un client
  if (/curagevandaele/.test(from) || /formulaire/.test(subject)) return 'client';
  const job = EMAIL_JOB_WORDS.test(text);
  // Factures et comptabilité, sauf si le mail parle d'un chantier ou d'une demande
  if (EMAIL_COMPTA_SENDERS.test(from) || EMAIL_COMPTA_SUBJECT.test(subject)) return job ? 'client' : 'compta';
  // Toute demande de travaux, de location ou d'appel d'offres
  if (job) return 'client';
  return 'autre';
}

function renderEmailSummary() {
  const counts = {};
  allEmails.forEach(m => {
    const s = m.statut || 'nouveau';
    counts[s] = (counts[s] || 0) + 1;
  });
  document.getElementById('em-total').textContent = allEmails.length;
  const chipsEl = document.getElementById('em-chips');
  chipsEl.innerHTML = EMAIL_STATUT_CHIPS.map(([key, label]) => {
    const n = key === 'all' ? allEmails.length : (counts[key] || 0);
    const active = key === emailStatusFilter ? ' active' : '';
    return `<button class="em-chip${active}" data-status="${key}">${esc(label)}<span>${n}</span></button>`;
  }).join('');
  chipsEl.querySelectorAll('.em-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      emailStatusFilter = btn.dataset.status;
      renderEmailList();
    });
  });
  const catCounts = {};
  allEmails.forEach(m => { const c = emailCategory(m); catCounts[c] = (catCounts[c] || 0) + 1; });
  const catEl = document.getElementById('em-cat-chips');
  catEl.innerHTML = [{ key: 'all', label: 'Toutes', icon: '', color: '#374151' }, ...EMAIL_CATEGORIES].map(c => {
    const n = c.key === 'all' ? allEmails.length : (catCounts[c.key] || 0);
    const active = c.key === emailCategoryFilter ? ' active' : '';
    return `<button class="em-cat-chip${active}" data-cat="${c.key}" style="--cat:${c.color}">${c.icon ? esc(c.icon) + ' ' : ''}${esc(c.label)}<span>${n}</span></button>`;
  }).join('');
  catEl.querySelectorAll('.em-cat-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      emailCategoryFilter = btn.dataset.cat;
      renderEmailList();
    });
  });
}

// Mails visibles dans la liste, avec les filtres de statut, de catégorie et de recherche
function filteredEmails() {
  const query = document.getElementById('em-search').value.toLowerCase().trim();
  let items = allEmails.filter(m => emailStatusFilter === 'all' || (m.statut || 'nouveau') === emailStatusFilter);
  if (emailCategoryFilter !== 'all') items = items.filter(m => emailCategory(m) === emailCategoryFilter);
  if (query) {
    items = items.filter(m => [m.from_name, m.from_email, m.subject, m.snippet].join(' ').toLowerCase().includes(query));
  }
  return items;
}

function renderEmailList() {
  renderEmailSummary();
  const listEl = document.getElementById('em-list');
  const items = filteredEmails();

  if (!items.length) {
    listEl.innerHTML = '<div class="state-msg">Aucun mail ne correspond à ces filtres.</div>';
    return;
  }

  listEl.innerHTML = items.map(renderEmailCard).join('');
  listEl.querySelectorAll('.req-card').forEach(card => {
    card.addEventListener('click', () => openEmail(card.dataset.id));
  });
}

function renderEmailCard(m) {
  const statut = m.statut || 'nouveau';
  const active = m.id === openEmailId ? ' is-active' : '';
  const cat = EMAIL_CATEGORIES.find(c => c.key === emailCategory(m));
  return `
    <div class="req-card s-${esc(statut)}${active}" data-id="${esc(m.id)}">
      <div class="card-main">
        <div class="card-name">${esc(m.from_name || m.from_email || 'Expéditeur inconnu')}</div>
        <div class="card-addr">${esc(m.subject || '(sans objet)')}</div>
        <div class="card-preview">${esc(m.snippet || '')}</div>
        <div class="card-tags"><span class="ctag em-cat-tag" style="--cat:${cat.color}">${esc(cat.icon)} ${esc(cat.label)}</span></div>
      </div>
      <div class="card-right">
        <div class="card-date">${esc(fmtRelative(m.date))}</div>
        <div class="card-badge"><span class="badge b-${esc(statut)}">${esc(statutLabel(statut))}</span></div>
      </div>
    </div>`;
}

function openEmail(id) {
  openEmailId = id;
  renderEmailList();
  const m = allEmails.find(x => x.id === id);
  if (!m) return;
  renderEmailDetail(m);
  // Mobile : on passe de la liste au détail (une seule colonne à la fois)
  const section = document.getElementById('emails-section');
  section.classList.add('em-mobile-detail');
  if (window.matchMedia('(max-width: 800px)').matches) {
    document.getElementById('em-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// Qui a écrit en dernier dans le fil : « vous » (réponse envoyée) ou « le client »
function lastSpeakerLine(m) {
  let who = m.dernier_message || '', at = m.dernier_message_at ? fmtDate(m.dernier_message_at) : '';
  if (!who && m.historique) {
    try {
      const h = JSON.parse(m.historique);
      const last = h[h.length - 1];
      if (last) { who = /jordan/i.test(last.de || '') ? 'vous' : 'client'; at = last.date || ''; }
    } catch (e) { /* historique illisible : on n'affiche rien */ }
  }
  if (!who) return '';
  const label = who === 'vous' ? 'Vous avez répondu en dernier' : 'Le client a écrit en dernier';
  return `<div class="em-last ${who === 'vous' ? 'is-me' : 'is-client'}">${esc(label)}${at ? ' · ' + esc(at) : ''}</div>`;
}

function renderEmailDetail(m) {
  const statut = m.statut || 'nouveau';
  const subjectRe = encodeURIComponent(`Re: ${m.subject || ''}`);
  document.getElementById('em-detail').innerHTML = `
    <button type="button" class="em-back" id="em-back">← Retour à la liste</button>
    <div class="detail-header">
      <div>
        <h2>${esc(m.from_name || m.from_email || 'Expéditeur inconnu')}</h2>
        <div class="detail-meta">${esc(m.from_email || '')} · reçu le ${esc(fmtDate(m.date))} · ${esc(EMAIL_CATEGORIES.find(c => c.key === emailCategory(m)).label)}</div>
      </div>
    </div>
    <div class="detail-scroll">
      <div class="dsec em-trajet-card">
        <div class="em-trajet-map" id="em-mini-map"></div>
        <div class="em-trajet-info">
          <div><strong>${esc(m.lieu_geocode || m.lieu || 'Localisation inconnue')}</strong></div>
          <div id="em-trajet-text" class="em-trajet-text">${m.distance_km ? `à vol d'oiseau : ${esc(m.distance_km)} km` : ''}</div>
        </div>
      </div>
      <div class="dsec">
        <h3>Demande</h3>
        <div class="em-facts">
          <div><span>Type</span>${esc(m.type || '–')}</div>
          <div><span>Période</span>${esc(m.periode || '–')}</div>
          <div><span>Urgence</span>${m.urgence ? `<b class="em-urg em-urg-${esc(m.urgence.toLowerCase())}">${esc(m.urgence)}</b> ${esc(m.urgence_raison || '')}` : '–'}</div>
        </div>
      </div>
      <div class="dsec">
        <h3>Mail</h3>
        ${lastSpeakerLine(m)}
        <div style="font-weight:600;margin-bottom:.5rem">${esc(m.subject || '(sans objet)')}</div>
        ${gmailMessageUrl(m) ? `<a class="btn-copy-fiche" style="margin-bottom:.6rem;display:inline-block" target="_blank" rel="noopener" href="${esc(gmailMessageUrl(m))}">Retrouver le mail dans Gmail</a>` : ''}
        <div class="em-body">${esc(m.texte || m.snippet || '')}</div>
        ${m.suite ? `<div class="em-suite"><strong>Suite du fil</strong>${esc(m.suite)}</div>` : ''}
      </div>
      <div class="dsec">
        <h3>Réponse proposée</h3>
        ${m.reponse ? `
          <textarea id="em-reponse" class="em-reponse-ta" rows="9">${esc(m.reponse)}</textarea>
          <div class="em-actions">
            <button class="btn-copy-fiche" id="em-copy-reponse">Copier la réponse</button>
            <a class="btn-copy-fiche" target="_blank" rel="noopener" href="https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(m.from_email || '')}&su=${encodeURIComponent('Re: ' + (m.subject || ''))}&body=${encodeURIComponent(m.reponse)}">Répondre dans Gmail</a>
          </div>` : '<div class="demarche-none">Pas de réponse proposée pour ce mail.</div>'}
      </div>
      ${m.historique ? `<div class="dsec"><h3>Historique des échanges</h3>${JSON.parse(m.historique).map(h => `<div class="em-hist"><div class="em-hist-meta"><strong>${esc(h.de)}</strong> · ${esc(h.date)}</div><div class="em-hist-txt">${esc(h.texte)}</div></div>`).join('')}</div>` : ''}
      <div class="dsec">
        <h3>Suivi</h3>
        <div class="em-field">Statut
          <div class="em-status-btns">
            ${EMAIL_STATUTS.map(s => `<button type="button" class="em-status-btn s-${s}${s === statut ? ' active' : ''}" data-statut="${s}">${esc(statutLabel(s))}</button>`).join('')}
          </div>
        </div>
        <label class="em-field">Notes
          <textarea id="em-note" class="demarche-note-ta" rows="4" placeholder="Ex. appelé le 12/03, rappeler la semaine suivante…">${esc(m.note || '')}</textarea>
        </label>
        <div class="em-actions">
          <button class="btn-doc-print" id="em-save">Enregistrer</button>
          <a class="btn-copy-fiche" href="mailto:${esc(m.from_email || '')}?subject=${esc(subjectRe)}">✉️ Répondre</a>
          <span id="em-status-msg"></span>
        </div>
      </div>
    </div>`;
  document.getElementById('em-save').addEventListener('click', () => saveEmailNote(m.id));
  document.querySelectorAll('#em-detail .em-status-btn').forEach(btn => {
    btn.addEventListener('click', () => classerEtSuivant(m.id, btn.dataset.statut));
  });
  renderEmailMiniMap(m);
  document.getElementById('em-back')?.addEventListener('click', () => {
    document.getElementById('emails-section').classList.remove('em-mobile-detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.getElementById('em-copy-reponse')?.addEventListener('click', e => {
    const ta = document.getElementById('em-reponse');
    navigator.clipboard.writeText(ta.value).then(() => { e.target.textContent = 'Copié'; });
  });
}

let emMiniMap = null;

function gmailMessageUrl(m) {
  if (!m.from_email) return '';
  const subject = (m.subject || '').replace(/["()]/g, '').slice(0, 60).trim();
  const query = subject ? `from:${m.from_email} subject:"${subject}"` : `from:${m.from_email}`;
  return `https://mail.google.com/mail/u/1/#search/${encodeURIComponent(query)}`;
}

function renderEmailMiniMap(m) {
  const el = document.getElementById('em-mini-map');
  const text = document.getElementById('em-trajet-text');
  if (!el) return;
  if (!m.lat || !m.lng) {
    el.innerHTML = '<div class="em-trajet-none">Pas de localisation</div>';
    return;
  }
  loadLeaflet(() => setTimeout(() => {
    if (emMiniMap) { emMiniMap.remove(); emMiniMap = null; }
    emMiniMap = L.map(el, { zoomControl: false, attributionControl: false, scrollWheelZoom: false, dragging: true });
    L.tileLayer(
      'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
      '&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}' +
      '&FORMAT=image%2Fpng&STYLE=normal',
      { maxZoom: 18 }
    ).addTo(emMiniMap);
    L.marker([DEPOT_LAT, DEPOT_LNG]).bindTooltip('Chez moi (dépôt)').addTo(emMiniMap);
    L.marker([m.lat, m.lng]).bindTooltip(m.lieu_geocode || m.lieu || 'Chantier').addTo(emMiniMap);
    emMiniMap.fitBounds([[DEPOT_LAT, DEPOT_LNG], [m.lat, m.lng]], { padding: [24, 24] });
    const url = `https://router.project-osrm.org/route/v1/driving/${DEPOT_LNG},${DEPOT_LAT};${m.lng},${m.lat}?overview=full&geometries=geojson`;
    fetch(url, { signal: AbortSignal.timeout(8000) })
      .then(r => r.json())
      .then(data => {
        const route = data.routes?.[0];
        if (!route) return;
        const km = (route.distance / 1000).toFixed(0);
        const mins = Math.round(route.duration / 60);
        const h = Math.floor(mins / 60), mm = mins % 60;
        const t = h > 0 ? `${h} h ${String(mm).padStart(2, '0')}` : `${mins} min`;
        if (text) text.innerHTML = `<strong>${km} km</strong> · ${t} de trajet depuis chez moi`;
        L.geoJSON(route.geometry, { style: { color: '#1d4ed8', weight: 3, opacity: .85 } }).addTo(emMiniMap);
      })
      .catch(() => {});
  }, 60));
}

async function setEmailStatut(id, statut) {
  try {
    await db.collection('emails-contacts').doc(id).update({
      statut,
      updated_at: firebase.firestore.FieldValue.serverTimestamp(),
    });
    document.querySelectorAll('#em-detail .em-status-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.statut === statut);
    });
  } catch (err) {
    console.error('[Emails] statut error:', err);
    document.getElementById('em-status-msg').textContent = `Erreur : ${err.code || err.message}`;
  }
}

async function saveEmailNote(id) {
  const btn = document.getElementById('em-save');
  const msg = document.getElementById('em-status-msg');
  btn.disabled = true;
  msg.textContent = '';
  try {
    await db.collection('emails-contacts').doc(id).update({
      note:       document.getElementById('em-note').value.trim(),
      updated_at: firebase.firestore.FieldValue.serverTimestamp(),
    });
    msg.textContent = 'Enregistré';
  } catch (err) {
    console.error('[Emails] save error:', err);
    msg.textContent = `Erreur : ${err.code || err.message}`;
  } finally {
    btn.disabled = false;
  }
}

let emBigMap = null;

function toggleEmailMap(show) {
  document.querySelector('#emails-section .list-pane').hidden = show;
  document.getElementById('em-detail').hidden = show;
  document.getElementById('em-map-view').hidden = !show;
  document.getElementById('em-map-toggle').classList.toggle('active', show);
  if (show) renderEmailBigMap();
}

// Couleurs des statuts, identiques à la bordure des cartes de la liste
const EMAIL_STATUT_COLORS = {
  nouveau: '#ef4444',
  contacte: '#f59e0b',
  devis_envoye: '#3b82f6',
  chantier_gagne: '#4E7D68',
  sans_suite: '#9ca3af',
  lu: '#8b5cf6'
};

// Marqueurs de la carte, par id de mail (pour les mettre à jour sans recharger la carte)
let emMarkerById = {};
let emMapAutoShown = false;

// Pastille : couleur du statut + ancienneté du contact
function emailPinIcon(m) {
  const color = EMAIL_STATUT_COLORS[m.statut || 'nouveau'] || '#9ca3af';
  const textColor = m.statut === 'contacte' ? '#1f2937' : '#ffffff';
  return L.divIcon({
    className: 'em-pin-icon',
    iconSize: [64, 26],
    iconAnchor: [32, 13],
    html: `<div class="em-pin" style="background:${color};color:${textColor}">${esc(fmtAgeShort(m.date))}</div>`
  });
}

// Contenu du petit cadre : infos, aperçu, changement de statut, lien vers le mail
function buildEmailPopup(m) {
  const texte = (m.texte || m.snippet || '').slice(0, 220);
  const statut = m.statut || 'nouveau';
  return `
    <div class="em-preview" data-id="${esc(m.id)}">
      <strong>${esc(m.from_name || m.from_email)}</strong>
      <div class="em-preview-date${emailAgeDays(m.date) > 90 ? ' is-old' : ''}"><strong>${esc(fmtDate(m.date))}</strong> · ${esc(fmtAge(m.date))}</div>
      <div class="em-preview-sub">${esc(m.lieu_geocode || m.lieu || '')} · ${esc(m.distance_km || 0)} km</div>
      <div class="em-preview-subj">${esc(m.subject || '')}</div>
      <div class="em-preview-txt">${esc(texte)}${texte.length >= 220 ? '…' : ''}</div>
      <div class="em-pop-statut">
        ${EMAIL_STATUTS.map(s => `<button type="button" class="em-pop-status s-${s}${s === statut ? ' active' : ''}" data-statut="${s}">${esc(statutLabel(s))}</button>`).join('')}
      </div>
      <button type="button" class="em-preview-open" data-id="${esc(m.id)}">Voir le mail →</button>
    </div>`;
}

// Classer un mail depuis sa fiche : il sort de la liste si le filtre ne correspond plus,
// et le mail suivant (ou précédent) s'ouvre automatiquement
function classerEtSuivant(id, statut) {
  const before = filteredEmails();
  const idx = before.findIndex(x => x.id === id);
  const m = allEmails.find(x => x.id === id);
  if (m) m.statut = statut;
  setEmailStatut(id, statut);
  const after = new Set(filteredEmails().map(x => x.id));
  const following = before.slice(idx + 1).map(x => x.id).find(x => after.has(x));
  const preceding = before.slice(0, Math.max(idx, 0)).map(x => x.id).reverse().find(x => after.has(x));
  const nextId = following || preceding || null;
  renderEmailList();
  if (nextId) {
    openEmail(nextId);
  } else {
    document.getElementById('em-detail').innerHTML = `
      <div class="detail-empty"><div class="detail-empty-icon">✅</div><p>Plus aucun mail dans cette liste</p></div>`;
    document.getElementById('emails-section').classList.remove('em-mobile-detail');
  }
}

// Changement de statut depuis la carte : mise à jour immédiate, puis écriture Firestore
function setEmailStatutFromMap(id, statut) {
  const m = allEmails.find(x => x.id === id);
  if (!m) return;
  m.statut = statut;
  const marker = emMarkerById[id];
  if (marker) {
    const wasOpen = marker.isPopupOpen();
    marker.setIcon(emailPinIcon(m));
    marker.setPopupContent(buildEmailPopup(m));
    // Le changement d'icône peut fermer le popup : on le rouvre s'il était ouvert
    if (wasOpen && !marker.isPopupOpen()) marker.openPopup();
  }
  renderEmailList();
  setEmailStatut(id, statut);
}

// Délégation : un seul écouteur, valable même quand le contenu du popup est remplacé
document.getElementById('em-big-map')?.addEventListener('click', e => {
  const st = e.target.closest('.em-pop-status');
  if (st) {
    const id = st.closest('.em-preview')?.dataset.id;
    // Différé : Leaflet doit finir de traiter le clic avant que le contenu du popup soit remplacé
    if (id) setTimeout(() => setEmailStatutFromMap(id, st.dataset.statut), 0);
    return;
  }
  const open = e.target.closest('.em-preview-open');
  if (open) {
    emBigMap?.closePopup();
    toggleEmailMap(false);
    openEmail(open.dataset.id);
  }
});

function renderEmailBigMap() {
  loadLeaflet(() => setTimeout(() => {
    if (emBigMap) { emBigMap.remove(); emBigMap = null; }
    emMarkerById = {};
    emBigMap = L.map(document.getElementById('em-big-map'));
    L.tileLayer(
      'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
      '&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}' +
      '&FORMAT=image%2Fpng&STYLE=normal',
      { maxZoom: 18 }
    ).addTo(emBigMap);
    L.marker([DEPOT_LAT, DEPOT_LNG]).bindTooltip('Chez moi (dépôt)').addTo(emBigMap);
    allEmails.filter(m => m.lat && m.lng).forEach(m => {
      const marker = L.marker([m.lat, m.lng], { icon: emailPinIcon(m) }).addTo(emBigMap);
      marker.bindPopup(buildEmailPopup(m));
      emMarkerById[m.id] = marker;
    });
    // Vue régionale centrée sur le dépôt : les mails lointains restent accessibles en dézoomant
    emBigMap.setView([DEPOT_LAT, DEPOT_LNG], window.innerWidth < 800 ? 7 : 8);
    emBigMap.invalidateSize();
  }, 60));
}

document.getElementById('em-map-close')?.addEventListener('click', () => toggleEmailMap(false));

document.getElementById('em-map-toggle')?.addEventListener('click', () => {
  const showing = document.getElementById('em-map-view').hidden;
  toggleEmailMap(showing);
});

// ── STATISTIQUES DU SITE ─────────────────────────────────────
let statsDays = 30;

function showStatsSection() {
  if (!tarifsLeaveOk()) return;
  hideSimuSection();
  document.getElementById('emails-section').classList.remove('active');
  document.getElementById('btn-emails-section').classList.remove('active');
  document.getElementById('realisations-panel').classList.remove('active');
  document.getElementById('btn-real-section').classList.remove('active');
  const tp = document.getElementById('tarifs-panel');
  if (!tp.hidden) { tp.hidden = true; document.getElementById('btn-tarifs')?.classList.remove('active'); }
  document.querySelector('.admin-content').style.display = 'none';
  document.getElementById('stats-section').classList.add('active');
  document.getElementById('btn-stats-section').classList.add('active');
  loadStats();
}

function hideStatsSection() {
  const sec = document.getElementById('stats-section');
  if (!sec || !sec.classList.contains('active')) return;
  sec.classList.remove('active');
  document.getElementById('btn-stats-section').classList.remove('active');
  document.querySelector('.admin-content').style.display = '';
}

document.getElementById('btn-stats-section')?.addEventListener('click', showStatsSection);
// Quitter les statistiques quand on revient aux autres vues (avant leur propre affichage)
document.addEventListener('click', e => {
  if (e.target.closest('.fnav-btn, #btn-real-section, #btn-emails-section')) hideStatsSection();
}, true);
document.querySelectorAll('#stats-section [data-days]').forEach(btn => {
  btn.addEventListener('click', () => {
    statsDays = parseInt(btn.dataset.days, 10);
    document.querySelectorAll('#stats-section [data-days]').forEach(b => b.classList.toggle('active', b === btn));
    loadStats();
  });
});

var statsRows = [];
async function loadStats() {
  const body = document.getElementById('stats-body');
  body.innerHTML = '<div class="state-msg">Chargement…</div>';
  const since = new Date(Date.now() - statsDays * 86400000);
  try {
    const snap = await db.collection('visites').where('ts', '>=', since).orderBy('ts').limit(10000).get();
    statsRows = snap.docs.map(d => d.data());
    body.innerHTML = renderStats(statsRows, statsDays);
  } catch (err) {
    console.error('[Stats] load error:', err);
    body.innerHTML = `<div class="state-msg" style="color:var(--red)">Erreur : ${esc(err.code || err.message)}<br><small>Vérifie les règles Firestore (collection visites).</small></div>`;
  }
}

function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function pageName(path) {
  const p = (path || '/').split('/').pop();
  return p === '' ? 'index.html' : p;
}

function bareList(rows, total) {
  return rows.map(([label, n, extra]) => `
    <tr><td>${esc(label)}${extra ? `<br><small>${esc(extra)}</small>` : ''}
      <div class="st-bare"><i style="width:${total ? Math.round(n / total * 100) : 0}%"></i></div></td>
      <td class="n">${n}</td></tr>`).join('');
}

// Graduations de l'axe vertical : pas « rond » (1, 2, 5, 10…) jusqu'au maximum
function niceScale(max) {
  const raw = Math.max(1, max) / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = Math.max(1, [1, 2, 5, 10].map(m => m * mag).find(st => st >= raw) || mag * 10);
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let t = 0; t <= top + 1e-9; t += step) ticks.push(Math.round(t));
  return { top, ticks };
}
function renderStats(allRows, days) {
  // Les visites de l'équipe (source « équipe ») sont séparées des visites externes
  const team = allRows.filter(r => r.source === 'équipe');
  const rows = allRows.filter(r => r.source !== 'équipe');
  if (!rows.length) return '<div class="state-msg">Aucune visite externe enregistrée sur cette période.' + (team.length ? ` (${team.length} visite(s) de l'équipe exclue(s))` : '') + '</div>';
  const visits = rows.length;
  const sessions = new Set(rows.map(r => r.sid)).size;
  // Visiteur : identifiant anonyme (13 mois) quand il existe, sinon la visite elle-même
  const vkey = r => r.vid || ('s:' + r.sid);
  const visitors = new Set(rows.map(vkey)).size;
  const withVid = rows.filter(r => r.vid);
  const newVisitors = new Set(withVid.filter(r => r.vnew).map(r => r.vid)).size;
  const avgSeconds = Math.round(rows.reduce((a, r) => a + (r.duration || 0), 0) / visits);
  const fmtDur = s => s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;

  // Visites par jour (heure de Paris de l'administrateur)
  const byDay = {};
  rows.forEach(r => {
    const d = toDate(r.ts);
    if (!d) return;
    const k = dayKey(d);
    byDay[k] = byDay[k] || { v: 0, s: new Set(), u: new Set() };
    byDay[k].v++;
    byDay[k].s.add(r.sid);
    byDay[k].u.add(vkey(r));
  });
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const k = dayKey(d);
    series.push({ k, d, v: byDay[k]?.v || 0, s: byDay[k]?.s.size || 0, u: byDay[k]?.u.size || 0 });
  }
  // Barres = visiteurs uniques du jour ; échelle verticale à graduations « rondes »
  const { top, ticks } = niceScale(Math.max(1, ...series.map(x => x.u)));
  const showVals = days <= 30;
  const bars = series.map(x => {
    const pct = Math.round(x.u / top * 100);
    const val = showVals && x.u > 0 ? `<em class="st-val" style="bottom:${pct}%">${x.u}</em>` : '';
    return `<div class="st-bar" data-day="${x.k}" onclick="showStatsDay('${x.k}')" title="${x.d.toLocaleDateString('fr-FR')} : ${x.u} visiteur(s) unique(s), ${x.s} visite(s), ${x.v} page(s) vue(s). Cliquer pour le détail."><span style="height:${pct}%"></span>${val}</div>`;
  }).join('');
  // Heure des visites : début de chaque visite, heure par heure
  const startOf = {};
  rows.forEach(r => { const d = toDate(r.ts); if (d && (!startOf[r.sid] || d < startOf[r.sid])) startOf[r.sid] = d; });
  const perHour = Array(24).fill(0);
  Object.values(startOf).forEach(d => perHour[d.getHours()]++);
  const hMax = Math.max(1, ...perHour);
  const hourChart = `<div class="st-hours">${perHour.map((n, h) => `<div class="st-hour" title="${h} h – ${h + 1} h : ${n} visite(s)"><span style="height:${Math.round(n / hMax * 100)}%"></span><em>${n || ''}</em><i>${h % 3 === 0 ? h + 'h' : ''}</i></div>`).join('')}</div>`;
  const yAxis = ticks.map(t => `<span style="bottom:${t / top * 100}%">${t}</span>`).join('');
  const grid = ticks.map(t => `<i class="st-gridline" style="bottom:${t / top * 100}%"></i>`).join('');
  const chart = `<div class="st-chartwrap"><div class="st-yaxis">${yAxis}</div><div class="st-plot">${grid}<div class="st-chart">${bars}</div></div></div>`;
  const first = series[0].d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
  const last = series[series.length - 1].d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });

  // Pages, provenances, pages d'entrée, appareils
  const count = (key, fn) => {
    const m = {};
    rows.forEach(r => { const k = fn(r); if (!k) return; m[k] = m[k] || { n: 0, dur: 0 }; m[k].n++; m[k].dur += r.duration || 0; });
    return Object.entries(m).sort((a, b) => b[1].n - a[1].n);
  };
  const pages = count('path', r => pageName(r.path)).slice(0, 12).map(([k, v]) => [k, v.n, `temps moyen ${fmtDur(Math.round(v.dur / v.n))}`]);
  const sources = count('source', r => r.source || 'inconnue').map(([k, v]) => [k, v.n]);
  const referrers = count('ref', r => (r.referrer || '').replace(/^www\./, '')).filter(([k]) => !/curagevandaele\.fr$/.test(k)).slice(0, 10).map(([k, v]) => [k, v.n]);
  const entries = count('entry', r => r.entry ? pageName(r.path) : '').slice(0, 10).map(([k, v]) => [k, v.n]);
  const devices = count('device', r => r.device || 'inconnu').map(([k, v]) => [k, v.n]);
  const campaigns = count('campaign', r => r.campaign || '').map(([k, v]) => [k, v.n]);

  // Informations techniques (visites enregistrées après l'ajout du suivi détaillé)
  const detailed = rows.filter(r => r.lang !== undefined);
  const countDetailed = (key, fn) => {
    const m = {};
    detailed.forEach(r => { const k = fn(r); if (!k) return; m[k] = (m[k] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, n]);
  };
  const zones = countDetailed('fuseau', r => r.fuseau ? countryOf(r.fuseau) : 'inconnu');
  const langs = countDetailed('lang', r => r.lang || 'inconnue');
  const browsers = countDetailed('navigateur', r => r.navigateur || 'inconnu');
  const systems = countDetailed('systeme', r => r.systeme || 'inconnu');
  const screens = countDetailed('ecran', r => r.ecran || 'inconnue');
  const bands = [['Nuit (0 h – 6 h)', 0, 6], ['Matin (6 h – 12 h)', 6, 12], ['Après-midi (12 h – 18 h)', 12, 18], ['Soir (18 h – 24 h)', 18, 24]];
  const timeBands = bands.map(([label, a, b]) => [label, detailed.filter(r => { const d = toDate(r.ts); return d && d.getHours() >= a && d.getHours() < b; }).length]).filter(([, n]) => n > 0);
  const scrolled = detailed.filter(r => typeof r.defilement === 'number');
  const scrollBands = [['0 à 25 % de la page', 0, 25], ['25 à 50 %', 25, 50], ['50 à 75 %', 50, 75], ['75 à 100 % (tout lu)', 75, 101]]
    .map(([label, a, b]) => [label, scrolled.filter(r => r.defilement >= a && r.defilement < b).length]).filter(([, n]) => n > 0);

  const section = (title, list) => `
    <div class="st-card"><h3>${esc(title)}</h3>
      ${list.length ? `<table class="st-table">${bareList(list, list.reduce((a, x) => a + x[1], 0) || 1)}</table>` : '<div class="state-msg" style="padding:.5rem">—</div>'}
    </div>`;

  return `
    <div class="st-kpis">
      <div class="st-kpi st-kpi-main"><b>${visitors}</b><span>Visiteurs uniques</span></div>
      ${withVid.length ? `<div class="st-kpi"><b>${newVisitors}</b><span>Nouveaux visiteurs</span></div>` : ''}
      <div class="st-kpi"><b>${sessions}</b><span>Visites</span></div>
      <div class="st-kpi"><b>${visits}</b><span>Pages vues</span></div>
      <div class="st-kpi"><b>${(visits / Math.max(sessions, 1)).toFixed(1).replace('.', ',')}</b><span>Pages par visite</span></div>
      <div class="st-kpi"><b>${fmtDur(avgSeconds)}</b><span>Temps moyen par page</span></div>
      <div class="st-kpi"><b>${new Set(team.map(r => r.sid)).size}</b><span>Visites de l’équipe (exclues)</span></div>
    </div>
    <div class="st-card">
      <h3>Visiteurs uniques par jour <small style="font-weight:500;text-transform:none;letter-spacing:0">· cliquez sur un jour pour le détail</small></h3>
      ${chart}
      <div class="st-axis"><span>${first}</span><span>${last}</span></div>
    </div>
    <div id="stats-day"></div>
    <div class="st-card">
      <h3>Heure des visites (début de la visite)</h3>
      ${hourChart}
    </div>
    <div class="st-grid">
      ${section('Pages les plus vues', pages)}
      ${section("Comment les visiteurs arrivent", sources)}
      ${section("Sites qui envoient des visiteurs", referrers)}
      ${section("Pages d'entrée", entries)}
      ${section('Appareils', devices)}
      ${campaigns.length ? section('Campagnes (utm_campaign)', campaigns) : ''}
      ${detailed.length ? section('Pays probable (d’après le fuseau horaire)', zones) : ''}
      ${detailed.length ? section('Langue du navigateur', langs) : ''}
      ${detailed.length ? section('Navigateur', browsers) : ''}
      ${detailed.length ? section('Système', systems) : ''}
      ${detailed.length ? section('Taille de l’écran', screens) : ''}
      ${scrolled.length ? section('Profondeur de lecture', scrollBands) : ''}
    </div>
    ${detailed.length ? '' : '<div class="state-msg">Les informations techniques (langue, navigateur, pays probable…) apparaîtront après la mise à jour du suivi.</div>'}`;
}

function countryOf(z) {
  const known = { 'Europe/Paris': 'France', 'Europe/Brussels': 'Belgique', 'Europe/Zurich': 'Suisse', 'Europe/Luxembourg': 'Luxembourg',
    'Europe/London': 'Royaume-Uni', 'Europe/Amsterdam': 'Pays-Bas', 'Europe/Madrid': 'Espagne', 'Europe/Rome': 'Italie',
    'Europe/Berlin': 'Allemagne', 'Europe/Lisbon': 'Portugal', 'America/Montreal': 'Canada', 'America/Toronto': 'Canada', 'America/Quebec': 'Canada' };
  if (known[z]) return known[z];
  if (/^Europe\//.test(z)) return 'Autre pays d’Europe';
  if (/^America\//.test(z)) return 'Amérique';
  if (/^Africa\//.test(z)) return 'Afrique';
  if (/^Asia\//.test(z)) return 'Asie';
  return 'Autre';
}

// ── DÉTAIL D'UN JOUR : visites regroupées par visiteur (session) ──
function showStatsDay(k) {
  const box = document.getElementById('stats-day');
  if (!box) return;
  if (box.dataset.day === k) {
    box.innerHTML = ''; box.dataset.day = '';
    document.querySelectorAll('.st-bar.is-sel').forEach(b => b.classList.remove('is-sel'));
    return;
  }
  box.dataset.day = k;
  document.querySelectorAll('.st-bar').forEach(b => b.classList.toggle('is-sel', b.dataset.day === k));
  const [y, m, dd] = k.split('-').map(Number);
  const label = new Date(y, m - 1, dd).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const day = statsRows.filter(r => { const d = toDate(r.ts); return d && dayKey(d) === k; })
    .sort((a, b) => toDate(a.ts) - toDate(b.ts));
  if (!day.length) {
    box.innerHTML = `<div class="st-card"><h3>${esc(label)}</h3><div class="state-msg">Aucune visite ce jour-là.</div></div>`;
    return;
  }
  const sessions = {};
  day.forEach(r => {
    const key = r.sid || '?';
    sessions[key] = sessions[key] || { rows: [], start: toDate(r.ts) };
    sessions[key].rows.push(r);
  });
  const list = Object.values(sessions).sort((a, b) => a.start - b.start);
  const teamVisits = list.filter(x => x.rows[0].source === 'équipe').length;
  const extVisits = list.length - teamVisits;
  const pagesTotal = day.length;
  const hm = d => d ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
  const fmtDur = s => s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
  // Combien de visites ce visiteur avait déjà faites (sur la période chargée) avant celle-ci
  const visitsOf = {};
  statsRows.forEach(r => { if (!r.vid) return; const d = toDate(r.ts); if (!d) return; (visitsOf[r.vid] = visitsOf[r.vid] || {})[r.sid] = Math.min(visitsOf[r.vid][r.sid] || Infinity, +d); });
  const who = first => {
    if (!first.vid) return '<small>–</small>';
    const starts = Object.values(visitsOf[first.vid] || {}).sort((a, b) => a - b);
    const rank = starts.indexOf((visitsOf[first.vid] || {})[first.sid]) + 1;
    const code = first.vid.slice(-4).toUpperCase();
    if (first.vnew) return `<span class="sd-tag sd-new">Nouveau</span><br><small>n° ${esc(code)}</small>`;
    return `<span class="sd-tag sd-back">Revenu${rank > 1 ? ` · ${rank}ᵉ visite` : ''}</span><br><small>n° ${esc(code)}</small>`;
  };
  const rowsHtml = list.map(ses => {
    const first = ses.rows[0];
    const isTeam = first.source === 'équipe';
    const pagesSeq = ses.rows.map(r => `${esc(pageName(r.path))}${typeof r.defilement === 'number' ? ` <small>(${r.defilement} %)</small>` : ''}`).join(' → ');
    const total = ses.rows.reduce((a, r) => a + (r.duration || 0), 0);
    const origin = isTeam ? '<span class="sd-tag sd-team">Équipe</span>' : esc(first.source || 'inconnue');
    const ref = first.referrer ? `<br><small>${esc(first.referrer)}</small>` : '';
    const tech = [first.device, first.navigateur, first.systeme].filter(Boolean).map(esc).join(' · ') || '–';
    const pays = first.fuseau ? esc(countryOf(first.fuseau)) : '–';
    const fuseau = first.fuseau ? `<br><small>${esc(first.fuseau)}</small>` : '';
    const langue = first.lang ? `<br><small>langue ${esc(first.lang)}</small>` : '';
    const ecran = first.ecran ? esc(first.ecran) : '–';
    return `<tr>
      <td>${hm(ses.start)}</td>
      <td>${isTeam ? '<span class="sd-tag sd-team">Équipe</span>' : who(first)}</td>
      <td>${pagesSeq}<br><small>${ses.rows.length} page(s)${first.entry ? '' : ''}</small></td>
      <td>${origin}${ref}</td>
      <td>${tech}</td>
      <td>${pays}${fuseau}${langue}</td>
      <td>${ecran}</td>
      <td>${fmtDur(total)}</td>
    </tr>`;
  }).join('');
  box.innerHTML = `
    <div class="st-card">
      <h3>${esc(label.charAt(0).toUpperCase() + label.slice(1))}</h3>
      <div class="sd-kpis">
        <span><b>${new Set(list.filter(x => x.rows[0].source !== 'équipe').map(x => x.rows[0].vid || x.rows[0].sid)).size}</b> visiteur(s) unique(s)</span>
        <span><b>${extVisits}</b> visite(s) externe(s)</span>
        <span><b>${teamVisits}</b> visite(s) de l’équipe</span>
        <span><b>${pagesTotal}</b> page(s) vue(s)</span>
      </div>
      <div class="sd-wrap">
        <table class="sd-table">
          <tr><th>Heure</th><th>Visiteur</th><th>Pages visitées</th><th>Provenance</th><th>Appareil · navigateur · système</th><th>Pays probable</th><th>Écran</th><th>Durée</th></tr>
          ${rowsHtml}
        </table>
      </div>
      <p style="font-size:.72rem;color:var(--gray-500);margin:.6rem 0 0;">Une ligne = une visite (un visiteur sur une période continue). « n° » = les 4 derniers caractères de l'identifiant anonyme du visiteur : le même n° sur plusieurs lignes ou plusieurs jours, c'est la même personne (même appareil). La ville n'est pas enregistrée : seul le fuseau horaire permet d'estimer le pays.</p>
    </div>`;
}

// ── UTILS ────────────────────────────────────────────────────
function esc(str) {
  return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function set(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function toDate(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === 'function') return ts.toDate();
  return new Date(ts);
}

function fmtDate(ts) {
  const d = toDate(ts);
  if (!d) return '–';
  return d.toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' });
}

// Nombre de jours écoulés depuis la date du mail (0 si inconnue)
function emailAgeDays(ts) {
  const d = toDate(ts);
  if (!d) return 0;
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}
// Version courte pour les étiquettes de la carte : « 3 j », « 4 mois », « 2 ans »
function fmtAgeShort(ts) {
  if (!toDate(ts)) return '?';
  const days = emailAgeDays(ts);
  if (days < 1) return 'auj.';
  if (days < 30) return `${days} j`;
  const months = Math.floor(days / 30.44);
  if (months < 12) return `${months} mois`;
  const years = Math.floor(months / 12);
  return `${years} an${years > 1 ? 's' : ''}`;
}
// Ancienneté lisible : « il y a 3 jours », « il y a 4 mois », « il y a 2 ans »
function fmtAge(ts) {
  const days = emailAgeDays(ts);
  if (!toDate(ts)) return '';
  if (days < 1) return 'aujourd\'hui';
  if (days < 30) return `il y a ${days} jour${days > 1 ? 's' : ''}`;
  const months = Math.floor(days / 30.44);
  if (months < 12) return `il y a ${months} mois`;
  const years = Math.floor(months / 12);
  return `il y a ${years} an${years > 1 ? 's' : ''}`;
}
function fmtRelative(ts) {
  const d = toDate(ts);
  if (!d) return '';
  const diff = Date.now() - d.getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1)  return 'À l\'instant';
  if (m < 60) return `Il y a ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `Il y a ${h}h`;
  const days = Math.floor(h / 24);
  if (days < 7)  return `Il y a ${days}j`;
  if (days < 30) return `Il y a ${Math.floor(days/7)} sem.`;
  return d.toLocaleDateString('fr-FR', { day:'2-digit', month:'short' });
}

function statutLabel(s) {
  return { nouveau:'Non lu', a_traiter:'À traiter', contacte:'Contacté', devis_envoye:'Devis envoyé', chantier_gagne:'Gagné', sans_suite:'Sans suite', lu:'Lu, sans réponse' }[s] || s;
}

// Le client a laissé les deux méthodes de curage : la méthode n'est pas choisie
function curageIndecis(d) { const t = d?.travaux || []; return t.includes('curage') && t.includes('hydrocurage'); }
// Travaux à afficher : les deux curages fusionnés en « mécanique ou par aspiration » si non choisi
function travauxAffiches(d) {
  const t = d?.travaux || [];
  return curageIndecis(d) ? t.filter(x => x !== 'hydrocurage').map(x => x === 'curage' ? 'curage-indecis' : x) : t;
}
function travailLabel(t) {
  if (t === 'curage-indecis') return '🏗️ Curage mécanique ou par aspiration';
  return { 'creation-mare':'🌱 Création de mare ou d\'étang', marais:'🌿 Travaux dans les marais', hydrocurage:'💧 Hydrocurage', curage:'🏗️ Curage mécanique', faucardage:'🌿 Faucardage', berges:'🪨 Défenses de berges', 'broyage-forestier':'🌲 Broyage forestier', 'broyage-roseaux':'🌾 Broyage roseaux', diagnostic:'🔍 Diagnostic' }[t] || t;
}

function travailShort(t) {
  if (t === 'curage-indecis') return '🏗️ Curage méca. ou aspi.';
  return { hydrocurage:'💧 Hydro.', curage:'🏗️ Curage', faucardage:'🌿 Fauc.', berges:'🪨 Berges', 'broyage-forestier':'🌲 Broyage', 'broyage-roseaux':'🌾 Roseaux', diagnostic:'🔍 Diag.', 'creation-mare':'🌱 Mare', marais:'🌿 Marais' }[t] || t;
}

// ── ZONES ENVIRONNEMENTALES (panneau détail admin) ────────────
async function checkAdminZones(lat, lng, d) {
  const container = document.getElementById('admin-zones-content');
  if (!container) return;
  const sumEl = document.getElementById('dsec-zones-sum');

  // Même moteur que l'outil d'estimation (js/env-zones.js) : chaque étang tracé est contrôlé
  // sur tout son contour ; à défaut, le point de la demande
  let geo = null;
  try { geo = d.geojson ? (typeof d.geojson === 'string' ? JSON.parse(d.geojson) : d.geojson) : null; } catch (e) {}
  const polys = (geo ? (geo.type === 'FeatureCollection' ? geo.features : [geo]) : [])
    .map(f => f.geometry || f).filter(g => g && g.type === 'Polygon');
  const runs = polys.length ? polys.map(g => envQuery(lat, lng, g)) : [envQuery(lat, lng, null)];
  const results = await Promise.all(runs);

  const strip = h => String(h || '').replace(/<[^>]*>/g, '');
  const byKey = {};
  results.forEach(r => r.found.forEach(z => {
    const k = z.key;
    if (!byKey[k]) byKey[k] = { ...z, names: new Set() };
    (z.siteName || '').split(', ').filter(Boolean).forEach(n => byKey[k].names.add(n));
  }));
  const failedKeys = new Set(results.flatMap(r => r.failed.map(f => f.key)));
  const allFailed = failedKeys.size === ENV_LAYERS.length;
  const errors = failedKeys.size;
  const found = Object.values(byKey).map(z => ({
    key: z.key, icon: z.icon, envType: z.type, siteName: [...z.names].join(', '),
    // Noms attendus par determineProcedures (« Natura… », « ZNIEFF type I »)
    name: z.key === 'znieff1' ? 'ZNIEFF type I' : z.key === 'znieff2' ? 'ZNIEFF type II' : strip(z.name),
    type: z.type === 'zh' ? 'zh' : (z.key === 'sic' || z.key === 'zps') ? 'nat' : /^znieff/.test(z.key) ? 'zni' : z.type === 'eau' ? 'eau' : z.type === 'info' ? 'info' : 'eco',
  }));

  if (!document.getElementById('admin-zones-content')) return;

  if (sumEl) {
    const lbl = [];
    if (found.some(z => z.type === 'zh')) lbl.push('💧 zone humide');
    if (found.some(z => z.type === 'eau')) lbl.push('🌊 cours d\'eau');
    if (found.some(z => z.type === 'nat')) lbl.push('🐸 Natura 2000');
    if (found.some(z => z.type === 'zni')) lbl.push('🌿 ZNIEFF');
    if (found.some(z => z.type === 'eco')) lbl.push('🛡️ autre protection');
    sumEl.textContent = allFailed ? '⚠️ vérification impossible'
      : lbl.length ? lbl.join(' · ') + (errors ? ' (incomplet)' : '')
      : (errors ? 'rien détecté (incomplet)' : '✅ rien détecté');
  }

  const details       = d.details || {};
  const demandeAccomp = !!details.demandeAccompagnement;
  const surfaceHa     = d.surface_ha || null;

  if (allFailed) {
    container.innerHTML = '<p class="adm-zone-indispo">⚠️ Service IGN indisponible – vérification manuelle requise.</p>';
    _appendTrackingSection(container, d, []);
    return;
  }
  if (found.length === 0) {
    container.innerHTML = '<p class="adm-zone-ok">✅ Aucune zone protégée, zone humide ni cours d\'eau détecté sur les étangs de la demande.</p>'
      + (errors ? `<p class="adm-zone-indispo">⚠️ Vérification incomplète : ${esc([...failedKeys].map(k => ENV_LAYERS.find(l => l.key === k)?.short || k).join(', '))} non contrôlé(s).</p>` : '');
    _appendTrackingSection(container, d, []);
    return;
  }

  const zhFound   = found.filter(z => z.type === 'zh');
  const natFound  = found.filter(z => z.type === 'nat');
  const zniFound  = found.filter(z => z.type === 'zni');
  const autres    = found.filter(z => z.type === 'eau' || z.type === 'eco');
  const infos     = found.filter(z => z.type === 'info');

  const tag = (z, cls) => `<span class="adm-ztag ${cls}">${z.icon} ${esc(z.name)}${z.siteName ? ` — ${esc(z.siteName)}` : ''}</span>`;
  let html = '<div class="adm-zone-tags">';
  zhFound.forEach (z => { html += `<span class="adm-ztag adm-ztag-zh">${z.icon} Zone humide${z.siteName ? ` — ${esc(z.siteName)}` : ''}</span>`; });
  autres.filter(z => z.type === 'eau').forEach(z => { html += tag(z, 'adm-ztag-zh'); });
  natFound.forEach(z => { html += tag(z, 'adm-ztag-eco'); });
  autres.filter(z => z.type === 'eco').forEach(z => { html += tag(z, 'adm-ztag-eco'); });
  zniFound.forEach(z => { html += tag(z, 'adm-ztag-eco'); });
  infos.forEach(z => { html += tag(z, 'adm-ztag-info'); });
  html += '</div>';
  if (errors) html += `<p class="adm-zone-indispo">⚠️ Vérification incomplète : ${esc([...failedKeys].map(k => ENV_LAYERS.find(l => l.key === k)?.short || k).join(', '))} non contrôlé(s).</p>`;

  html += buildDemarchesHtml(zhFound, natFound, zniFound, demandeAccomp, surfaceHa);
  container.innerHTML = html;

  // Map upstream type codes to determineProcedures format (nat/zni → eco)
  const zonesForTracking = found.filter(z => z.type !== 'info' && z.type !== 'eau').map(z => ({
    type: z.type === 'zh' ? 'zh' : 'eco',
    name: z.name,
    siteName: z.siteName || '',
  }));
  _appendTrackingSection(container, d, zonesForTracking);
}

let _docCtx = null;

function _appendTrackingSection(container, d, zones) {
  const procs = determineProcedures(d, zones);
  if (!procs.length) return;
  _docCtx = { d, zones };
  const saved = d.demarches || {};
  const wrap  = document.createElement('div');
  wrap.className = 'adm-tracking';
  wrap.innerHTML = '<div class="adm-tracking-title">Suivi des dossiers &amp; pièces à préparer</div>' +
    renderDemarchesHtml(d, zones, procs, saved);
  container.appendChild(wrap);
  initDemarchesListeners(d, procs, zones);
}

function buildDemarchesHtml(zhFound, natFound, zniFound, demandeAccomp, surfaceHa) {
  if (!zhFound.length && !natFound.length && !zniFound.length) return '';
  const sh = parseFloat(surfaceHa) || null;

  // Helpers abbr pour éviter la répétition
  const A = {
    IOTA:   `<abbr title="Installations, Ouvrages, Travaux et Activités">IOTA</abbr>`,
    DREAL:  `<abbr title="Direction Régionale de l'Environnement, de l'Aménagement et du Logement">DREAL</abbr>`,
    DDT:    `<abbr title="Direction Départementale des Territoires">DDT</abbr>`,
    DDTM:   `<abbr title="Direction Départementale des Territoires et de la Mer">DDT(M)</abbr>`,
    ERC:    `<abbr title="Éviter, Réduire, Compenser">ERC</abbr>`,
    EIN:    `<abbr title="Évaluation des Incidences Natura 2000">EIN</abbr>`,
    ZSC:    `<abbr title="Zone Spéciale de Conservation">ZSC</abbr>`,
    SIC:    `<abbr title="Site d'Importance Communautaire">SIC</abbr>`,
    ZPS:    `<abbr title="Zone de Protection Spéciale">ZPS</abbr>`,
    FSD:    `<abbr title="Formulaire Standard de Données Natura 2000">FSD</abbr>`,
    ZNIEFF: `<abbr title="Zone Naturelle d'Intérêt Écologique, Faunistique et Floristique">ZNIEFF</abbr>`,
  };

  let html = '<div class="adm-demarches"><div class="adm-demarches-title">Démarches à anticiper</div>';

  // ── ZONE HUMIDE / LOI SUR L\'EAU ───────────────────────────
  if (zhFound.length) {
    const s0 = sh !== null && sh < 0.1;
    const s1 = sh !== null && sh >= 0.1 && sh < 1;
    const s2 = sh !== null && sh >= 1;
    const lvl = s2 ? 'Autorisation' : s1 ? 'Déclaration' : 'À évaluer';
    html += `
    <div class="adm-demarche-card adm-dc-zh">
      <div class="adm-dc-header">
        <span class="adm-dc-icon">💧</span>
        <div>
          <div class="adm-dc-title">Loi sur l'eau — Procédure ${A.IOTA}</div>
          <div class="adm-dc-subtitle">Rubrique 3.3.1.0 — Zones humides (art. L.214-1 C. env.)</div>
        </div>
        <span class="adm-dc-level adm-dc-lv-zh">${lvl}</span>
      </div>
      <div class="adm-dc-body">
        <div class="adm-dc-seuils">
          <div class="adm-dc-seuil${s0 ? ' adm-dc-seuil-ok' : ''}">&#60; 0,1 ha — Pas d'obligation ${A.IOTA} zone humide${s0 ? ' ✓ surface estimée' : ''}</div>
          <div class="adm-dc-seuil${s1 ? ' adm-dc-seuil-warn' : ''}">0,1 – 1 ha — Déclaration à la ${A.DDTM}${s1 ? ' ← surface estimée' : ''}</div>
          <div class="adm-dc-seuil${s2 ? ' adm-dc-seuil-danger' : ''}">&#62; 1 ha — Autorisation préfectorale${s2 ? ' ← surface estimée' : ''}</div>
        </div>
        <div class="adm-dc-steps">
          <div class="adm-dc-step"><span class="adm-dc-step-num">1</span><div>
            <strong>Délimitation réglementaire de la zone humide</strong>
            <p>Relevé pédologique + floristique selon arrêté du 24/06/2008. Confier à un bureau d'études hydraulique (ARTELIA, EGIS, ou cabinet local agréé).</p>
          </div></div>
          <div class="adm-dc-step"><span class="adm-dc-step-num">2</span><div>
            <strong>Constitution du dossier ${s2 ? 'd\'autorisation' : 'de déclaration'}</strong>
            <p>${s2
              ? `Dossier complet : notice d'incidence, cartographies, mesures ${A.ERC} (Éviter / Réduire / Compenser), mesures compensatoires éventuelles. Enquête publique possible.`
              : `Formulaire Cerfa n° 13617* + notice d'incidence simplifiée avec description du projet, état initial et mesures d'atténuation.`
            }</p>
          </div></div>
          <div class="adm-dc-step"><span class="adm-dc-step-num">3</span><div>
            <strong>Dépôt auprès de la ${A.DDT} du Pas-de-Calais</strong>
            <p>Service Eau et Risques — 62000 Arras — ddt@pas-de-calais.gouv.fr — Tél. 03 21 21 20 00<br>Dépôt en ligne : portail ${A.IOTA}.eau (eau.gouv.fr)</p>
          </div></div>
          ${s2 ? `<div class="adm-dc-step"><span class="adm-dc-step-num">4</span><div>
            <strong>Instruction et enquête publique éventuelle</strong>
            <p>L'arrêté préfectoral doit être obtenu avant tout démarrage de chantier. Délai : 6 à 12 mois.</p>
          </div></div>` : ''}
          <div class="adm-dc-step"><span class="adm-dc-step-num">${s2 ? '5' : '4'}</span><div>
            <strong>${s2 ? 'Arrêté préfectoral' : 'Récépissé de déclaration'} — démarrage chantier</strong>
            <p>${s2
              ? 'Conservation de l\'arrêté sur chantier obligatoire.'
              : 'Délai 2 mois (recours). Les travaux peuvent débuter à réception, sauf opposition préfectorale.'
            }</p>
          </div></div>
        </div>
        <div class="adm-dc-alert">⚠️ Sans dossier : arrêt de chantier + remise en état + amende jusqu'à <strong>15 000 €</strong></div>
      </div>
    </div>`;
  }

  // ── NATURA 2000 ─────────────────────────────────────────────
  if (natFound.length) {
    const sites = natFound.map(z => z.name.includes('Habitats') ? `${A.ZSC}/${A.SIC}` : A.ZPS).join(' + ');
    html += `
    <div class="adm-demarche-card adm-dc-eco">
      <div class="adm-dc-header">
        <span class="adm-dc-icon">🌿</span>
        <div>
          <div class="adm-dc-title">${A.EIN} — Évaluation des Incidences Natura 2000</div>
          <div class="adm-dc-subtitle">Art. L.414-4 C. env. — Sites ${sites} détectés</div>
        </div>
        <span class="adm-dc-level adm-dc-lv-eco">${A.EIN} requise</span>
      </div>
      <div class="adm-dc-body">
        <div class="adm-dc-steps">
          <div class="adm-dc-step"><span class="adm-dc-step-num">1</span><div>
            <strong>Vérifier les listes nationale et locale</strong>
            <p>Consulter l'art. R.414-19 (liste nationale) et la liste locale Pas-de-Calais. Les travaux en cours d'eau en zone Natura 2000 sont généralement listés.</p>
          </div></div>
          <div class="adm-dc-step"><span class="adm-dc-step-num">2</span><div>
            <strong>Niveau 1 — Fiche simplifiée (sans incidence notable)</strong>
            <p>Localisation, distance au site Natura, espèces/habitats visés par le ${A.FSD} (Formulaire Standard de Données), justification de l'absence d'impact. Annexée au dossier principal.</p>
          </div></div>
          <div class="adm-dc-step"><span class="adm-dc-step-num">3</span><div>
            <strong>Niveau 2 — Dossier complet (si incidences probables)</strong>
            <p>Analyse des effets cumulés, mesures d'atténuation, justification de l'absence d'atteinte aux objectifs de conservation. Instruit par la ${A.DREAL} Hauts-de-France.</p>
          </div></div>
          <div class="adm-dc-step"><span class="adm-dc-step-num">4</span><div>
            <strong>Joindre l'${A.EIN} à la demande d'autorisation principale</strong>
            <p>L'${A.EIN} est annexée au dossier Loi sur l'eau ou autre autorisation. La ${A.DDT} est l'autorité instructrice de premier niveau.</p>
          </div></div>
        </div>
        <div class="adm-dc-alert">📞 ${A.DREAL} Hauts-de-France — Tél. 03 20 13 48 48 · Formulaire sur natura2000.fr · Délai : 2 à 6 mois</div>
      </div>
    </div>`;
  }

  // ── ZNIEFF ──────────────────────────────────────────────────
  if (zniFound.length) {
    const types = [...new Set(zniFound.map(z => z.name.includes('type I') ? 'Type I' : 'Type II'))].join(' + ');
    html += `
    <div class="adm-demarche-card adm-dc-zni">
      <div class="adm-dc-header">
        <span class="adm-dc-icon">🌱</span>
        <div>
          <div class="adm-dc-title">${A.ZNIEFF} ${esc(types)} — Vigilance environnementale</div>
          <div class="adm-dc-subtitle">Zone Naturelle d'Intérêt Écologique, Faunistique et Floristique — inventaire scientifique sans obligation directe</div>
        </div>
        <span class="adm-dc-level adm-dc-lv-zni">Vigilance</span>
      </div>
      <div class="adm-dc-body">
        <div class="adm-dc-steps">
          <div class="adm-dc-step"><span class="adm-dc-step-num">!</span><div>
            <strong>Pas de procédure réglementaire autonome</strong>
            <p>La ${A.ZNIEFF} ne crée pas d'obligation légale directe, mais signale une forte valeur biologique qui influence l'instruction des autres dossiers.</p>
          </div></div>
          <div class="adm-dc-step"><span class="adm-dc-step-num">1</span><div>
            <strong>Mentionner la ${A.ZNIEFF} dans tous les dossiers</strong>
            <p>Signaler systématiquement sa présence dans les notices d'incidence Loi sur l'eau et ${A.EIN}. Le service instructeur sera plus exigeant.</p>
          </div></div>
          <div class="adm-dc-step"><span class="adm-dc-step-num">2</span><div>
            <strong>Étude faune-flore possible (${A.ZNIEFF} Type I)</strong>
            <p>En ${A.ZNIEFF} de type I, le service instructeur peut imposer une étude d'impact par un écologue agréé (état initial, mesures ${A.ERC} : Éviter / Réduire / Compenser).</p>
          </div></div>
          <div class="adm-dc-step"><span class="adm-dc-step-num">3</span><div>
            <strong>Précautions opérationnelles</strong>
            <p>Adapter les dates (hors nidification mars–août, hors fraye printanière), baliser les zones sensibles, interdire les rejets directs dans le milieu aquatique.</p>
          </div></div>
        </div>
        <div class="adm-dc-alert">ℹ️ Inventaire ${A.ZNIEFF} : inpn.mnhn.fr · Avis préalable informel ${A.DREAL} Hauts-de-France conseillé</div>
      </div>
    </div>`;
  }

  // ── ACCOMPAGNEMENT DEMANDÉ ──────────────────────────────────
  if (demandeAccomp) {
    html += `
    <div class="adm-accomp-info">
      ✋ <strong>Le client a demandé un accompagnement dans les démarches administratives.</strong><br>
      Préparer un devis spécifique pour la constitution et le suivi des dossiers réglementaires. Si nécessaire, s'appuyer sur un bureau d'études partenaire (hydraulique/environnement).
    </div>`;
  }

  // ── LÉGENDE DES SIGLES ───────────────────────────────────────
  html += `
  <div class="adm-glossaire">
    <strong>Sigles utilisés</strong>
    <ul>
      <li>${A.IOTA} — Installations, Ouvrages, Travaux et Activités (régime d'autorisation Loi sur l'eau)</li>
      <li>${A.DDT} / ${A.DDTM} — Direction Départementale des Territoires (et de la Mer)</li>
      <li>${A.DREAL} — Direction Régionale de l'Environnement, de l'Aménagement et du Logement</li>
      <li>${A.EIN} — Évaluation des Incidences Natura 2000</li>
      <li>${A.ZSC} — Zone Spéciale de Conservation · ${A.SIC} — Site d'Importance Communautaire · ${A.ZPS} — Zone de Protection Spéciale</li>
      <li>${A.FSD} — Formulaire Standard de Données Natura 2000</li>
      <li>${A.ZNIEFF} — Zone Naturelle d'Intérêt Écologique, Faunistique et Floristique</li>
      <li>${A.ERC} — Éviter, Réduire, Compenser (séquence de mesures environnementales)</li>
    </ul>
  </div>`;

  html += '</div>';
  return html;
}

// ── ROUTE MODAL ──────────────────────────────────────────────
detailPane.addEventListener('click', e => {
  const badge = e.target.closest('.dist-badge');
  if (!badge) return;
  const d = allDemandes.find(x => x.id === openId);
  if (!d?.lat || !d?.lng) return;
  showRouteModal(d.lat, d.lng);
});

document.getElementById('route-modal-close').addEventListener('click', closeRouteModal);
document.getElementById('route-modal').addEventListener('click', e => {
  if (e.target === document.getElementById('route-modal')) closeRouteModal();
});

function closeRouteModal() {
  document.getElementById('route-modal').hidden = true;
  if (routeMap) { routeMap.remove(); routeMap = null; }
}

function showRouteModal(lat, lng) {
  const modal = document.getElementById('route-modal');
  const meta  = document.getElementById('route-modal-meta');
  const gmaps = document.getElementById('route-gmaps-link');
  meta.textContent = 'Calcul de l\'itinéraire…';
  gmaps.href = `https://www.google.com/maps/dir/${DEPOT_LAT},${DEPOT_LNG}/${lat},${lng}`;
  modal.hidden = false;

  loadLeaflet(() => setTimeout(() => {
    const el = document.getElementById('route-map');
    if (!el) return;
    if (routeMap) { routeMap.remove(); routeMap = null; }
    routeMap = L.map(el, { zoomControl: true, scrollWheelZoom: true, attributionControl: false });
    L.tileLayer(
      'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
      '&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}' +
      '&FORMAT=image%2Fpng&STYLE=normal',
      { attribution: '© IGN', maxZoom: 19 }
    ).addTo(routeMap);

    const depotIcon    = L.divIcon({ html: '<div style="font-size:1.3rem;line-height:1">🏠</div>', className: '', iconSize: [24,24], iconAnchor: [12,12] });
    const chantierIcon = L.divIcon({ html: '<div style="font-size:1.3rem;line-height:1">📍</div>', className: '', iconSize: [24,24], iconAnchor: [12,24] });
    L.marker([DEPOT_LAT, DEPOT_LNG], { icon: depotIcon }).bindPopup('<strong>Dépôt</strong><br>Tortefontaine').addTo(routeMap);
    L.marker([lat, lng], { icon: chantierIcon }).bindPopup('<strong>Chantier</strong>').addTo(routeMap);

    routeMap.fitBounds([[DEPOT_LAT, DEPOT_LNG], [lat, lng]], { padding: [48, 48] });
    routeMap.invalidateSize();

    const url = `https://router.project-osrm.org/route/v1/driving/${DEPOT_LNG},${DEPOT_LAT};${lng},${lat}?overview=full&geometries=geojson`;
    fetch(url, { signal: AbortSignal.timeout(8000) })
      .then(r => r.json())
      .then(data => {
        const route = data.routes?.[0];
        if (!route) { meta.textContent = `~${Math.round(haversineKm(DEPOT_LAT, DEPOT_LNG, lat, lng))} km (vol d'oiseau)`; return; }
        const km   = (route.distance / 1000).toFixed(1);
        const mins = Math.round(route.duration / 60);
        const h = Math.floor(mins / 60), m = mins % 60;
        const t = h > 0 ? `${h}h${String(m).padStart(2,'0')}` : `${mins} min`;
        meta.innerHTML = `<strong>${km} km</strong> &nbsp;·&nbsp; ${t} de trajet estimé`;
        const line = L.geoJSON(route.geometry, { style: { color: '#1d4ed8', weight: 4, opacity: .8 } }).addTo(routeMap);
        routeMap.fitBounds(line.getBounds(), { padding: [48, 48] });
      })
      .catch(() => {
        meta.textContent = `~${Math.round(haversineKm(DEPOT_LAT, DEPOT_LNG, lat, lng))} km (vol d'oiseau — routage indisponible)`;
      });
  }, 60));
}

// ── RÉALISATIONS ─────────────────────────────────────────────────────────────

const REAL_SEED = [
  { titre:"Curage des douves d'un château", lieu:"Dammartin-sur-Tigeaux (77)", categorie:"curage", badge:"Curage", description:"Plus de 2 000 m³ de vases extraites. L'utilisation de la drague aspiratrice a permis de ne pas endommager les berges ni la végétation patrimoniale bordant les douves.", image:"assets/img/curage-de-douves.jpg", imageAlt:"Curage des douves du château de Dammartin-sur-Tigeaux par drague aspiratrice", specs:["📦 2 000 m³","⚙️ Drague aspiratrice","📅 2021"], ordre:1, visible:true },
  { titre:"Fauchage de roseaux et touradons", lieu:"Somme (80)", categorie:"faucardage", badge:"Faucardage", description:"Intervention pour le compte du Conservatoire des Espaces Naturels. Machine équipée de chenilles larges permettant d'accéder aux zones les plus inaccessibles des marais.", image:"assets/img/fauchage-de-roseaux-avec-exportation.jpg", imageAlt:"Fauchage de roseaux dans les marais de la Somme", specs:["🌿 Roseaux + Touradons","🏛️ Conservatoire EN","⚙️ Chenilles larges"], ordre:2, visible:true },
  { titre:"Curage d'une lagune quasi asséchée", lieu:"Frelinghin (Nord, 59)", categorie:"curage", badge:"Curage", description:"L'étang était presque à sec. Après le passage de la drague aspiratrice, l'étang a retrouvé 2 mètres de profondeur et une qualité d'eau nettement améliorée.", image:"assets/img/curage-de-lagunes.jpg", imageAlt:"Curage d'une lagune industrielle à Frelinghin", specs:["💧 +2 m profondeur","⚙️ Drague aspiratrice"], ordre:3, visible:true },
  { titre:"Curage d'étang à sec", lieu:"Albert (Somme, 80)", categorie:"curage", badge:"Curage", description:"Curage d'un étang mis à sec à l'aide d'engins équipés de chenilles spéciales marais. Technique adaptée aux terrains meubles et gorgés d'eau pour éviter l'enlisement du matériel.", image:"assets/img/curage-d-etang-avec-mise-en-assec.jpg", imageAlt:"Curage d'étang à sec avec engins chenilles marais à Albert", specs:["⚙️ Chenilles marais","🔓 Mise à sec"], ordre:4, visible:true },
  { titre:"Suppression de nénuphars", lieu:"Wail (Pas-de-Calais, 62)", categorie:"faucardage", badge:"Faucardage", description:"Arrachage et extraction de nénuphars couvrant une large portion du plan d'eau. Intervention mécanique depuis la berge et par bateau faucardeur pour les zones profondes.", image:"assets/img/suppression-de-nenuphars.jpg", imageAlt:"Suppression de nénuphars sur étang à Wail", specs:["🌸 Nénuphars","⚙️ Bateau faucardeur"], ordre:5, visible:true },
  { titre:"Enrochement – Étang de chasse", lieu:"Pas-de-Calais (62)", categorie:"berges", badge:"Défenses de berges", description:"Protection de berges fortement érodées par pose de blocs calcaires, géotextile et végétalisation adaptée. Résultat immédiat sur la stabilisation des rives.", image:"assets/img/terrassement-defense-des-berges-enrochements.jpg", imageAlt:"Enrochement et terrassement de berges dans le Pas-de-Calais", specs:["🪨 Enrochement","🌱 Végétalisation"], ordre:6, visible:true },
  { titre:"Location de drague avec chauffeur", lieu:"Hauts-de-France", categorie:"curage", badge:"Curage", description:"Mise à disposition de matériel de dévasement (drague aspiratrice, pelle amphibie) avec chauffeur qualifié pour maîtres d'ouvrage publics et privés.", image:"assets/img/location-materiel-avec-ou-sans-chauffeur-2.jpg", imageAlt:"Location de drague aspiratrice avec chauffeur en Hauts-de-France", specs:["🏗️ Matériel spécialisé","👷 Avec chauffeur"], ordre:7, visible:true },
  { titre:"Entretien plan d'eau – Agence Sud-Ouest", lieu:"Gironde (33)", categorie:"curage", badge:"Curage", description:"Intervention depuis notre agence d'Arbanats (Gironde) sur un plan d'eau privé. Curage et remise en état des berges pour un propriétaire souhaitant relancer l'activité piscicole.", image:"assets/img/travaux-de-curage.jpg", imageAlt:"Travaux de curage d'étang privé en Gironde", specs:["🐟 Remise en pêche","📍 Agence SW"], ordre:8, visible:true },
];

let allRealisations  = [];
let realUnsubscribe  = null;
let currentMedia     = [];

function realCatLabel(c) {
  return { curage:'Curage', faucardage:'Faucardage', berges:'Berges', broyage:'Broyage' }[c] || c;
}

// ── Navigation section ────────────────────────────────────────
document.getElementById('btn-real-section')?.addEventListener('click', () => {
  showRealisationsSection();
});

// Status filter buttons → back to demandes
document.querySelectorAll('.fnav-btn[data-status]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (!document.getElementById('realisations-panel').classList.contains('active')) return;
    hideRealisationsSection();
  });
});

function showRealisationsSection() {
  if (!tarifsLeaveOk()) return;
  hideSimuSection();
  document.getElementById('realisations-panel').classList.add('active');
  document.querySelector('.admin-content').style.display = 'none';
  const tp = document.getElementById('tarifs-panel');
  if (!tp.hidden) { tp.hidden = true; document.getElementById('btn-tarifs')?.classList.remove('active'); }
  document.getElementById('btn-real-section').classList.add('active');
  if (!realUnsubscribe) startRealListener();
}

function hideRealisationsSection() {
  document.getElementById('realisations-panel').classList.remove('active');
  document.querySelector('.admin-content').style.display = '';
  document.getElementById('btn-real-section').classList.remove('active');
}

// Also hide realisations when tarifs button clicked
const _origTarifsClick = document.getElementById('btn-tarifs')?.onclick;
document.getElementById('btn-tarifs')?.addEventListener('click', () => {
  hideRealisationsSection();
});

function startRealListener() {
  realUnsubscribe = db.collection('realisations')
    .orderBy('ordre', 'asc')
    .onSnapshot(async snap => {
      allRealisations = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (allRealisations.length === 0) await seedRealisations();
      else renderRealList();
    }, err => {
      console.error('[Real] listener error:', err);
      const c = document.getElementById('real-list');
      if (c) c.innerHTML = `<div class="state-msg" style="color:var(--red)">⚠️ Erreur Firestore : ${esc(err.code || err.message)}<br><small>Vérifiez les règles de sécurité (collection <strong>realisations</strong>).</small></div>`;
    });
}

async function seedRealisations() {
  const check = await db.collection('realisations').limit(1).get();
  if (!check.empty) return;
  const batch = db.batch();
  REAL_SEED.forEach(r => {
    batch.set(db.collection('realisations').doc(), {
      ...r,
      created_at: firebase.firestore.FieldValue.serverTimestamp(),
    });
  });
  await batch.commit();
}

function renderRealList() {
  const container = document.getElementById('real-list');
  if (!container) return;
  if (!allRealisations.length) {
    container.innerHTML = '<div class="state-msg">Aucune réalisation. Cliquez sur « Ajouter ».</div>';
    return;
  }
  container.innerHTML = allRealisations.map(r => {
    const allMedia = r.media?.length ? r.media : (r.image ? [{ url: r.image, type: 'image' }] : []);
    const showThumbs = allMedia.slice(0, 4);
    const extra = allMedia.length - 4;
    const thumbsHtml = allMedia.length === 0
      ? `<div class="real-thumb-empty">📷</div>`
      : showThumbs.map((m, mi) => m.type === 'video'
          ? `<video class="real-thumb" src="${esc(m.url)}" muted playsinline preload="metadata" onloadedmetadata="this.currentTime=0.5" onclick="openLightboxForReal('${r.id}',${mi})"></video>`
          : `<img class="real-thumb" src="${esc(m.url)}" alt="" onerror="this.style.visibility='hidden'" onclick="openLightboxForReal('${r.id}',${mi})">`
        ).join('')
        + (extra > 0 ? `<div class="real-thumb-more" onclick="openLightboxForReal('${r.id}',4)">+${extra}</div>` : '');

    const specsHtml = r.specs?.length
      ? `<div class="real-specs">${r.specs.map(s => `<span class="real-spec-chip">${esc(s)}</span>`).join('')}</div>`
      : '';

    return `
    <div class="real-row" draggable="true" data-id="${r.id}">
      <div class="real-row-top">
        <span class="real-drag-handle" title="Glisser pour réorganiser">⠿</span>
        <div class="real-thumbs">${thumbsHtml}</div>
        <div class="real-actions">
          <button class="real-btn" title="Modifier" onclick="openRealModal('${r.id}')">✏️</button>
          <button class="real-btn danger" title="Supprimer" onclick="deleteReal('${r.id}','${esc(r.titre).replace(/'/g,"\\'")}')">🗑️</button>
        </div>
      </div>
      <div class="real-row-body">
        <div class="real-titre">${esc(r.titre)}</div>
        <div class="real-meta">
          <span class="real-vis-pill ${r.visible ? 'vis' : 'hid'}">${r.visible ? '● Visible' : '○ Masqué'}</span>
          <span class="real-cat-badge">${realCatLabel(r.categorie)}</span>
          <span>📍 ${esc(r.lieu)}</span>
        </div>
        ${specsHtml}
      </div>
    </div>`;
  }).join('');
  initRealListDnd();
}

function initRealListDnd() {
  const list = document.getElementById('real-list');
  if (!list) return;
  let dragId = null;

  list.querySelectorAll('.real-row').forEach(row => {
    row.addEventListener('dragstart', e => {
      dragId = row.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      setTimeout(() => row.classList.add('dragging'), 0);
    });
    row.addEventListener('dragend', () => {
      row.classList.remove('dragging');
      list.querySelectorAll('.real-row').forEach(r => r.classList.remove('drag-over'));
    });
    row.addEventListener('dragover', e => {
      e.preventDefault();
      if (row.dataset.id !== dragId) row.classList.add('drag-over');
    });
    row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
    row.addEventListener('drop', async e => {
      e.preventDefault();
      const overId = row.dataset.id;
      if (!dragId || overId === dragId) return;
      const dragIdx = allRealisations.findIndex(r => r.id === dragId);
      const overIdx = allRealisations.findIndex(r => r.id === overId);
      if (dragIdx < 0 || overIdx < 0) return;
      const reordered = [...allRealisations];
      const [moved] = reordered.splice(dragIdx, 1);
      reordered.splice(overIdx, 0, moved);
      const batch = db.batch();
      reordered.forEach((r, i) => {
        if (r.ordre !== i + 1) batch.update(db.collection('realisations').doc(r.id), { ordre: i + 1 });
      });
      await batch.commit();
      dragId = null;
    });
  });
}

function openRealModal(id = null) {
  const r = id ? allRealisations.find(x => x.id === id) : null;
  document.getElementById('rm-modal-title').textContent = id ? 'Modifier la réalisation' : 'Ajouter une réalisation';
  document.getElementById('rm-id').value          = id || '';
  document.getElementById('rm-titre').value       = r?.titre || '';
  document.getElementById('rm-lieu').value        = r?.lieu || '';
  document.getElementById('rm-categorie').value   = r?.categorie || 'curage';
  document.getElementById('rm-badge').value       = r?.badge || '';
  document.getElementById('rm-description').value = r?.description || '';
  document.getElementById('rm-specs').value       = (r?.specs || []).join('\n');
  document.getElementById('rm-visible').checked   = r?.visible !== false;

  // Load media
  if (r?.media?.length) {
    currentMedia = r.media.map(m => ({ ...m }));
  } else if (r?.image) {
    currentMedia = [{ url: r.image, type: 'image', alt: r.imageAlt || '' }];
  } else {
    currentMedia = [];
  }
  renderMediaGrid();
  document.getElementById('real-modal').hidden = false;
}

function closeRealModal() {
  document.getElementById('real-modal').hidden = true;
  currentMedia = [];
}

// ── Media upload & gallery ────────────────────────────────────

function initMediaZone() {
  const zone = document.getElementById('rm-upload-zone');
  const inp  = document.getElementById('rm-file-input');
  if (!zone || !inp) return;
  zone.addEventListener('dragover',  e => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', ()  => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', e => {
    e.preventDefault(); zone.classList.remove('drag-over');
    handleMediaFiles([...e.dataTransfer.files]);
  });
  zone.addEventListener('click', e => { if (!e.target.closest('label')) inp.click(); });
  inp.addEventListener('change', () => { handleMediaFiles([...inp.files]); inp.value = ''; });
}

async function handleMediaFiles(files) {
  for (const file of files) {
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) continue;
    const ph = addMediaPlaceholder();
    try {
      const item = await uploadMediaFile(file, pct => {
        const bar = ph.querySelector('.rm-progress-bar');
        if (bar) bar.style.width = pct + '%';
      });
      currentMedia.push(item);
      renderMediaGrid();
    } catch (err) {
      ph.remove();
      alert('Erreur upload : ' + err.message);
    }
  }
}

function addMediaPlaceholder() {
  const grid = document.getElementById('rm-media-grid');
  const el = document.createElement('div');
  el.className = 'rm-media-item';
  el.innerHTML = `<div style="height:84px"></div><div class="rm-media-progress"><div class="rm-progress-bar-wrap"><div class="rm-progress-bar"></div></div><span>Upload…</span></div>`;
  grid.appendChild(el);
  return el;
}

async function uploadMediaFile(file, onProgress) {
  const ext  = file.name.split('.').pop().toLowerCase();
  const name = `${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
  const ref  = storage.ref(`realisations/${name}`);
  await new Promise((resolve, reject) => {
    const task = ref.put(file);
    task.on('state_changed', snap => onProgress(Math.round(snap.bytesTransferred / snap.totalBytes * 100)), reject, resolve);
  });
  return { url: await ref.getDownloadURL(), type: file.type.startsWith('video/') ? 'video' : 'image', alt: '' };
}

function buildMediaItemHtml(item, idx) {
  const media = item.type === 'video'
    ? `<video src="${esc(item.url)}" muted playsinline preload="metadata" onloadedmetadata="this.currentTime=0.5" style="width:100%;height:84px;object-fit:cover;display:block;cursor:pointer" onclick="openLightboxFromGallery(${idx})"></video>`
    : `<img src="${esc(item.url)}" alt="" style="width:100%;height:84px;object-fit:cover;display:block;cursor:pointer" onerror="this.style.opacity='.3'" onclick="openLightboxFromGallery(${idx})">`;
  return `<div class="rm-media-item" data-idx="${idx}" draggable="true">
    ${media}
    <span class="rm-media-drag" title="Réorganiser">⠿</span>
    <button class="rm-media-del" type="button" onclick="removeMedia(${idx})" title="Supprimer">✕</button>
    <input class="rm-media-alt" type="text" placeholder="Légende (optionnel)" value="${esc(item.alt || '')}">
  </div>`;
}

function renderMediaGrid() {
  const grid = document.getElementById('rm-media-grid');
  if (!grid) return;
  grid.innerHTML = currentMedia.map((item, idx) => buildMediaItemHtml(item, idx)).join('');
  initMediaItemDnd();
}

function initMediaItemDnd() {
  const grid = document.getElementById('rm-media-grid');
  if (!grid) return;
  let dragIdx = null;
  grid.querySelectorAll('.rm-media-item').forEach(el => {
    el.addEventListener('dragstart', e => {
      dragIdx = parseInt(el.dataset.idx);
      e.dataTransfer.effectAllowed = 'move';
      setTimeout(() => el.classList.add('dragging'), 0);
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('dragging');
      grid.querySelectorAll('.rm-media-item').forEach(x => x.classList.remove('drag-over'));
    });
    el.addEventListener('dragover', e => {
      e.preventDefault();
      if (parseInt(el.dataset.idx) !== dragIdx) el.classList.add('drag-over');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
    el.addEventListener('drop', e => {
      e.preventDefault();
      const overIdx = parseInt(el.dataset.idx);
      if (dragIdx === null || overIdx === dragIdx) return;
      syncMediaAlts();
      const [moved] = currentMedia.splice(dragIdx, 1);
      currentMedia.splice(overIdx, 0, moved);
      renderMediaGrid();
      dragIdx = null;
    });
  });
}

function removeMedia(idx) {
  syncMediaAlts();
  currentMedia.splice(idx, 1);
  renderMediaGrid();
}

function syncMediaAlts() {
  document.querySelectorAll('#rm-media-grid .rm-media-item').forEach((el, i) => {
    if (currentMedia[i]) currentMedia[i].alt = el.querySelector('.rm-media-alt')?.value?.trim() || '';
  });
}

async function saveReal(e) {
  e.preventDefault();
  syncMediaAlts();
  const id        = document.getElementById('rm-id').value;
  const categorie = document.getElementById('rm-categorie').value;
  const BADGE_MAP = { curage:'Curage', faucardage:'Faucardage', berges:'Défenses de berges', broyage:'Broyage' };
  const data = {
    titre:       document.getElementById('rm-titre').value.trim(),
    lieu:        document.getElementById('rm-lieu').value.trim(),
    categorie,
    badge:       document.getElementById('rm-badge').value.trim() || BADGE_MAP[categorie],
    description: document.getElementById('rm-description').value.trim(),
    specs:       document.getElementById('rm-specs').value.split('\n').map(s => s.trim()).filter(Boolean),
    visible:     document.getElementById('rm-visible').checked,
    media:       currentMedia,
    image:       currentMedia[0]?.url || '',
    imageAlt:    currentMedia[0]?.alt || '',
  };
  const btn = document.getElementById('rm-save-btn');
  btn.disabled = true; btn.textContent = 'Enregistrement…';
  try {
    if (id) {
      await db.collection('realisations').doc(id).update(data);
    } else {
      const maxOrdre = allRealisations.reduce((m, r) => Math.max(m, r.ordre || 0), 0);
      await db.collection('realisations').doc().set({
        ...data, ordre: maxOrdre + 1,
        created_at: firebase.firestore.FieldValue.serverTimestamp(),
      });
    }
    closeRealModal();
  } catch (err) {
    alert('Erreur : ' + err.message);
  } finally {
    btn.disabled = false; btn.textContent = 'Enregistrer';
  }
}

async function deleteReal(id, titre) {
  if (!confirm(`Supprimer « ${titre} » ?\nCette action est irréversible.`)) return;
  try {
    await db.collection('realisations').doc(id).delete();
  } catch (err) {
    alert('Erreur : ' + err.message);
  }
}

document.getElementById('real-modal')?.addEventListener('click', e => {
  if (e.target === document.getElementById('real-modal')) closeRealModal();
});

initMediaZone();

// ── LIGHTBOX ─────────────────────────────────────────────────

let lbItems = [];
let lbIdx   = 0;

function openLightbox(items, startIdx = 0) {
  lbItems = items;
  lbIdx   = startIdx;
  showLbItem();
  document.getElementById('lightbox').hidden = false;
  document.addEventListener('keydown', lbKey);
}

function closeLightbox() {
  document.getElementById('lightbox').hidden = true;
  document.removeEventListener('keydown', lbKey);
  const vid = document.querySelector('#lb-content video');
  if (vid) vid.pause();
  document.getElementById('lb-content').innerHTML = '';
}

function lbKey(e) {
  if (e.key === 'Escape')      closeLightbox();
  if (e.key === 'ArrowLeft')   lbNav(-1);
  if (e.key === 'ArrowRight')  lbNav(1);
}

function lbNav(dir) {
  const next = lbIdx + dir;
  if (next < 0 || next >= lbItems.length) return;
  const vid = document.querySelector('#lb-content video');
  if (vid) vid.pause();
  lbIdx = next;
  showLbItem();
}

function showLbItem() {
  const item = lbItems[lbIdx];
  const content = document.getElementById('lb-content');
  content.innerHTML = item.type === 'video'
    ? `<video src="${esc(item.url)}" controls autoplay style="max-width:92vw;max-height:88vh;border-radius:6px"></video>`
    : `<img src="${esc(item.url)}" alt="${esc(item.alt || '')}" style="max-width:92vw;max-height:88vh;object-fit:contain;border-radius:6px">`;
  document.getElementById('lb-prev').hidden = lbIdx === 0;
  document.getElementById('lb-next').hidden = lbIdx === lbItems.length - 1;
  const counter = document.getElementById('lb-counter');
  counter.textContent = lbItems.length > 1 ? `${lbIdx + 1} / ${lbItems.length}` : '';
}

document.getElementById('lb-bg')?.addEventListener('click', closeLightbox);

function openLightboxForReal(id, startIdx = 0) {
  const r = allRealisations.find(x => x.id === id);
  if (!r) return;
  const items = r.media?.length ? r.media : (r.image ? [{ url: r.image, type: 'image', alt: r.imageAlt || '' }] : []);
  if (items.length) openLightbox(items, Math.min(startIdx, items.length - 1));
}

function openLightboxFromGallery(idx) {
  syncMediaAlts();
  if (currentMedia.length) openLightbox(currentMedia, idx);
}

// ── DÉMARCHES ADMINISTRATIVES ────────────────────────────────
const PROC_TEMPLATES = {
  curage_declaration: {
    id: 'curage_declaration', type: 'declaration',
    label: 'Déclaration IOTA – Entretien de plan d\'eau',
    rubrique: 'Rubrique 3.2.3.0 · Code de l\'env.',
    organism: 'DDT(M) du département (service police de l\'eau)',
    delay: '1 à 2 mois',
    docs: [
      'Formulaire Cerfa n°13617 (Déclaration IOTA)',
      'Plan de situation au 1/25 000 (extrait IGN)',
      'Description des travaux et planning prévisionnel',
      'Estimation du volume de vase à extraire (m³)',
      'Destination et modalités d\'évacuation/stockage des sédiments',
      'Plan de l\'étang (cotes, berges, ouvrage de vidange)',
    ],
  },
  curage_autorisation: {
    id: 'curage_autorisation', type: 'autorisation',
    label: 'Autorisation préfectorale – Entretien de plan d\'eau',
    rubrique: 'Rubrique 3.2.3.0 · Code de l\'env.',
    organism: 'Préfecture du département (instruction DDT)',
    delay: '3 à 12 mois',
    docs: [
      'Formulaire Cerfa n°13617 (Demande d\'autorisation IOTA)',
      'Étude d\'incidences sur l\'eau et les milieux aquatiques',
      'Plan de situation au 1/25 000',
      'Plans généraux des travaux au 1/2 500',
      'Note de calcul des volumes de vase',
      'Analyse physico-chimique des sédiments (métaux lourds, PCB, HAP)',
      'Plan de gestion et de suivi des sédiments extraits',
      'Mesures compensatoires et de suivi environnemental',
    ],
  },
  zh_info: {
    id: 'zh_info', type: 'info',
    label: 'Zone humide — Déclaration simplifiée recommandée',
    rubrique: 'Rubrique 3.3.1.0 · Code de l\'env.',
    organism: 'DDT(M) du département (pour information)',
    delay: '–',
    docs: [
      'Courrier de notification préalable à la DDT(M)',
      'Description sommaire du projet et des mesures de précaution',
    ],
  },
  zh_declaration: {
    id: 'zh_declaration', type: 'declaration',
    label: 'Déclaration IOTA – Zone humide',
    rubrique: 'Rubrique 3.3.1.0 · Code de l\'env.',
    organism: 'DDT(M) du département (service police de l\'eau)',
    delay: '1 à 2 mois',
    docs: [
      'Formulaire Cerfa n°13617 (Déclaration IOTA)',
      'Localisation précise de la zone humide (carte)',
      'Description des travaux et surface impactée',
      'Mesures d\'évitement, de réduction et de compensation',
      'Engagement de remise en état après travaux',
    ],
  },
  zh_autorisation: {
    id: 'zh_autorisation', type: 'autorisation',
    label: 'Autorisation préfectorale – Zone humide',
    rubrique: 'Rubrique 3.3.1.0 · Code de l\'env.',
    organism: 'Préfecture du département (instruction DDT)',
    delay: '6 à 18 mois',
    docs: [
      'Formulaire Cerfa n°13617 (Demande d\'autorisation IOTA)',
      'Délimitation précise de la zone humide (critères pédologiques et floristiques)',
      'Étude d\'incidences sur les zones humides',
      'Plan de compensation (ratio ≥ 2 pour 1 en surface)',
      'Mesures de suivi et de gestion post-travaux',
    ],
  },
  natura_ein: {
    id: 'natura_ein', type: 'ein',
    label: 'Évaluation des Incidences Natura 2000 (EIN)',
    rubrique: 'Art. L.414-4 Code env. · Directive Habitats/Oiseaux',
    organism: 'DDT(M) ou Préfecture du département',
    delay: '2 à 6 mois',
    docs: [
      'Formulaire simplifié d\'évaluation des incidences (Cerfa n°14734)',
      'Présentation du projet et de sa localisation vis-à-vis des zones N2000',
      'Description des espèces et habitats susceptibles d\'être affectés',
      'Analyse des incidences directes et indirectes',
      'Mesures d\'atténuation (évitement, réduction, compensation)',
      'Conclusion sur l\'absence d\'incidences significatives',
    ],
  },
  znieff1_info: {
    id: 'znieff1_info', type: 'info',
    label: 'ZNIEFF type I — Inventaire écologique préalable recommandé',
    rubrique: 'Inventaire ZNIEFF (non contraignant)',
    organism: 'DREAL (pour information) · CSRPN de la région',
    delay: '–',
    docs: [
      'Inventaire floristique et faunistique préliminaire',
      'Vérification de l\'absence d\'espèces protégées (flore, faune)',
      'Rapport d\'expertise écologique si espèces sensibles détectées',
    ],
  },
};

function determineProcedures(d, zones) {
  const travaux  = d.travaux || [];
  const details  = d.details || {};
  const surfHa   = parseFloat(d.surface_ha) || 0;
  const volHydro  = details.hydrocurage?.volume_m3 || 0;
  const volCurage = details.curage
    ? Math.round(surfHa * 10000 * (details.curage.pct_surface / 100) * (details.curage.prof_vase_cm / 100))
    : 0;
  const volTotal  = volHydro + volCurage;

  const hasZH      = zones.some(z => z.type === 'zh');
  const hasNatura  = zones.some(z => z.type === 'eco' && z.name.includes('Natura'));
  const hasZNIEFF1 = zones.some(z => z.type === 'eco' && z.name.includes('ZNIEFF type I'));

  const procs = [];

  // Rubrique 3.2.3.0 — Curage plan d'eau
  const hasCurage = travaux.includes('curage') || travaux.includes('hydrocurage');
  if (hasCurage && volTotal > 0) {
    if (volTotal >= 2000) {
      procs.push({ ...PROC_TEMPLATES.curage_autorisation,
        context: `Volume estimé : ${volTotal.toLocaleString('fr')} m³ — seuil d'autorisation ≥ 2 000 m³` });
    } else if (volTotal >= 400) {
      procs.push({ ...PROC_TEMPLATES.curage_declaration,
        context: `Volume estimé : ${volTotal.toLocaleString('fr')} m³ — seuil de déclaration 400–2 000 m³` });
    }
  }

  // Rubrique 3.3.1.0 — Zone humide
  if (hasZH) {
    const epSurf = (details.hydrocurage?.epandage_surface_m2 || 0) + (details.curage?.epandage_surface_m2 || 0);
    const impactHa = epSurf > 0 ? epSurf / 10000 : surfHa;
    if (impactHa >= 1) {
      procs.push({ ...PROC_TEMPLATES.zh_autorisation,
        context: `Surface concernée estimée : ${impactHa.toFixed(2)} ha — seuil d'autorisation ≥ 1 ha` });
    } else if (impactHa >= 0.1) {
      procs.push({ ...PROC_TEMPLATES.zh_declaration,
        context: `Surface concernée estimée : ${impactHa.toFixed(2)} ha — seuil de déclaration 0,1–1 ha` });
    } else {
      procs.push({ ...PROC_TEMPLATES.zh_info,
        context: `Surface concernée : ${(impactHa * 10000).toFixed(0)} m² (< 0,1 ha) — déclaration simplifiée recommandée` });
    }
  }

  // EIN Natura 2000
  if (hasNatura) {
    const zoneNames = zones.filter(z => z.name.includes('Natura'))
      .map(z => z.name + (z.siteName ? ` — ${z.siteName}` : '')).join(' · ');
    procs.push({ ...PROC_TEMPLATES.natura_ein, context: zoneNames });
  }

  // ZNIEFF type I
  if (hasZNIEFF1) {
    const z = zones.find(z => z.name.includes('ZNIEFF type I'));
    procs.push({ ...PROC_TEMPLATES.znieff1_info,
      context: z?.siteName ? `Zone : ${z.siteName}` : 'Inventaire préliminaire recommandé' });
  }

  return procs;
}

function renderDemarchesHtml(d, zones, procs, saved) {
  const statOpts = [
    ['a_preparer', '📝 À préparer'],
    ['en_cours',   '🔄 En cours'],
    ['depose',     '📬 Déposé'],
    ['obtenu',     '✅ Obtenu'],
    ['sans_objet', '➖ Sans objet'],
  ];

  let html = '';

  if (!zones.length && !procs.length) {
    html += '<div class="demarche-none">✅ Aucune zone réglementaire détectée — aucune formalité spécifique identifiée à ce stade.<br><small style="font-size:.73rem;color:var(--gray-500)">Ces données sont indicatives. Une vérification définitive est effectuée lors de la visite technique.</small></div>';
  } else if (!procs.length) {
    html += '<div class="demarche-none">✅ Zones détectées mais volumes/surfaces en-deçà des seuils réglementaires — aucune formalité obligatoire identifiée.</div>';
  } else {
    procs.forEach(p => {
      const sv = saved[p.id] || {};
      const sel = sv.statut || 'a_preparer';
      const docsChecked = sv.docs_checked || [];
      const opts = statOpts.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');
      const docItems = p.docs.map((doc, i) => {
        const checked = docsChecked.includes(i);
        return `<li class="${checked ? 'checked' : ''}"><label>
          <input type="checkbox" class="proc-doc-cb" data-proc="${p.id}" data-idx="${i}"${checked ? ' checked' : ''}>
          ${esc(doc)}
        </label></li>`;
      }).join('');
      html += `
        <div class="demarche-card" data-proc="${p.id}">
          <div class="demarche-head">
            <span class="demarche-badge ${p.type}">${p.type === 'autorisation' ? 'Autorisation' : p.type === 'declaration' ? 'Déclaration' : p.type === 'ein' ? 'EIN' : 'Information'}</span>
            <span class="demarche-title">${esc(p.label)}</span>
            <select class="demarche-sel proc-statut-sel" data-proc="${p.id}">${opts}</select>
            <button class="btn-gen-doc" data-proc="${p.id}" title="Générer le document administratif">📄 Générer</button>
          </div>
          <div class="demarche-body">
            <div class="demarche-meta">${esc(p.rubrique)} · <strong>${esc(p.organism)}</strong>${p.delay !== '–' ? ` · Délai indicatif : ${esc(p.delay)}` : ''}</div>
            ${p.context ? `<div class="demarche-context">📊 ${esc(p.context)}</div>` : ''}
            <div class="demarche-docs">
              <div class="demarche-docs-lbl">Documents à préparer :</div>
              <ul>${docItems}</ul>
            </div>
            <textarea class="demarche-note-ta proc-note" data-proc="${p.id}" placeholder="Notes internes…" rows="2">${esc(sv.note || '')}</textarea>
          </div>
        </div>`;
    });
  }

  // Zones détectées summary
  if (zones.length) {
    html += `<div style="margin-top:.6rem;font-size:.73rem;color:var(--gray-500)">
      Zones détectées : ${zones.map(z => `${z.type === 'zh' ? '💧' : '🌿'} ${esc(z.name)}${z.siteName ? ` (${esc(z.siteName)})` : ''}`).join(' · ')}
    </div>`;
  }

  // Fiche de données
  html += `<div style="margin-top:1rem;border-top:1px solid var(--gray-200);padding-top:.9rem">
    <div class="demarche-docs-lbl" style="margin-bottom:.4rem">📋 Fiche de données pour le dossier</div>
    <div class="fiche-data" id="fiche-data">${buildFiche(d, zones, procs)}</div>
    <button class="btn-copy-fiche" id="btn-copy-fiche">📋 Copier</button>
  </div>`;

  return html;
}

function buildFiche(d, zones, procs) {
  const now = new Date().toLocaleDateString('fr-FR');
  const details = d.details || {};
  const lines = [
    `FICHE DE DONNÉES CHANTIER — VANDAELE MARCEL & FILS`,
    `Date : ${now}`,
    '',
    `DEMANDEUR`,
    `Nom : ${d.prenom || ''} ${d.nom || ''}`.trim(),
    `Profil : ${{ particulier:'Particulier', professionnel:'Professionnel', collectivite:'Collectivité', association:'Association', agriculteur:'Agriculteur' }[d.profil] || d.profil || '–'}`,
    `Téléphone : ${d.telephone || '–'}`,
    `Email : ${d.email || '–'}`,
    '',
    `LOCALISATION`,
    `Adresse : ${d.adresse || '–'}`,
  ];
  if (d.lat && d.lng) lines.push(`Coordonnées GPS : ${d.lat.toFixed(6)}° N, ${d.lng.toFixed(6)}° E`);
  lines.push('');
  lines.push('PLAN D\'EAU');
  if (d.surface_ha)   lines.push(`Surface : ${d.surface_ha} ha (${Math.round(d.surface_ha * 10000).toLocaleString('fr')} m²)`);
  if (d.perimetre_ml) lines.push(`Périmètre : ${d.perimetre_ml} ml`);
  lines.push('');
  lines.push('TRAVAUX ENVISAGÉS');
  if (details.hydrocurage) {
    lines.push(`Type : Hydrocurage par aspiration`);
    lines.push(`Volume de vase estimé : ${details.hydrocurage.volume_m3 || '–'} m³`);
    lines.push(`Épaisseur de vase : ${details.hydrocurage.epaisseur_cm || '–'} cm`);
    if (details.hydrocurage.destination_vase === 'sur-place') {
      lines.push(`Destination vase : Stockage sur terrain (${details.hydrocurage.nature_terrain || '–'}, à ${details.hydrocurage.distance_depot_m || '–'} m)`);
      if (details.hydrocurage.epandage_surface_m2) lines.push(`Surface de stockage disponible : ${Math.round(details.hydrocurage.epandage_surface_m2).toLocaleString('fr')} m²`);
    } else {
      lines.push(`Destination vase : Évacuation par nos soins`);
    }
  }
  if (details.curage) {
    lines.push(`Type : Curage mécanique (pelle marais / dumper / bull)`);
    lines.push(`Profondeur de vase : ${details.curage.prof_vase_cm || '–'} cm`);
    lines.push(`Surface concernée : ${details.curage.pct_surface || '–'} %`);
    if (details.curage.epandage_surface_m2) lines.push(`Surface de stockage disponible : ${Math.round(details.curage.epandage_surface_m2).toLocaleString('fr')} m²`);
  }
  if (details.faucardage) lines.push(`Type : Faucardage (${details.faucardage.pct_couverture || '–'} % de la surface)`);
  if (details.berges) lines.push(`Type : Défenses de berges — ${details.berges.longueur_ml || '–'} ml`);
  if (d.acces) lines.push(`Accès chantier : ${{ facile:'Facile', moyen:'Moyen', difficile:'Difficile' }[d.acces] || d.acces}`);
  if (d.infos_sup) { lines.push(''); lines.push('INFORMATIONS COMPLÉMENTAIRES'); lines.push(d.infos_sup); }
  if (zones.length) {
    lines.push('');
    lines.push('CONTRAINTES RÉGLEMENTAIRES IDENTIFIÉES');
    lines.push(`Zone humide (Loi sur l'eau) : ${zones.some(z => z.type === 'zh') ? 'Oui' : 'Non'}`);
    lines.push(`Natura 2000 : ${zones.some(z => z.name.includes('Natura')) ? 'Oui' : 'Non'}`);
    lines.push(`ZNIEFF : ${zones.some(z => z.name.includes('ZNIEFF')) ? 'Oui' : 'Non'}`);
    if (procs.length) {
      lines.push('');
      lines.push('DÉMARCHES NÉCESSAIRES');
      procs.forEach(p => lines.push(`- ${p.label}`));
    }
  }
  lines.push('');
  lines.push(`Estimation indicative : ${d.estimation_text || '–'}`);
  return lines.join('\n');
}

function initDemarchesListeners(d, procs, zones) {
  document.querySelectorAll('.btn-gen-doc').forEach(btn => {
    btn.addEventListener('click', () => {
      const procId = btn.dataset.proc;
      const proc   = procs.find(p => p.id === procId);
      if (!proc) return;
      openDocModal(d, proc, zones || []);
    });
  });

  // Statut dropdown
  document.querySelectorAll('.proc-statut-sel').forEach(sel => {
    sel.addEventListener('change', () => {
      const procId = sel.dataset.proc;
      db.collection('demandes').doc(d.id).update({
        [`demarches.${procId}.statut`]: sel.value,
        updated_at: firebase.firestore.FieldValue.serverTimestamp(),
      }).catch(err => console.error('Demarche statut update:', err));
    });
  });

  // Document checkboxes
  document.querySelectorAll('.proc-doc-cb').forEach(cb => {
    cb.addEventListener('change', () => {
      const procId  = cb.dataset.proc;
      const idx     = parseInt(cb.dataset.idx);
      const li      = cb.closest('li');
      if (li) li.classList.toggle('checked', cb.checked);
      // Collect all checked indices for this proc
      const allCbs  = document.querySelectorAll(`.proc-doc-cb[data-proc="${procId}"]`);
      const checked = [...allCbs].filter(c => c.checked).map(c => parseInt(c.dataset.idx));
      db.collection('demandes').doc(d.id).update({
        [`demarches.${procId}.docs_checked`]: checked,
        updated_at: firebase.firestore.FieldValue.serverTimestamp(),
      }).catch(err => console.error('Demarche docs update:', err));
    });
  });

  // Note textareas (debounced)
  const noteTimers = {};
  document.querySelectorAll('.proc-note').forEach(ta => {
    ta.addEventListener('input', () => {
      const procId = ta.dataset.proc;
      clearTimeout(noteTimers[procId]);
      noteTimers[procId] = setTimeout(() => {
        db.collection('demandes').doc(d.id).update({
          [`demarches.${procId}.note`]: ta.value,
          updated_at: firebase.firestore.FieldValue.serverTimestamp(),
        }).catch(err => console.error('Demarche note update:', err));
      }, 900);
    });
  });

  // Copy fiche
  document.getElementById('btn-copy-fiche')?.addEventListener('click', () => {
    const text = document.getElementById('fiche-data')?.textContent || '';
    navigator.clipboard.writeText(text).then(() => {
      const btn = document.getElementById('btn-copy-fiche');
      if (btn) { btn.textContent = '✅ Copié !'; setTimeout(() => { btn.textContent = '📋 Copier'; }, 2000); }
    }).catch(() => {});
  });
}

// ── GÉNÉRATION DE DOCUMENTS ADMINISTRATIFS ───────────────────

function _docName(d) { return `${(d.prenom||'').trim()} ${(d.nom||'').trim()}`.trim() || '– nom non précisé –'; }
function _docDate()  { return new Date().toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'}); }
function _docProfil(d) {
  return {particulier:'Particulier',professionnel:'Professionnel / exploitant',collectivite:'Collectivité territoriale',association:'Association',agriculteur:'Agriculteur / exploitant agricole'}[d.profil] || 'Particulier';
}
function _docSurf(d) {
  if (!d.surface_ha) return '<span class="adm-doc-placeholder">[surface à préciser]</span>';
  const ha = parseFloat(d.surface_ha);
  return `${ha} ha (environ ${Math.round(ha*10000).toLocaleString('fr')} m²)`;
}
function _ph(label) { return `<span class="adm-doc-placeholder">[${label}]</span>`; }
function _docTable(rows) {
  return '<table class="adm-doc-tbl">' + rows.map(([k,v]) =>
    `<tr><td class="adm-doc-tbl-k">${k}</td><td>${v}</td></tr>`).join('') + '</table>';
}
function _letterWrap({ from, to, city, objet, body, pj = [] }) {
  const pjHtml = pj.length ? `<div class="adm-doc-pj"><strong>Pièces jointes :</strong><ul>${pj.map(p=>`<li>${p}</li>`).join('')}</ul></div>` : '';
  return `<div class="adm-doc-page">
  <div class="adm-doc-columns">
    <div class="adm-doc-from">${from}</div>
    <div class="adm-doc-to"><div class="adm-doc-to-box">${to}</div></div>
  </div>
  <div class="adm-doc-dateline">${esc(city)}, le ${_docDate()}</div>
  <div class="adm-doc-objet"><strong>Objet :</strong> ${objet}</div>
  <div class="adm-doc-content">${body}</div>
  ${pjHtml}
</div>`;
}

function _genIOTA(d, type) {
  const details   = d.details || {};
  const name      = _docName(d);
  const isAuth    = type === 'autorisation';
  const surfHa    = parseFloat(d.surface_ha || 0);
  const volHydro  = parseInt(details.hydrocurage?.volume_m3 || 0);
  const profCm    = parseInt(details.curage?.prof_vase_cm || 0);
  const pctSurf   = parseInt(details.curage?.pct_surface || 100);
  const volCurage = details.curage ? Math.round(surfHa * 10000 * (pctSurf/100) * (profCm/100)) : 0;
  const volTotal  = volHydro + volCurage;
  const destHydro = details.hydrocurage?.destination_vase === 'sur-place'
    ? `Stockage sur terrain adjacent (à ${details.hydrocurage.distance_depot_m || _ph('distance m')} m du plan d'eau ; surface disponible : ${details.hydrocurage.epandage_surface_m2 ? Math.round(details.hydrocurage.epandage_surface_m2).toLocaleString('fr')+' m²' : _ph('surface m²')})`
    : 'Évacuation et valorisation agricole par transporteur agréé';

  const body = `<p>Monsieur/Madame le ${isAuth ? 'Préfet' : 'Directeur'},</p>
<p>Par la présente, j'ai l'honneur de vous adresser ${isAuth ? 'une demande d\'autorisation' : 'une déclaration'} au titre des articles L.214-1 et R.214-1 et suivants du Code de l'environnement, pour des travaux d'entretien et de curage d'un plan d'eau privé.</p>
<h4>I. Identification du demandeur</h4>
${_docTable([['Nom / Raison sociale',esc(name)],['Qualité',_docProfil(d)],['Adresse',esc(d.adresse||'–')],['Téléphone',esc(d.telephone||'–')],['Email',esc(d.email||'–')]])}
<h4>II. Localisation du projet</h4>
${_docTable([['Commune / lieu-dit',esc(d.adresse||_ph('commune'))],['Département','Pas-de-Calais (62)'],...(d.lat&&d.lng?[['Coordonnées GPS (WGS84)',`${d.lat.toFixed(6)}° N · ${d.lng.toFixed(6)}° E`]]:[])])}
<p>Références cadastrales : ${_ph('Section __ N° __ – extrait cadastral joint')}</p>
<h4>III. Description du plan d'eau</h4>
${_docTable([['Surface',_docSurf(d)],...(d.perimetre_ml?[['Périmètre',`${d.perimetre_ml} ml`]]:[]),['Nature',_ph('étang / mare / bassin – préciser')],['Mode d\'alimentation',_ph('nappe / ruisseau / fossé')],['Ouvrage de vidange',_ph('moine / vanne – préciser')]])}
<h4>IV. Description des travaux envisagés</h4>
${details.hydrocurage ? `<p><strong>Hydrocurage par aspiration :</strong></p>${_docTable([['Volume de sédiments',`${volHydro.toLocaleString('fr')} m³`],['Épaisseur de vase',`${details.hydrocurage.epaisseur_cm||_ph('cm')} cm`],['Destination des sédiments',destHydro]])}` : ''}
${details.curage ? `<p><strong>Curage mécanique :</strong></p>${_docTable([['Volume de sédiments',`${volCurage.toLocaleString('fr')} m³`],['Profondeur de vase',`${details.curage.prof_vase_cm||_ph('cm')} cm`],['Surface concernée',`${details.curage.pct_surface||_ph('%')} % du plan d'eau`]])}` : ''}
<p><strong>Volume total de sédiments à extraire : ${volTotal.toLocaleString('fr')} m³</strong><br>
Ce volume ${isAuth ? '≥ 2 000 m³ justifie une demande d\'autorisation' : 'compris entre 400 et 2 000 m³ relève de la procédure de déclaration'} au titre de la rubrique 3.2.3.0 de la nomenclature annexée à l'art. R.214-1 du Code de l'environnement.</p>
<h4>V. Calendrier prévisionnel</h4>
<p>Début des travaux : ${_ph('mois et année')} – durée estimée : ${_ph('nombre de jours ouvrés')}.<br>Les interventions seront planifiées hors périodes biologiques sensibles (hors frai printanier mars–juin, hors nidification mars–août).</p>
<h4>VI. Mesures d'évitement, de réduction et de compensation (ERC)</h4>
<ul>
  <li>Intervention programmée hors périodes biologiques sensibles</li>
  <li>Filtre géotextile ou batardeau anti-turbidité en aval si rejet dans un cours d'eau récepteur</li>
  <li>Analyse physico-chimique préalable des sédiments si nécessaire (métaux lourds, HAP, PCB – circulaire 04/07/2008)</li>
  <li>Stockage ou évacuation des sédiments conformément à la réglementation</li>
  <li>Remise en eau progressive et contrôlée à l'issue des travaux</li>
  <li>Travaux réalisés par ETS Vandaele Marcel &amp; Fils, spécialiste en travaux aquatiques depuis 1953</li>
</ul>
${isAuth ? '<h4>VII. Éléments d\'incidence sur l\'eau et les milieux aquatiques</h4><p>Voir notice d\'incidence jointe (rapport technique distinct).</p>' : ''}
<p>${isAuth ? 'Je sollicite l\'autorisation préfectorale nécessaire à la réalisation de ces travaux.' : 'Je vous saurais gré de bien vouloir me délivrer le récépissé de déclaration, qui me permettra d\'engager les travaux à l\'expiration du délai réglementaire d\'opposition.'}</p>
<p>Je reste à votre entière disposition pour tout renseignement complémentaire.</p>
<p>Je vous prie d'agréer, Monsieur/Madame le ${isAuth ? 'Préfet' : 'Directeur'}, l'expression de ma considération distinguée.</p>
<div class="adm-doc-sig">
  <div class="adm-doc-sig-lines">
    <p>${esc(name)}</p>
    <p style="color:#666;font-size:.88em">À __________________, le __________________</p>
    <p style="margin-top:2rem;font-style:italic">Signature :</p>
    <div style="height:3rem;border-bottom:1px solid #aaa;width:180px;margin-top:.3rem"></div>
  </div>
</div>`;

  return _letterWrap({
    from: `<strong>${esc(name)}</strong><br>${esc(d.adresse||'–')}<br>Tél. : ${esc(d.telephone||'–')}<br>${esc(d.email||'–')}`,
    to: isAuth
      ? `<strong>M./Mme le Préfet du Pas-de-Calais</strong><br>Préfecture du Pas-de-Calais<br>2 rue Ferdinand Buisson<br>62020 Arras Cedex<br><small style="color:#666"><em>(à adapter selon le département du site)</em></small>`
      : `<strong>M./Mme le Directeur Départemental</strong><br>Direction Départementale des Territoires<br>du Pas-de-Calais (DDT 62)<br>Service Police de l'Eau<br>1 rue de Verdun – BP 2018<br>62020 Arras Cedex`,
    city: 'Tortefontaine',
    objet: isAuth
      ? 'Demande d\'autorisation – Loi sur l\'eau – Rubrique 3.2.3.0 – Travaux de curage de plan d\'eau'
      : 'Déclaration – Loi sur l\'eau – Rubrique 3.2.3.0 – Travaux d\'entretien de plan d\'eau',
    body,
    pj: isAuth
      ? ['Plan de situation au 1/25 000 (IGN)','Plan coté du plan d\'eau','Étude d\'incidences sur l\'eau et les milieux aquatiques','Note de calcul des volumes de sédiments extraits','Analyse physico-chimique des sédiments (si disponible)','Extrait cadastral','Photos du site']
      : ['Plan de situation au 1/25 000 (IGN)','Plan du plan d\'eau','Description des travaux','Extrait cadastral'],
  });
}

function _genZH(d, type, zones) {
  const details   = d.details || {};
  const name      = _docName(d);
  const isAuth    = type === 'autorisation';
  const surfHa    = parseFloat(d.surface_ha || 0);
  const epSurf    = (details.hydrocurage?.epandage_surface_m2||0) + (details.curage?.epandage_surface_m2||0);
  const impactHa  = (epSurf > 0 ? epSurf/10000 : surfHa).toFixed(2);
  const zhZone    = zones.find(z => z.type === 'zh');
  const zhName    = zhZone?.siteName ? esc(zhZone.siteName) : _ph('nom de la zone humide – consulter cartographie DDT');

  const body = `<p>Monsieur/Madame le ${isAuth ? 'Préfet' : 'Directeur'},</p>
<p>Par la présente, j'ai l'honneur de vous adresser ${isAuth ? 'une demande d\'autorisation' : 'une déclaration'} au titre des articles L.214-1 et R.214-1 du Code de l'environnement, relatifs aux travaux impactant une zone humide.</p>
<h4>I. Identification du demandeur</h4>
${_docTable([['Nom / Raison sociale',esc(name)],['Qualité',_docProfil(d)],['Adresse',esc(d.adresse||'–')],['Téléphone',esc(d.telephone||'–')]])}
<h4>II. Localisation et identification de la zone humide</h4>
${_docTable([['Commune',esc(d.adresse||_ph('commune'))],['Zone humide concernée',zhName],...(d.lat&&d.lng?[['GPS (WGS84)',`${d.lat.toFixed(6)}° N · ${d.lng.toFixed(6)}° E`]]:[])])}
<p>La délimitation précise de la zone humide a été / sera réalisée par ${_ph('bureau d\'études agréé')} selon l'arrêté du 24 juin 2008 (critères pédologiques et floristiques).</p>
<h4>III. Description du projet et de son impact</h4>
${_docTable([['Nature des travaux','Curage / hydrocurage – entretien de plan d\'eau privé'],['Surface du plan d\'eau',_docSurf(d)],['Surface de zone humide impactée estimée',`${impactHa} ha`],['Rubrique IOTA',isAuth ? 'Rubrique 3.3.1.0 – Autorisation (≥ 1 ha)' : 'Rubrique 3.3.1.0 – Déclaration (0,1 à 1 ha)']])}
<h4>IV. Mesures d'évitement, de réduction et de compensation (ERC)</h4>
<p><strong>Évitement :</strong> Limitation de l'emprise des travaux au strict nécessaire pour l'entretien du plan d'eau, sans modification définitive du fonctionnement hydrologique de la zone humide.</p>
<p><strong>Réduction :</strong></p>
<ul>
  <li>Travaux hors périodes biologiques sensibles</li>
  <li>Absence de drainage ou d'assèchement définitif de la zone humide</li>
  <li>Remise en état immédiate des berges et des abords après les travaux</li>
  <li>Interdiction de dépôt de matériaux extérieurs non inertes sur la zone humide</li>
</ul>
${isAuth ? `<p><strong>Compensation :</strong> En cas de destruction avérée de zone humide, une compensation à hauteur d'au moins 200 % de la surface détruite est proposée conformément à l'art. L.163-1 du Code de l'environnement (surface compensatoire proposée : ${_ph('X ha – à définir avec le service instructeur')}).</p>` : ''}
<h4>V. Engagement du demandeur</h4>
<p>Je m'engage à respecter l'ensemble des prescriptions légales applicables et à informer le service instructeur de toute modification du projet avant engagement des travaux.</p>
<p>${isAuth ? 'Je sollicite l\'autorisation préfectorale nécessaire à la réalisation de ces travaux.' : 'Je vous saurais gré de bien vouloir me délivrer le récépissé de déclaration correspondant.'}</p>
<p>Je vous prie d'agréer, Monsieur/Madame le ${isAuth ? 'Préfet' : 'Directeur'}, l'expression de ma considération distinguée.</p>
<div class="adm-doc-sig">
  <div class="adm-doc-sig-lines">
    <p>${esc(name)}</p>
    <p style="color:#666;font-size:.88em">À __________________, le __________________</p>
    <p style="margin-top:2rem;font-style:italic">Signature :</p>
    <div style="height:3rem;border-bottom:1px solid #aaa;width:180px;margin-top:.3rem"></div>
  </div>
</div>`;

  return _letterWrap({
    from: `<strong>${esc(name)}</strong><br>${esc(d.adresse||'–')}<br>Tél. : ${esc(d.telephone||'–')}`,
    to: isAuth
      ? `<strong>M./Mme le Préfet du Pas-de-Calais</strong><br>Préfecture du Pas-de-Calais<br>2 rue Ferdinand Buisson<br>62020 Arras Cedex`
      : `<strong>M./Mme le Directeur Départemental</strong><br>Direction Départementale des Territoires<br>du Pas-de-Calais (DDT 62)<br>Service Police de l'Eau<br>1 rue de Verdun<br>62020 Arras Cedex`,
    city: 'Tortefontaine',
    objet: isAuth
      ? 'Demande d\'autorisation – Loi sur l\'eau – Rubrique 3.3.1.0 – Zone humide'
      : 'Déclaration – Loi sur l\'eau – Rubrique 3.3.1.0 – Zone humide',
    body,
    pj: ['Plan de situation au 1/25 000','Rapport de délimitation de la zone humide (critères pédologiques et floristiques)','Plans généraux des travaux','Description des mesures ERC',...(isAuth?['Plan de compensation proposé']:[])]
  });
}

function _genZHInfo(d) {
  const name = _docName(d);
  return _letterWrap({
    from: `<strong>${esc(name)}</strong><br>${esc(d.adresse||'–')}<br>Tél. : ${esc(d.telephone||'–')}`,
    to: `<strong>M./Mme le Directeur Départemental</strong><br>Direction Départementale des Territoires<br>du Pas-de-Calais (DDT 62)<br>Service Police de l'Eau<br>62020 Arras Cedex`,
    city: 'Tortefontaine',
    objet: 'Information préalable – Travaux de curage en zone humide (surface impactée < 0,1 ha)',
    body: `<p>Monsieur/Madame le Directeur,</p>
<p>Par la présente, je vous informe de travaux d'entretien que je prévois de réaliser sur un plan d'eau privé situé en zone humide, dont la surface d'impact est estimée inférieure au seuil de déclaration de 1 000 m² (0,1 ha) prévu par la rubrique 3.3.1.0 de la nomenclature IOTA.</p>
${_docTable([['Demandeur',esc(name)],['Localisation',esc(d.adresse||'–')],['Nature des travaux','Curage / hydrocurage – entretien courant de plan d\'eau'],['Surface du plan d\'eau',_docSurf(d)],['Surface de zone humide impactée estimée','< 0,1 ha (en-deçà du seuil de déclaration)']])}
<p>Ces travaux seront réalisés avec toutes les précautions nécessaires pour préserver la zone humide environnante :</p>
<ul>
  <li>Intervention hors périodes biologiques sensibles</li>
  <li>Absence de modification définitive du fonctionnement hydrologique</li>
  <li>Remise en état immédiate des berges après travaux</li>
</ul>
<p>Je reste à votre entière disposition pour tout renseignement complémentaire.</p>
<p>Je vous prie d'agréer, Monsieur/Madame le Directeur, l'expression de ma considération distinguée.</p>
<div class="adm-doc-sig"><div class="adm-doc-sig-lines"><p>${esc(name)}</p><p style="color:#666;font-size:.88em">À __________________, le __________________</p></div></div>`,
    pj: ['Description sommaire du projet','Localisation du plan d\'eau (extrait IGN)'],
  });
}

function _genEIN(d, zones) {
  const details   = d.details || {};
  const name      = _docName(d);
  const natZones  = zones.filter(z => z.name && z.name.includes('Natura'));
  const sites     = natZones.map(z => z.siteName ? esc(z.siteName) : esc(z.name)).join(', ') || _ph('nom du ou des sites Natura 2000 – consulter natura2000.fr');
  const volHydro  = parseInt(details.hydrocurage?.volume_m3||0);
  const surfHa    = parseFloat(d.surface_ha||0);

  return `<div class="adm-doc-page">
<div style="border-bottom:2px solid #333;padding-bottom:.65rem;margin-bottom:1.2rem;display:flex;justify-content:space-between;align-items:flex-end">
  <div>
    <div style="font-size:1rem;font-weight:700;text-transform:uppercase;letter-spacing:.04em">Évaluation des Incidences Natura 2000</div>
    <div style="font-size:.9rem;color:#444">Formulaire simplifié — Art. L.414-4 du Code de l'environnement</div>
  </div>
  <div style="text-align:right;font-size:.9rem;color:#666">Date : ${_docDate()}</div>
</div>
<div class="adm-doc-content">
<h4>1. Identification du demandeur et du maître d'œuvre</h4>
${_docTable([['Demandeur',esc(name)],['Qualité',_docProfil(d)],['Adresse',esc(d.adresse||'–')],['Téléphone',esc(d.telephone||'–')],['Email',esc(d.email||'–')],['Maître d\'œuvre','ETS Vandaele Marcel & Fils – Tortefontaine (62140) – Tél. 06 32 44 11 17']])}
<h4>2. Présentation du projet</h4>
${_docTable([['Nature du projet','Travaux d\'entretien et de curage d\'un plan d\'eau privé'],['Localisation',esc(d.adresse||'–')],...(d.lat&&d.lng?[['Coordonnées GPS',`${d.lat.toFixed(6)}° N, ${d.lng.toFixed(6)}° E`]]:[])])}
<p>Les travaux consistent en ${details.hydrocurage ? `un hydrocurage par aspiration (volume estimé : ${volHydro.toLocaleString('fr')} m³)` : 'un curage mécanique'} d'un plan d'eau de ${surfHa} ha, dans le but de restaurer la profondeur et la qualité de l'eau.</p>
<h4>3. Localisation par rapport aux sites Natura 2000 identifiés</h4>
${_docTable([['Sites Natura 2000 concernés',sites],['Distance au site le plus proche',_ph('X m – mesurer sur geoportail.gouv.fr')],['Connexion hydrologique',_ph('décrire si le plan d\'eau communique avec un cours d\'eau du réseau Natura')]])}
<h4>4. Caractéristiques des habitats et espèces visés par le FSD</h4>
<p>Le ou les sites Natura 2000 ont été désignés pour les habitats et espèces suivants (à vérifier sur <a href="https://natura2000.fr" style="color:inherit">natura2000.fr</a>) :</p>
<p style="background:#f5f5f5;padding:.5rem .75rem;border-radius:4px;font-size:.9em">${_ph('liste des espèces et habitats d\'intérêt communautaire du FSD – à compléter en consultant la fiche du site sur natura2000.fr')}</p>
<h4>5. Évaluation des incidences</h4>
<p><strong>Incidences directes :</strong> Les travaux se déroulent exclusivement sur le plan d'eau privé. Les incidences directes sur les habitats naturels ou espèces Natura 2000 sont considérées comme faibles à nulles : aucune intervention sur les habitats terrestres du site, travaux de courte durée, absence de modification définitive du fonctionnement hydrologique.</p>
<p><strong>Incidences indirectes :</strong> Une mise en suspension temporaire de sédiments est possible lors du curage. Mesures de réduction prévues : filtre anti-turbidité, intervention en période de bas débit, absence de rejet direct dans le milieu naturel.</p>
<p><strong>Incidences cumulées :</strong> Aucun autre projet connu à proximité susceptible de générer des incidences cumulées.</p>
<h4>6. Mesures d'atténuation</h4>
<ul>
  <li>Travaux programmés hors nidification (mars–août) et hors frai printanier</li>
  <li>Dispositifs anti-turbidité en aval si connexion hydraulique avec le site Natura 2000</li>
  <li>Absence de rejet direct de sédiments dans tout cours d'eau</li>
  <li>Surveillance de la qualité de l'eau en aval pendant les travaux si pertinent</li>
</ul>
<h4>7. Conclusion</h4>
<div class="adm-doc-conclusion-ok">
  <strong>Le projet de curage du plan d'eau ne porte pas atteinte à l'état de conservation des habitats naturels et des espèces ayant justifié la désignation du ou des sites Natura 2000 identifiés.</strong><br>
  Les incidences résiduelles, après application des mesures d'atténuation, sont considérées comme non significatives au sens de l'art. L.414-4 du Code de l'environnement.
</div>
<div class="adm-doc-sig" style="margin-top:1.8rem">
  <p>Je soussigné(e) <strong>${esc(name)}</strong> atteste que les informations contenues dans le présent formulaire sont exactes et complètes.</p>
  <div class="adm-doc-sig-lines">
    <p style="color:#666;font-size:.88em">À __________________, le __________________</p>
    <p style="margin-top:2rem;font-style:italic">Signature :</p>
    <div style="height:3rem;border-bottom:1px solid #aaa;width:180px;margin-top:.3rem"></div>
  </div>
</div>
</div>
</div>`;
}

function _genZNIEFF(d, zones) {
  const name    = _docName(d);
  const zniZone = zones.find(z => z.name && z.name.includes('ZNIEFF'));
  const zoneName = zniZone?.siteName ? esc(zniZone.siteName) : _ph('nom de la zone ZNIEFF – consulter inpn.mnhn.fr');

  return _letterWrap({
    from: `<strong>${esc(name)}</strong><br>${esc(d.adresse||'–')}<br>Tél. : ${esc(d.telephone||'–')}`,
    to: `<strong>M./Mme le Directeur Régional</strong><br>DREAL Hauts-de-France<br>Service Nature, Sites et Paysages<br>44 rue de Tournai – BP 259<br>59019 Lille Cedex`,
    city: 'Tortefontaine',
    objet: `Demande d'avis préalable informel – Travaux en ZNIEFF type I – ${zoneName}`,
    body: `<p>Monsieur/Madame le Directeur Régional,</p>
<p>Par la présente, je sollicite votre avis préalable informel concernant des travaux d'entretien et de curage d'un plan d'eau privé situé dans le périmètre ou à proximité d'une ZNIEFF de type I : <strong>${zoneName}</strong>.</p>
<p>Bien que la ZNIEFF constitue un inventaire scientifique sans obligation légale directe, sa présence témoigne d'une valeur biologique élevée que nous souhaitons pleinement prendre en compte dans notre projet.</p>
${_docTable([['Demandeur',esc(name)],['Maître d\'œuvre','ETS Vandaele Marcel & Fils – Tortefontaine (62140)'],['Localisation du chantier',esc(d.adresse||'–')],...(d.lat&&d.lng?[['GPS',`${d.lat.toFixed(6)}° N, ${d.lng.toFixed(6)}° E`]]:[]),['ZNIEFF concernée',zoneName],['Nature des travaux','Curage / hydrocurage de plan d\'eau privé – entretien courant'],['Surface du plan d\'eau',_docSurf(d)]])}
<p>Nous vous prions de bien vouloir :</p>
<ul>
  <li>Nous indiquer si les espèces ou habitats visés par l'inventaire ZNIEFF sont susceptibles d'être présents sur la zone de travaux</li>
  <li>Nous préciser si une étude faune-flore préalable vous semble nécessaire</li>
  <li>Nous communiquer tout conseil opérationnel pour minimiser l'impact sur la biodiversité de la zone</li>
</ul>
<p>Nous nous engageons à respecter toutes les préconisations que vous pourriez formuler et à programmer les travaux en dehors des périodes biologiques sensibles.</p>
<p>Je vous prie d'agréer, Monsieur/Madame le Directeur Régional, l'expression de ma considération distinguée.</p>
<div class="adm-doc-sig"><div class="adm-doc-sig-lines"><p>${esc(name)}</p><p style="color:#666;font-size:.88em">À __________________, le __________________</p><p style="margin-top:2rem;font-style:italic">Signature :</p><div style="height:3rem;border-bottom:1px solid #aaa;width:180px;margin-top:.3rem"></div></div></div>`,
    pj: ['Localisation du plan d\'eau (extrait IGN 1/25 000)','Description sommaire des travaux envisagés'],
  });
}

const DOCUMENT_GENERATORS = {
  curage_declaration:  (d, _p, zones) => _genIOTA(d, 'declaration'),
  curage_autorisation: (d, _p, zones) => _genIOTA(d, 'autorisation'),
  zh_info:             (d, _p, zones) => _genZHInfo(d),
  zh_declaration:      (d, _p, zones) => _genZH(d, 'declaration', zones),
  zh_autorisation:     (d, _p, zones) => _genZH(d, 'autorisation', zones),
  natura_ein:          (d, _p, zones) => _genEIN(d, zones),
  znieff1_info:        (d, _p, zones) => _genZNIEFF(d, zones),
};

function openDocModal(d, proc, zones) {
  const gen = DOCUMENT_GENERATORS[proc.id];
  if (!gen) return;
  const html = gen(d, proc, zones);
  const title = document.getElementById('doc-modal-title');
  if (title) title.textContent = proc.label;
  document.getElementById('doc-modal-body').innerHTML = html;
  document.getElementById('doc-modal').hidden = false;
  document.body.style.overflow = 'hidden';
}

document.getElementById('doc-modal-close').addEventListener('click', () => {
  document.getElementById('doc-modal').hidden = true;
  document.body.style.overflow = '';
});

document.getElementById('doc-modal').addEventListener('click', e => {
  if (e.target.classList.contains('doc-modal-overlay')) {
    document.getElementById('doc-modal').hidden = true;
    document.body.style.overflow = '';
  }
});

document.getElementById('doc-modal-print').addEventListener('click', () => {
  const body = document.getElementById('doc-modal-body').innerHTML;
  const win  = window.open('', '_blank', 'width=900,height=1000');
  win.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8">
<title>Document administratif</title>
<style>
  body{font-family:'Times New Roman',Times,serif;font-size:11pt;color:#111;margin:0;padding:2cm 2.5cm}
  h4{font-size:11pt;font-weight:700;margin:1rem 0 .35rem;border-bottom:1px solid #bbb;padding-bottom:.18rem;text-transform:uppercase;letter-spacing:.03em}
  p{margin:.45rem 0;line-height:1.65}
  ul{margin:.35rem 0;padding-left:1.4rem}
  li{margin-bottom:.2rem}
  table{width:100%;border-collapse:collapse;margin:.4rem 0 .8rem;font-size:10.5pt}
  td{padding:.28rem .55rem;border:1px solid #bbb;vertical-align:top}
  .adm-doc-tbl-k{background:#f5f5f5;font-weight:600;width:38%}
  .adm-doc-lh{margin-bottom:1.8rem}
  .adm-doc-columns{display:flex;justify-content:space-between;gap:1rem;margin-bottom:1.8rem}
  .adm-doc-from{flex:1;font-size:10.5pt}
  .adm-doc-to{text-align:right;flex:1;font-size:10.5pt}
  .adm-doc-to-box{display:inline-block;text-align:left}
  .adm-doc-dateline{margin-bottom:1.5rem;font-size:10.5pt}
  .adm-doc-objet{margin-bottom:1.2rem;background:#f5f5f5;padding:.4rem .65rem;font-size:10.5pt}
  .adm-doc-sig{margin-top:2.5rem;font-size:10.5pt}
  .adm-doc-pj{margin-top:1.5rem;padding-top:.6rem;border-top:1px solid #ccc;font-size:10pt}
  .adm-doc-pj ul{margin:.3rem 0 0 1.2rem}
  .adm-doc-conclusion-ok{background:#F3F7F5;border:1.5px solid #C5DDD1;border-radius:5px;padding:.6rem .9rem;margin:.8rem 0;font-size:10.5pt}
  .adm-doc-placeholder{background:#fef9c3;border:1px dashed #ca8a04;border-radius:3px;padding:.02rem .28rem;color:#78350f;font-family:monospace;font-size:9.5pt}
  a{color:inherit}
  @page{margin:2cm 2.5cm}
</style></head><body>${body}</body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 400);
});


// ── AUDIT DES PRIX ────────────────────────────────────────────
// Scénarios exécutés dans l'outil d'estimation (fenêtre cachée), avec les tarifs enregistrés.
const AUDIT_PROFILES = ['particulier', 'professionnel', 'collectivite', 'association'];
function auditScenarios() {
  const sc = [];
  const add = (name, o) => sc.push(Object.assign({ name, acces: 'moyen', works: [], pct: 30, jussie: false, fexp: 'sur-place', dens: 'moyenne',
    sortie: 'broyage', lg: 0, berge: 'enrochement', depth: 50, destH: 'sur-place', pond: 0.5, destC: 'sur-place', forest: 1, roseaux: 1, faucHa: 1, km: null }, o));
  // volumes de vase (m³) : le plan d'eau est dimensionné pour obtenir ce volume à 50 cm
  const VOLS = [200, 500, 1000, 2500];
  const HA_FAUC = [0.05, 0.2, 0.5, 2], HA_FOREST = [0.05, 0.2, 0.5, 1, 4], HA_ROS = [0.1, 0.5, 1, 3];
  const ML = [20, 30, 50, 200, 800];
  AUDIT_PROFILES.forEach(p => {
    HA_FAUC.forEach(h => ['sur-place', 'export-terrain', 'export-complet'].forEach(e =>
      add(`Faucardage ${h} ha, ${e}`, { profile: p, works: ['faucardage'], faucHa: h, fexp: e })));
    HA_FOREST.forEach(h => ['legere', 'moyenne', 'dense'].forEach(d =>
      add(`Broyage forestier ${h} ha, ${d}`, { profile: p, works: ['broyage-forestier'], forest: h, dens: d })));
    HA_ROS.forEach(h => ['broyage', 'tas', 'export'].forEach(so =>
      add(`Broyage roseaux ${h} ha, ${so}`, { profile: p, works: ['broyage-roseaux'], roseaux: h, sortie: so })));
    ML.forEach(l => ['enrochement', 'palplanche', 'gabion', 'vegetal', 'retalutage'].forEach(t =>
      add(`Berges ${l} ml, ${t}`, { profile: p, works: ['berges'], lg: l, berge: t })));
    VOLS.forEach(v => ['sur-place', 'evacuation'].forEach(d =>
      add(`Hydrocurage ${v} m³, ${d}`, { profile: p, works: ['hydrocurage'], pond: v / 5000, depth: 50, destH: d })));
    VOLS.forEach(v => ['sur-place', 'evacuation', 'valorisation'].forEach(d =>
      add(`Curage ${v} m³, ${d}`, { profile: p, works: ['curage'], pond: v / 5000, destC: d })));
    add('Marais : faucardage + forestier + roseaux (export)', { profile: p, works: ['faucardage', 'broyage-forestier', 'broyage-roseaux'],
      faucHa: 0.8, forest: 1.5, roseaux: 1.2, fexp: 'export-terrain', sortie: 'export' });
    add('Chantier éloigné (400 km) : faucardage 2 ha', { profile: p, works: ['faucardage'], faucHa: 2, fexp: 'sur-place', km: 400 });
    add('Chantier éloigné (400 km) : hydrocurage 1000 m³', { profile: p, works: ['hydrocurage'], pond: 0.2, depth: 50, destH: 'sur-place', km: 400 });
    add('Chantier éloigné (400 km) : broyage forestier 1 ha', { profile: p, works: ['broyage-forestier'], forest: 1, dens: 'moyenne', km: 400 });
    add('Petit chantier : berges 20 ml + broyage 0,1 ha', { profile: p, works: ['berges', 'broyage-forestier'], lg: 20, berge: 'vegetal', forest: 0.1 });
  });
  return sc;
}
// Exécuté dans la fenêtre de l'outil d'estimation
const AUDIT_RUNNER = `function (sc) {
  state.travaux = new Set(sc.works); state.typeClient = sc.profile; state.acces = sc.acces;
  state.pctFauc = sc.pct; state.faucJussie = sc.jussie; state.faucExport = sc.fexp; state.faucEtangsForce = sc.faucEtangs || 1;
  state.densiteBroyage = sc.dens; state.sortieRoseaux = sc.sortie; state.avecRamassage = sc.sortie !== 'broyage';
  state.lgBerges = sc.lg; state.typeBerge = sc.berge; state.lgMesure = null;
  state.epaisseurHydro = sc.depth; state.destinationVaseHydro = sc.destH; state.destinationVase = sc.destC;
  state.stockTypeHydro = sc.stockHydro ?? null; state.stockTypeCurage = sc.stockCurage ?? null;
  state.profVase = sc.profVase ?? 50; state.pctCurage = sc.pctCurage ?? 100; state.surface = sc.pond;
  state.surfFaucMesure = sc.faucHa; state.surfBroyageForestier = sc.forest; state.surfBroyageMesure = sc.forest;
  state.surfBroyageRoseaux = sc.roseaux; state.surfRoseauxMesure = sc.roseaux;
  state.exportDist = {};
  state.chantierKm = sc.km;
  computeEstimation();
  return { name: sc.name, profile: sc.profile, works: sc.works, min: lastEstMin, max: lastEstMax, sacs: typeof lastEstSacs !== 'undefined' ? lastEstSacs : null, bassin: typeof lastEstBassin !== 'undefined' ? lastEstBassin : null,
    lines: lastEstLines.map(l => ({ label: l.label, val: l.val, group: l.group || null })) };
}`;
function numsOf(v) { return (String(v).replace(/[\s  ]/g, '').match(/\d+/g) || []).map(Number); }
function auditLeaves(obj, prefix, out) {
  if (obj && typeof obj === 'object') {
    if (typeof obj.min === 'number' && typeof obj.max === 'number') { out.push({ path: prefix, min: obj.min, max: obj.max }); return out; }
    Object.keys(obj).forEach(k => auditLeaves(obj[k], prefix ? prefix + '.' + k : k, out));
  }
  return out;
}
// Temps de travail d'un cas : heures sur le chantier, puis jours selon la journée de travail
function auditTime(sc, T) {
  const tp = T.temps || {};
  const j = tp.heuresJour || JOUR_HEURES;
  const ex = Object.assign({}, TARIFS_DEFAULTS.export, T.export || {}, { volumeParHa: Object.assign({}, TARIFS_DEFAULTS.export.volumeParHa, (T.export || {}).volumeParHa || {}) });
  // Rendement par journée : [mini, maxi] ; en mode « moyenne », les deux valent le milieu
  const rd = key => {
    const d = TARIFS_DEFAULTS.temps.rendements[key] || {};
    const r = (tp.rendements || {})[key] || {};
    let mn = r.jourMin > 0 ? r.jourMin : (r.jour > 0 ? r.jour : (d.jourMin || 1));
    let mx = r.jourMax > 0 ? r.jourMax : mn;
    if (mx < mn) [mn, mx] = [mx, mn];
    if (r.mode === 'moyenne') mn = mx = (mn + mx) / 2;
    return { mn, mx };
  };
  // Heures pour une quantité : meilleur cas = rendement maxi, moins bon cas = rendement mini
  const usedRates = {};
  const hours = (qty, key) => { const r = rd(key); usedRates[key] = r; return { min: qty / r.mx * j, max: qty / r.mn * j }; };
  // Détail du temps par poste, affiché dans le simulateur
  const parts = [];
  let lbl = '';
  const add = (acc, h) => { acc.min += h.min; acc.max += h.max; if (lbl && (h.min || h.max)) parts.push({ label: lbl, min: h.min, max: h.max }); lbl = ''; return acc; };
  const as = (label, h) => { lbl = label; return h; };
  const fixed = h => ({ min: h, max: h });
  const manut = ex.tauxManutentionM3H, camion = ex.camionM3, rotH = tp.rotationH ?? 1.5;
  const rot = m3 => fixed(Math.ceil(m3 / camion) * rotH);
  const manutH = m3 => fixed(m3 / manut);
  const h = { min: 0, max: 0 };
  if (sc.works.includes('faucardage')) {
    const vol = sc.faucHa * ex.volumeParHa.faucardage;
    if (!sc.fexp || sc.fexp === 'sur-place') add(h, as('Faucardage', hours(sc.faucHa, 'faucSans')));
    else {
      // Avec ramassage (pratique de base), quelle que soit la destination
      add(h, as('Faucardage avec ramassage', hours(sc.faucHa, 'faucRamassage')));
      if (sc.fexp === 'export-terrain') add(h, as('Mise en tas', manutH(vol)));
      if (sc.fexp === 'reprise-terrain') add(h, as('Reprise et mise en tas', fixed(2 * manutH(vol).min)));
      if (sc.fexp === 'export-complet') { add(h, as('Chargement', manutH(vol))); add(h, as('Camion', rot(vol))); }
    }
    // Une mise à l'eau de la faucardeuse par étang en plus du premier
    const nEtangs = Math.max(1, Math.round(sc.faucEtangs || 1));
    if (nEtangs > 1) add(h, as(`Mise à l'eau (${nEtangs - 1} étang${nEtangs > 2 ? 's' : ''} en plus)`, fixed((nEtangs - 1) * (tp.miseEauH ?? 1))));
  }
  if (sc.works.includes('broyage-forestier')) add(h, as('Broyage forestier', hours(sc.forest, 'forestier')));
  if (sc.works.includes('broyage-roseaux')) {
    const vol = sc.roseaux * ex.volumeParHa.roseaux;
    if (sc.sortie === 'broyage') add(h, as('Broyage des roseaux', hours(sc.roseaux, 'broyageSans')));
    else {
      add(h, as('Fauche et ramassage', hours(sc.roseaux, 'broyageRamassage'))); add(h, as('Mise en tas', manutH(vol)));
      if (sc.sortie === 'export') add(h, as('Camion', rot(vol)));
    }
  }
  if (sc.works.includes('berges')) add(h, as('Défenses de berges', hours(sc.lg, sc.berge === 'conseil' ? 'enrochement' : sc.berge)));
  const both = sc.works.includes('hydrocurage') && sc.works.includes('curage');
  if (both) {
    // Méthode choisie par l'équipe : temps de la plus rapide à la plus lente des deux
    const vol = sc.pond * 10000 * ((sc.profVase ?? 50) / 100) * ((sc.pctCurage ?? 100) / 100);
    const a = hours(vol, 'hydro'), b = hours(vol, 'curage');
    add(h, as('Curage (aspiration ou pelle)', { min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) }));
    if (sc.destC === 'evacuation' || sc.destC === 'valorisation') add(h, as('Camion', rot(vol)));
  }
  if (sc.works.includes('hydrocurage') && !both) {
    const vol = sc.pond * 10000 * sc.depth / 100;
    add(h, as('Hydrocurage', hours(vol, 'hydro')));
    // Bassin de décantation à la pelle, quand la vase est stockée sur un terrain
    if (sc.destH === 'sur-place' && ['pature', 'champ', 'bois', 'friche', 'autre'].includes(sc.stockHydro)) {
      add(h, as('Bassin de décantation', hours(vol * (T.hydrocurage?.bassin?.volumeFacteur ?? 1), 'bassin')));
      // Remise à plat de la parcelle de stockage : même temps que la création du bassin
      add(h, as('Remise à plat de la parcelle', hours(vol * (T.hydrocurage?.bassin?.volumeFacteur ?? 1), 'bassin')));
    }
    if (sc.destH === 'evacuation') add(h, as('Camion', rot(vol)));
  }
  if (sc.works.includes('curage') && !both) {
    const vol = sc.pond * 10000 * ((sc.profVase ?? 50) / 100) * ((sc.pctCurage ?? 100) / 100);
    add(h, as('Curage mécanique', hours(vol, 'curage')));
    if (sc.destC === 'evacuation' || sc.destC === 'valorisation') add(h, as('Camion', rot(vol)));
  }
  const mid = (h.min + h.max) / 2;
  return { heuresMin: h.min, heuresMax: h.max, heures: mid, joursMin: h.min / j, joursMax: h.max / j, jours: mid / j, heuresJour: j, rates: usedRates, parts };
}
const AUDIT_SVC_LABEL = { faucardage: 'Faucardage', 'broyage-forestier': 'Broyage forestier', 'broyage-roseaux': 'Broyage de roseaux', berges: 'Défenses de berges', hydrocurage: 'Hydrocurage', curage: 'Curage mécanique' };
const AUDIT_UNIT = { faucardage: '€/ha', 'broyage-forestier': '€/ha', 'broyage-roseaux': '€/ha', berges: '€/ml', hydrocurage: '€/m³', curage: '€/m³' };
const AUDIT_LEAF_LABEL = { base: 'prix de la prestation', evacuation: 'supplément évacuation', enrochement: 'enrochement', palplanche: 'palplanches', gabion: 'gabions', vegetal: 'génie végétal', retalutage: 'reprofilage à la pelle', conseil: '« je ne sais pas »' };
// ── CORRECTIONS DE LA GRILLE (audit, décembre 2026) ──
// Politique de prix voulue par Jordan : le particulier est la référence « attractive » (prix TTC) ;
// le pro paie davantage, pas seulement la TVA : prix pro HT ≥ prix particulier TTC + 12 % (≈ +35 % hors taxes).
// On ne baisse jamais un prix pro déjà au-dessus de ce plancher. Collectivité = pro + 10 %. Association = pro (prix HT).
const PRO_SUR_PART_TTC = 1.12;
const COLL_SUR_PRO = 1.10;
const arrondiPrix = v => v < 20 ? Math.round(v * 2) / 2 : v < 100 ? Math.round(v) : v < 1000 ? Math.round(v / 5) * 5 : Math.round(v / 100) * 100;
function buildCorrections(T) {
  const out = [];
  const C = (group, path, value, work, what, unit, who) => out.push({ group, path, value, work, what, unit, who });
  const rg = (a, b) => ({ min: a, max: b });
  const get = path => path.split('.').reduce((o, k) => o?.[k], T);
  const P = { professionnel: 'Professionnel (HT)', collectivite: 'Collectivité (HT)', particulier: 'Particulier (TTC)', association: 'Association (HT, comme un pro)' };
  // Règle pro / collectivité / association à partir d'un prix particulier TTC
  const regle = (group, svc, leaf, part, work, what, unit) => {
    const cur = get(`${svc}.professionnel.${leaf}`) || {};
    const pro = rg(arrondiPrix(Math.max(cur.max > 0 ? cur.min : 0, part.min * PRO_SUR_PART_TTC)), arrondiPrix(Math.max(cur.max > 0 ? cur.max : 0, part.max * PRO_SUR_PART_TTC)));
    const curC = get(`${svc}.collectivite.${leaf}`) || {};
    const coll = rg(arrondiPrix(Math.max(curC.max > 0 ? curC.min : 0, pro.min * COLL_SUR_PRO)), arrondiPrix(Math.max(curC.max > 0 ? curC.max : 0, pro.max * COLL_SUR_PRO)));
    C(group, `${svc}.professionnel.${leaf}`, pro, work, what, unit, P.professionnel);
    C(group, `${svc}.collectivite.${leaf}`, coll, work, what, unit, P.collectivite);
    C(group, `${svc}.association.${leaf}`, pro, work, what, unit, P.association);
  };
  const partOf = (svc, leaf) => get(`${svc}.particulier.${leaf}`);
  // 1. Prix pros : défenses de berges avec fournitures (les autres travaux sont au temps passé, voir « Prix de journée »)
  ['enrochement', 'palplanche', 'gabion', 'vegetal', 'conseil'].forEach(k => {
    const pa = partOf('berges', k); if (pa?.max > 0) regle('pros', 'berges', k, pa, 'Défenses de berges', { enrochement: 'enrochement', palplanche: 'palplanches', gabion: 'gabions', vegetal: 'génie végétal', conseil: '« je ne sais pas »' }[k], '€/ml');
  });
  // 2. Rendement réel du curage à la pelle (le prix en découle, au temps passé)
  C('pelle', 'temps.rendements.curage', { jourMin: 300, jourMax: 600, mode: 'fourchette' }, 'Curage mécanique', 'rendement à la pelle', 'm³/jour', 'Temps de travail');
  // 2 bis. Mobilisation : 400–900 € par machine (la distance est facturée à part, au-delà de 50 km de route)
  [['hydrocurage', 'Curage par aspiration'], ['curage', 'Curage mécanique'], ['faucardage', 'Faucardage'], ['broyage-roseaux', 'Broyage de roseaux'],
   ['broyage-forestier', 'Broyage forestier'], ['berges', 'Défenses de berges']].forEach(([svc, w]) => C('mobil', `${svc}.mobilisation`, rg(400, 900), w, 'mobilisation du matériel', '€', 'Tous les profils (HT)'));
  C('mobil', 'hydrocurage.bassin.mobilisation', rg(400, 900), 'Curage par aspiration', 'mobilisation de la pelle (bassin de décantation)', '€', 'Tous les profils (HT)');
  // 3. Prix de journée : particulier 750–2 000 € TTC (fourchette large pour ne pas surprendre), pro au-dessus
  C('journee', 'journee.particulier', rg(750, 2000), 'Prix de journée', 'particulier', '€/jour', 'Particulier (TTC)');
  C('journee', 'journee.professionnel', rg(1000, 2700), 'Prix de journée', 'professionnel', '€/jour', 'Professionnel (HT)');
  C('journee', 'journee.collectivite', rg(1100, 3000), 'Prix de journée', 'collectivité', '€/jour', 'Collectivité (HT)');
  C('journee', 'journee.association', rg(1000, 2700), 'Prix de journée', 'association', '€/jour', 'Association (HT)');
  // 4. Coûts annexes : évacuation, tarif pelle, déplacement
  const ev = rg(25, 40);
  ['hydrocurage', 'curage'].forEach(svc => {
    const w = svc === 'curage' ? 'Curage mécanique' : 'Hydrocurage';
    C('annexes', `${svc}.particulier.evacuation`, ev, w, 'supplément évacuation', '€/m³', P.particulier);
    C('annexes', `${svc}.professionnel.evacuation`, rg(28, 45), w, 'supplément évacuation', '€/m³', P.professionnel);
    C('annexes', `${svc}.association.evacuation`, rg(28, 45), w, 'supplément évacuation', '€/m³', P.association);
    C('annexes', `${svc}.collectivite.evacuation`, rg(31, 49.5), w, 'supplément évacuation', '€/m³', P.collectivite);
  });
  C('annexes', 'export.tauxHoraire', rg(100, 125), 'Export des matières', 'pelle et chauffeur', '€/h', 'Tous les profils (HT)');
  C('annexes', 'temps.tauxHoraire', rg(100, 125), 'Faucardage', 'mise à l’eau sur un étang de plus', '€/h', 'Tous les profils (HT)');
  C('annexes', 'deplacement.tarifKm', rg(3.5, 5), 'Déplacement', 'par km facturé (aller et retour déjà comptés)', '€/km', 'Tous les profils (HT)');
  return out;
}
const AUDIT_GROUPS = [
  { key: 'pros', title: '💼 Défenses de berges : prix pros plus élevés', why: 'Enrochement, palplanches, gabions, génie végétal (fournitures comprises, prix au mètre) : un pro paie au moins le prix particulier TTC + 12 %. Collectivité = pro + 10 %, association = pro. Aucun prix pro n’est baissé.' },
  { key: 'pelle', title: '🏗️ Rendement du curage à la pelle', why: 'Ton rendement réel : 300 à 600 m³ par jour (au lieu de 150–500). Le prix du curage à la pelle est maintenant calculé au temps passé : ce rendement fixe le nombre de jours facturés.' },
  { key: 'mobil', title: '🚛 Mobilisation : 400 – 900 €', why: 'La mobilisation (chargement, porte-engins, installation) allait de 800 à 3 000 € : jusqu’à 80 % du prix d’un petit chantier. Nouveau : 400 – 900 € HT par machine. Sur un chantier éloigné, le déplacement s’ajoute automatiquement au-delà de 50 km de route (3,5 – 5 €/km, aller et retour).' },
  { key: 'journee', title: '📅 Prix de journée : particulier 750 – 2 000 € TTC', why: 'Le prix bas part de 750 € la journée et le prix haut monte jusqu’à 2 000 €, pour ne pas surprendre si le chantier s’avère plus long ou plus difficile. Pro : 1 000 – 2 700 € HT, collectivité 1 100 – 3 000 € HT, association = pro : même fourchette large, toujours au-dessus du particulier.' },
  { key: 'annexes', title: '🚚 Coûts annexes', why: 'Évacuation de la vase : 25–40 €/m³ TTC, pour couvrir camions et dépôt. Un seul tarif pelle : 100–125 €/h. Déplacement : 3,5–5 €/km (l’aller et le retour sont déjà comptés).' },
];
function auditProposals(T) {
  const get = path => path.split('.').reduce((o, k) => o?.[k], T);
  // Fourchette de prix {min,max} ou de rendement {jourMin,jourMax}
  const lo = v => v.min ?? v.jourMin, hi = v => v.max ?? v.jourMax;
  const n2 = x => String(Math.round((Number(x) || 0) * 100) / 100).replace('.', ',');
  const txt = v => (v && typeof v === 'object') ? `${n2(lo(v))} – ${n2(hi(v))}` : n2(v);
  const same = (a, b) => (a && typeof a === 'object' && b && typeof b === 'object') ? Math.abs(lo(a) - lo(b)) < 1e-6 && Math.abs(hi(a) - hi(b)) < 1e-6 : a === b;
  const items = buildCorrections(T).filter(c => !same(get(c.path), c.value)).map(c => {
    const cur = get(c.path);
    return { group: c.group, path: c.path, proposed: c.value, curTxt: cur === undefined ? 'non réglé' : txt(cur), newTxt: txt(c.value),
      work: c.work, what: c.what, unit: c.unit, who: c.who };
  });
  return AUDIT_GROUPS.map(g => ({ key: g.key, title: g.title, why: g.why, items: items.filter(it => it.group === g.key) })).filter(g => g.items.length);
}
async function runAudit() {
  const status = document.getElementById('audit-status');
  const out = document.getElementById('audit-results');
  const btn = document.getElementById('btn-audit-run');
  btn.disabled = true; status.textContent = 'Chargement de l’outil d’estimation…'; out.innerHTML = '';
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden;';
  frame.src = 'estimation.html';
  document.body.appendChild(frame);
  try {
    await new Promise((res, rej) => { frame.onload = res; setTimeout(() => rej(new Error('délai dépassé')), 20000); });
    await new Promise(r => setTimeout(r, 2000));
    const w = frame.contentWindow;
    const run = w.eval('(' + AUDIT_RUNNER + ')');
    const scen = auditScenarios();
    status.textContent = `${scen.length} scénarios calculés…`;
    const results = scen.map(sc => { try { return run(sc); } catch (e) { return { name: sc.name, profile: sc.profile, error: String(e) }; } });
    const T = JSON.parse(JSON.stringify(w.eval('TARIFS')));
    const props = auditProposals(T);
    // Temps de travail : tarifs enregistrés lus directement (pas la copie de l'iframe, qui peut ne pas être chargée)
    let Ttemps = deepMerge(TARIFS_DEFAULTS, {});
    try { const snap = await db.collection('config').doc('tarifs').get(); if (snap.exists) Ttemps = deepMerge(TARIFS_DEFAULTS, snap.data()); } catch (e) { console.error('[Audit] lecture tarifs :', e); }
    results.forEach((r, i) => { r.sc = scen[i]; if (!r.error) r.time = auditTime(scen[i], Ttemps); });
    const alerts = [];
    const zeros = results.filter(r => r.lines && r.lines.some(l => /Gratuit/.test(l.val) && !/Diagnostic/.test(l.label)));
    if (zeros.length) alerts.push(`${zeros.length} scénario(s) avec une ligne gratuite (à vérifier).`);
    const byName = {};
    results.forEach(r => { (byName[r.name] = byName[r.name] || {})[r.profile] = r; });
    const samePro = Object.values(byName).filter(g => g.particulier && g.professionnel && g.particulier.min === g.professionnel.min && g.particulier.max === g.professionnel.max).length;
    if (samePro) alerts.push(`Particulier et professionnel identiques dans ${samePro} scénario(s) sur ${Object.keys(byName).length}.`);
    status.textContent = `Audit terminé : ${results.length} calculs, ${results.filter(r => r.error).length} erreur(s).`;
    out.innerHTML = renderAuditView(results, props, alerts, Ttemps);
    wireAuditView(out);
    window._auditProps = props;
  } catch (err) {
    status.textContent = 'Audit impossible : ' + (err.message || err);
  } finally {
    frame.remove();
    btn.disabled = false;
  }
}
async function applyAuditProposals() {
  const props = window._auditProps || [];
  const chosen = Array.from(document.querySelectorAll('.audit-prop:checked')).map(c => props[+c.dataset.i]).filter(Boolean);
  if (!chosen.length) return;
  const update = {};
  chosen.forEach(g => g.items.forEach(it => { update[it.path] = it.proposed; }));
  const status = document.getElementById('audit-status');
  try {
    await db.collection('config').doc('tarifs').update(update);
    // Met aussi à jour le formulaire et la base locale, sinon l'enregistrement suivant écraserait l'audit
    const nested = {};
    Object.keys(update).forEach(path => {
      const ks = path.split('.'); let o = nested;
      ks.slice(0, -1).forEach(k => { if (!isPlainObj(o[k])) o[k] = {}; o = o[k]; });
      o[ks[ks.length - 1]] = update[path];
    });
    tarifsBase = deepMerge(tarifsBase || {}, nested);
    refreshTarifFields(nested, new Set(Object.keys(update)));
    status.textContent = `✓ ${chosen.length} décision(s) enregistrée(s) (${Object.keys(update).length} prix mis à jour). Les prochaines estimations les utilisent.`;
    document.getElementById('audit-results').innerHTML = '';
  } catch (err) {
    status.textContent = 'Enregistrement impossible : ' + (err.message || err);
  }
}


// ── AFFICHAGE VISUEL DE L'AUDIT ───────────────────────────────
const AUDIT_FAM = [
  { key: 'faucardage', label: 'Faucardage', color: '#2563eb', test: n => /^Faucardage/.test(n) },
  { key: 'forestier', label: 'Broyage forestier', color: '#92400e', test: n => /^Broyage forestier/.test(n) },
  { key: 'roseaux', label: 'Roseaux', color: '#4E7D68', test: n => /^Broyage roseaux/.test(n) },
  { key: 'berges', label: 'Berges', color: '#8DBBA5', test: n => /^Berges/.test(n) },
  { key: 'hydro', label: 'Hydrocurage', color: '#4E7D68', test: n => /^Hydrocurage/.test(n) },
  { key: 'curage', label: 'Curage', color: '#4E7D68', test: n => /^Curage/.test(n) },
  { key: 'marais', label: 'Combiné marais', color: '#7c3aed', test: n => /^Marais/.test(n) },
];
const AUDIT_PROF_LABEL = { particulier: 'Particulier', professionnel: 'Professionnel', collectivite: 'Collectivité', association: 'Association' };
const famOf = n => AUDIT_FAM.find(f => f.test(n)) || { key: 'autre', label: 'Autre', color: '#6b7280' };
// Une valeur, ou une fourchette si mini et maxi diffèrent
function auditRange(a, b, f) { return Math.abs(a - b) < 0.05 ? f((a + b) / 2) : f(a) + ' – ' + f(b); }
// Rendements utilisés pour le calcul de temps, lisibles (ex. « Faucardage sans ramassage 0,5 ha/jour »)
function auditRatesTxt(rates) {
  const f = n => (Math.round(n * 100) / 100).toString().replace('.', ',');
  const parts = Object.entries(rates || {}).map(([k, v]) => {
    const rl = RENDEMENT_LIST.find(x => x.key === k);
    const name = rl ? rl.label : k;
    const val = Math.abs(v.mn - v.mx) < 1e-9 ? f(v.mn) : f(v.mn) + ' à ' + f(v.mx);
    return `${name} ${val} ${rl ? rl.unit : ''}/jour`;
  });
  return parts.length ? parts.join(' · ') : '—';
}
function auditEur(x) { return Math.round(x).toLocaleString('fr-FR') + ' €'; }
function fmtAuditH(h) { return h >= 10 ? Math.round(h) + ' h' : (Math.round(h * 10) / 10).toString().replace('.', ',') + ' h'; }
// ── SYNTHÈSE COMMENTÉE : rentabilité par travail et par taille de chantier ──
// Tout est ramené hors taxes. « Travaux seuls » = prix sans mobilisation, déplacement, transport ni dépôt,
// divisé par le temps machine : c'est ce qu'il faut comparer au tarif pelle. « Tout compris » = prix total par jour sur place.
const SYN_FAM = [
  { key: 'faucardage', label: '🌿 Faucardage', unit: 'ha', q: sc => sc.faucHa, cuts: [0.3, 1], surPlace: sc => sc.fexp === 'sur-place' },
  { key: 'roseaux', label: '🌾 Broyage de roseaux', unit: 'ha', q: sc => sc.roseaux, cuts: [0.3, 1], surPlace: sc => sc.sortie === 'broyage' },
  { key: 'forestier', label: '🌲 Broyage forestier', unit: 'ha', q: sc => sc.forest, cuts: [0.3, 1], surPlace: () => true },
  { key: 'berges', label: '🪨 Défenses de berges', unit: 'ml', q: sc => sc.lg, cuts: [50, 200], surPlace: () => true, materiaux: true },
  { key: 'hydro', label: '💧 Curage par aspiration', unit: 'm³', q: sc => sc.pond * 10000 * (sc.depth || 50) / 100, cuts: [400, 1500], surPlace: sc => sc.destH === 'sur-place' },
  { key: 'curage', label: '🏗️ Curage mécanique', unit: 'm³', q: sc => sc.pond * 10000 * ((sc.profVase ?? 50) / 100) * ((sc.pctCurage ?? 100) / 100), cuts: [400, 1500], surPlace: sc => sc.destC === 'sur-place' },
];
function auditSynthesisHtml(ok, T) {
  const tx = (T?.temps?.tauxHoraire) || (T?.hydrocurage?.bassin?.tauxPelleH) || { min: 100, max: 125 };
  const R = { min: tx.min || 100, max: tx.max || 125 };
  const eur = x => Math.round(x).toLocaleString('fr-FR') + ' €';
  const ht = r => r.profile === 'particulier' ? 1 / 1.2 : 1;
  const nums = v => { if (/Gratuit|Incluse|devis/i.test(v)) return [0, 0]; const n = (String(v).replace(/[\s\u00a0\u202f]/g, '').match(/\d+(?:[.,]\d+)?/g) || []).map(x => Number(x.replace(',', '.'))); return n.length > 1 ? [n[0], n[1]] : n.length ? [n[0], n[0]] : [0, 0]; };
  const isAnnexe = l => /^Mobilisation|^Déplacement|^Transport|^Dépôt|Sac filtrant/.test(l.label);
  const isMob = l => /^Mobilisation|^Déplacement/.test(l.label);
  const med = a => { const b = a.filter(x => isFinite(x)).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : NaN; };
  const LV = { ok: 0, warn: 1, bad: 2 };
  const hJ0 = T?.temps?.heuresJour || 7;
  const cards = [];
  SYN_FAM.forEach(F => {
    const xs = ok.filter(r => r.sc && r.time && famOf(r.name).key === F.key && r.sc.works.length === 1 && !r.sc.km);
    if (!xs.length) return;
    const core = xs.filter(r => F.surPlace(r.sc));
    const k = F.materiaux ? 2 : 1;   // berges : fournitures comprises dans le prix
    const healthy = { lo: 0.8 * R.min, hi: 2.5 * R.max * k };
    // Travaux seuls (cas sans export) : €/h hors taxes, chantier rapide → chantier lent
    const rate = prof => {
      const fast = [], slow = [], worst = [];
      core.filter(r => r.profile === prof).forEach(r => {
        const w = r.lines.filter(l => !isAnnexe(l)).reduce((s, l) => { const [a, z] = nums(l.val); return [s[0] + a, s[1] + z]; }, [0, 0]).map(v => v * ht(r));
        const h = r.time; if (!(h.heuresMin > 0)) return;
        fast.push(w[0] / h.heuresMin); slow.push(w[1] / h.heuresMax); worst.push(w[0] / h.heuresMax);
      });
      const a = med(fast), b = med(slow);
      return { lo: Math.min(a, b), hi: Math.max(a, b), worst: med(worst) };
    };
    const part = rate('particulier'), pro = rate('professionnel');
    const top = Math.max(part.hi || 0, pro.hi || 0);
    // Verdict du travail (taux horaire)
    const fam = []; let level = 'ok';
    const up = l => { if (LV[l] > LV[level]) level = l; };
    // Travaux au temps passé : le prix suit le prix de journée ; le risque vient de l'écart de rendement
    const DAYKEY = { hydro: 'hydro', curage: 'curage', faucardage: 'faucSans', roseaux: 'broyageSans', forestier: 'forestier' };
    const J = T?.journee, dayMode = J && J.actif !== false && DAYKEY[F.key];
    if (dayMode) {
      const r = (T.temps?.rendements || {})[DAYKEY[F.key]] || {};
      const a = r.jourMin, b = r.jourMax > 0 ? r.jourMax : r.jourMin, mid = (a + b) / 2;
      const jp = J.particulier || {}, jr = J.professionnel || {};
      fam.push(`📅 Prix au temps passé : journée particulier ${eur(jp.min)} – ${eur(jp.max)} TTC, pro ${eur(jr.min)} – ${eur(jr.max)} HT, rendement moyen ${String(Math.round(mid * 100) / 100).replace('.', ',')} ${F.unit}/jour.`);
      if (a > 0 && b / a >= 2) {
        fam.push(`🟠 Ta fourchette de rendement est large (${String(a).replace('.', ',')} à ${String(b).replace('.', ',')} ${F.unit}/jour). Le prix se cale sur le rendement moyen : si le chantier avance au rythme le plus lent, une journée ne rapporte plus que ${eur(jp.min / 1.2 * a / mid)} HT (particulier) à ${eur(jr.min * a / mid)} HT (pro). Resserre la fourchette si tu peux.`);
        up('warn');
      } else fam.push('✅ Prix cohérent avec ton prix de journée.');
    } else {
    if (part.worst < healthy.lo) { fam.push(`Particulier trop bas si le chantier traîne : ${eur(part.worst)}/h au pire.`); up('bad'); }
    if (pro.worst < healthy.lo * 1.2) { fam.push(`Pro peu rentable si le chantier traîne : ${eur(pro.worst)}/h au pire.`); up('bad'); }
    if (isFinite(pro.lo) && isFinite(part.lo) && pro.lo < part.lo) { fam.push('Le pro paie moins que le particulier à l’heure : prix pro à remonter.'); up('bad'); }
    if (top > 4 * R.max * k) { fam.push(`Très cher par rapport au temps passé (jusqu’à ${eur(top)}/h) : rendement trop prudent ou prix élevé.`); up('warn'); }
    else if (top > healthy.hi) { fam.push(`Au-dessus de la zone saine sur les chantiers rapides (${eur(top)}/h) : marge confortable, un dégressif sur les gros volumes resterait rentable.`); up('warn'); }
    if (!fam.length) fam.push(`Taux horaire dans la zone saine par rapport à ton tarif pelle (${R.min}–${R.max} €/h).`);
    }
    if (F.materiaux) fam.push('Fournitures (pierre, bois, gabions) comprises dans le prix : un taux horaire plus élevé est normal.');
    // Jauge en € par journée de travail (7 h), hors mobilisation et frais annexes
    const hJ = T?.temps?.heuresJour || 7;
    let dPart = { lo: part.lo * hJ, hi: part.hi * hJ }, dPro = { lo: pro.lo * hJ, hi: pro.hi * hJ };
    if (dayMode) {
      // Prix calé sur le rendement moyen : la journée rapporte moins si le chantier avance au plus lent, plus s'il avance au plus vite
      const r = (T.temps?.rendements || {})[DAYKEY[F.key]] || {};
      const a = r.jourMin, b = r.jourMax > 0 ? r.jourMax : r.jourMin, mid = (a + b) / 2;
      const jp = J.particulier || {}, jr = J.professionnel || {};
      dPart = { lo: jp.min / 1.2 * a / mid, hi: jp.max / 1.2 * b / mid };
      dPro = { lo: jr.min * a / mid, hi: jr.max * b / mid };
    }
    const dHealthy = { lo: hJ * R.min, hi: Math.max(hJ * R.max * 2.5, (J?.professionnel?.max || 0) * 1.1) * k };
    const scale = Math.max(1500, Math.ceil(Math.max(dPart.hi || 0, dPro.hi || 0, dHealthy.hi) * 1.1 / 500) * 500);
    const pc = v => Math.max(0, Math.min(100, v / scale * 100));
    const bar = (lbl, o, cls) => isFinite(o.lo) ? `<div class="sg-row"><span class="sg-lbl">${lbl}</span><div class="sg-track">
        <i class="sg-zone" style="left:${pc(dHealthy.lo)}%;width:${pc(dHealthy.hi) - pc(dHealthy.lo)}%"></i>
        <i class="sg-ref" style="left:${pc(hJ * R.min)}%;width:${Math.max(0.6, pc(hJ * R.max) - pc(hJ * R.min))}%"></i>
        <b class="sg-val ${cls}" style="left:${pc(o.lo)}%;width:${Math.max(1.2, pc(o.hi) - pc(o.lo))}%"></b></div>
        <span class="sg-num">${eur(o.lo)} – ${eur(o.hi)}<small>/jour HT</small></span></div>` : '';
    // Tuiles petit / moyen / gros chantier
    const bucketOf = r => { const q = F.q(r.sc); return q < F.cuts[0] ? 0 : q < F.cuts[1] ? 1 : 2; };
    const fq = v => F.unit === 'ha' ? (v < 1 ? Math.round(v * 10000).toLocaleString('fr-FR') + ' m²' : String(Math.round(v * 100) / 100).replace('.', ',') + ' ha') : Math.round(v).toLocaleString('fr-FR') + ' ' + F.unit;
    const tiles = [0, 1, 2].map(b => {
      const all = xs.filter(r => bucketOf(r) === b);
      if (!all.length) return '';
      const base = all.filter(r => F.surPlace(r.sc)).length ? all.filter(r => F.surPlace(r.sc)) : all;
      const mobShare = med(base.map(r => { const t = (r.min + r.max) / 2; const m = r.lines.filter(isMob).reduce((s, l) => { const [a, z] = nums(l.val); return s + (a + z) / 2; }, 0); return t > 0 ? m / t : 0; }));
      const hours = med(base.map(r => r.time.heures));
      const totMin = med(base.map(r => r.min * ht(r))), totMax = med(base.map(r => r.max * ht(r)));
      const perDay = med(base.map(r => (r.min + r.max) / 2 * ht(r) / Math.max(r.time.jours, 0.5)));
      const qs = base.map(r => F.q(r.sc)); const qa = Math.min(...qs), qb = Math.max(...qs);
      const notes = []; let tl = 'ok';
      if (mobShare > 0.5) { notes.push(`🚛 La mobilisation fait ${Math.round(mobShare * 100)} % du prix : normal sur un petit chantier, c’est elle qui fait le prix.`); tl = 'warn'; }
      if (b === 0 && totMin < 7 * R.min) { notes.push(`🔻 Prix bas (${eur(totMin)}) sous une journée de pelle (${eur(7 * R.min)}) : peu rentable de déplacer une machine.`); tl = 'warn'; }
      if (b === 2 && !dayMode && top > healthy.hi) notes.push('📉 Gros volume : pense à un prix dégressif pour rester compétitif.');
      if (!notes.length) notes.push('✅ Rien à signaler.');
      return `<div class="st st-${tl}"><div class="st-h">${['Petit', 'Moyen', 'Gros'][b]} chantier<small>${qa === qb ? fq(qa) : fq(qa) + ' – ' + fq(qb)}</small></div>
        <div class="st-kpis"><div><b>${fmtAuditH(hours)}</b><span>de travail</span></div><div><b>${eur(totMin)} – ${eur(totMax)}</b><span>prix HT (mobilisation comprise)</span></div><div><b>${Math.round(mobShare * 100)} %</b><span>dont mobilisation</span></div></div>
        <ul>${notes.map(n => `<li>${n}</li>`).join('')}</ul></div>`;
    }).join('');
    const badge = { ok: ['✅', 'Cohérent'], warn: ['🟠', 'À surveiller'], bad: ['🔴', 'À corriger'] }[level];
    cards.push(`<div class="sc sc-${level}"><div class="sc-h"><span class="sc-t">${F.label}</span><span class="sc-b">${badge[0]} ${badge[1]}</span></div>
      <ul class="sc-v">${fam.map(t => `<li>${t}</li>`).join('')}</ul>
      <div class="sg"><div class="sg-cap">Ce que rapporte une journée de travail (hors mobilisation et frais annexes)${dayMode ? ', du chantier qui avance au plus lent à celui qui avance au plus vite' : ''}</div>
        ${bar('Particulier', dPart, 'sg-part')}${bar('Pro', dPro, 'sg-pro')}
        <div class="sg-leg"><span><i class="sg-zone"></i> zone saine (${eur(dHealthy.lo)} – ${eur(dHealthy.hi)}/jour)</span><span><i class="sg-ref"></i> une journée de pelle (${eur(hJ * R.min)} – ${eur(hJ * R.max)})</span><span><i class="sg-part"></i> particulier</span><span><i class="sg-pro"></i> pro</span></div></div>
      <div class="sts">${tiles}</div></div>`);
  });
  return `<div class="au-h">Synthèse commentée : rentabilité par travail</div>
    <details class="syn-help"><summary>Comment lire ces cartes</summary>
      <p>Tous les montants sont <b>hors taxes</b> (les prix particuliers sont ramenés HT). La <b>jauge</b> montre ce que rapporte <b>une journée de travail</b> (travaux seuls, sans mobilisation, déplacement, transport ni dépôt). Pour les travaux au temps passé, le prix se cale sur ton rendement moyen : la barre va du chantier qui avance au plus lent (la journée rapporte moins) à celui qui avance au plus vite. La <b>zone saine</b> part d’une journée de pelle (${hJ0 * R.min} €) : en dessous tu perds de l’argent.</p>
      <p>Les <b>tuiles</b> donnent, par taille de chantier, le temps de travail, le prix total HT (mobilisation comprise) et la part de la mobilisation. Sur un petit chantier, la mobilisation (chargement, porte-engins, installation) pèse lourd alors que le travail ne dure que quelques heures : c’est normal, c’est elle qui fait le prix.</p>
    </details>
    <div class="scs">${cards.join('')}</div>`;
}
function renderAuditView(results, props, alerts, T) {
  const ok = results.filter(r => !r.error);
  const famMax = {};
  ok.forEach(r => { const f = famOf(r.name).key; famMax[f] = Math.max(famMax[f] || 0, r.max); });
  const camionsOf = r => { const l = (r.lines || []).find(x => /camion/.test(x.label)); return l ? l.label.replace(/^Transport : /, '') : ''; };
  const cards = results.map(r => {
    const f = famOf(r.name);
    if (r.error) return `<div class="au-card" data-fam="${f.key}" data-prof="${r.profile}"><div class="au-top"><b>${esc(r.name)}</b></div><div class="au-err">${esc(r.error)}</div></div>`;
    const max = famMax[f.key] || 1;
    const left = (r.min / max) * 100, width = Math.max(1.5, ((r.max - r.min) / max) * 100);
    const gratuit = (r.lines || []).some(l => /Gratuit/.test(l.val) && !/Diagnostic/.test(l.label));
    const cam = camionsOf(r);
    return `<div class="au-card" data-fam="${f.key}" data-prof="${r.profile}" style="--c:${f.color};">
      <div class="au-top"><b>${esc(r.name)}</b><span class="au-prof">${AUDIT_PROF_LABEL[r.profile] || r.profile}</span></div>
      <div class="au-track"><div class="au-range" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%;"></div></div>
      <div class="au-amt">${auditEur(r.min)} <span>à</span> ${auditEur(r.max)}</div>
      ${r.time ? `<div class="au-time">⏱ ${auditRange(r.time.heuresMin, r.time.heuresMax, fmtAuditH)} · ${auditRange(r.time.joursMin, r.time.joursMax, x => x.toFixed(1).replace('.', ',') + ' j')} · <b>${r.time.jours < 1 ? auditEur((r.min + r.max) / 2 / Math.max(r.time.heures, 0.01)) + '/h' : auditEur((r.min + r.max) / 2 / r.time.jours) + '/jour'}</b></div><div style="font-size:.7rem;color:var(--gray-600);margin-top:.2rem;">Rendement utilisé : ${auditRatesTxt(r.time.rates)}</div>` : ''}
      ${cam ? `<div class="au-badge">🚚 ${esc(cam)}</div>` : ''}
      ${gratuit ? `<div class="au-warn">⚠ Ligne gratuite</div>` : ''}
      <ul class="au-lines">${(r.lines || []).map(l => `<li><span>${esc(l.label)}</span><b class="${/Gratuit/.test(l.val) ? 'au-zero' : ''}">${esc(l.val)}</b></li>`).join('')}</ul>
    </div>`;
  }).join('');
  const famBtns = [['all', 'Tous']].concat(AUDIT_FAM.map(f => [f.key, f.label])).map(([k, l]) => `<button type="button" class="au-fbtn${k === 'all' ? ' on' : ''}" data-fam="${k}">${l}</button>`).join('');
  const propCards = props.length ? props.map((g, i) => `
      <label class="au-prop"><input type="checkbox" class="audit-prop" data-i="${i}" checked>
        <div class="au-pbody">
          <div class="au-ptitle">${esc(g.title)}</div>
          <div class="au-why">${esc(g.why)}</div>
          <details class="au-det" onclick="event.stopPropagation()"><summary>Voir le détail (${g.items.length} prix)</summary>
            ${g.items.map(it => `<div class="au-ba"><span>${esc(it.work)} · ${esc(it.what)} · <em>${esc(it.who)}</em></span>
              <span class="au-before">${esc(it.curTxt)}</span><span class="au-arrow">→</span><span class="au-after">${esc(it.newTxt)} ${esc(it.unit)}</span></div>`).join('')}
          </details>
        </div>
      </label>`).join('') : '<p class="au-muted">Aucune proposition chiffrée à ce stade.</p>';
  return `<div class="au-wrap">
    <style>
      .au-wrap{font-size:.85rem;color:var(--gray-800)} .au-kpis{display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.7rem}
      .au-kpi{flex:1 1 130px;background:#fff;border:1px solid var(--gray-200);border-radius:10px;padding:.55rem .7rem}
      .au-kpi b{display:block;font-size:1.2rem;color:#2F4A3F} .au-kpi span{color:var(--gray-500);font-size:.75rem}
      .au-alert{background:#fef3c7;color:#92400e;border-radius:8px;padding:.45rem .65rem;margin-bottom:.4rem}
      .au-fbar{display:flex;gap:.35rem;flex-wrap:wrap;margin:.6rem 0} .au-fbtn{border:1px solid var(--gray-300);background:#fff;border-radius:999px;padding:.2rem .65rem;font-size:.78rem;cursor:pointer}
      .au-fbtn.on{background:#2F4A3F;color:#fff;border-color:#2F4A3F}
      .au-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:.6rem}
      .au-card{background:#fff;border:1px solid var(--gray-200);border-top:4px solid var(--c,#6b7280);border-radius:10px;padding:.55rem .6rem}
      .au-card[hidden]{display:none} .au-top{display:flex;justify-content:space-between;gap:.4rem;align-items:flex-start;margin-bottom:.35rem;line-height:1.25}
      .au-prof{font-size:.68rem;background:var(--gray-100);border-radius:999px;padding:.1rem .45rem;white-space:nowrap;color:var(--gray-600)}
      .au-track{height:8px;background:var(--gray-100);border-radius:4px;position:relative;margin:.25rem 0 .3rem}
      .au-range{position:absolute;top:0;height:8px;border-radius:4px;background:var(--c,#6b7280);opacity:.85}
      .au-amt{font-weight:800;font-size:.95rem;color:var(--gray-800)} .au-amt span{font-weight:400;color:var(--gray-500);font-size:.75rem}
      .au-badge{display:inline-block;margin-top:.3rem;font-size:.74rem;background:#E9EFEB;color:#3A5B4D;border-radius:6px;padding:.12rem .4rem}
      .au-warn{margin-top:.3rem;font-size:.74rem;color:#b45309;font-weight:700}
      .au-lines{list-style:none;margin:.45rem 0 0;padding:.35rem 0 0;border-top:1px dashed var(--gray-200);font-size:.74rem}
      .au-lines li{display:flex;justify-content:space-between;gap:.5rem;padding:.12rem 0;color:var(--gray-600)} .au-lines b{color:var(--gray-800);white-space:nowrap}
      .au-zero{color:#b91c1c !important} .au-err{color:#b91c1c;font-size:.78rem}
      .au-props{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:.5rem}
      .au-det{margin-top:.35rem;font-size:.78rem} .au-det summary{cursor:pointer;color:#3A5B4D;font-weight:600} .au-det .au-ba{display:flex;flex-wrap:wrap;gap:.35rem;align-items:center;margin:.2rem 0}
      .au-prop{display:flex;gap:.55rem;background:#fff;border:1px solid var(--gray-200);border-radius:10px;padding:.55rem .65rem;cursor:pointer}
      .au-ba{margin:.3rem 0;display:flex;align-items:center;gap:.4rem;flex-wrap:wrap;font-weight:700} .au-before{color:#b91c1c;font-weight:600} .au-after{color:#3A5B4D} .au-arrow{color:var(--gray-500)}
      .au-pbody{flex:1} .au-ptitle{font-weight:800;font-size:.92rem} .au-pwho{font-size:.78rem;color:var(--gray-600);margin-top:.15rem}
      .au-pct{background:#fee2e2;color:#991b1b;border-radius:6px;padding:.05rem .4rem;font-size:.75rem} .au-path{font-size:.68rem;color:var(--gray-400);margin-top:.25rem;font-family:monospace}
      .au-why{color:var(--gray-500);font-size:.74rem;line-height:1.35} .au-muted{color:var(--gray-500)}
      .au-note{background:#f8fafc;border:1px solid var(--gray-200);border-radius:10px;padding:.6rem .75rem;margin-top:.7rem;font-size:.8rem;color:var(--gray-600)}
      .au-h{font-size:.95rem;font-weight:800;margin:.9rem 0 .4rem;color:var(--gray-800)}
      .au-time{margin-top:.3rem;font-size:.76rem;color:#1e3a8a;background:#eff6ff;border-radius:6px;padding:.15rem .45rem;display:inline-block}
      .au-syn{width:100%;border-collapse:collapse;background:#fff;font-size:.8rem} .au-syn th,.au-syn td{padding:.4rem .5rem;border-bottom:1px solid var(--gray-100);text-align:left}
      .au-syn th{background:var(--gray-50,#f9fafb);color:var(--gray-600);font-weight:700}
      .syn-help{background:#F3F7F5;border:1px solid #C5DDD1;border-radius:12px;padding:.55rem .8rem;font-size:.8rem;line-height:1.55;margin:.3rem 0 .8rem}
      .syn-help summary{cursor:pointer;font-weight:700;color:#2F4A3F} .syn-help p{margin:.45rem 0 0}
      .scs{display:grid;gap:.9rem}
      .sc{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:.9rem 1rem;box-shadow:0 4px 18px rgba(15,23,42,.05);border-top:5px solid #16a34a}
      .sc-warn{border-top-color:#d97706} .sc-bad{border-top-color:#dc2626}
      .sc-h{display:flex;justify-content:space-between;align-items:center;gap:.6rem;flex-wrap:wrap}
      .sc-t{font-family:var(--font-display,inherit);font-weight:800;font-size:1.02rem;color:#1F3129}
      .sc-b{font-size:.75rem;font-weight:700;padding:.2rem .65rem;border-radius:999px;background:#dcfce7;color:#166534}
      .sc-warn .sc-b{background:#fef3c7;color:#92400e} .sc-bad .sc-b{background:#fee2e2;color:#991b1b}
      .sc-v{margin:.5rem 0 .6rem;padding-left:1.1rem;font-size:.82rem;line-height:1.5;color:#374151}
      .sg{background:#f9fafb;border-radius:12px;padding:.55rem .7rem;margin-bottom:.7rem}
      .sg-row{display:grid;grid-template-columns:78px 1fr 150px;align-items:center;gap:.6rem;margin:.25rem 0}
      .sg-cap{font-size:.72rem;color:#6b7280;margin-bottom:.2rem}
      .sg-lbl{font-size:.75rem;font-weight:700;color:#4b5563} .sg-num{font-size:.8rem;font-weight:700;color:#1F3129;text-align:right} .sg-num small{font-weight:400;color:#6b7280;margin-left:.15rem}
      .sg-track{position:relative;height:14px;background:#e5e7eb;border-radius:999px;overflow:hidden}
      .sg-track i,.sg-track b{position:absolute;top:0;bottom:0}
      i.sg-zone{background:rgba(22,163,74,.22)} i.sg-ref{background:#16a34a;opacity:.85} b.sg-val{border-radius:999px;top:3px;bottom:3px;min-width:6px}
      .sg-part{background:#DB2777} .sg-pro{background:#2563eb}
      .sg-leg{display:flex;flex-wrap:wrap;gap:.3rem .9rem;margin-top:.35rem;font-size:.7rem;color:#6b7280}
      .sg-leg i{display:inline-block;width:14px;height:8px;border-radius:3px;vertical-align:middle;margin-right:.2rem;position:static}
      .sts{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:.6rem}
      .st{border:1px solid #e5e7eb;border-radius:12px;padding:.6rem .7rem;background:#fff;border-left:4px solid #16a34a}
      .st-warn{border-left-color:#d97706}
      .st-h{font-weight:800;font-size:.85rem;color:#1F3129;display:flex;justify-content:space-between;gap:.4rem;flex-wrap:wrap} .st-h small{font-weight:600;color:#6b7280}
      .st-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:.3rem;margin:.45rem 0}
      .st-kpis div{background:#f9fafb;border-radius:8px;padding:.3rem .35rem;text-align:center} .st-kpis b{display:block;font-size:.85rem;color:#1F3129} .st-kpis span{font-size:.65rem;color:#6b7280}
      .st ul{margin:0;padding-left:1rem;font-size:.75rem;line-height:1.45;color:#374151}
      @media (max-width:600px){.sg-row{grid-template-columns:62px 1fr;}.sg-num{grid-column:1/-1;text-align:left}}
    </style>
    <div class="au-kpis">
      <div class="au-kpi"><b>${results.length}</b><span>cas calculés</span></div>
      <div class="au-kpi"><b>${alerts.length}</b><span>alerte(s)</span></div>
      <div class="au-kpi"><b>${props.length}</b><span>décision(s) à valider</span></div>
    </div>
    ${alerts.map(a => `<div class="au-alert">⚠ ${esc(a)}</div>`).join('')}
    <div class="au-h">Décisions à valider : décoche celles que tu refuses, puis clique sur « Appliquer »</div>
    <div class="au-props">${propCards}</div>
    ${props.length ? '<button type="button" class="btn-coeff-apply" id="btn-audit-apply" style="margin-top:.6rem;">Appliquer les décisions cochées</button>' : ''}
    ${auditSynthesisHtml(ok, T)}
    <div class="au-h">Cas par cas</div>
    <div class="au-fbar">${famBtns}
      <select class="au-prof-sel" style="font-size:.78rem;border:1px solid var(--gray-300);border-radius:8px;padding:.2rem .4rem;">
        <option value="all">Tous les profils</option>
        ${Object.keys(AUDIT_PROF_LABEL).map(k => `<option value="${k}">${AUDIT_PROF_LABEL[k]}</option>`).join('')}
      </select>
    </div>
    <div class="au-grid">${cards}</div>
    <div class="au-h">À décider (pas de chiffre à valider ici)</div>
    <div class="au-note">
      <div>• Mobilisation : comptée une fois par travail. Une seule mobilisation par chantier ?</div>
      <div>• Curage : évacuer et valoriser coûtent la même chose. La valorisation doit-elle coûter moins cher ?</div>
      <div>• Export : volumes et coûts de camion sont des hypothèses (« Export des matières »), à valider sur tes chantiers.</div>
    </div>
    <div class="au-note"><b>Données utilisées pour ces cas.</b> Les surfaces, longueurs et volumes sont saisis directement dans l'outil. Aucun tracé sur carte n'est rejoué, et la distance entre la zone de travail et la zone d'export n'entre pas dans le prix.</div>
  </div>`;
}
function wireAuditView(root) {
  const apply = () => {
    const fam = root.querySelector('.au-fbtn.on')?.dataset.fam || 'all';
    const prof = root.querySelector('.au-prof-sel')?.value || 'all';
    root.querySelectorAll('.au-card').forEach(c => {
      c.hidden = !((fam === 'all' || c.dataset.fam === fam) && (prof === 'all' || c.dataset.prof === prof));
    });
  };
  root.querySelectorAll('.au-fbtn').forEach(b => b.addEventListener('click', () => {
    root.querySelectorAll('.au-fbtn').forEach(x => x.classList.remove('on')); b.classList.add('on'); apply();
  }));
  root.querySelector('.au-prof-sel')?.addEventListener('change', apply);
  root.querySelector('#btn-audit-apply')?.addEventListener('click', applyAuditProposals);
}
