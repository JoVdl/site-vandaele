// Vidéos des cartes : chargées et lancées seulement quand elles arrivent à l'écran (allège la page sur mobile)
(() => {
  const vids = document.querySelectorAll('video[data-lazy-play]');
  if (!vids.length) return;
  const start = v => { if (v.preload === 'none') v.preload = 'auto'; v.play().catch(() => {}); };
  if (!('IntersectionObserver' in window)) { vids.forEach(start); return; }
  const io = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) start(e.target); else e.target.pause();
  }), { rootMargin: '200px 0px' });
  vids.forEach(v => io.observe(v));
})();

﻿/* ============================================================
   CURAGE VANDAELE – MAIN JS
   ============================================================ */

// ── VIDEO SEQUENCE (data-srcs) ──
document.querySelectorAll('video[data-srcs]').forEach(video => {
  const srcs = video.dataset.srcs.split(',');
  let idx = 0;
  video.addEventListener('ended', () => {
    idx = (idx + 1) % srcs.length;
    const src = video.querySelector('source');
    if (src) src.src = srcs[idx];
    video.load();
    video.play().catch(() => {});
  });
});

// ── NAVBAR scroll ──
const header = document.getElementById('site-header');
if (header) {
  window.addEventListener('scroll', () => {
    header.classList.toggle('scrolled', window.scrollY > 40);
  }, { passive: true });
}

// ── MOBILE NAV ──
const navToggle = document.getElementById('nav-toggle');
const navLinks  = document.getElementById('nav-links');
if (navToggle && navLinks) {
  navToggle.addEventListener('click', () => {
    const open = navLinks.classList.toggle('open');
    navToggle.setAttribute('aria-expanded', open);
  });
  navLinks.querySelectorAll('a').forEach(a => {
    a.addEventListener('click', () => navLinks.classList.remove('open'));
  });
}

// ── ACTIVE NAV LINK ──
const currentPath = location.pathname.split('/').pop() || 'index.html';
document.querySelectorAll('.nav-link').forEach(a => {
  const href = a.getAttribute('href').split('#')[0];
  a.classList.toggle('active', href === currentPath);
});

// ── CONTACT FORM ──
const contactForm = document.getElementById('contact-form');
if (contactForm) {
  contactForm.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = contactForm.querySelector('[type=submit]');
    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Envoi en cours…';

    const key = contactForm.querySelector('[name=access_key]').value;
    if (!key || key === 'VOTRE_CLE_WEB3FORMS') {
      showToast('Clé Web3Forms manquante — configurez-la dans index.html', 'error');
      btn.disabled = false;
      btn.textContent = original;
      return;
    }

    const nom     = contactForm.querySelector('[name=nom]')?.value?.trim()     || '';
    const email   = contactForm.querySelector('[name=email]')?.value?.trim()   || '';
    const tel     = contactForm.querySelector('[name=tel]')?.value?.trim()     || '';
    const message = contactForm.querySelector('[name=message]')?.value?.trim() || '';

    try {
      const fd = new FormData(contactForm);
      fd.append('_cc', 'vandaelemarcel@orange.fr');
      const res  = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        body: fd
      });
      const data = await res.json();
      if (data.success) {
        // Sauvegarde dans Firebase (dashboard admin)
        if (typeof firebase !== 'undefined') {
          try {
            await firebase.firestore().collection('demandes').add({
              type:       'contact',
              nom, email, telephone: tel, message,
              statut:     'nouveau',
              note_admin: null,
              created_at: firebase.firestore.FieldValue.serverTimestamp(),
            });
          } catch (e) { console.error('[Firebase] Sauvegarde contact échouée :', e.code, e.message); }
        }
        showToast('Message envoyé ! Nous vous répondrons sous 48 h.', 'success');
        contactForm.reset();
      } else {
        showToast('Erreur lors de l\'envoi. Appelez-nous directement.', 'error');
      }
    } catch {
      showToast('Erreur réseau. Appelez-nous au 06 32 44 11 17.', 'error');
    }

    btn.disabled = false;
    btn.textContent = original;
  });
}

// ── CHANTIERS FILTER ──
const filterBtns = document.querySelectorAll('.filter-btn');
if (filterBtns.length) {
  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      filterBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const cat = btn.dataset.filter;
      document.querySelectorAll('[data-cat]').forEach(card => {
        card.style.display = (cat === 'all' || card.dataset.cat === cat) ? '' : 'none';
      });
    });
  });
}

// ── TOAST ──
function showToast(msg, type = '') {
  const t = document.createElement('div');
  t.className = 'toast' + (type ? ' toast--' + type : '');
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 400);
  }, 4000);
}

// ── RGPD COOKIE BANNER ──
(function () {
  if (localStorage.getItem('cookies_choice')) return;
  const banner = document.getElementById('cookie-banner');
  if (!banner) return;
  setTimeout(() => banner.classList.add('visible'), 600);

  document.getElementById('cookie-accept').addEventListener('click', () => {
    localStorage.setItem('cookies_choice', 'accepted');
    banner.classList.remove('visible');
    document.body.classList.remove('cookie-visible');
  });
  document.getElementById('cookie-refuse').addEventListener('click', () => {
    localStorage.setItem('cookies_choice', 'refused');
    banner.classList.remove('visible');
    document.body.classList.remove('cookie-visible');
  });

  document.body.classList.add('cookie-visible');
  banner.addEventListener('transitionend', () => {
    if (!banner.classList.contains('visible')) document.body.classList.remove('cookie-visible');
  });
})();

// ── DRAGUE VERTICALE v3 – vue du dessus · machine descend · tuyau + bassin ──
(function () {
  const strip    = document.getElementById('dg-s-strip');
  const machine  = document.getElementById('dg-s-machine');
  const basinMud = document.getElementById('dg-s-basin-mud');
  const dgPipe   = document.getElementById('dg-s-pipe');
  const dgTurb   = document.getElementById('dg-s-turb');
  if (!strip || !machine) return;

  // Hauteur totale machine non scalée : SVG tout-en-un (corps + bras + tête de coupe)
  const MACHINE_H_BASE = 102;
  const HEADER_H       = 88;
  const MARGIN_B       = 20;

  // Facteur d'échelle CSS selon la largeur d'écran (doit correspondre aux media queries)
  function getScale() {
    const w = window.innerWidth;
    if (w <= 767)  return 0.37;
    if (w <= 1199) return 0.62;
    return 1;
  }

  function update() {
    const viewH     = window.innerHeight;
    const scrollMax = document.documentElement.scrollHeight - viewH;
    const progress  = scrollMax > 0 ? Math.min(window.scrollY / scrollMax, 1) : 0;

    const scale     = getScale();
    const machineH  = Math.round(MACHINE_H_BASE * scale);

    // Position verticale de la machine (haut → bas)
    const topMin = HEADER_H;
    const topMax = viewH - machineH - MARGIN_B;
    const top    = Math.round(topMin + progress * Math.max(0, topMax - topMin));
    machine.style.top = top + 'px';

    // Tuyau : s'arrête à la poupe (haut de la drague)
    if (dgPipe) dgPipe.style.bottom = (viewH - top) + 'px';

    // Nuage de vase : suit la tête de coupe (bas de la drague)
    if (dgTurb) dgTurb.style.top = (top + machineH - 8) + 'px';

    // Remplissage du bassin (0 → 100 % au scroll)
    if (basinMud) basinMud.style.height = (progress * 100).toFixed(1) + '%';

    // Gradient : eau bleue jusqu'à la tête de coupe, puis vase immédiatement dessous
    const splitY = top + machineH;
    const sp     = (splitY / viewH * 100);
    const s      = v => Math.min(100, Math.max(0, v)).toFixed(1);

    strip.style.background = [
      'linear-gradient(to bottom,',
      '#05182a 0%,',
      `#0c4a80 ${s(sp - 10)}%,`,
      `#1870b0 ${s(sp - 2)}%,`,
      `#8a5010 ${s(sp + 1)}%,`,
      `#7a3c10 ${s(sp + 10)}%,`,
      `#3a1808 ${s(sp + 24)}%,`,
      '#150803 100%)'
    ].join(' ');
  }

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
})();

// ── SCROLL ANIMATIONS ──
const observer = new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if (e.isIntersecting) {
      e.target.style.opacity = '1';
      e.target.style.transform = 'translateY(0)';
    }
  });
}, { threshold: 0.12 });

document.querySelectorAll('.service-card, .chantier-card, .feature, .conseil-card, .article-card').forEach(el => {
  el.style.opacity = '0';
  el.style.transform = 'translateY(24px)';
  el.style.transition = 'opacity .5s ease, transform .5s ease';
  observer.observe(el);
});

// ── HERO REEL ──
(function () {
  // On desktop, swap portrait videos to landscape alternate when available
  if (window.innerWidth > 768) {
    document.querySelectorAll('.hero-reel-slide[data-landscape-src]').forEach(slide => {
      const src = slide.dataset.landscapeSrc;
      slide.querySelectorAll('source').forEach(s => s.src = src);
      slide.querySelectorAll('video').forEach(v => v.load());
    });
  }

  const slides = Array.from(document.querySelectorAll('.hero-reel-slide'));
  const dots   = Array.from(document.querySelectorAll('.hero-reel-dot'));
  const label  = document.querySelector('.hero-reel-label');
  if (slides.length < 2) return;

  function pauseSlide(slide) {
    slide.querySelectorAll('video').forEach(v => v.pause());
  }
  function playSlide(slide) {
    slide.querySelectorAll('video').forEach(v => { v.currentTime = 0; v.play().catch(() => {}); });
  }

  let cur = 0;
  const DURATION = 7000;

  function goTo(idx) {
    slides[cur].classList.remove('is-active');
    dots[cur].classList.remove('is-active');
    pauseSlide(slides[cur]);
    cur = idx;
    const next = slides[cur];
    playSlide(next);
    next.classList.add('is-active');
    dots[cur].classList.add('is-active');
    if (label) label.textContent = next.dataset.label || '';
  }

  dots.forEach((dot, i) => dot.addEventListener('click', () => { clearInterval(timer); goTo(i); timer = setInterval(advance, DURATION); }));

  function advance() { goTo((cur + 1) % slides.length); }
  let timer = setInterval(advance, DURATION);
})();

// ── ZONE D'INTERVENTION MAP ──
(function () {
  const el = document.getElementById('zone-map');
  if (!el) return;

  function initMap() {
    const map = L.map('zone-map', {
      zoomControl: false, scrollWheelZoom: false,
      dragging: false, touchZoom: false, doubleClickZoom: false
    }).setView([46.5, 2.2], 5);

    // Fond de carte IGN (sans clé d'API), comme sur la carte de l'estimation
    L.tileLayer('https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image%2Fpng&STYLE=normal', {
      attribution: '© <a href="https://www.ign.fr/">IGN</a> – Géoplateforme',
      maxZoom: 18
    }).addTo(map);

    const icon = L.divIcon({
      className: '', html: '<div class="zone-marker-pulse"></div>',
      iconSize: [14, 14], iconAnchor: [7, 7]
    });
    L.marker([50.317867, 1.915533], { icon })
      .bindTooltip('Base · Tortefontaine (62)', {
        permanent: true, direction: 'right', className: 'zone-tip', offset: [10, 0]
      })
      .addTo(map);
  }

  const obs = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting) return;
    obs.disconnect();
    if (window.L) { initMap(); return; }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(link);
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.onload = initMap;
    document.head.appendChild(script);
  }, { threshold: 0.1 });
  obs.observe(el);
})();
