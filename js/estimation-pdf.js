// ── RÉCAPITULATIF PDF DE L'ESTIMATION (côté client) ──────────
// PDF imprimable : coordonnées, chantier, carte des tracés, travaux envisagés (sans détail du
// chiffrage), fourchette globale, points réglementaires repérés et suite à donner.
// Dépend de js/estimation.js (state, lastEstMin/lastEstMax, window._mapSnapshot…).
// jsPDF est chargé à la demande depuis cdnjs.
(function () {
  const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
  const GREEN = [47, 74, 63], GREEN_L = [232, 245, 238], GREY = [107, 114, 128], DARK = [17, 24, 39];

  function loadJsPdf() {
    if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = JSPDF_URL; s.async = true;
      s.onload = () => window.jspdf?.jsPDF ? res(window.jspdf.jsPDF) : rej(new Error('jsPDF indisponible'));
      s.onerror = () => rej(new Error('jsPDF indisponible'));
      document.head.appendChild(s);
    });
  }

  // Texte compatible avec les polices standard du PDF : pas d'émoji, espaces normales
  function clean(t) {
    return String(t ?? '')
      .replace(/[   ]/g, ' ')
      .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
      .replace(/[≈]/g, 'env.').replace(/[→]/g, '->').replace(/[ᵉ]/g, 'e')
      .replace(/\s+/g, ' ').trim();
  }
  const nf = v => Math.round(v).toLocaleString('fr-FR').replace(/[  ]/g, ' ');
  const val = id => document.getElementById(id)?.value?.trim() || '';
  const radioLabel = (name, v) => {
    const inp = document.querySelector(`input[name="${name}"][value="${v}"]`);
    const lab = inp && (document.querySelector(`label[for="${inp.id}"]`) || inp.closest('label'));
    return clean(lab?.querySelector('.zone-label, .t-label, span')?.textContent || lab?.textContent || '');
  };

  // Logo du site (SVG) converti en image pour le PDF
  function logoPng() {
    return new Promise(res => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = 480; c.height = Math.round(480 * (img.naturalHeight || 1) / (img.naturalWidth || 1));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          res({ data: c.toDataURL('image/png'), ratio: c.height / c.width });
        } catch (e) { res(null); }
      };
      img.onerror = () => res(null);
      img.src = 'assets/logo.svg';
      setTimeout(() => res(null), 4000);
    });
  }

  // ── Contenu : ce qui intéresse le client, sans le détail des prix ──
  function projectFacts() {
    const f = [];
    const zt = radioLabel('zone-type', state.zoneType);
    if (zt) f.push(['Type de site', zt]);
    if (state.zoneType === 'riviere' && state.fosseLongueurM) {
      const n = (state.lineaires || []).length;
      f.push(['Cours d\'eau', `${state.riviereNom ? state.riviereNom + ' : ' : ''}${nf(state.fosseLongueurM)} m${n > 1 ? ' en ' + n + ' tronçons' : ''}, ${String(state.fosseLargeurM || 2).replace('.', ',')} m de large`]);
    }
    if (state.zoneType === 'fosse' && state.fosseLongueurM) {
      f.push(['Fossé', `${nf(state.fosseLongueurM)} m de long, ${String(state.fosseLargeurM || 2).replace('.', ',')} m de large`]);
    }
    const ponds = state.ponds || [];
    if (ponds.length > 1) f.push(['Étangs mesurés', ponds.map((p, i) => `Étang ${i + 1} : ${nf(p.surfM2)} m²`).join(' · ')]);
    if (state.surface > 0) f.push(['Surface en eau', state.surface >= 1 ? `${String((state.surface).toFixed(2)).replace('.', ',')} ha (${nf(state.surface * 10000)} m²)` : `${nf(state.surface * 10000)} m²`]);
    // Volume de vase à curer : surface × part à curer × épaisseur de vase
    if (state.surface > 0 && (state.travaux.has('curage') || state.travaux.has('hydrocurage'))) {
      const both = state.travaux.has('curage') && state.travaux.has('hydrocurage');
      const vol = state.travaux.has('curage') || both
        ? state.surface * 10000 * ((state.pctCurage ?? 100) / 100) * ((state.profVase ?? 0) / 100)
        : state.surface * 10000 * ((state.epaisseurHydro ?? 0) / 100);
      const ep = state.travaux.has('curage') || both ? state.profVase : state.epaisseurHydro;
      if (vol > 0) f.push(['Volume de vase à curer', `environ ${nf(vol)} m³ (${ep} cm de vase en moyenne${(state.travaux.has('curage') || both) && (state.pctCurage ?? 100) < 100 ? ', sur ' + state.pctCurage + ' % de la surface' : ''})`]);
    }
    // Zone(s) de stockage de la vase tracées sur la carte
    const stock = [];
    if (state.travaux.has('hydrocurage') && state.epandageSurfaceHydro) stock.push(state.epandageSurfaceHydro);
    if (state.travaux.has('curage') && state.epandageSurfaceCurage && state.epandageSurfaceCurage !== state.epandageSurfaceHydro) stock.push(state.epandageSurfaceCurage);
    if (stock.length) f.push(['Stockage de la vase', stock.map(m2 => `${nf(m2)} m²`).join(' + ') + ' (zone tracée sur le plan)']);
    const acc = { facile: 'Facile', moyen: 'Moyen', difficile: 'Difficile' }[state.acces];
    if (acc) f.push(['Accès des engins', acc]);
    const probs = [...document.querySelectorAll('input[name="problemes"]:checked')]
      .map(cb => clean(document.querySelector(`label[for="${cb.id}"] .prob-text`)?.childNodes[0]?.textContent || '')).filter(Boolean);
    if (probs.length) f.push(['Constats', probs.join(' · ')]);
    return f;
  }

  function worksList() {
    const w = [];
    const t = state.travaux;
    const destVase = d => ({ 'sur-place': 'stockage sur votre terrain', evacuation: 'évacuation par nos soins', valorisation: 'valorisation agricole', none: 'à définir ensemble' })[d] || '';
    const both = t.has('curage') && t.has('hydrocurage');
    if (both || t.has('curage')) {
      const surfM2 = (state.surface > 0 ? state.surface : 0) * 10000;
      const vol = surfM2 ? Math.round(surfM2 * ((state.pctCurage ?? 100) / 100) * ((state.profVase ?? 0) / 100)) : 0;
      const d = [];
      if (state.profVase) d.push(`épaisseur de vase estimée : ${state.profVase} cm`);
      if (vol) d.push(`volume à extraire : environ ${nf(vol)} m³`);
      if (destVase(state.destinationVase)) d.push(`vase : ${destVase(state.destinationVase)}`);
      w.push([both ? 'Curage mécanique ou par aspiration' : 'Curage mécanique', d.join(' ; ') + (both ? '. La méthode la plus adaptée sera choisie lors de la visite.' : '')]);
    } else if (t.has('hydrocurage')) {
      const surfM2 = (state.surface > 0 ? state.surface : 0) * 10000;
      const vol = surfM2 ? Math.round(surfM2 * (state.epaisseurHydro || 0) / 100) : 0;
      const d = [];
      if (state.epaisseurHydro) d.push(`épaisseur de vase estimée : ${state.epaisseurHydro} cm`);
      if (vol) d.push(`volume à extraire : environ ${nf(vol)} m³`);
      if (destVase(state.destinationVaseHydro)) d.push(`vase : ${destVase(state.destinationVaseHydro)}`);
      w.push(['Curage par aspiration', d.join(' ; ')]);
    }
    if (t.has('faucardage')) {
      const d = [];
      if (state.surfFaucMesure != null) d.push(`surface : ${state.surfFaucMesure >= 1 ? String(state.surfFaucMesure.toFixed(2)).replace('.', ',') + ' ha' : nf(state.surfFaucMesure * 10000) + ' m²'}`);
      else if (state.pctFauc) d.push(`environ ${state.pctFauc} % de la surface`);
      const ex = { 'sur-place': 'végétation laissée sur place', 'export-terrain': 'végétation ramassée et mise en tas sur votre terrain', 'reprise-terrain': 'végétation ramassée et mise en tas sur un autre point du terrain', 'export-complet': 'végétation ramassée et évacuée' }[state.faucExport];
      if (ex) d.push(ex);
      if (state.faucJussie) d.push('présence de jussie signalée');
      w.push(['Faucardage', d.join(' ; ')]);
    }
    if (t.has('berges')) {
      const ty = { enrochement: 'enrochement', palplanche: 'palplanches', gabion: 'gabions', vegetal: 'génie végétal', retalutage: 'reprofilage de la berge', conseil: 'solution à définir ensemble' }[state.typeBerge] || '';
      w.push(['Défenses de berges', [state.lgBerges ? `${nf(state.lgBerges)} mètres linéaires` : '', ty].filter(Boolean).join(' ; ')]);
    }
    if (t.has('broyage-roseaux')) {
      const so = { broyage: 'broyage sur place', tas: 'fauche, ramassage et mise en tas', export: 'fauche, ramassage et évacuation' }[state.sortieRoseaux] || '';
      w.push(['Broyage / fauche des roseaux', [state.surfBroyageRoseaux ? `${String(state.surfBroyageRoseaux).replace('.', ',')} ha` : '', so].filter(Boolean).join(' ; ')]);
    }
    if (t.has('broyage-forestier')) {
      const de = { legere: 'végétation légère', moyenne: 'végétation moyenne', dense: 'végétation dense' }[state.densiteBroyage] || '';
      w.push(['Broyage forestier', [state.surfBroyageForestier ? `${String(state.surfBroyageForestier).replace('.', ',')} ha` : '', de].filter(Boolean).join(' ; ')]);
    }
    if (t.has('diagnostic')) w.push(['Diagnostic et visite technique', 'gratuit, pour définir ensemble les travaux adaptés']);
    return w;
  }


  // ── FICHES DES TRAVAUX : explication et photo de chaque travail retenu ──
  // Pensées pour présenter le projet à un tiers (copropriété, mairie, association…) : pas de prix.
  const SHEETS = {
    curage: {
      title: 'Curage mécanique', img: 'assets/img/curage-mecanique-5.jpg',
      intro: 'La vase et les sédiments accumulés au fond du plan d’eau sont extraits à la pelle hydraulique, depuis les berges ou après mise en assec (vidange) de l’étang.',
      points: [
        'Pelle hydraulique sur chenilles, travaillant depuis la rive ou dans l’étang vidé ; bull ou tombereau pour déplacer les sédiments.',
        'Adapté aux étangs fortement envasés, aux grands volumes et aux fossés.',
        'Le fond retrouve sa profondeur : meilleure oxygénation de l’eau, moins d’algues et d’odeurs, plan d’eau plus durable.',
      ],
    },
    hydrocurage: {
      title: 'Curage par aspiration (hydrocurage)', img: 'assets/img/curage-par-aspiration-douve.jpg',
      intro: 'Une drague flottante met la vase en suspension puis l’aspire par pompage, sans vider le plan d’eau. La vase est refoulée par une conduite vers une zone de décantation.',
      points: [
        'Pas de vidange : la faune, la flore et les berges sont préservées.',
        'Adapté aux étangs, douves, lagunes et plans d’eau difficiles d’accès pour une pelle.',
        'L’eau débarrassée de la vase retourne dans le plan d’eau ; les sédiments séchés peuvent être valorisés.',
      ],
    },
    faucardage: {
      title: 'Faucardage', img: 'assets/img/faucardage-et-suppression-de-vegetation.jpg',
      intro: 'Coupe et ramassage de la végétation aquatique (herbiers, nénuphars, jussie, myriophylle…) qui envahit le plan d’eau, à l’aide d’un bateau faucardeur.',
      points: [
        'Intervention depuis l’eau, sans mise à sec ni engin sur les berges.',
        'Les végétaux coupés sont ramassés pour éviter qu’ils ne pourrissent au fond de l’eau.',
        'Le plan d’eau retrouve sa surface libre ; un entretien régulier limite la repousse des espèces envahissantes.',
      ],
    },
    berges: {
      title: 'Défenses de berges', img: 'assets/img/defense-de-berges-palplanches-bois.jpg',
      imgBy: { enrochement: 'assets/img/berge-enrochement.jpg', gabion: 'assets/img/berge-gabions.jpg', vegetal: 'assets/img/berge-fascines.jpg',
               retalutage: 'assets/img/curage-mecanique-8.jpg', palplanche: 'assets/img/defense-de-berges-palplanches-bois.jpg' },
      creditBy: { enrochement: 'Photo : HomeSpot HQ, CC BY 2.0, Wikimedia Commons',
                  gabion: 'Photo : Lamiot, CC BY-SA 3.0, Wikimedia Commons', vegetal: 'Photo : KWynn42, CC BY-SA 3.0, Wikimedia Commons' },
      intro: 'Les berges reculent sous l’effet des vagues, des crues, du gel et des animaux. Une protection adaptée stoppe l’érosion et stabilise les rives.',
      points: [
        'Solutions selon le sol et l’usage du site : palplanches bois, acier ou PVC, enrochement, gabions, génie végétal ou reprofilage de la berge.',
        'Pose à la mini-pelle ou à la pelle, avec remblai et remise en état derrière l’ouvrage.',
        'Rives stables et sûres, plan d’eau protégé du comblement par les terres.',
      ],
    },
    'broyage-roseaux': {
      title: 'Broyage et fauche des roseaux', img: 'assets/img/fauchage-de-roseaux-avec-exportation.jpg',
      intro: 'Entretien des roselières et des zones humides par broyage ou fauche, avec des chenillettes à larges chenilles qui circulent sur les sols mous sans les abîmer.',
      points: [
        'Faible pression au sol : accès aux zones marécageuses et aux berges inondées.',
        'Selon le besoin : broyage sur place, ou fauche avec ramassage, mise en tas ou évacuation.',
        'Les roseaux sont contenus et le plan d’eau ou la zone humide reste ouvert.',
      ],
    },
    'broyage-forestier': {
      title: 'Broyage forestier', img: 'assets/img/broyage-forestier.jpg',
      intro: 'Débroussaillage et broyage de la végétation ligneuse (ronciers, taillis, arbustes) en bord de plan d’eau ou en zone humide boisée, avec une pelle équipée d’un broyeur.',
      points: [
        'Intervention en terrain difficile : pente, sol humide, lisière boisée.',
        'Dégage les abords et prépare souvent d’autres travaux (berges, curage).',
        'La matière broyée reste sur place ou peut être évacuée.',
      ],
    },
    diagnostic: {
      title: 'Diagnostic et visite technique', img: 'assets/img/diagnostic-terrain.jpg',
      intro: 'Visite gratuite sur place pour comprendre l’état du plan d’eau et définir avec vous les travaux utiles.',
      points: [
        'Relevé des profondeurs et de l’épaisseur de vase, état des berges et des ouvrages.',
        'Repérage des accès pour les engins et des zones de stockage possibles.',
        'Propositions priorisées et devis détaillé.',
      ],
    },
  };
  const VASE_SHEET = {
    sac: { title: 'Devenir de la vase : tubes géotextiles', img: 'assets/img/geotube-chantier.png',
      intro: 'La vase aspirée est envoyée dans de grands tubes en géotextile posés sur le terrain. L’eau s’en échappe filtrée, la vase reste piégée et sèche dans le tube.',
      points: ['Solution compacte quand la place manque sur le terrain.', 'L’eau filtrée retourne au milieu naturel ; la vase séchée peut ensuite être étalée ou évacuée.'] },
    bassin: { title: 'Devenir de la vase : bassin de décantation', img: 'assets/img/bassin-rempli.jpg',
      intro: 'Un bassin est créé à la pelle sur votre terrain pour recevoir la vase aspirée. Elle s’y dépose et sèche, l’eau claire en ressort.',
      points: ['La vase séchée devient une terre fine, souvent réutilisable sur place (régalage, amendement).', 'Le terrain est remis en forme une fois la vase sèche.'] },
    terrain: { title: 'Devenir de la vase : stockage sur votre terrain', img: 'assets/img/vase-sechee.jpg',
      intro: 'La vase extraite est déposée sur la zone de votre terrain choisie pour le stockage, où elle sèche avant d’être régalée.',
      points: ['Pas de transport : solution la plus économique quand la place existe.', 'Une fois sèche, la vase se travaille comme une terre et peut être étalée.'] },
    evacuation: { title: 'Devenir de la vase : évacuation', img: 'assets/img/travaux-de-curage.jpg',
      intro: 'La vase est chargée et transportée hors du site, vers une filière adaptée.',
      points: ['Aucun stockage sur votre terrain.', 'Le site est laissé propre en fin de chantier.'] },
  };

  // Image du site réduite (900 px au plus) pour garder un PDF léger
  function loadImg(src) {
    return new Promise(res => {
      const img = new Image();
      img.onload = () => {
        try {
          const k = Math.min(1, 900 / img.naturalWidth);
          const c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          g.drawImage(img, 0, 0, c.width, c.height);
          res({ data: c.toDataURL('image/jpeg', 0.8), ratio: c.height / c.width });
        } catch (e) { res(null); }
      };
      img.onerror = () => res(null);
      setTimeout(() => res(null), 6000);
      img.src = src;
    });
  }

  // Fiches à afficher selon les travaux et le devenir de la vase choisis
  function sheetsFor() {
    const t = state.travaux, out = [];
    const both = t.has('curage') && t.has('hydrocurage');
    ['curage', 'hydrocurage', 'faucardage', 'berges', 'broyage-roseaux', 'broyage-forestier', 'diagnostic'].forEach(k => {
      if (!t.has(k)) return;
      const sh = { ...SHEETS[k] };
      if (k === 'berges' && sh.imgBy?.[state.typeBerge]) { sh.img = sh.imgBy[state.typeBerge]; sh.credit = sh.creditBy?.[state.typeBerge] || ''; }
      if (both && k === 'hydrocurage') sh.note = 'Les deux méthodes de curage sont présentées : la plus adaptée à votre plan d’eau sera choisie lors de la visite technique.';
      out.push(sh);
    });
    // Devenir de la vase
    const hydro = t.has('hydrocurage') && !both, curage = t.has('curage') || both;
    const dest = hydro ? state.destinationVaseHydro : curage ? state.destinationVase : null;
    if (dest === 'evacuation' || dest === 'valorisation') out.push(VASE_SHEET.evacuation);
    else if (dest === 'sur-place') {
      const st = hydro ? state.stockTypeHydro : state.stockTypeCurage;
      out.push(st === 'sac' ? VASE_SHEET.sac : (hydro || both) ? VASE_SHEET.bassin : VASE_SHEET.terrain);
    }
    return out;
  }

  function envFindings() {
    return [...document.querySelectorAll('#zone-info .zone-item-name')].map(e => clean(e.textContent)).filter(Boolean);
  }

  async function buildPdf() {
    const jsPDF = await loadJsPdf();
    const sheets = sheetsFor();
    const [snap, logo, ...sheetImgs] = await Promise.all([
      (window._mapSnapshot ? window._mapSnapshot(1400, 760).catch(() => null) : Promise.resolve(null)),
      logoPng(),
      ...sheets.map(sh => loadImg(sh.img)),
    ]);
    const companyImg = await loadImg('assets/img/nous-connaitre-ets-vandaele-2.jpg');
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const PW = 210, M = 15, CW = PW - 2 * M;
    let y = 0;
    const date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

    const ensure = h => { if (y + h > 280) { doc.addPage(); y = 18; } };
    const title = txt => {
      ensure(14);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...GREEN);
      doc.text(clean(txt), M, y); y += 2;
      doc.setDrawColor(...GREEN); doc.setLineWidth(0.4); doc.line(M, y, M + CW, y); y += 6;
    };
    const rows = list => {
      list.forEach(([k, v]) => {
        doc.setFontSize(9.5);
        const vLines = doc.splitTextToSize(clean(v), CW - 52);
        ensure(vLines.length * 4.6 + 2);
        doc.setFont('helvetica', 'normal'); doc.setTextColor(...GREY); doc.text(clean(k), M, y);
        doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK); doc.text(vLines, M + 52, y);
        y += vLines.length * 4.6 + 1.6;
      });
      y += 2;
    };

    // En-tête
    doc.setFillColor(...GREEN); doc.rect(0, 0, PW, 30, 'F');
    if (logo) {
      // Logo clair : posé directement sur le bandeau vert
      const lw = 40, lh = Math.min(20, lw * logo.ratio);
      doc.addImage(logo.data, 'PNG', M, 15 - lh / 2, lh / logo.ratio, lh);
    }
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
    doc.text('Votre projet et son estimation', PW - M, 13, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(`ETS Vandaele Marcel & Fils · établi le ${date}`, PW - M, 19.5, { align: 'right' });
    doc.text('Curage d’étangs · faucardage · défenses de berges, depuis 1953', PW - M, 24.5, { align: 'right' });
    y = 40;

    // Coordonnées et chantier
    title('Vos coordonnées et votre chantier');
    const name = [val('c-prenom'), val('c-nom')].filter(Boolean).join(' ');
    const contact = [];
    if (name) contact.push(['Nom', name]);
    if (val('c-org')) contact.push(['Organisme', val('c-org')]);
    if (val('c-tel')) contact.push(['Téléphone', val('c-tel')]);
    if (val('c-email')) contact.push(['Email', val('c-email')]);
    if (val('adresse')) contact.push(['Adresse du chantier', val('adresse')]);
    rows(contact.concat(projectFacts()));

    // Carte : plan de situation, puis le détail de chaque pastille (É1, B2, S…)
    const mapImg = snap && (snap.img || snap);
    if (mapImg && typeof mapImg === 'string') {
      const ih = CW * (snap.H || 760) / (snap.W || 1400);
      ensure(ih + 10);
      doc.addImage(mapImg, 'JPEG', M, y, CW, ih);
      doc.setDrawColor(200, 200, 200); doc.setLineWidth(0.3); doc.rect(M, y, CW, ih);
      y += ih + 4;
      const leg = (snap.legend || []);
      if (leg.length) {
        const colW = CW / 2, lineH = 5;
        const rowsN = Math.ceil(leg.length / 2);
        ensure(rowsN * lineH + 6);
        leg.forEach((it, i) => {
          const cx = M + (i % 2) * colW, cy = y + Math.floor(i / 2) * lineH;
          const hx = /^#([0-9a-f]{6})$/i.exec(it.color || '');
          const rgb = hx ? [0, 2, 4].map(o => parseInt(hx[1].slice(o, o + 2), 16)) : ((it.color || '').match(/\d+/g) || [157, 23, 77]).slice(0, 3).map(Number);
          doc.setDrawColor(...rgb); doc.setFillColor(255, 255, 255); doc.setLineWidth(0.5);
          doc.circle(cx + 2.4, cy - 1.2, 2.3, 'FD');
          doc.setFont('helvetica', 'bold'); doc.setFontSize(it.code.length > 2 ? 5.5 : 6.5); doc.setTextColor(...rgb);
          doc.text(clean(it.code), cx + 2.4, cy - 0.3, { align: 'center' });
          doc.setFontSize(8.8); doc.setTextColor(...DARK); doc.text(clean(it.name), cx + 6.5, cy);
          const nw = doc.getTextWidth(clean(it.name));
          doc.setFont('helvetica', 'normal'); doc.setTextColor(...GREY);
          if (it.detail) doc.text(clean(it.detail), cx + 8 + nw, cy);
        });
        y += rowsN * lineH + 1;
      }
      doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(...GREY);
      doc.text('Plan de situation établi d’après les tracés réalisés sur la carte de l’outil d’estimation.', M, y + 1);
      y += 8;
    }

    // Estimation globale
    const ht = state.typeClient !== 'particulier';
    const range = (lastEstMin || lastEstMax) ? (lastEstMin === 0 && lastEstMax === 0 ? 'Gratuit' : `${nf(lastEstMin)} € – ${nf(lastEstMax)} €`) : 'À établir lors de la visite';
    ensure(34);
    doc.setFillColor(...GREEN_L); doc.setDrawColor(...GREEN); doc.setLineWidth(0.5);
    doc.roundedRect(M, y, CW, 28, 3, 3, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...GREEN);
    doc.text('Estimation indicative', M + 6, y + 8);
    doc.setFontSize(20); doc.setTextColor(...DARK);
    doc.text(range + (range.includes('€') ? (ht ? ' HT' : ' TTC') : ''), M + 6, y + 18);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...GREY);
    doc.text(ht ? 'Prix hors taxes, TVA 20 % en sus. Fourchette globale pour l’ensemble des travaux ci-dessus.' : 'Fourchette globale toutes taxes comprises pour l’ensemble des travaux ci-dessus.', M + 6, y + 24.5);
    y += 36;

    // Travaux envisagés
    const works = worksList();
    if (works.length) {
      title('Travaux envisagés');
      // Fourchette de chaque travail (mobilisation et postes annexes compris), comme à l'écran
      const subs = typeof workSubtotals === 'function' ? workSubtotals() : [];
      const htW = state.typeClient !== 'particulier';
      const subFor = wk => {
        const k = /aspiration/.test(wk) && !/mécanique/.test(wk) ? 'hydro' : /Curage/.test(wk) ? 'curage' : /Faucardage/.test(wk) ? 'faucardage'
          : /berges/.test(wk) ? 'berges' : /roseaux/.test(wk) ? 'roseaux' : /forestier/.test(wk) ? 'forestier' : /Diagnostic/.test(wk) ? 'diagnostic' : '';
        const sb = subs.find(x => x.group === k);
        if (!sb) return '';
        return sb.min === 0 && sb.max === 0 ? 'Gratuit' : `${nf(sb.min)} € – ${nf(sb.max)} € ${htW ? 'HT' : 'TTC'}`;
      };
      works.forEach(([wk, d]) => {
        doc.setFontSize(10);
        const dl = d ? doc.splitTextToSize(clean(d.charAt(0).toUpperCase() + d.slice(1)), CW - 50) : [];
        ensure(6 + dl.length * 4.6);
        const price = subFor(wk);
        doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK); doc.text('• ' + clean(wk), M, y);
        if (price) { doc.setTextColor(...GREEN); doc.text(clean(price), M + CW, y, { align: 'right' }); doc.setTextColor(...DARK); }
        y += 5;
        if (dl.length) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(55, 65, 81); doc.text(dl, M + 4, y); y += dl.length * 4.6; }
        y += 2;
      });
      y += 2;
    }

    // Présentation des travaux (nouvelle page)
    if (sheets.length) {
      if (y > 150) { doc.addPage(); y = 18; } else y += 4;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...GREEN);
      doc.text('Présentation des travaux', M, y); y += 5;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...GREY);
      doc.text(doc.splitTextToSize('Ce que comprend chaque intervention, comment nous la réalisons et ce qu’elle apporte. Document utilisable pour présenter le projet (copropriété, mairie, association…).', CW), M, y + 2);
      y += 12;
      const IW = 62, TX = M + IW + 6, TW = CW - IW - 6;
      sheets.forEach((sh, i) => {
        const im = sheetImgs[i];
        const ih = im ? Math.min(46, IW * im.ratio) : 0;
        doc.setFontSize(9.2);
        const intro = doc.splitTextToSize(clean(sh.intro), TW);
        const pts = sh.points.map(pt => doc.splitTextToSize(clean(pt), TW - 4));
        const note = sh.note ? doc.splitTextToSize(clean(sh.note), TW) : [];
        const textH = 7 + intro.length * 4.3 + 2 + pts.reduce((a, l) => a + l.length * 4.3 + 1, 0) + (note.length ? note.length * 4.1 + 2 : 0);
        const h = Math.max(ih, textH) + 6;
        ensure(h);
        if (im) {
          doc.addImage(im.data, 'JPEG', M, y, IW, ih);
          doc.setDrawColor(220, 220, 220); doc.setLineWidth(0.2); doc.rect(M, y, IW, ih);
          if (sh.credit) {   // mention de l'auteur (licence libre)
            doc.setFont('helvetica', 'normal'); doc.setFontSize(5.8); doc.setTextColor(...GREY);
            doc.text(doc.splitTextToSize(clean(sh.credit), IW), M, y + ih + 2.6);
          }
        }
        let ty = y + 4;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(...GREEN);
        doc.text(clean(sh.title), im ? TX : M, ty); ty += 6;
        const tx = im ? TX : M;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9.2); doc.setTextColor(...DARK);
        doc.text(intro, tx, ty); ty += intro.length * 4.3 + 2;
        doc.setTextColor(55, 65, 81);
        pts.forEach(l => { doc.text('–', tx, ty); doc.text(l, tx + 4, ty); ty += l.length * 4.3 + 1; });
        if (note.length) { doc.setFont('helvetica', 'italic'); doc.setTextColor(...GREEN); doc.text(note, tx, ty + 1); ty += note.length * 4.1 + 2; }
        y = Math.max(y + ih, ty) + 7;
      });
    }

    // Déroulement d'un chantier
    title('Déroulement du chantier');
    [['1. Visite technique gratuite', 'Relevés sur place (profondeurs, vase, berges, accès) et échange sur vos attentes.'],
     ['2. Devis détaillé', 'Méthode retenue, volumes, délais et conditions d’intervention ; démarches administratives si nécessaires.'],
     ['3. Préparation', 'Accès des engins, zone de stockage ou d’évacuation, période d’intervention adaptée au milieu.'],
     ['4. Réalisation', 'Travaux menés par notre équipe avec notre propre matériel.'],
     ['5. Remise en état', 'Nettoyage du site, régalage des terres et contrôle avec vous en fin de chantier.']].forEach(([k, v]) => {
      doc.setFontSize(9.5);
      const l = doc.splitTextToSize(clean(v), CW - 52);
      ensure(l.length * 4.6 + 2);
      doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK); doc.text(clean(k), M, y);
      doc.setFont('helvetica', 'normal'); doc.setTextColor(55, 65, 81); doc.text(l, M + 52, y);
      y += l.length * 4.6 + 2;
    });
    y += 3;

    // Points réglementaires repérés
    const env = envFindings();
    if (env.length) {
      title('Points réglementaires repérés autour du site');
      doc.setFontSize(9.5);
      env.forEach(e => {
        const l = doc.splitTextToSize('• ' + e, CW - 2);
        ensure(l.length * 4.6 + 1);
        doc.setFont('helvetica', 'normal'); doc.setTextColor(...DARK); doc.text(l, M, y); y += l.length * 4.6 + 1;
      });
      doc.setFontSize(8.5); doc.setTextColor(...GREY);
      const n = doc.splitTextToSize('Données publiques indicatives (IGN, inventaires de zones humides). Les démarches éventuelles (loi sur l’eau, Natura 2000…) seront vérifiées ensemble ; nous pouvons vous accompagner dans ces démarches.', CW);
      ensure(n.length * 4 + 4); doc.text(n, M, y + 1); y += n.length * 4 + 6;
    }

    // L'entreprise
    title('ETS Vandaele Marcel & Fils');
    {
      const about = doc.splitTextToSize('Entreprise familiale fondée en 1953 et transmise sur trois générations, installée à Tortefontaine (Pas-de-Calais). Nous intervenons sur les étangs, douves, fossés, marais et zones humides des Hauts-de-France et au-delà : curage mécanique et par aspiration, faucardage, défenses de berges, broyage. Le chantier est réalisé par notre équipe, avec notre propre matériel adapté aux milieux humides.', companyImg ? CW - 46 : CW);
      const h = Math.max(companyImg ? 40 * companyImg.ratio : 0, about.length * 4.5) + 4;
      ensure(h);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.3); doc.setTextColor(...DARK);
      doc.text(about, M, y);
      if (companyImg) doc.addImage(companyImg.data, 'JPEG', M + CW - 40, y - 3, 40, Math.min(34, 40 * companyImg.ratio));
      y += h + 4;
    }

    // Et maintenant ?
    title('Et maintenant ?');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...DARK);
    const next = doc.splitTextToSize('Cette estimation est indicative. Pour établir un devis précis, nous convenons d’une visite technique gratuite sur place : volumes réels, nature du fond, accès des engins et contraintes du site.', CW);
    ensure(next.length * 4.6 + 22); doc.text(next, M, y); y += next.length * 4.6 + 4;
    doc.setFont('helvetica', 'bold'); doc.setTextColor(...GREEN);
    doc.text('06 32 44 11 17  ·  vandaelemarcel@orange.fr  ·  www.curagevandaele.fr', M, y); y += 5;
    doc.setFont('helvetica', 'normal'); doc.setTextColor(...GREY); doc.setFontSize(9);
    doc.text('ETS Vandaele Marcel & Fils – Tortefontaine (62140), Hauts-de-France', M, y);

    // Pied de page sur chaque page
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...GREY);
      doc.text('Document indicatif, non contractuel. Le prix définitif dépend des conditions réelles du chantier et sera fixé par devis après visite.', M, 290);
      doc.text(`${i} / ${pages}`, PW - M, 290, { align: 'right' });
    }
    const who = (val('c-nom') || 'estimation').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const filename = `recapitulatif-curage-vandaele-${who}.pdf`;
    doc.setProperties({ title: 'Votre projet et son estimation – ETS Vandaele', author: 'ETS Vandaele Marcel & Fils' });
    return { doc, filename };
  }

  // Le PDF s'ouvre dans un nouvel onglet (lecteur du navigateur : enregistrer, imprimer, partager).
  // L'onglet est ouvert tout de suite, au clic, pour ne pas être bloqué comme fenêtre surgissante.
  window.downloadEstimationPdf = async function (btn) {
    const lbl = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '⏳ Préparation du PDF…'; }
    let win = null;
    try {
      win = window.open('', '_blank');
      if (win) win.document.write('<!doctype html><meta charset="utf-8"><title>Préparation du récapitulatif…</title><body style="font-family:sans-serif;display:grid;place-items:center;height:90vh;color:#2F4A3F">⏳ Préparation de votre récapitulatif…</body>');
    } catch (e) { win = null; }
    try {
      const { doc, filename } = await buildPdf();
      const url = doc.output('bloburl', { filename });
      if (win && !win.closed) win.location.href = url;
      else doc.save(filename);   // onglet refusé par le navigateur : téléchargement direct
    } catch (e) {
      console.error('[PDF]', e);
      if (win && !win.closed) win.close();
      if (typeof showToast === 'function') showToast('Le PDF n’a pas pu être créé. Réessayez dans un instant.', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = lbl; }
    }
  };
})();
