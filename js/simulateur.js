// ── SIMULATEUR D'ESTIMATION (admin) ───────────────────────────
// Pilotage direct du moteur de l'outil d'estimation, sans passer par les étapes :
// on coche les travaux, on règle les curseurs, et l'estimation se met à jour à droite.
// Dépend de js/admin.js (AUDIT_RUNNER, auditTime, auditRange, auditRatesTxt, deepMerge, TARIFS_DEFAULTS, db).

const SIMU = { ready: null, run: null, T: null, win: null, built: false };
// Prix modifiables depuis le simulateur (mêmes chemins que la grille tarifaire)
const SIMU_PRIX = {
  faucardage: { label: '🌿 Faucardage', mob: true,
    mods: [['moyen', 'Accès moyen'], ['difficile', 'Accès difficile'], ['ramassage', 'Avec ramassage']],
    leaves: [['base', 'Prestation', '€/m²', true]] },
  'broyage-forestier': { label: '🌲 Broyage forestier', mob: true, mods: [],
    leaves: [['legere', 'Végétation légère', '€/m²', true], ['moyenne', 'Végétation moyenne', '€/m²', true], ['dense', 'Végétation dense', '€/m²', true]] },
  'broyage-roseaux': { label: '🌾 Broyage roseaux', mob: true,
    mods: [['moyen', 'Accès moyen'], ['difficile', 'Accès difficile'], ['ramassage', 'Avec ramassage']],
    leaves: [['base', 'Prestation', '€/m²', true]] },
  berges: { label: '🪨 Défenses de berges', mob: true, mods: [],
    leaves: [['enrochement', 'Enrochement', '€/ml'], ['palplanche', 'Palplanches', '€/ml'], ['gabion', 'Gabions', '€/ml'], ['vegetal', 'Génie végétal', '€/ml'], ['retalutage', 'Reprofilage à la pelle', '€/ml']] },
  hydrocurage: { label: '💧 Hydrocurage', mob: true,
    mods: [['moyen', 'Accès moyen'], ['difficile', 'Accès difficile']],
    leaves: [['base', 'Prestation', '€/m³'], ['evacuation', 'Suppl. évacuation', '€/m³']] },
  curage: { label: '🏗️ Curage mécanique', mob: true,
    mods: [['moyen', 'Accès moyen'], ['difficile', 'Accès difficile']],
    leaves: [['base', 'Prestation', '€/m³'], ['evacuation', 'Suppl. évacuation', '€/m³']] },
};
const SIMU_PENDING = {};
let simuPriceTimer = null;

const SIMU_GROUP_LABEL = {
  faucardage: '🌿 Faucardage',
  forestier: '🌲 Broyage forestier',
  roseaux: '🌾 Broyage roseaux',
  berges: '🪨 Défenses de berges',
  hydro: '💧 Hydrocurage',
  curage: '🏗️ Curage mécanique',
  diagnostic: '🔍 Diagnostic',
};
const SIMU_BERGE = [
  ['enrochement', 'Enrochement'], ['palplanche', 'Palplanches'], ['gabion', 'Gabions'],
  ['vegetal', 'Génie végétal'], ['retalutage', 'Reprofilage à la pelle'], ['conseil', 'À définir'],
];

// Curseur + champ numérique liés
function simuPair(id, label, unit, min, max, step, val) {
  return `<label class="sm-field"><span>${label}</span>
    <span class="sm-pair">
      <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-pair="${id}">
      <input type="number" min="${min}" max="${max}" step="${step}" value="${val}" id="${id}" data-pair="${id}" class="sm-num">
      <em>${unit}</em>
    </span></label>`;
}
// Choix unique (pastilles)
function simuPills(name, opts, checked) {
  return `<div class="sm-pills">${opts.map(([v, l]) =>
    `<label style="position:relative"><input type="radio" name="${name}" value="${v}"${v === checked ? ' checked' : ''}><span>${l}</span></label>`
  ).join('')}</div>`;
}
// Un réglage dans le panneau du travail (cellule de la grille)
function simuCell(html) { return `<div class="sm-cell">${html}</div>`; }
// Liste des travaux : un onglet chacun, un seul travail simulé à la fois
const SIMU_WORKS = [
  ['faucardage', '🌿 Faucardage', () =>
    simuCell(simuPair('fa-ha', 'Surface', 'ha', 0, 5, 0.05, 1)) +
    simuCell(simuPair('fa-n', 'Nombre d\'étangs', '', 1, 10, 1, 1)) +
    simuCell('<div class="sm-sub">Faucardage</div>' +
      simuPills('s-ram', [['non', 'Sans ramassage (laissé sur place)'], ['oui', 'Avec ramassage']], 'oui')) +
    simuCell('<div class="fa-dest"><div class="sm-sub">Devenir des végétaux ramassés</div>' +
      simuPills('s-dest', [['export-terrain', 'Mis en tas sur les berges'], ['reprise-terrain', 'Repris et mis en tas ailleurs'], ['export-complet', 'Exporté hors du terrain']], 'export-terrain') + '</div>') +
    simuCell('<label class="sm-check"><input type="checkbox" id="fa-jussie"><span>Présence de jussie</span></label>')],
  ['forestier', '🌲 Broyage forestier', () =>
    simuCell(simuPair('bf-ha', 'Surface', 'ha', 0, 10, 0.1, 1)) +
    simuCell('<div class="sm-sub">Densité</div>' + simuPills('s-dens', [['legere', 'Légère'], ['moyenne', 'Moyenne'], ['dense', 'Dense']], 'moyenne'))],
  ['roseaux', '🌾 Broyage roseaux', () =>
    simuCell(simuPair('br-ha', 'Surface', 'ha', 0, 5, 0.1, 1)) +
    simuCell('<div class="sm-sub">Sortie des roseaux</div>' + simuPills('s-sortie', [['broyage', 'Broyage sur place'], ['tas', 'Mise en tas'], ['export', 'Export']], 'broyage'))],
  ['berges', '🪨 Défenses de berges', () =>
    simuCell(simuPair('be-ml', 'Longueur', 'ml', 0, 500, 5, 50)) +
    simuCell(`<label class="sm-field"><span>Type d’ouvrage</span><select id="be-type" class="sm-num" style="width:auto">${SIMU_BERGE.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`)],
  ['hydro', '💧 Hydrocurage', () =>
    simuCell(simuPair('hy-ha', 'Surface du plan d’eau', 'ha', 0, 2, 0.01, 0.5)) +
    simuCell(simuPair('hy-cm', 'Épaisseur de vase', 'cm', 5, 300, 5, 30)) +
    simuCell('<div class="sm-sub">Destination de la vase</div>' + simuPills('s-desth', [['sur-place', 'Sur place'], ['sac', 'Sacs filtrants (surcoût)'], ['evacuation', 'Évacuation']], 'sur-place'))],
  ['curage', '🏗️ Curage mécanique', () =>
    simuCell(simuPair('cu-ha', 'Surface', 'ha', 0, 2, 0.01, 0.5)) +
    simuCell(simuPair('cu-cm', 'Profondeur de curage', 'cm', 10, 100, 5, 50)) +
    simuCell(simuPair('cu-pct', 'Part du plan d’eau curée', '%', 10, 100, 5, 100)) +
    simuCell('<div class="sm-sub">Destination de la vase</div>' + simuPills('s-destc', [['sur-place', 'Sur place'], ['sac', 'Sacs filtrants (surcoût)'], ['evacuation', 'Évacuation'], ['valorisation', 'Valorisation']], 'sur-place'))],
  ['diagnostic', '🔍 Diagnostic', () =>
    simuCell('<div class="sm-note" style="background:#f9fafb;color:var(--gray-600);margin:0">Sans surface à régler.</div>')],
];

function simuBuild() {
  const root = document.getElementById('simu-controls');
  const first = SIMU_WORKS[0][0];
  root.innerHTML = `
    <div class="sm-band">
      <div class="sm-band-g"><span class="sm-band-l">Client</span>${simuPills('s-profile', Object.entries(AUDIT_PROF_LABEL), 'particulier')}</div>
      <div class="sm-band-g"><span class="sm-band-l">Accès</span>${simuPills('s-acces', [['facile', 'Facile'], ['moyen', 'Moyen'], ['difficile', 'Difficile']], 'moyen')}</div>
      <div class="sm-band-g sm-band-km">
        <label class="sm-check"><input type="checkbox" id="s-km-on"><span>Distance depuis le dépôt</span></label>
        <div class="sm-km" hidden>${simuPair('s-km', 'Vol d’oiseau', 'km', 0, 300, 1, 50)}</div>
      </div>
      <button type="button" class="sm-reset" id="simu-reset">↺ Valeurs de départ</button>
    </div>
    <div class="sm-tabs" role="tablist">
      ${SIMU_WORKS.map(([k, t]) => `<label class="sm-tab"><input type="checkbox" id="w-${k}"${k === first ? ' checked' : ''}><span>${t}</span></label>`).join('')}
    </div>
    <div class="sm-work-panel">
      ${SIMU_WORKS.map(([k, , body]) => `<div class="sm-work-b" data-work="${k}"${k === first ? '' : ' hidden'}>${body()}</div>`).join('')}
    </div>`;
  simuRenderPrix();
}

// ── Prix : lecture, affichage, modification en direct et enregistrement ──
function simuT() { return SIMU.T || TARIFS_DEFAULTS; }
function simuGet(path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), simuT());
}
function simuSetPath(obj, path, v) {
  const ks = path.split('.');
  let o = obj;
  ks.slice(0, -1).forEach(k => { if (!isPlainObj(o[k])) o[k] = {}; o = o[k]; });
  o[ks[ks.length - 1]] = v;
}
function simuShow(v, ha) {
  if (v === undefined || v === null) return '';
  return ha ? (v / 10000).toFixed(4) : v;
}
function simuPriceStatus(msg, err) {
  const el = document.getElementById('simu-prix-status');
  if (!el) return;
  el.textContent = msg;
  el.className = err ? 'err' : '';
}
// Valeurs de la grille quand le pourcentage n'est pas enregistré (mêmes défauts que la grille tarifaire)
function simuModDefaut(w, k) {
  if (k === 'ramassage') return w.startsWith('broyage') ? 200 : 100;
  const broyage = w.startsWith('broyage');
  if (k === 'difficile') return broyage ? 60 : 40;
  return broyage ? 30 : 20;
}
// Rendements utilisés par le scénario en cours (pour l'éditeur de la colonne Prix)
function simuRateKeysFor(sc) {
  const k = [];
  if (sc.works.includes('faucardage')) k.push('faucSans', 'faucRamassage');
  if (sc.works.includes('broyage-forestier')) k.push('forestier');
  if (sc.works.includes('broyage-roseaux')) k.push('broyageSans', 'broyageRamassage');
  // Défenses de berges : les cinq rendements, celui du type simulé en premier
  if (sc.works.includes('berges')) {
    const cur = sc.berge === 'conseil' ? 'enrochement' : sc.berge;
    k.push(cur, ...['enrochement', 'palplanche', 'gabion', 'vegetal', 'retalutage'].filter(x => x !== cur));
  }
  if (sc.works.includes('hydrocurage')) {
    k.push('hydro');
    if (['pature', 'champ', 'bois', 'friche', 'autre'].includes(sc.stockHydro) && sc.destH === 'sur-place') k.push('bassin');
  }
  if (sc.works.includes('curage')) k.push('curage');
  return k;
}
// Une ligne de rendement modifiable : mini, maxi, fourchette ou moyenne (valeurs enregistrées dans la grille)
function simuRateEditor(key, dim = false) {
  const rl = RENDEMENT_LIST.find(x => x.key === key) || { label: key, unit: '', jour: 0 };
  const rd = (simuT().temps?.rendements || {})[key] || {};
  const jMin = rd.jourMin ?? rl.jour, jMax = rd.jourMax ?? jMin;
  const moyenne = rd.mode === 'moyenne';
  const p = `temps.rendements.${key}`;
  return `<div class="sm-rrow${dim ? ' sm-rrow-dim' : ''}">
      <div class="sm-rname">${esc(rl.label)} <em>${esc(rl.unit)} / jour${dim ? ' · autre type' : ''}</em></div>
      <div class="sm-rinputs">
        <input type="number" step="0.1" class="sm-rin" data-price="${p}.jourMin" data-ha="0" value="${jMin}" aria-label="Mini">
        <span>–</span>
        <input type="number" step="0.1" class="sm-rin" data-price="${p}.jourMax" data-ha="0" value="${jMax}" aria-label="Maxi"${moyenne ? ' disabled' : ''}>
        <div class="sm-rmode">
          <button type="button" class="sm-rseg${moyenne ? '' : ' on'}" data-rmode="${p}.mode" data-val="fourchette">Fourchette</button>
          <button type="button" class="sm-rseg${moyenne ? ' on' : ''}" data-rmode="${p}.mode" data-val="moyenne">Moyenne</button>
        </div>
      </div>
    </div>`;
}

function simuRenderPrix() {
  const box = document.getElementById('simu-prix');
  if (!box) return;
  const prof = document.querySelector('input[name="s-profile"]:checked')?.value || 'particulier';
  const sc = simuRead();
  const works = sc.works.filter(w => SIMU_PRIX[w]);
  const sacSel = sc.stockHydro === 'sac' || sc.stockCurage === 'sac';
  const bassinSel = sc.works.includes('hydrocurage') && ['pature', 'champ', 'bois', 'friche', 'autre'].includes(sc.stockHydro);
  const fld = (path, ha) => `<input type="number" inputmode="decimal" step="${ha ? '0.0001' : '1'}" min="0" value="${simuShow(simuGet(path), ha)}" data-price="${path}" data-ha="${ha ? 1 : 0}">`;
  const body = works.map(w => {
    const d = SIMU_PRIX[w];
    const rows = [`<div class="sm-prow"><span>Mobilisation <em>€ · tous profils</em></span>${fld(w + '.mobilisation.min')}<i>–</i>${fld(w + '.mobilisation.max')}</div>`];
    d.leaves.forEach(([k, label, unit, ha]) => {
      rows.push(`<div class="sm-prow"><span>${label} <em>${unit}</em></span>${fld(`${w}.${prof}.${k}.min`, ha)}<i>–</i>${fld(`${w}.${prof}.${k}.max`, ha)}</div>`);
      if (simuLeafRateKey(w, k, sc)) rows.push(`<div class="sm-pfill" data-w="${w}" data-k="${k}"><button type="button" class="sm-pfb sm-pfb-f" data-fill="floor">⤓ Plancher</button><button type="button" class="sm-pfb sm-pfb-c" data-fill="conseil">Conseillé ⤒</button></div>`);
    });
    d.mods.forEach(([k, label]) =>
      rows.push(`<div class="sm-prow one"><span>${label} <em>% · tous profils</em></span><input type="number" step="1" min="0" value="${simuGet(`${w}.${k}`) ?? simuModDefaut(w, k)}" data-price="${w}.${k}" data-ha="0"></div>`));
    return `<div class="sm-sub">${d.label}</div>${rows.join('')}`;
  }).join('');
  const sacBlock = sacSel ? `<div class="sm-sub">Tubes géotextiles (sacs filtrants)</div>`
    + `<div class="sm-prow one"><span>Prix d'un tube HT <em>€ · base 2021</em></span>${fld('hydrocurage.sacFiltrant.prixTube')}</div>`
    + `<div class="sm-prow one"><span>Transport HT pour 6 tubes <em>€ · base 2021</em></span>${fld('hydrocurage.sacFiltrant.transportLot')}</div>`
    + `<div class="sm-prow one"><span>Coefficient d'indexation <em>×</em></span>${fld('hydrocurage.sacFiltrant.indexation')}</div>`
    + `<div class="sm-prow one"><span>Volume après filtration <em>% du volume en place</em></span>${fld('hydrocurage.sacFiltrant.volumeFiltrePct')}</div>`
    + `<div class="sm-prow one"><span>Longueur d'un tube <em>m</em></span>${fld('hydrocurage.sacFiltrant.longueurM')}</div>`
    + `<div class="sm-prow one"><span>Périmètre d'un tube <em>m</em></span>${fld('hydrocurage.sacFiltrant.perimetreM')}</div>`
    + `<div class="sm-prow one"><span>Taux de remplissage <em>%</em></span>${fld('hydrocurage.sacFiltrant.remplissagePct')}</div>` : '';
  const bassinBlock = bassinSel ? `<div class="sm-sub">Bassin de décantation (pelle)</div>`
    + `<div class="sm-prow"><span>Mobilisation pelle <em>€ · tous profils</em></span>${fld('hydrocurage.bassin.mobilisation.min')}<i>–</i>${fld('hydrocurage.bassin.mobilisation.max')}</div>`
    + `<div class="sm-prow"><span>Pelle et chauffeur <em>€/h · tous profils</em></span>${fld('hydrocurage.bassin.tauxPelleH.min')}<i>–</i>${fld('hydrocurage.bassin.tauxPelleH.max')}</div>`
    + `<div class="sm-prow one"><span>Volume du bassin / vase <em>×</em></span>${fld('hydrocurage.bassin.volumeFacteur')}</div>` : '';
  const rateKeys = simuRateKeysFor(sc);
  const rateBlock = rateKeys.length
    ? `<div class="sm-sub">Rendements · par journée de 7 h</div>` + rateKeys.map(k => {
        const bergeTypes = ['enrochement', 'palplanche', 'gabion', 'vegetal', 'retalutage'];
        const cur = sc.berge === 'conseil' ? 'enrochement' : sc.berge;
        return simuRateEditor(k, bergeTypes.includes(k) && k !== cur);
      }).join('')
    : '';
  box.innerHTML = `<div class="sm-title">Prix appliqués · ${esc(AUDIT_PROF_LABEL[prof] || prof)} · saisie en ${simuBase(prof)}</div>
    ${body || '<div class="state-msg" style="padding:.4rem 0">Coche un travail pour voir et modifier ses prix.</div>'}
    ${rateBlock}
    ${bassinBlock}
    ${sacBlock}
    <div id="simu-prix-status"></div>`;
  simuRefreshFillButtons();
}
// Modification d'un prix : moteur mis à jour tout de suite, enregistrement différé dans la grille
function simuPriceChanged(el) {
  const raw = String(el.value).trim().replace(',', '.');
  if (raw === '') return;
  const n = Number(raw);
  if (!isFinite(n) || n < 0) return;
  const v = el.dataset.ha === '1' ? n * 10000 : n;
  simuSetPath(simuT(), el.dataset.price, v);
  SIMU_PENDING[el.dataset.price] = v;
  simuPriceStatus('Modification…');
  clearTimeout(simuPriceTimer);
  simuPriceTimer = setTimeout(simuFlushPrices, 800);
  simuRun();
}
async function simuFlushPrices() {
  clearTimeout(simuPriceTimer);
  const keys = Object.keys(SIMU_PENDING);
  if (!keys.length) return;
  const update = {};
  keys.forEach(k => { update[k] = SIMU_PENDING[k]; delete SIMU_PENDING[k]; });
  simuPriceStatus('Enregistrement dans la grille tarifaire…');
  try {
    await db.collection('config').doc('tarifs').update(update);
    // Base locale et panneau Grille tarifaire (s'il est ouvert) : pas d'écrasement par une ancienne valeur
    const nested = {};
    keys.forEach(k => simuSetPath(nested, k, update[k]));
    tarifsBase = deepMerge(tarifsBase || {}, nested);
    refreshTarifFields(nested, new Set(keys));
    simuPriceStatus('✓ Enregistré dans la grille tarifaire');
  } catch (e) {
    keys.forEach(k => { if (!(k in SIMU_PENDING)) SIMU_PENDING[k] = update[k]; });
    simuPriceStatus('Enregistrement impossible : ' + (e.message || e), true);
    return;
  }
  if (Object.keys(SIMU_PENDING).length) simuPriceTimer = setTimeout(simuFlushPrices, 800);
}
// Relit les tarifs enregistrés (après un passage par la grille tarifaire, par exemple)
async function simuReloadPrices() {
  await simuFlushPrices();
  try {
    const snap = await db.collection('config').doc('tarifs').get();
    if (snap.exists) SIMU.T = deepMerge(TARIFS_DEFAULTS, snap.data());
  } catch (e) { console.error('[Simulateur] relecture tarifs :', e); }
  simuRenderPrix();
  simuRun();
}

// Lit tous les choix de l'écran et les traduit en scénario pour le moteur
function simuRead() {
  const root = document.getElementById('simu-controls');
  const val = id => parseFloat(document.getElementById(id)?.value) || 0;
  const on = id => !!document.getElementById(id)?.checked;
  const pick = name => root.querySelector(`input[name="${name}"]:checked`)?.value;
  const works = [];
  if (on('w-faucardage')) works.push('faucardage');
  if (on('w-forestier')) works.push('broyage-forestier');
  if (on('w-roseaux')) works.push('broyage-roseaux');
  if (on('w-berges')) works.push('berges');
  if (on('w-hydro')) works.push('hydrocurage');
  if (on('w-curage')) works.push('curage');
  if (on('w-diagnostic')) works.push('diagnostic');
  const both = on('w-hydro') && on('w-curage');
  // Quand hydrocurage et curage sont cochés ensemble, l'estimation utilise les réglages du curage (comme dans l'outil)
  // « Sacs filtrants » = stockage sur place avec sacs : on le transmet à part
  const plain = v => (v === 'sac' ? 'sur-place' : v);
  // Sur place = stockage sur un terrain (pâture par défaut) : le bassin de décantation s'ajoute
  const stockHydroOf = v => (v === 'sac' ? 'sac' : v === 'sur-place' ? 'pature' : null);
  return {
    name: 'Simulation',
    profile: pick('s-profile') || 'particulier',
    acces: pick('s-acces') || 'moyen',
    km: on('s-km-on') ? val('s-km') : null,
    works,
    faucHa: val('fa-ha'), faucEtangs: val('fa-n') || 1, fexp: pick('s-ram') === 'non' ? 'sur-place' : (pick('s-dest') || 'export-terrain'), jussie: on('fa-jussie'), pct: 30,
    forest: val('bf-ha'), dens: pick('s-dens') || 'moyenne',
    roseaux: val('br-ha'), sortie: pick('s-sortie') || 'broyage',
    lg: val('be-ml'), berge: document.getElementById('be-type')?.value || 'enrochement',
    pond: on('w-curage') ? val('cu-ha') : val('hy-ha'),
    depth: both ? val('cu-cm') : val('hy-cm'),
    profVase: val('cu-cm'), pctCurage: val('cu-pct'),
    destH: plain(both ? pick('s-destc') : pick('s-desth')) || 'sur-place',
    destC: plain(pick('s-destc')) || 'sur-place',
    stockHydro: stockHydroOf(both ? pick('s-destc') : pick('s-desth')),
    stockCurage: pick('s-destc') === 'sac' ? 'sac' : null,
  };
}

// Moteur d'estimation : iframe cachée de estimation.html, chargée une fois
function simuEngine() {
  if (SIMU.ready) return SIMU.ready;
  const p = (async () => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden;';
    f.src = 'estimation.html';
    document.body.appendChild(f);
    await new Promise((res, rej) => { f.onload = res; setTimeout(() => rej(new Error('délai dépassé')), 20000); });
    await new Promise(r => setTimeout(r, 1500));
    let saved = deepMerge(TARIFS_DEFAULTS, {});
    try {
      const snap = await db.collection('config').doc('tarifs').get();
      if (snap.exists) saved = deepMerge(TARIFS_DEFAULTS, snap.data());
    } catch (e) { console.error('[Simulateur] lecture tarifs :', e); }
    SIMU.T = saved;
    const w = f.contentWindow;
    SIMU.win = w;
    w.eval('TARIFS = ' + JSON.stringify(saved));
    SIMU.run = w.eval('(' + AUDIT_RUNNER + ')');
  })();
  SIMU.ready = p;
  p.then(() => { simuRenderPrix(); simuRun(); }).catch(e => {
    SIMU.ready = null;
    document.getElementById('simu-result').innerHTML = `<div class="state-msg" style="color:var(--red)">Moteur indisponible : ${esc(e.message || String(e))}</div>`;
  });
  return p;
}

// HT ou TTC selon le profil : mêmes règles que l'outil client (mention « hors taxes » pour pro et collectivité)
function simuTva(profile) {
  return profile === 'particulier' ? 'TTC' : 'HT';   // associations alignées sur les pros (HT)
}
// Affichage en TTC pour tous les profils, HT en complément. Taux de TVA : 20 % (à confirmer).
const SIMU_TVA = 0.20;
// Base des montants saisis dans la grille et calculés par le moteur
function simuBase(profile) { return simuTva(profile); }
function simuToTtc(v, profile) { return simuBase(profile) === 'HT' ? v * (1 + SIMU_TVA) : v; }
function simuToHt(v, profile) { return simuBase(profile) === 'TTC' ? v / (1 + SIMU_TVA) : v; }
// Convertit chaque montant « X € » d'un texte (ex. « 12 600 € – 21 600 € »)
function simuConvStr(str, fn) {
  return String(str).replace(/(\d(?:[\d\s\u00a0\u202f]*\d)?)(?=\s*€)/g,
    m => Math.round(fn(Number(m.replace(/[\s\u00a0\u202f]/g, '')))).toLocaleString('fr'));
}
// Taux horaire et taux journalier que donne l'estimation : prix ÷ heures (bornes croisées), × journée
function simuRateHtml(r, time, prof) {
  if (!(time.heuresMax > 0) || !(r.max > 0)) return '';
  const jour = time.heuresJour || JOUR_HEURES;
  const bornes = (fn) => [fn(r.min) / time.heuresMax, fn(r.max) / Math.max(time.heuresMin, 0.01)];   // meilleur / moins bon cas
  const [hT1, hT2] = bornes(v => simuToTtc(v, prof));
  const [hH1, hH2] = bornes(v => simuToHt(v, prof));
  return `<div class="sm-rate">
      <div>Taux horaire : <b>${auditEur(hT1)} – ${auditEur(hT2)} / h TTC</b> <span class="sm-ht">(${auditEur(hH1)} – ${auditEur(hH2)} HT)</span></div>
      <div>Taux journalier (journée de ${jour} h) : <b>${auditEur(hT1 * jour)} – ${auditEur(hT2 * jour)} / jour TTC</b> <span class="sm-ht">(${auditEur(hH1 * jour)} – ${auditEur(hH2 * jour)} HT)</span></div>
    </div>`;
}
// Quel rendement sert à quel groupe de l'estimation
const SIMU_RATE_GROUP = {
  faucSans: 'faucardage', faucRamassage: 'faucardage',
  hydro: 'hydro', curage: 'curage', forestier: 'forestier', bassin: 'hydro',
  broyageSans: 'roseaux', broyageRamassage: 'roseaux',
  enrochement: 'berges', palplanche: 'berges', gabion: 'berges', vegetal: 'berges', retalutage: 'berges',
};
function simuRatesOfGroup(time, g) {
  const sub = {};
  Object.entries(time.rates || {}).forEach(([k, v]) => { if (SIMU_RATE_GROUP[k] === g) sub[k] = v; });
  return Object.keys(sub).length ? auditRatesTxt(sub) : '';
}

// Bassin de décantation : volume et heures de pelle, pour l'équipe
function simuBassinHtml(r) {
  if (!r.bassin) return '';
  const f = h => (Math.round(h * 10) / 10).toString().replace('.', ',');
  return `<div class="sm-note" style="background:#F3F7F5;color:#2F4A3F;">🕳️ Bassin de décantation (interne) : ≈ ${r.bassin.vB} m³ à creuser · ${f(r.bassin.hMin)} à ${f(r.bassin.hMax)} h de pelle, puis autant pour la remise à plat de la parcelle</div>`;
}

// Sacs filtrants : nombre, capacité, tissu et coût, pour l'équipe (pas pour le client)
function simuSacsHtml(r, prof) {
  if (!r.sacs) return '';
  const parts = Object.entries(r.sacs).map(([k, v]) => {
    const quoi = k === 'hydro' ? 'Hydrocurage' : 'Curage';
    const cout = v.cout ? `${auditEur(simuToTtc(v.cout.min, prof))} TTC <span class="sm-ht">(${auditEur(simuToHt(v.cout.min, prof))} HT)</span>` : 'sur devis';
    return `<div style="margin-top:.25rem;"><strong>${quoi}</strong> : ${v.n} tube${v.n > 1 ? 's' : ''} de ${v.longueurM} m × périmètre ${v.circonferenceM} m (≈ ${v.volParSac} m³ chacun)<br>
      Vase en place : ${v.volM3} m³ → après filtration ≈ ${v.volFiltreM3} m³ (${v.reductionPct} %)<br>
      Capacité des tubes : ${v.capaciteM3} m³ · Géotextile : ≈ ${v.geotextileM2} m² · Coût : ${cout} (≈ ${v.coutTube} € HT par tube)</div>`;
  });
  return parts.length ? `<div class="sm-note" style="background:#F3F7F5;color:#2F4A3F;"><div style="font-weight:700;">🧵 Sacs filtrants à prévoir (interne)</div>${parts.join('')}</div>` : '';
}


// ── TAUX PLANCHER : taux HT horaire et journalier sous lesquels on ne veut pas descendre ──
// Gardé dans un document réservé à l'admin (admin/parametres), jamais dans la configuration publique.
// Copie dans le navigateur en secours, si le document n'est pas lisible (règles pas encore publiées).
const SIMU_PLANCHER = { horaire: null, marge: 25, loaded: false, timer: null };
function simuHeuresJour() { return (simuT().temps || {}).heuresJour || JOUR_HEURES; }

async function simuLoadPlancher() {
  let h = null;
  try {
    const d = await db.collection('admin').doc('parametres').get();
    const p = d.exists ? (d.data().plancher || {}) : {};
    if (p.horaire > 0) h = p.horaire;
    if (p.marge >= 0) SIMU_PLANCHER.marge = p.marge;
  } catch (e) {
    console.warn('[plancher] lecture Firestore impossible :', e && e.code);
  }
  if (h === null) {
    try {
      const v = parseFloat(localStorage.getItem('cv_plancher_horaire')); if (v > 0) h = v;
      const m = parseFloat(localStorage.getItem('cv_plancher_marge')); if (m >= 0) SIMU_PLANCHER.marge = m;
    } catch (e) { /* navigation privée */ }
  }
  SIMU_PLANCHER.horaire = h;
  SIMU_PLANCHER.loaded = true;
  simuRenderPlancher();
  simuRun();
}

function simuRenderPlancher(status) {
  const box = document.getElementById('simu-plancher');
  if (!box) return;
  const j = simuHeuresJour();
  const h = SIMU_PLANCHER.horaire;
  const fmt = v => (Math.round(v * 100) / 100).toString().replace('.', ',');
  box.innerHTML = `
    <div class="sm-pl-title">🛑 Taux plancher (HT)</div>
    <div class="sm-pl-row">
      <label>Horaire <input type="text" inputmode="decimal" id="simu-pl-h" value="${h ? fmt(h) : ''}" placeholder="ex. 90"> € / h</label>
      <label>Journalier <input type="text" inputmode="decimal" id="simu-pl-j" value="${h ? fmt(h * j) : ''}" placeholder="ex. ${Math.round(90 * j)}"> € / j</label>
      <label>Marge conseillée <input type="text" inputmode="decimal" id="simu-pl-m" value="${fmt(SIMU_PLANCHER.marge)}" style="width:52px"> %</label>
    </div>
    <div class="sm-pl-note">Journée de ${String(j).replace('.', ',')} h (réglage des rendements). Laisse vide pour ne pas contrôler.${status ? ` <b>${status}</b>` : ''}</div>`;
}

function simuPlancherInput(el) {
  const j = simuHeuresJour();
  const v = parseFloat(String(el.value).replace(',', '.').replace(/\s/g, ''));
  const ok = v > 0;
  SIMU_PLANCHER.horaire = ok ? (el.id === 'simu-pl-j' ? v / j : v) : null;
  // Met à jour l'autre champ sans toucher à celui qu'on tape
  const other = document.getElementById(el.id === 'simu-pl-j' ? 'simu-pl-h' : 'simu-pl-j');
  if (other) other.value = ok ? String(Math.round((el.id === 'simu-pl-j' ? v / j : v * j) * 100) / 100).replace('.', ',') : '';
  clearTimeout(SIMU_PLANCHER.timer);
  SIMU_PLANCHER.timer = setTimeout(simuSavePlancher, 800);
  simuRun();
}

function simuMargeInput(el) {
  const v = parseFloat(String(el.value).replace(',', '.').replace(/\s/g, ''));
  if (!(v >= 0)) return;
  SIMU_PLANCHER.marge = v;
  clearTimeout(SIMU_PLANCHER.timer);
  SIMU_PLANCHER.timer = setTimeout(simuSavePlancher, 800);
  simuRefreshFillButtons();
}

// ── PRIX PLANCHER ET CONSEILLÉ, LIGNE PAR LIGNE ──
// Rendement relié à chaque prix de prestation (même logique que le calcul du temps)
function simuLeafRateKey(w, k, sc) {
  if (w === 'hydrocurage' && k === 'base') return 'hydro';
  if (w === 'curage' && k === 'base') return 'curage';
  if (w === 'faucardage' && k === 'base') return (!sc.fexp || sc.fexp === 'sur-place') ? 'faucSans' : 'faucRamassage';
  if (w === 'broyage-roseaux' && k === 'base') return sc.sortie === 'broyage' ? 'broyageSans' : 'broyageRamassage';
  if (w === 'broyage-forestier') return 'forestier';
  if (w === 'berges' && RENDEMENT_LIST.some(r => r.key === k)) return k;
  return null;   // évacuation, mobilisation, pourcentages : pas de rendement direct
}
function simuRendement(key) {
  const d = (TARIFS_DEFAULTS.temps?.rendements || {})[key] || {};
  const r = (simuT().temps?.rendements || {})[key] || {};
  let mn = r.jourMin > 0 ? r.jourMin : (r.jour > 0 ? r.jour : (d.jourMin || 1));
  let mx = r.jourMax > 0 ? r.jourMax : mn;
  if (mx < mn) [mn, mx] = [mx, mn];
  if (r.mode === 'moyenne') mn = mx = (mn + mx) / 2;
  return { mn, mx };
}
// Prix (dans la base de saisie du profil) qui donne pile le taux plancher :
// prix mini ↔ rendement maxi (chantier rapide), prix maxi ↔ rendement mini (chantier lent)
function simuLeafPrices(w, k, prof, sc) {
  const key = simuLeafRateKey(w, k, sc);
  const h = SIMU_PLANCHER.horaire;
  if (!key || !h) return null;
  const { mn, mx } = simuRendement(key);
  if (!(mn > 0 && mx > 0)) return null;
  const day = h * simuHeuresJour();
  const toBase = v => (simuBase(prof) === 'TTC' ? v * (1 + SIMU_TVA) : v);
  const floor = { min: toBase(day / mx), max: toBase(day / mn) };
  const m = 1 + (SIMU_PLANCHER.marge || 0) / 100;
  return { floor, conseil: { min: floor.min * m, max: floor.max * m } };
}
// Valeur affichée arrondie au-dessus (jamais sous le plancher) : 0,01 sous 1 €, 0,1 sous 100 €, 1 € au-delà
function simuNiceUp(v) {
  const step = v < 1 ? 0.01 : v < 100 ? 0.1 : 1;
  return Math.round(Math.ceil(v / step - 1e-9) * step * 100) / 100;
}
function simuLeafIsHa(w, k) { return !!((SIMU_PRIX[w]?.leaves || []).find(l => l[0] === k) || [])[3]; }

function simuRefreshFillButtons() {
  const box = document.getElementById('simu-prix');
  if (!box) return;
  const prof = document.querySelector('input[name="s-profile"]:checked')?.value || 'particulier';
  const sc = simuRead();
  const f = v => String(v).replace('.', ',');
  box.querySelectorAll('.sm-pfill').forEach(row => {
    const { w, k } = row.dataset;
    const ha = simuLeafIsHa(w, k);
    const pr = simuLeafPrices(w, k, prof, sc);
    row.querySelectorAll('.sm-pfb').forEach(b => {
      if (!pr) {
        b.disabled = true;
        b.textContent = b.dataset.fill === 'floor' ? '⤓ Plancher' : 'Conseillé ⤒';
        b.title = 'Définis d’abord un taux plancher (en haut du résultat)';
        return;
      }
      const v = pr[b.dataset.fill];
      const lo = simuNiceUp(ha ? v.min / 10000 : v.min), hi = simuNiceUp(ha ? v.max / 10000 : v.max);
      b.disabled = false;
      b.textContent = b.dataset.fill === 'floor' ? `⤓ Plancher ${f(lo)} – ${f(hi)}` : `Conseillé ${f(lo)} – ${f(hi)} ⤒`;
      b.title = b.dataset.fill === 'floor'
        ? 'Applique le prix qui donne pile ton taux plancher, selon tes rendements'
        : `Applique le prix plancher + ${f(SIMU_PLANCHER.marge)} % de marge`;
    });
  });
}

function simuApplyLeaf(w, k, which) {
  const prof = document.querySelector('input[name="s-profile"]:checked')?.value || 'particulier';
  const pr = simuLeafPrices(w, k, prof, simuRead());
  if (!pr) return;
  const ha = simuLeafIsHa(w, k);
  ['min', 'max'].forEach(b => {
    const el = document.querySelector(`#simu-prix input[data-price="${w}.${prof}.${k}.${b}"]`);
    if (!el) return;
    el.value = simuNiceUp(ha ? pr[which][b] / 10000 : pr[which][b]);
    simuPriceChanged(el);   // moteur mis à jour tout de suite, enregistrement dans la grille
  });
}

async function simuSavePlancher() {
  const h = SIMU_PLANCHER.horaire;
  try {
    if (h) localStorage.setItem('cv_plancher_horaire', String(h)); else localStorage.removeItem('cv_plancher_horaire');
    localStorage.setItem('cv_plancher_marge', String(SIMU_PLANCHER.marge));
  } catch (e) { /* navigation privée */ }
  const note = document.querySelector('#simu-plancher .sm-pl-note b') || null;
  try {
    await db.collection('admin').doc('parametres').set({
      plancher: { horaire: h || 0, marge: SIMU_PLANCHER.marge, heuresJour: simuHeuresJour(), updatedAt: firebase.firestore.FieldValue.serverTimestamp() }
    }, { merge: true });
    simuPlancherStatus('Enregistré.');
  } catch (e) {
    console.warn('[plancher] enregistrement Firestore impossible :', e && e.code);
    simuPlancherStatus('Gardé sur cet appareil seulement : publie les règles Firestore pour le partager.');
  }
}

function simuPlancherStatus(msg) {
  const n = document.querySelector('#simu-plancher .sm-pl-note');
  if (!n) return;
  let b = n.querySelector('b');
  if (!b) { b = document.createElement('b'); n.appendChild(document.createTextNode(' ')); n.appendChild(b); }
  b.textContent = msg;
}

// Taux obtenu : prix HT hors fournitures (tubes géotextiles) ÷ temps estimé avec les rendements
function simuTaux(r, time, prof) {
  const hMin = time.heuresMin, hMax = time.heuresMax;
  if (!(hMin > 0 && hMax > 0)) return null;
  const fourn = { min: 0, max: 0 };
  Object.values(r.sacs || {}).forEach(v => {
    if (!v.cout) return;
    fourn.min += v.cout.min || 0;
    fourn.max += (v.cout.max ?? v.cout.min) || 0;
  });
  const htMin = simuToHt(r.min - fourn.min, prof);
  const htMax = simuToHt(r.max - fourn.max, prof);
  const hMid = (hMin + hMax) / 2;
  const prixMid = (htMin + htMax) / 2;
  const t = { moyen: prixMid / hMid, bas: htMin / hMax, haut: htMax / hMin, hMid, prixMid, j: time.heuresJour || simuHeuresJour(), fourn: fourn.min > 0 };
  const floor = SIMU_PLANCHER.horaire;
  t.etat = !floor ? 'libre' : t.moyen < floor ? 'ko' : t.bas < floor ? 'limite' : 'ok';
  t.manque = floor && t.moyen < floor ? floor * hMid - prixMid : 0;
  return t;
}

function simuTauxHtml(t) {
  if (!t) return '';
  const e = v => auditEur(v);
  const floor = SIMU_PLANCHER.horaire;
  const msg = {
    ko: `⚠️ Sous ton taux plancher (${e(floor)} HT/h · ${e(floor * t.j)} HT/j) : il manque environ <b>${e(t.manque)} HT</b> sur cette estimation.`,
    limite: `Attention : dans le cas le moins favorable (prix bas, chantier long), le taux descend à ${e(t.bas)} HT/h, sous ton plancher de ${e(floor)} HT/h.`,
    ok: `✅ Au-dessus de ton taux plancher (${e(floor)} HT/h · ${e(floor * t.j)} HT/j).`,
    libre: 'Aucun taux plancher défini : renseigne-le au-dessus pour être alerté.'
  }[t.etat];
  return `<div class="sm-taux sm-taux-${t.etat}">
      <div class="sm-taux-l">Taux obtenu (HT${t.fourn ? ', hors tubes géotextiles' : ''})</div>
      <div class="sm-taux-v">${e(t.moyen)} / h · ${e(t.moyen * t.j)} / j</div>
      <div class="sm-taux-r">Fourchette : ${e(t.bas)} à ${e(t.haut)} / h</div>
      <div class="sm-taux-a">${msg}</div>
    </div>`;
}

function simuResultHtml(r, time, sc) {
  const groups = new Map();
  (r.lines || []).forEach(l => {
    const g = l.group || 'autres';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(l);
  });
  const both = sc.works.includes('hydrocurage') && sc.works.includes('curage');
  const prof = sc.profile;
  const cell = val => {
    if (!/€/.test(val)) return esc(val);
    return `${esc(simuConvStr(val, n => simuToTtc(n, prof)))} TTC <span class="sm-ht">${esc(simuConvStr(val, n => simuToHt(n, prof)))} HT</span>`;
  };
  const body = [...groups.entries()].map(([g, lines]) => `
      <div class="sm-grp">${SIMU_GROUP_LABEL[g] || esc(g)}</div>
      ${simuRatesOfGroup(time, g) ? `<div class="sm-grp-rate">Rendement : ${esc(simuRatesOfGroup(time, g))}</div>` : ''}
      ${lines.map(l => `<div class="sm-line"><span>${esc(l.label)}</span><b>${cell(l.val)}</b></div>`).join('')}`).join('');
  const taux = simuTaux(r, time, prof);
  return `
    ${simuSacsHtml(r, prof)}
    ${simuBassinHtml(r)}
    ${both ? '<div class="sm-note">Hydrocurage et curage cochés ensemble : surface, épaisseur et destination du curage sont utilisées, comme dans l’outil.</div>' : ''}
    <div class="sm-total${taux && taux.etat === 'ko' ? ' sm-total-ko' : ''}">
      <div class="sm-lbl">Estimation</div>
      <div class="sm-price">${auditEur(simuToTtc(r.min, prof))} <span>à</span> ${auditEur(simuToTtc(r.max, prof))} <span>TTC</span></div>
      <div class="sm-tva">Soit ${auditEur(simuToHt(r.min, prof))} à ${auditEur(simuToHt(r.max, prof))} HT · TVA ${Math.round(SIMU_TVA * 100)} %</div>
    </div>
    <div class="sm-time">⏱ ${auditRange(time.heuresMin, time.heuresMax, fmtAuditH)} · ${auditRange(time.joursMin, time.joursMax, x => x.toFixed(1).replace('.', ',') + ' j')}
      ${(time.parts || []).length > 1 ? `<div class="sm-time-parts">${time.parts.map(p => `${esc(p.label)} ${auditRange(p.min, p.max, fmtAuditH)}`).join(' + ')}</div>` : ''}</div>
    ${simuTauxHtml(taux)}
    ${body || '<div class="state-msg">Aucune ligne.</div>'}`;
}

async function simuRun() {
  const out = document.getElementById('simu-result');
  if (!SIMU.run) { out.innerHTML = '<div class="state-msg">Chargement du moteur d’estimation…</div>'; return; }
  const sc = simuRead();
  if (!sc.works.length) { out.innerHTML = '<div class="state-msg">Coche au moins un travail pour voir l’estimation.</div>'; return; }
  try {
    // Le moteur reçoit toujours les prix courants (y compris ceux modifiés à l'instant)
    SIMU.win.eval('TARIFS = ' + JSON.stringify(simuT()));
    const r = SIMU.run(sc);
    const time = auditTime(sc, SIMU.T);
    out.innerHTML = simuResultHtml(r, time, sc);
    simuRefreshFillButtons();
  } catch (e) {
    out.innerHTML = `<div class="state-msg" style="color:var(--red)">Erreur de calcul : ${esc(e.message || String(e))}</div>`;
  }
}

// Synchronise curseur et champ numérique, puis recalcule en direct
function simuOnInput(e) {
  const el = e.target;
  if (el.id === 'simu-pl-h' || el.id === 'simu-pl-j') { if (e.type === 'input') { simuPlancherInput(el); simuRefreshFillButtons(); } return; }
  if (el.id === 'simu-pl-m') { if (e.type === 'input') simuMargeInput(el); return; }
  if (el.dataset && el.dataset.price) { simuPriceChanged(el); return; }
  if (el.dataset?.pair) {
    const other = el.parentElement.querySelectorAll(`[data-pair="${el.dataset.pair}"]`);
    other.forEach(o => { if (o !== el) o.value = el.value; });
  }
  if (el.id === 's-km-on') el.closest('.sm-check').nextElementSibling.hidden = !el.checked;
  if (el.name === 's-ram') document.querySelector('.fa-dest').hidden = el.value === 'non';
  if (el.name === 's-profile' || el.name === 's-desth' || el.name === 's-destc' || (el.id && el.id.startsWith('w-'))) simuRenderPrix();
  if (el.id && el.id.startsWith('w-')) {
    // Un seul travail à la fois : l'onglet choisi remplace le précédent
    if (el.checked) document.querySelectorAll('#simu-controls .sm-tab input').forEach(o => { if (o !== el) o.checked = false; });
    document.querySelectorAll('#simu-controls .sm-work-b').forEach(b => {
      b.hidden = !document.getElementById('w-' + b.dataset.work)?.checked;
    });
    simuRenderPrix();
  }
  simuRun();
}

function showSimuSection() {
  if (!tarifsLeaveOk()) return;
  ['emails-section', 'stats-section', 'realisations-panel'].forEach(id => document.getElementById(id)?.classList.remove('active'));
  ['btn-emails-section', 'btn-stats-section', 'btn-real-section'].forEach(id => document.getElementById(id)?.classList.remove('active'));
  const tp = document.getElementById('tarifs-panel');
  if (tp && !tp.hidden) { tp.hidden = true; document.getElementById('btn-tarifs')?.classList.remove('active'); }
  document.querySelector('.admin-content').style.display = 'none';
  document.getElementById('simu-section').classList.add('active');
  document.getElementById('btn-simu-section').classList.add('active');
  if (!SIMU.built) { simuBuild(); SIMU.built = true; }
  if (!SIMU_PLANCHER.loaded) { simuRenderPlancher(); simuLoadPlancher(); }
  if (SIMU.run) simuReloadPrices(); else { simuEngine(); simuRun(); }
}

// Appelée par les autres sections pour refermer le simulateur
function hideSimuSection() {
  const sec = document.getElementById('simu-section');
  if (!sec || !sec.classList.contains('active')) return;
  sec.classList.remove('active');
  document.getElementById('btn-simu-section')?.classList.remove('active');
}

document.getElementById('btn-simu-section')?.addEventListener('click', showSimuSection);
document.getElementById('simu-section')?.addEventListener('input', simuOnInput);
document.getElementById('simu-section')?.addEventListener('change', simuOnInput);
document.getElementById('simu-section')?.addEventListener('click', e => {
  const fb = e.target.closest && e.target.closest('.sm-pfb');
  if (fb) {
    const row = fb.closest('.sm-pfill');
    if (row && !fb.disabled) simuApplyLeaf(row.dataset.w, row.dataset.k, fb.dataset.fill);
    return;
  }
  const rb = e.target.closest && e.target.closest('.sm-rseg');
  if (rb) {
    const path = rb.dataset.rmode, v = rb.dataset.val;
    simuSetPath(simuT(), path, v);
    SIMU_PENDING[path] = v;
    simuPriceStatus('Modification…');
    clearTimeout(simuPriceTimer);
    simuPriceTimer = setTimeout(simuFlushPrices, 800);
    simuRenderPrix();
    simuRun();
    return;
  }
  if (e.target.id === 'simu-reset') { simuBuild(); simuRun(); }
});
