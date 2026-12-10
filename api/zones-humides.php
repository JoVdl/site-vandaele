<?php
/*
 * Relais « zones humides » pour l'outil d'estimation.
 *
 * Le SIG du Réseau Partenarial des Données sur les Zones Humides (sig.reseau-zones-humides.org)
 * diffuse les inventaires de zones humides effectives (SAGE, agences de l'eau, CEN…), mais son
 * serveur n'autorise pas les appels directs depuis un autre site (pas d'en-tête CORS) : le
 * navigateur passe donc par ce relais, hébergé sur le site.
 *
 * Entrée (GET) :
 *   poly = "lng,lat;lng,lat;..."  contour du plan d'eau (3 à 120 sommets), ou
 *   pt   = "lng,lat"              un point
 * Sortie (JSON) :
 *   { ok: true, found: [ { nom, source } ... ] }   (found vide : rien dans l'inventaire)
 *   { ok: false, error: "..." }                     (service indisponible, entrée invalide)
 *
 * Méthode : une image de la couche sur l'emprise du plan d'eau (+ 15 m autour) dit s'il touche une
 * zone humide, sur toute sa surface ; puis une interrogation ponctuelle donne le nom de la zone.
 * Les réponses sont gardées 30 jours en cache pour ménager le serveur du SIG.
 */

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (preg_match('#^https://(www\.)?curagevandaele\.fr$#', $origin)
    || $origin === 'https://jovdl.github.io'
    || preg_match('#^http://(localhost|127\.0\.0\.1)(:\d+)?$#', $origin)) {
  header('Access-Control-Allow-Origin: ' . $origin);
  header('Vary: Origin');
}

const WMS   = 'https://wms.reseau-zones-humides.org/cgi-bin/wmsfma';
const LAYER = 'extraire_zh_rpdzh_m';   // « Zones humides effectives » (source : partenaires)
const MARGE = 15;                      // mètres autour du contour

function sortir($code, $data) {
  http_response_code($code);
  echo json_encode($data, JSON_UNESCAPED_UNICODE);
  exit;
}

// ── Lecture et contrôle de l'entrée ────────────────────────
function lirePoints($s, $max) {
  $pts = [];
  foreach (explode(';', $s) as $p) {
    $c = explode(',', trim($p));
    if (count($c) !== 2 || !is_numeric($c[0]) || !is_numeric($c[1])) return null;
    $lng = (float)$c[0]; $lat = (float)$c[1];
    // France métropolitaine et abords
    if ($lng < -6 || $lng > 10 || $lat < 41 || $lat > 52) return null;
    $pts[] = [$lng, $lat];
    if (count($pts) > $max) return null;
  }
  return $pts;
}

$poly = isset($_GET['poly']) ? lirePoints((string)$_GET['poly'], 120) : null;
$pt   = isset($_GET['pt'])   ? lirePoints((string)$_GET['pt'], 1)     : null;
if ($poly !== null && count($poly) < 3) $poly = null;
if (!$poly && !$pt) sortir(400, ['ok' => false, 'error' => 'entrée invalide']);

$cle = sys_get_temp_dir() . '/zh-rpdzh-' . md5(($poly ? json_encode($poly) : json_encode($pt)) . '|v1') . '.json';
if (is_file($cle) && filemtime($cle) > time() - 30 * 86400) {
  header('Cache-Control: public, max-age=86400');
  echo file_get_contents($cle);
  exit;
}

// ── Emprise de l'image, en pixels carrés (~ 2 à 5 m par pixel) ──
$forme = $poly ?: $pt;
$lngs = array_column($forme, 0); $lats = array_column($forme, 1);
$lat0 = (min($lats) + max($lats)) / 2;
$mLat = 111320.0; $mLng = 111320.0 * cos(deg2rad($lat0));
$marge = $poly ? MARGE : 30;
$x0 = min($lngs) - $marge / $mLng; $x1 = max($lngs) + $marge / $mLng;
$y0 = min($lats) - $marge / $mLat; $y1 = max($lats) + $marge / $mLat;
$largM = ($x1 - $x0) * $mLng; $hautM = ($y1 - $y0) * $mLat;
$pas = max(2.0, max($largM, $hautM) / 256);           // mètres par pixel
$W = max(8, (int)ceil($largM / $pas)); $H = max(8, (int)ceil($hautM / $pas));
// Emprise recalée sur des pixels exactement carrés
$x1 = $x0 + $W * $pas / $mLng; $y1 = $y0 + $H * $pas / $mLat;
$bbox = sprintf('%.7F,%.7F,%.7F,%.7F', $x0, $y0, $x1, $y1);

function appel($url) {
  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_TIMEOUT => 14,
    CURLOPT_USERAGENT => 'curagevandaele.fr (estimation)',
  ]);
  $r = curl_exec($ch);
  $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
  curl_close($ch);
  return ($r !== false && $code === 200) ? $r : null;
}

$base = WMS . '?SERVICE=WMS&VERSION=1.1.1&SRS=EPSG:4326&STYLES=&LAYERS=' . LAYER . '&BBOX=' . $bbox . '&WIDTH=' . $W . '&HEIGHT=' . $H;

// ── 1. Image de la couche : le plan d'eau touche-t-il une zone humide ? ──
$png = appel($base . '&REQUEST=GetMap&FORMAT=image/png&TRANSPARENT=TRUE');
if ($png === null || substr($png, 0, 8) !== "\x89PNG\r\n\x1a\n") sortir(502, ['ok' => false, 'error' => 'service des zones humides indisponible']);
$im = @imagecreatefromstring($png);
if (!$im) sortir(502, ['ok' => false, 'error' => 'réponse illisible']);

// Contour en pixels de l'image
$px = function ($p) use ($x0, $y1, $mLng, $mLat, $pas) {
  return [($p[0] - $x0) * $mLng / $pas, ($y1 - $p[1]) * $mLat / $pas];
};
$formePx = array_map($px, $forme);
$margePx = $marge / $pas;

function dedans($x, $y, $poly) {
  $in = false; $n = count($poly);
  for ($i = 0, $j = $n - 1; $i < $n; $j = $i++) {
    [$xi, $yi] = $poly[$i]; [$xj, $yj] = $poly[$j];
    if ((($yi > $y) !== ($yj > $y)) && ($x < ($xj - $xi) * ($y - $yi) / (($yj - $yi) ?: 1e-12) + $xi)) $in = !$in;
  }
  return $in;
}
function distSeg($x, $y, $a, $b) {
  $dx = $b[0] - $a[0]; $dy = $b[1] - $a[1];
  $l = $dx * $dx + $dy * $dy;
  $t = $l ? max(0, min(1, (($x - $a[0]) * $dx + ($y - $a[1]) * $dy) / $l)) : 0;
  return hypot($x - $a[0] - $t * $dx, $y - $a[1] - $t * $dy);
}
function procheContour($x, $y, $poly, $d) {
  $n = count($poly);
  if ($n === 1) return hypot($x - $poly[0][0], $y - $poly[0][1]) <= $d;
  for ($i = 0, $j = $n - 1; $i < $n; $j = $i++) if (distSeg($x, $y, $poly[$j], $poly[$i]) <= $d) return true;
  return false;
}

$touches = [];
for ($y = 0; $y < $H; $y++) {
  for ($x = 0; $x < $W; $x++) {
    $a = (imagecolorat($im, $x, $y) >> 24) & 0x7F;
    if ($a >= 120) continue;                                   // pixel transparent : pas de zone humide
    $cx = $x + .5; $cy = $y + .5;
    if (($poly && dedans($cx, $cy, $formePx)) || procheContour($cx, $cy, $formePx, $margePx)) $touches[] = [$x, $y];
  }
}
imagedestroy($im);

$found = [];
if ($touches) {
  // ── 2. Nom de la (des) zone(s) : quelques points touchés, bien espacés ──
  $choix = [$touches[0]];
  foreach ($touches as $t) {
    if (count($choix) >= 4) break;
    $loin = true;
    foreach ($choix as $c) if (hypot($t[0] - $c[0], $t[1] - $c[1]) < 25) { $loin = false; break; }
    if ($loin) $choix[] = $t;
  }
  // Interrogations lancées en parallèle
  $mh = curl_multi_init(); $hs = [];
  foreach ($choix as [$x, $y]) {
    $ch = curl_init($base . '&REQUEST=GetFeatureInfo&QUERY_LAYERS=' . LAYER . "&X=$x&Y=$y&INFO_FORMAT=text/plain&FEATURE_COUNT=5");
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_TIMEOUT => 12,
      CURLOPT_USERAGENT => 'curagevandaele.fr (estimation)']);
    curl_multi_add_handle($mh, $ch); $hs[] = $ch;
  }
  do { $st = curl_multi_exec($mh, $actifs); if ($actifs) curl_multi_select($mh, 1.0); } while ($actifs && $st === CURLM_OK);
  $noms = [];
  foreach ($hs as $ch) {
    $txt = curl_getinfo($ch, CURLINFO_HTTP_CODE) === 200 ? curl_multi_getcontent($ch) : null;
    curl_multi_remove_handle($mh, $ch); curl_close($ch);
    if (!$txt) continue;
    if (!mb_check_encoding($txt, 'UTF-8')) $txt = mb_convert_encoding($txt, 'UTF-8', 'ISO-8859-1');
    foreach (preg_split('/\n(?=Feature )/', $txt) as $bloc) {
      if (!preg_match("/zh_nom = '([^']*)'/", $bloc, $m)) continue;
      $nom = trim($m[1]);
      $src = preg_match("/contactdorganisme = '([^']+)'/", $bloc, $s2) ? trim($s2[1]) : '';
      $k = mb_strtolower($nom . '|' . $src);
      if (!isset($noms[$k])) $noms[$k] = ['nom' => $nom, 'source' => $src];
    }
  }
  curl_multi_close($mh);
  $found = array_values($noms) ?: [['nom' => '', 'source' => '']];
}

$json = json_encode(['ok' => true, 'found' => $found], JSON_UNESCAPED_UNICODE);
@file_put_contents($cle, $json);
header('Cache-Control: public, max-age=86400');
echo $json;
