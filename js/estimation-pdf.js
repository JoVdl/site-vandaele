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
    if (state.zoneType === 'fosse' && state.fosseLongueurM) {
      f.push(['Fossé', `${nf(state.fosseLongueurM)} m de long, ${String(state.fosseLargeurM || 2).replace('.', ',')} m de large`]);
    }
    const ponds = state.ponds || [];
    if (ponds.length > 1) f.push(['Étangs mesurés', ponds.map((p, i) => `Étang ${i + 1} : ${nf(p.surfM2)} m²`).join(' · ')]);
    if (state.surface > 0) f.push(['Surface en eau', state.surface >= 1 ? `${String((state.surface).toFixed(2)).replace('.', ',')} ha (${nf(state.surface * 10000)} m²)` : `${nf(state.surface * 10000)} m²`]);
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

  function envFindings() {
    return [...document.querySelectorAll('#zone-info .zone-item-name')].map(e => clean(e.textContent)).filter(Boolean);
  }

  async function buildPdf() {
    const jsPDF = await loadJsPdf();
    const [mapImg, logo] = await Promise.all([
      (window._mapSnapshot ? window._mapSnapshot(1400, 720).catch(() => null) : Promise.resolve(null)),
      logoPng(),
    ]);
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
    doc.text('Récapitulatif de votre estimation', PW - M, 13, { align: 'right' });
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

    // Carte
    if (mapImg) {
      const ih = CW * 720 / 1400;
      ensure(ih + 10);
      doc.addImage(mapImg, 'JPEG', M, y, CW, ih);
      doc.setDrawColor(200, 200, 200); doc.setLineWidth(0.3); doc.rect(M, y, CW, ih);
      y += ih + 4;
      doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(...GREY);
      doc.text('Plan de situation établi d’après les tracés réalisés sur la carte de l’outil d’estimation.', M, y);
      y += 8;
    }

    // Travaux envisagés
    const works = worksList();
    if (works.length) {
      title('Travaux envisagés');
      works.forEach(([wk, d]) => {
        doc.setFontSize(10);
        const dl = d ? doc.splitTextToSize(clean(d.charAt(0).toUpperCase() + d.slice(1)), CW - 6) : [];
        ensure(6 + dl.length * 4.6);
        doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK); doc.text('• ' + clean(wk), M, y); y += 5;
        if (dl.length) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(55, 65, 81); doc.text(dl, M + 4, y); y += dl.length * 4.6; }
        y += 2;
      });
      y += 2;
    }

    // Estimation globale
    const ht = state.typeClient === 'professionnel' || state.typeClient === 'collectivite';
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
    doc.save(`recapitulatif-curage-vandaele-${who}.pdf`);
  }

  window.downloadEstimationPdf = async function (btn) {
    const lbl = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '⏳ Préparation du PDF…'; }
    try {
      await buildPdf();
    } catch (e) {
      console.error('[PDF]', e);
      if (typeof showToast === 'function') showToast('Le PDF n’a pas pu être créé. Réessayez dans un instant.', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = lbl; }
    }
  };
})();
