// ── SIGNALER UN PROBLÈME (page d'estimation) ─────────────────
// Bouton flottant + formulaire court. Enregistre dans la collection Firestore « signalements »
// (lecture réservée à l'admin, voir firestore.rules).
(function () {
  if (window.__signalerLoaded) return;
  window.__signalerLoaded = true;

  const TYPES = [
    ['calcul', 'Un prix ou un calcul me semble faux'],
    ['carte', 'La carte ou le tracé ne fonctionne pas'],
    ['affichage', 'Un texte, une image ou une mise en page est mal affiché'],
    ['blocage', 'Je suis bloqué(e) : une étape ne passe pas'],
    ['autre', 'Autre chose'],
  ];
  const ZONES = [
    ['adresse', 'Adresse ou localisation'],
    ['travaux', 'Choix des travaux'],
    ['carte', 'Carte et tracé des zones'],
    ['stockage', 'Stockage de la vase'],
    ['resultat', "Résultat de l'estimation"],
    ['autre', 'Autre endroit'],
  ];
  const COOLDOWN_MS = 30000;
  let lastSentAt = 0;
  let context = null;

  // Styles injectés : tout est préfixé « sg- » pour ne rien toucher ailleurs
  const css = `
    .sg-open { position: fixed; right: 14px; bottom: 14px; z-index: 900; background: #14532d; color: #fff; border: 0;
      border-radius: 999px; padding: .55rem .95rem; font: 600 .82rem/1 'Inter', sans-serif; cursor: pointer;
      box-shadow: 0 4px 14px rgba(0,0,0,.2); }
    .sg-open:hover { background: #166534; }
    .sg-overlay { position: fixed; inset: 0; background: rgba(15,23,42,.5); z-index: 1000; display: none;
      align-items: center; justify-content: center; padding: 1rem; }
    .sg-overlay.is-open { display: flex; }
    .sg-panel { background: #fff; border-radius: 14px; width: 100%; max-width: 480px; max-height: 92vh; overflow: auto;
      padding: 1.2rem 1.25rem; box-shadow: 0 20px 50px rgba(0,0,0,.3); font-family: 'Inter', sans-serif; color: #1f2937; }
    .sg-panel h3 { margin: 0 0 .25rem; font: 800 1.05rem 'Sora', 'Inter', sans-serif; color: #14532d; }
    .sg-sub { margin: 0 0 1rem; font-size: .82rem; color: #6b7280; line-height: 1.45; }
    .sg-field { display: flex; flex-direction: column; gap: .3rem; margin-bottom: .85rem; }
    .sg-field > span { font-size: .8rem; font-weight: 600; color: #374151; }
    .sg-field select, .sg-field textarea, .sg-field input[type=email] { font: inherit; font-size: .9rem; padding: .5rem .6rem;
      border: 1.5px solid #d1d5db; border-radius: 8px; background: #fff; box-sizing: border-box; width: 100%; }
    .sg-field textarea { min-height: 96px; resize: vertical; }
    .sg-field select:focus, .sg-field textarea:focus, .sg-field input:focus { outline: none; border-color: #16a34a; box-shadow: 0 0 0 3px rgba(22,163,74,.15); }
    .sg-check { display: flex !important; flex-direction: row !important; gap: .55rem; align-items: flex-start; width: auto; font-size: .82rem; font-weight: 400; color: #374151; margin: .2rem 0 .9rem; line-height: 1.4; cursor: pointer; }
    .sg-check > span { flex: 1 1 auto; min-width: 0; }
    .sg-check input[type=checkbox] { width: 16px !important; height: 16px; min-width: 16px; padding: 0 !important; margin: .15rem 0 0; flex: 0 0 16px; accent-color: #16a34a; border: 0; }
    .sg-ctx { font-size: .74rem; color: #6b7280; background: #f9fafb; border-radius: 8px; padding: .45rem .6rem; margin-bottom: .9rem; line-height: 1.5; }
    .sg-actions { display: flex; gap: .5rem; justify-content: flex-end; align-items: center; flex-wrap: wrap; }
    .sg-btn { font: 600 .85rem 'Inter', sans-serif; border-radius: 8px; padding: .55rem 1rem; cursor: pointer; border: 1.5px solid #d1d5db; background: #fff; color: #374151; }
    .sg-btn-primary { background: #14532d; border-color: #14532d; color: #fff; }
    .sg-btn-primary:disabled { opacity: .55; cursor: not-allowed; }
    .sg-status { font-size: .82rem; margin-top: .7rem; min-height: 1.1em; }
    .sg-status.err { color: #b91c1c; }
    .sg-status.ok { color: #15803d; }
    .sg-hp { position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden; }
    @media (max-width: 600px) { .sg-open { bottom: 10px; right: 10px; } }
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const opts = list => list.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  const html = `
    <button type="button" class="sg-open" id="sg-open">🐞 Signaler un problème</button>
    <div class="sg-overlay" id="sg-overlay" role="dialog" aria-modal="true" aria-labelledby="sg-title">
      <form class="sg-panel" id="sg-form" novalidate>
        <h3 id="sg-title">Signaler un problème</h3>
        <p class="sg-sub">Merci de nous aider à améliorer l'outil. Dites-nous ce qui ne va pas : nous pourrons le corriger.</p>
        <div class="sg-ctx" id="sg-ctx"></div>
        <label class="sg-field"><span>Qu'est-ce qui ne va pas ?</span>
          <select name="type" required>${opts(TYPES)}</select></label>
        <label class="sg-field"><span>Où cela s'est-il passé ?</span>
          <select name="zone" required>${opts(ZONES)}</select></label>
        <label class="sg-field"><span>Décrivez le problème</span>
          <textarea name="description" maxlength="2000" required placeholder="Ex. : après avoir tracé la zone, le bouton « Suivant » ne s'active pas."></textarea></label>
        <label class="sg-field"><span>Votre email (facultatif, pour vous répondre)</span>
          <input type="email" name="email" maxlength="120" autocomplete="email" placeholder="vous@exemple.fr" /></label>
        <label class="sg-check"><input type="checkbox" name="joindre" checked />
          <span>Joindre les choix de mon estimation (travaux et profil, sans adresse)</span></label>
        <div class="sg-hp" aria-hidden="true"><input type="text" name="website" tabindex="-1" autocomplete="off" /></div>
        <div class="sg-actions">
          <button type="button" class="sg-btn" id="sg-cancel">Annuler</button>
          <button type="submit" class="sg-btn sg-btn-primary" id="sg-send">Envoyer le signalement</button>
        </div>
        <div class="sg-status" id="sg-status" role="status"></div>
      </form>
    </div>`;
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap);

  const $ = id => document.getElementById(id);
  const overlay = $('sg-overlay');
  const form = $('sg-form');

  // Contexte capturé à l'ouverture : page, étape en cours, appareil
  function captureContext() {
    const etape = document.querySelector('.wz-current label, .wz-current .wz-q-title')?.textContent?.replace(/\s+/g, ' ').trim() || '';
    const ua = navigator.userAgent;
    const navigateur = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Autre';
    context = {
      page: location.pathname.slice(0, 200),
      etape: etape.slice(0, 120),
      navigateur,
      ecran: `${screen.width}x${screen.height}`.slice(0, 20),
    };
    $('sg-ctx').innerHTML = `Page : <strong>${context.page}</strong>${context.etape ? ` · Étape : <strong>${context.etape.replace(/</g, '&lt;')}</strong>` : ''}`;
  }

  function setStatus(msg, kind) {
    const el = $('sg-status');
    el.textContent = msg;
    el.className = 'sg-status' + (kind ? ' ' + kind : '');
  }

  function open() {
    captureContext();
    setStatus('');
    overlay.classList.add('is-open');
    form.querySelector('[name=type]').focus();
  }
  function close() { overlay.classList.remove('is-open'); }

  // Construit le document à enregistrer (champs limités, tailles bornées)
  function buildPayload(f) {
    const type = f.type.value, zone = f.zone.value;
    const description = f.description.value.trim();
    const email = f.email.value.trim();
    const payload = {
      type: type.slice(0, 60),
      zone: zone.slice(0, 60),
      description: description.slice(0, 2000),
      page: context.page,
      etape: context.etape,
      navigateur: context.navigateur,
      ecran: context.ecran,
      statut: 'nouveau',
    };
    if (email) payload.email = email.slice(0, 120);
    if (f.joindre.checked && typeof state !== 'undefined') {
      payload.estimation = {
        travaux: Array.from(state.travaux || []).slice(0, 10),
        profil: String(state.typeClient || '').slice(0, 20),
        acces: String(state.acces || '').slice(0, 20),
      };
    }
    return payload;
  }

  function validate(f) {
    const d = f.description.value.trim();
    if (d.length < 10) return 'Merci de décrire le problème en quelques mots (10 caractères minimum).';
    const e = f.email.value.trim();
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return "L'adresse email ne semble pas valide.";
    return '';
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = form;
    // Champ piège : un robot le remplit, on fait semblant de réussir
    if (f.website.value) { setStatus('Merci, signalement envoyé.', 'ok'); return; }
    const err = validate(f);
    if (err) { setStatus(err, 'err'); return; }
    if (Date.now() - lastSentAt < COOLDOWN_MS) { setStatus('Signalement déjà envoyé, merci. Vous pourrez en envoyer un autre dans quelques instants.', 'err'); return; }

    const send = $('sg-send');
    send.disabled = true;
    setStatus('Envoi en cours…');
    try {
      if (typeof firebase === 'undefined' || !firebase.apps.length) throw new Error('service indisponible');
      const payload = buildPayload(f);
      payload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      await firebase.firestore().collection('signalements').add(payload);
      lastSentAt = Date.now();
      f.description.value = '';
      setStatus('Merci, votre signalement a bien été envoyé. Nous allons l’examiner.', 'ok');
      setTimeout(close, 2200);
    } catch (e) {
      console.error('[signaler]', e);
      const code = e && e.code ? ` (${e.code})` : '';
      setStatus("Impossible d'envoyer le signalement pour le moment" + code + ". Réessayez plus tard.", 'err');
    } finally {
      send.disabled = false;
    }
  });

  $('sg-open').addEventListener('click', open);
  $('sg-cancel').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && overlay.classList.contains('is-open')) close(); });
})();
