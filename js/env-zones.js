// Moteur commun de vérification des zones environnementales
// (outil d'estimation et détail d'une demande dans l'admin).
// Chargé avant js/estimation.js et js/admin.js : tout ce qui est déclaré ici est global.

// ── VÉRIFICATION ZONES ENVIRONNEMENTALES ─────────────────
// Source : Géoplateforme IGN (data.geopf.fr), qui diffuse les inventaires officiels
// (INPN / PatriNat pour Natura 2000, ZNIEFF, Ramsar, biotopes, réserves ; zones humides
// effectives recensées pour la PAC). Le service accepte les appels depuis le site (CORS).
// Repli sur l'API Carto IGN pour Natura 2000 et ZNIEFF si la Géoplateforme ne répond pas.
// Messages honnêtes : ce qui n'a pas pu être vérifié est toujours dit.
const ENV_ABBR = {
  EIN:    '<abbr title="Évaluation des Incidences Natura 2000">EIN</abbr>',
  ZNIEFF: '<abbr title="Zone Naturelle d\'Intérêt Écologique, Faunistique et Floristique">ZNIEFF</abbr>',
};
const ENV_LAYERS = [
  { key: 'zh', layer: 'TOURBIERES_ZONES-HUMIDES.BCAE:bcae', type: 'zh', icon: '💧',
    name: 'Zone humide recensée',
    short: 'Zone humide',
    impact: `Zone humide effective inscrite à l'inventaire national. Les travaux en zone humide relèvent de la loi sur l'eau : selon leur nature et leur surface, une déclaration ou une autorisation auprès de la DDT(M) peut être nécessaire.` },
  { key: 'rzh', custom: 'rzh', type: 'zh', icon: '💧', noRetry: true,
    name: 'Zone humide inventoriée',
    short: 'Zones humides (SIG Réseau Zones Humides)',
    impact: `Zone humide effective recensée par un inventaire local (SAGE, agence de l'eau, conservatoire…). Les travaux en zone humide relèvent de la loi sur l'eau : selon leur nature et leur surface, une déclaration ou une autorisation auprès de la DDT(M) peut être nécessaire.` },
  { key: 'eau', custom: 'coursdeau', type: 'eau', icon: '🌊',
    name: 'Cours d\'eau en contact avec le plan d\'eau',
    short: 'Cours d\'eau',
    impact: '' },
  { key: 'sic', layer: 'patrinat_sic:sic', apicarto: 'natura-habitat', type: 'eco', icon: '🐸',
    name: 'Natura 2000 – Habitats (<abbr title="Zone Spéciale de Conservation">ZSC</abbr>/<abbr title="Site d\'Importance Communautaire">SIC</abbr>)',
    short: 'Natura 2000 (habitats)',
    impact: `Travaux soumis à ${ENV_ABBR.EIN.replace('>EIN<', '>évaluation des incidences Natura 2000 (EIN)<')}. Un dossier préalable est généralement requis (délai : 2 à 6 mois).` },
  { key: 'zps', layer: 'patrinat_zps:zps', apicarto: 'natura-oiseaux', type: 'eco', icon: '🦅',
    name: 'Natura 2000 – Oiseaux (<abbr title="Zone de Protection Spéciale">ZPS</abbr>)',
    short: 'Natura 2000 (oiseaux)',
    impact: `Zone de protection spéciale. Travaux conditionnés hors période de nidification, ${ENV_ABBR.EIN} requise.` },
  { key: 'ramsar', layer: 'patrinat_ramsar:ramsar', type: 'eco', icon: '🦆',
    name: 'Site Ramsar (zone humide d\'importance internationale)',
    short: 'Site Ramsar',
    impact: `Zone humide d'importance internationale : les travaux sont examinés avec une attention particulière par les services de l'État.` },
  { key: 'apb', layer: 'patrinat_apb:apb', type: 'eco', icon: '🛡️',
    name: 'Arrêté préfectoral de protection de biotope',
    short: 'Protection de biotope',
    impact: `Certains travaux y sont interdits ou très encadrés par l'arrêté : à vérifier avec la DDT(M) avant toute intervention.` },
  { key: 'rnn', layer: 'patrinat_rnn:rnn', type: 'eco', icon: '🛡️',
    name: 'Réserve naturelle nationale',
    short: 'Réserve naturelle nationale',
    impact: `Travaux soumis à autorisation (préfet ou gestionnaire de la réserve).` },
  { key: 'rnr', layer: 'patrinat_rnr:rnr', type: 'eco', icon: '🛡️',
    name: 'Réserve naturelle régionale',
    short: 'Réserve naturelle régionale',
    impact: `Travaux soumis à autorisation de la Région ou du gestionnaire de la réserve.` },
  { key: 'cen', layer: 'patrinat_cen:cen', type: 'info', icon: '🤝',
    name: 'Site d\'un Conservatoire d\'espaces naturels',
    short: 'Conservatoire d\'espaces naturels',
    impact: `Site acquis ou géré par un Conservatoire : les travaux se font en lien avec son gestionnaire.` },
  { key: 'pnr', layer: 'patrinat_pnr:pnr', type: 'info', icon: '🏞️',
    name: 'Parc naturel régional',
    short: 'Parc naturel régional',
    impact: `Pas d'autorisation spécifique en soi, mais le parc peut conseiller sur le projet et ses services sont souvent consultés.` },
  { key: 'znieff1', layer: 'patrinat_znieff1:znieff1', apicarto: 'znieff1', type: 'eco', icon: '🌿',
    name: `${ENV_ABBR.ZNIEFF} de type I`,
    short: 'ZNIEFF type I',
    impact: `Intérêt écologique majeur. Une étude d'impact peut être demandée lors de l'instruction du dossier.` },
  { key: 'znieff2', layer: 'patrinat_znieff2:znieff2', apicarto: 'znieff2', type: 'eco', icon: '🌿',
    name: `${ENV_ABBR.ZNIEFF} de type II`,
    short: 'ZNIEFF type II',
    impact: `Grand ensemble naturel. Travaux possibles avec des précautions environnementales adaptées.` },
];

// Contour à tester : le polygone (anneau extérieur, 60 sommets au plus) ou le point
function envShape(lat, lng, geometry) {
  if (geometry?.type === 'Polygon' && geometry.coordinates?.[0]?.length >= 4) {
    let ring = geometry.coordinates[0];
    if (ring.length > 61) { const step = Math.ceil(ring.length / 60); ring = ring.filter((_, i) => i % step === 0); }
    if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) ring = [...ring, ring[0]];
    return { polygon: ring };
  }
  return { point: [lng, lat] };
}

// Filtre spatial en coordonnées GPS (ordre latitude longitude, reprojeté par le serveur)
function envFilter(shape, geomField = 'geom') {
  const srs = 'srsName="urn:ogc:def:crs:EPSG::4326"';
  const gml = shape.polygon
    ? `<gml:Polygon gml:id="g" ${srs}><gml:exterior><gml:LinearRing><gml:posList>${shape.polygon.map(([x, y]) => `${y.toFixed(6)} ${x.toFixed(6)}`).join(' ')}</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>`
    : `<gml:Point gml:id="g" ${srs}><gml:pos>${shape.point[1].toFixed(6)} ${shape.point[0].toFixed(6)}</gml:pos></gml:Point>`;
  // « À moins de X m » plutôt que « touche » : une zone qui borde l'étang compte aussi, et un contour
  // posé pile sur une limite n'est pas manqué à cause des arrondis
  const dist = shape.polygon ? 10 : 30;
  return `<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2"><fes:DWithin><fes:ValueReference>${geomField}</fes:ValueReference>${gml}<fes:Distance uom="m">${dist}</fes:Distance></fes:DWithin></fes:Filter>`;
}

async function envFetchJson(url, ms) {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(tid); }
}

// Relais PHP du site vers le SIG Réseau Zones Humides (son serveur refuse les appels directs du navigateur)
function rzhRelayUrl() {
  return /(^|\.)curagevandaele\.fr$/.test(location.hostname)
    ? '/api/zones-humides.php'
    : 'https://www.curagevandaele.fr/api/zones-humides.php';
}

async function envQueryRzh(shape) {
  const q = shape.polygon
    ? 'poly=' + shape.polygon.slice(0, -1).map(([x, y]) => x.toFixed(6) + ',' + y.toFixed(6)).join(';')
    : 'pt=' + shape.point[0].toFixed(6) + ',' + shape.point[1].toFixed(6);
  const data = await envFetchJson(rzhRelayUrl() + '?' + q, 25000);
  if (!data.ok || !Array.isArray(data.found)) throw new Error(data.error || 'relais indisponible');
  return data.found.map(z => ({ properties: { nom_site: [z.nom, z.source && `inventaire ${z.source}`].filter(Boolean).join(' · ') } }));
}

// Cours d'eau (BD TOPO) touchant le plan d'eau : un étang relié à un cours d'eau relève de la police de l'eau
async function envQueryCoursDeau(shape) {
  const url = 'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature'
    + '&typeNames=BDTOPO_V3:troncon_hydrographique&outputFormat=application/json&count=40'
    + '&propertyName=cpx_toponyme_de_cours_d_eau,inventaire_police_de_l_eau,nature,fosse,persistance'
    + '&filter=' + encodeURIComponent(envFilter(shape, 'geometrie'));
  const data = await envFetchJson(url, 12000);
  if (!Array.isArray(data.features)) throw new Error('réponse inattendue');
  return data.features.filter(f => f.properties && !f.properties.fosse && /cours|écoulement|ecoulement|canal|rivi/i.test(f.properties.nature || ''));
}

async function envQueryLayer(def, shape) {
  if (def.custom === 'rzh') return envQueryRzh(shape);
  if (def.custom === 'coursdeau') return envQueryCoursDeau(shape);
  const url = 'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature'
    + '&typeNames=' + encodeURIComponent(def.layer)
    + '&outputFormat=application/json&count=5&propertyName=' + (def.type === 'zh' ? 'type_zone' : 'nom_site')
    + '&filter=' + encodeURIComponent(envFilter(shape));
  try {
    const data = await envFetchJson(url, 12000);
    if (!Array.isArray(data.features)) throw new Error('réponse inattendue');
    return data.features;
  } catch (err) {
    if (!def.apicarto) throw err;
    // Repli : API Carto IGN (mêmes données Natura 2000 / ZNIEFF)
    const geom = shape.polygon ? { type: 'Polygon', coordinates: [shape.polygon] } : { type: 'Point', coordinates: shape.point };
    const data = await envFetchJson(`https://apicarto.ign.fr/api/nature/${def.apicarto}?geom=${encodeURIComponent(JSON.stringify(geom))}`, 12000);
    return data.features || [];
  }
}

// Interroge toutes les couches en parallèle ; une seule nouvelle tentative pour celles qui échouent
async function envQuery(lat, lng, geometry) {
  const shape = envShape(lat, lng, geometry);
  const run = def => envQueryLayer(def, shape)
    .catch(err => def.noRetry ? Promise.reject(err) : new Promise(r => setTimeout(r, 1200)).then(() => envQueryLayer(def, shape)));
  const results = await Promise.allSettled(ENV_LAYERS.map(run));
  const found = [], failed = [];
  results.forEach((r, i) => {
    const def = ENV_LAYERS[i];
    if (r.status === 'rejected') { failed.push(def); return; }
    if (!r.value.length) return;
    if (def.custom === 'coursdeau') { found.push(envCoursDeau(def, r.value)); return; }
    const names = [...new Set(r.value.map(f => f.properties?.nom_site || f.properties?.sitename || f.properties?.nom).filter(Boolean))];
    found.push({ ...def, siteName: names.join(', ') });
  });
  return { found, failed };
}

function envCoursDeau(def, feats) {
  const p = feats.map(f => f.properties);
  const inscrits = p.filter(x => x.inventaire_police_de_l_eau === 'Inscrit');
  const noms = [...new Set((inscrits.length ? inscrits : p).map(x => x.cpx_toponyme_de_cours_d_eau).filter(Boolean))];
  if (inscrits.length) return { ...def, siteName: noms.join(', '),
    name: 'Cours d\'eau (police de l\'eau) en contact avec le plan d\'eau',
    impact: `Le plan d'eau semble relié à un cours d'eau classé au titre de la police de l'eau. Vidange, curage et travaux sur l'ouvrage relèvent alors de la loi sur l'eau (déclaration ou autorisation selon les cas), avec des périodes de travaux parfois restreintes. À confirmer avec la DDT(M).` };
  if (noms.length) return { ...def, siteName: noms.join(', '),
    impact: `Le classement de ce tronçon au titre de la police de l'eau n'est pas renseigné : à vérifier avec la DDT(M). S'il s'agit d'un cours d'eau classé, vidange et curage du plan d'eau relèvent de la loi sur l'eau.` };
  return { ...def, siteName: '',
    name: 'Écoulement en contact avec le plan d\'eau',
    impact: `Un écoulement sans nom (ru, fossé naturel…) touche le plan d'eau. Son statut (cours d'eau ou non) est à vérifier sur place.` };
}

