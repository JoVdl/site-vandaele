// ── SIGNALEMENTS (admin) ─────────────────────────────────────
// Problèmes signalés par les visiteurs depuis l'outil d'estimation (js/signaler.js).
// Collection Firestore « signalements » : lecture, mise à jour et suppression réservées à l'admin.
// Dépend de js/admin.js (esc, tarifsLeaveOk, hideStatsSection) et de js/simulateur.js (hideSimuSection).

const SG_TYPES = {
  calcul: 'Prix ou calcul faux',
  carte: 'Carte ou tracé',
  affichage: 'Affichage',
  blocage: 'Étape bloquée',
  autre: 'Autre',
};
const SG_ZONES = {
  adresse: 'Adresse / localisation',
  travaux: 'Choix des travaux',
  carte: 'Carte et tracé',
  stockage: 'Stockage de la vase',
  resultat: "Résultat de l'estimation",
  autre: 'Autre endroit',
};
let sgAll = [];
let sgFilter = 'nouveau';
let sgUnsub = null;

function sgDate(ts) {
  const d = ts?.toDate ? ts.toDate() : null;
  return d ? d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
}

// Abonnement en direct : compteur des nouveaux dans le menu, liste à jour
function sgListen() {
  if (sgUnsub) return;
  sgUnsub = firebase.firestore().collection('signalements').orderBy('createdAt', 'desc').limit(300)
    .onSnapshot(snap => {
      sgAll = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      const n = sgAll.filter(s => (s.statut || 'nouveau') === 'nouveau').length;
      const badge = document.getElementById('sg-badge');
      if (badge) { badge.textContent = n; badge.hidden = !n; }
      if (document.getElementById('sg-section')?.classList.contains('active')) sgRender();
    }, err => {
      console.error('[signalements]', err);
      const body = document.getElementById('sg-body');
      if (body) body.innerHTML = '<div class="state-msg">Impossible de lire les signalements (droits ou connexion).</div>';
    });
}

function sgRender() {
  const body = document.getElementById('sg-body');
  if (!body) return;
  const list = sgAll.filter(s => sgFilter === 'all' || (s.statut || 'nouveau') === sgFilter);
  document.querySelectorAll('#sg-section [data-sg-filter]').forEach(b => {
    const f = b.dataset.sgFilter;
    const n = f === 'all' ? sgAll.length : sgAll.filter(s => (s.statut || 'nouveau') === f).length;
    b.classList.toggle('active', f === sgFilter);
    b.querySelector('b').textContent = n;
  });
  if (!list.length) {
    body.innerHTML = `<div class="state-msg">${sgFilter === 'nouveau' ? 'Aucun nouveau signalement. 👍' : 'Aucun signalement.'}</div>`;
    return;
  }
  body.innerHTML = list.map(s => {
    const done = s.statut === 'traite';
    const est = s.estimation ? [
      (s.estimation.travaux || []).join(', '),
      s.estimation.profil, s.estimation.acces && `accès ${s.estimation.acces}`,
    ].filter(Boolean).join(' · ') : '';
    return `<article class="sg-card${done ? ' sg-done' : ''}" data-id="${esc(s.id)}">
      <div class="sg-top">
        <span class="sg-type sg-t-${esc(s.type || 'autre')}">${esc(SG_TYPES[s.type] || s.type || 'Autre')}</span>
        <span class="sg-zone">📍 ${esc(SG_ZONES[s.zone] || s.zone || '–')}</span>
        <span class="sg-date">${sgDate(s.createdAt)}</span>
      </div>
      <p class="sg-desc">${s.description ? esc(s.description) : '<em>Pas de description.</em>'}</p>
      <div class="sg-meta">
        ${s.email ? `<span>✉️ <a href="mailto:${esc(s.email)}">${esc(s.email)}</a></span>` : '<span>✉️ pas d’email</span>'}
        ${s.etape ? `<span>🧭 ${esc(s.etape)}</span>` : ''}
        ${s.navigateur || s.ecran ? `<span>💻 ${esc([s.navigateur, s.ecran].filter(Boolean).join(' · '))}</span>` : ''}
        ${est ? `<span>🧮 ${esc(est)}</span>` : ''}
        ${s.page ? `<span class="sg-page">${esc(s.page)}</span>` : ''}
      </div>
      <div class="sg-actions">
        <button type="button" class="em-chip" data-sg-act="${done ? 'rouvrir' : 'traite'}">${done ? '↩ Rouvrir' : '✓ Marquer traité'}</button>
        <button type="button" class="em-chip sg-del" data-sg-act="suppr">🗑 Supprimer</button>
      </div>
    </article>`;
  }).join('');
}

document.getElementById('sg-body')?.addEventListener('click', async e => {
  const btn = e.target.closest('[data-sg-act]');
  if (!btn) return;
  const id = btn.closest('.sg-card')?.dataset.id;
  if (!id) return;
  const ref = firebase.firestore().collection('signalements').doc(id);
  btn.disabled = true;
  try {
    if (btn.dataset.sgAct === 'traite') await ref.update({ statut: 'traite' });
    if (btn.dataset.sgAct === 'rouvrir') await ref.update({ statut: 'nouveau' });
    if (btn.dataset.sgAct === 'suppr') {
      if (!confirm('Supprimer définitivement ce signalement ?')) { btn.disabled = false; return; }
      await ref.delete();
    }
  } catch (err) {
    console.error('[signalements]', err);
    alert('Action impossible : ' + (err.message || err));
    btn.disabled = false;
  }
});
document.querySelectorAll('#sg-section [data-sg-filter]').forEach(b => b.addEventListener('click', () => { sgFilter = b.dataset.sgFilter; sgRender(); }));

function showSignalementsSection() {
  if (typeof tarifsLeaveOk === 'function' && !tarifsLeaveOk()) return;
  if (typeof hideSimuSection === 'function') hideSimuSection();
  if (typeof hideStatsSection === 'function') hideStatsSection();
  ['emails-section', 'realisations-panel'].forEach(id => document.getElementById(id)?.classList.remove('active'));
  ['btn-emails-section', 'btn-real-section'].forEach(id => document.getElementById(id)?.classList.remove('active'));
  const tp = document.getElementById('tarifs-panel');
  if (tp && !tp.hidden) { tp.hidden = true; document.getElementById('btn-tarifs')?.classList.remove('active'); }
  document.querySelector('.admin-content').style.display = 'none';
  document.getElementById('sg-section').classList.add('active');
  document.getElementById('btn-sg-section').classList.add('active');
  sgListen();
  sgRender();
}
function hideSignalementsSection() {
  const sec = document.getElementById('sg-section');
  if (!sec || !sec.classList.contains('active')) return;
  sec.classList.remove('active');
  document.getElementById('btn-sg-section')?.classList.remove('active');
  document.querySelector('.admin-content').style.display = '';
}
document.getElementById('btn-sg-section')?.addEventListener('click', showSignalementsSection);
// Les autres vues referment les signalements (avant leur propre affichage)
document.addEventListener('click', e => {
  if (e.target.closest('.fnav-btn, #btn-real-section, #btn-emails-section, #btn-stats-section, #btn-simu-section, #btn-tarifs')) hideSignalementsSection();
}, true);

// Compteur des nouveaux signalements dès la connexion
firebase.auth().onAuthStateChanged(user => { if (user) sgListen(); else if (sgUnsub) { sgUnsub(); sgUnsub = null; } });
