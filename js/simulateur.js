// ── SIMULATEUR D'ESTIMATION (admin) ───────────────────────────
// Pilotage direct du moteur de l'outil d'estimation, sans passer par les étapes :
// on coche les travaux, on règle les curseurs, et l'estimation se met à jour à droite.
// Dépend de js/admin.js (AUDIT_RUNNER, auditTime, auditRange, auditRatesTxt, deepMerge, TARIFS_DEFAULTS, db).

const SIMU = { ready: null, run: null, T: null, built: false };

const SIMU_GROUP_LABEL = {
  faucardage: '🌿 Faucardage',
  forestier: '🌲 Broyage forestier',
  roseaux: '🌾 Broyage roseaux',
  berges: '🪨 Défenses de berges',
  hydro: '💧 Hydrocurage',
  curage: '🚜 Curage mécanique',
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
// Bloc travail : case à cocher + réglages qui apparaissent quand le travail est coché
function simuWork(key, title, checked, body) {
  return `<div class="sm-work${checked ? ' on' : ''}" data-work="${key}">
    <label class="sm-work-h"><input type="checkbox" id="w-${key}"${checked ? ' checked' : ''}><span>${title}</span></label>
    <div class="sm-work-b"${checked ? '' : ' hidden'}>${body}</div>
  </div>`;
}

function simuBuild() {
  const root = document.getElementById('simu-controls');
  root.innerHTML = `
    <div class="sm-block">
      <div class="sm-title">Client</div>
      ${simuPills('s-profile', Object.entries(AUDIT_PROF_LABEL), 'particulier')}
      <div class="sm-sub">Accès au chantier</div>
      ${simuPills('s-acces', [['facile', 'Facile'], ['moyen', 'Moyen'], ['difficile', 'Difficile']], 'moyen')}
      <label class="sm-check"><input type="checkbox" id="s-km-on"><span>Indiquer la distance depuis le dépôt</span></label>
      <div class="sm-km" hidden>${simuPair('s-km', 'Distance (vol d’oiseau)', 'km', 0, 300, 1, 50)}</div>
    </div>

    <div class="sm-block">
      <div class="sm-title">Travaux</div>
      ${simuWork('faucardage', '🌿 Faucardage', true,
        simuPair('fa-ha', 'Surface', 'ha', 0, 5, 0.05, 1) +
        '<div class="sm-sub">Ramassage</div>' +
        simuPills('s-ram', [['non', 'Sans ramassage'], ['oui', 'Avec ramassage (export complet)']], 'non') +
        '<div class="fa-tas">' + simuPills('s-tas', [['non', 'Laisser sur place'], ['oui', 'Mettre en tas sur le terrain']], 'non') + '</div>' +
        '<label class="sm-check"><input type="checkbox" id="fa-jussie"><span>Présence de jussie</span></label>')}
      ${simuWork('forestier', '🌲 Broyage forestier', false,
        simuPair('bf-ha', 'Surface', 'ha', 0, 10, 0.1, 1) +
        '<div class="sm-sub">Densité</div>' +
        simuPills('s-dens', [['legere', 'Légère'], ['moyenne', 'Moyenne'], ['dense', 'Dense']], 'moyenne'))}
      ${simuWork('roseaux', '🌾 Broyage roseaux', false,
        simuPair('br-ha', 'Surface', 'ha', 0, 5, 0.1, 1) +
        '<div class="sm-sub">Sortie des roseaux</div>' +
        simuPills('s-sortie', [['broyage', 'Broyage sur place'], ['tas', 'Mise en tas'], ['export', 'Export']], 'broyage'))}
      ${simuWork('berges', '🪨 Défenses de berges', false,
        simuPair('be-ml', 'Longueur', 'ml', 0, 500, 5, 50) +
        `<label class="sm-field"><span>Type d’ouvrage</span><select id="be-type" class="sm-num" style="width:auto">${SIMU_BERGE.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`)}
      ${simuWork('hydro', '💧 Hydrocurage', false,
        simuPair('hy-ha', 'Surface du plan d’eau', 'ha', 0, 2, 0.01, 0.5) +
        simuPair('hy-cm', 'Épaisseur de vase', 'cm', 10, 100, 5, 30) +
        '<div class="sm-sub">Destination de la vase</div>' +
        simuPills('s-desth', [['sur-place', 'Sur place'], ['evacuation', 'Évacuation']], 'sur-place'))}
      ${simuWork('curage', '🚜 Curage mécanique', false,
        simuPair('cu-ha', 'Surface', 'ha', 0, 2, 0.01, 0.5) +
        simuPair('cu-cm', 'Profondeur de curage', 'cm', 10, 100, 5, 50) +
        simuPair('cu-pct', 'Part du plan d’eau curée', '%', 10, 100, 5, 100) +
        '<div class="sm-sub">Destination de la vase</div>' +
        simuPills('s-destc', [['sur-place', 'Sur place'], ['evacuation', 'Évacuation'], ['valorisation', 'Valorisation']], 'sur-place'))}
      ${simuWork('diagnostic', '🔍 Diagnostic', false, '<div class="sm-note" style="background:#f9fafb;color:var(--gray-600)">Sans surface à régler.</div>')}
    </div>
    <button type="button" class="sm-reset" id="simu-reset">↺ Remettre les valeurs de départ</button>`;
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
  return {
    name: 'Simulation',
    profile: pick('s-profile') || 'particulier',
    acces: pick('s-acces') || 'moyen',
    km: on('s-km-on') ? val('s-km') : null,
    works,
    faucHa: val('fa-ha'), fexp: pick('s-ram') === 'oui' ? 'export-complet' : (pick('s-tas') === 'oui' ? 'export-terrain' : 'sur-place'), jussie: on('fa-jussie'), pct: 30,
    forest: val('bf-ha'), dens: pick('s-dens') || 'moyenne',
    roseaux: val('br-ha'), sortie: pick('s-sortie') || 'broyage',
    lg: val('be-ml'), berge: document.getElementById('be-type')?.value || 'enrochement',
    pond: on('w-curage') ? val('cu-ha') : val('hy-ha'),
    depth: both ? val('cu-cm') : val('hy-cm'),
    profVase: val('cu-cm'), pctCurage: val('cu-pct'),
    destH: both ? (pick('s-destc') || 'sur-place') : (pick('s-desth') || 'sur-place'),
    destC: pick('s-destc') || 'sur-place',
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
    w.eval('TARIFS = ' + JSON.stringify(saved));
    SIMU.run = w.eval('(' + AUDIT_RUNNER + ')');
  })();
  SIMU.ready = p;
  p.then(() => simuRun()).catch(e => {
    SIMU.ready = null;
    document.getElementById('simu-result').innerHTML = `<div class="state-msg" style="color:var(--red)">Moteur indisponible : ${esc(e.message || String(e))}</div>`;
  });
  return p;
}

function simuResultHtml(r, time, sc) {
  const groups = new Map();
  (r.lines || []).forEach(l => {
    const g = l.group || 'autres';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(l);
  });
  const both = sc.works.includes('hydrocurage') && sc.works.includes('curage');
  const body = [...groups.entries()].map(([g, lines]) => `
      <div class="sm-grp">${SIMU_GROUP_LABEL[g] || esc(g)}</div>
      ${lines.map(l => `<div class="sm-line"><span>${esc(l.label)}</span><b>${esc(l.val)}</b></div>`).join('')}`).join('');
  return `
    ${both ? '<div class="sm-note">Hydrocurage et curage cochés ensemble : surface, épaisseur et destination du curage sont utilisées, comme dans l’outil.</div>' : ''}
    <div class="sm-total">
      <div class="sm-lbl">Estimation</div>
      <div class="sm-price">${auditEur(r.min)} <span>à</span> ${auditEur(r.max)}</div>
    </div>
    <div class="sm-time">⏱ ${auditRange(time.heuresMin, time.heuresMax, fmtAuditH)} · ${auditRange(time.joursMin, time.joursMax, x => x.toFixed(1).replace('.', ',') + ' j')}</div>
    <div class="sm-rates">Rendements : ${esc(auditRatesTxt(time.rates))}</div>
    ${body || '<div class="state-msg">Aucune ligne.</div>'}`;
}

async function simuRun() {
  const out = document.getElementById('simu-result');
  if (!SIMU.run) { out.innerHTML = '<div class="state-msg">Chargement du moteur d’estimation…</div>'; return; }
  const sc = simuRead();
  if (!sc.works.length) { out.innerHTML = '<div class="state-msg">Coche au moins un travail pour voir l’estimation.</div>'; return; }
  try {
    const r = SIMU.run(sc);
    const time = auditTime(sc, SIMU.T);
    out.innerHTML = simuResultHtml(r, time, sc);
  } catch (e) {
    out.innerHTML = `<div class="state-msg" style="color:var(--red)">Erreur de calcul : ${esc(e.message || String(e))}</div>`;
  }
}

// Synchronise curseur et champ numérique, puis recalcule en direct
function simuOnInput(e) {
  const el = e.target;
  if (el.dataset?.pair) {
    const other = el.parentElement.querySelectorAll(`[data-pair="${el.dataset.pair}"]`);
    other.forEach(o => { if (o !== el) o.value = el.value; });
  }
  if (el.id === 's-km-on') el.closest('.sm-check').nextElementSibling.hidden = !el.checked;
  if (el.name === 's-ram') document.querySelector('.fa-tas').hidden = el.value === 'oui';
  if (el.id && el.id.startsWith('w-')) {
    const card = el.closest('.sm-work');
    card.classList.toggle('on', el.checked);
    card.querySelector('.sm-work-b').hidden = !el.checked;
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
  simuEngine();
  simuRun();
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
  if (e.target.id === 'simu-reset') { simuBuild(); simuRun(); }
});
