// lib/routing.js
//
// Génération de boucles (vélo route, gravel, VTT, course, trail) via OpenRouteService (ORS) —
// moteur de routage externe nécessaire car Strava ne permet PAS de générer un tracé via son API
// publique. Gratuit (2 000 requêtes/jour et 40/minute, pas de CB), cohérent avec le choix déjà fait
// dans le reste de l'app d'éviter les APIs payantes (Open-Meteo pour météo/vent/géocodage).
//
// UTILISÉ UNIQUEMENT CÔTÉ SERVEUR (pages/api/plan-route.js, et pages/api/route-build.js pour le
// créateur de traces) : la clé ORS_API_KEY ne doit jamais atteindre le navigateur.
// Variable d'environnement requise : ORS_API_KEY (voir openrouteservice.org/dev, plan Standard).
//
// DEUX MÉTHODES POUR FERMER UNE BOUCLE
//   1. `round_trip` ORS : point de départ + longueur cible + graine -> boucle qui suit le réseau.
//      Des graines différentes donnent des géométries différentes pour la même distance (c'est ce
//      qu'on exploite pour générer plusieurs candidats à comparer ensuite).
//   2. Boucle PAR POINTS DE PASSAGE, au-delà de la limite d'ORS : l'API hébergée plafonne
//      `round_trip.length` à 100 km (https://giscience.github.io/openrouteservice/hosted-api-restrictions).
//      Comme ORS dépasse systématiquement la longueur demandée, on demande `cible x 0,62` : la
//      méthode 1 ne tient donc que jusqu'à ~161 km (lib/routePlanning.js:needsWaypointLoop).
//      Au-delà, on trace un polygone (départ -> 3 points sortants -> retour) autour du départ, qu'on
//      fait suivre par l'API de directions ordinaire ; le rayon est calibré sur la distance cible.
//      LIMITES, à tester en ligne : forme moins régulière qu'un round_trip ; un point de passage à
//      plus de 350 m d'une voie praticable (mer, lac, forêt) fait échouer ce candidat (rayon de
//      capture ORS par défaut, `radiuses` non modifié) : il est écarté comme les autres échecs.
//
// QUOTAS : une erreur 429 (40 requêtes/minute ou 2 000/jour) lève une erreur de code 'QUOTA' SANS
// nouvelle tentative (un retry ne ferait qu'aggraver le dépassement) ; l'appelant affiche un
// message clair (pages/api/plan-route.js). La seconde passe de calibration ci-dessous n'est pas un
// retry : c'est une correction de distance, abandonnée au premier échec.

import { LOOP_SPORTS, ORS_ROUND_TRIP_MAX_KM, ROUND_TRIP_OVERSHOOT_FACTOR, needsWaypointLoop } from './routePlanning';
import { haversineKm, toRad, toDeg } from './geo';

const ORS_BASE = 'https://api.heigit.org/openrouteservice/v2/directions';

export function isOrsConfigured() {
  return Boolean(process.env.ORS_API_KEY);
}

// BUG CORRIGÉ (athlète : "demandé 60km, parcours de 90-100km") : le round_trip d'ORS SURESTIME
// systématiquement la distance par rapport à la `length` demandée — comportement documenté par
// l'éditeur ("Usually the returned trips are a bit longer which can be regulated by lowering the
// input distance", blog HeiGIT). Le seul levier est de demander une longueur RÉDUITE. On corrige
// donc en deux temps : un facteur dès le premier appel (ROUND_TRIP_OVERSHOOT_FACTOR, calibré sur
// des retours d'utilisateurs, à affiner), puis une seconde passe PROPORTIONNELLE à l'écart observé
// si le résultat sort de la tolérance ; on garde alors le meilleur des deux essais.
const DISTANCE_TOLERANCE = 0.15; // ±15 % autour de la distance cible, sinon 2e passe corrective

// Boucle par points de passage : un polygone de WAYPOINT_VERTICES sommets (le départ + 3 points
// sortants) a un périmètre « à vol d'oiseau » ; la route réelle est plus longue d'un facteur de
// détour estimé à 1,3 (hypothèse de départ, corrigée par la seconde passe comme ci-dessus).
const WAYPOINT_VERTICES = 4;
const WAYPOINT_TORTUOSITY = 1.3;

const DEFAULT_PROFILE = 'cycling-road';

/** Profil ORS d'un sport de LOOP_SPORTS (cycling-road, cycling-regular, cycling-mountain, foot-walking, foot-hiking). */
export function orsProfileForSport(sport) {
  return (LOOP_SPORTS[sport] || LOOP_SPORTS.road).profile;
}

function orsError(message, code, extra = {}) {
  const err = new Error(message);
  err.code = code;
  return Object.assign(err, extra);
}

/** POST vers l'API de directions ORS, puis lecture du GeoJSON. Aucune nouvelle tentative, jamais. */
async function postDirections(profile, body) {
  if (!isOrsConfigured()) {
    throw orsError('Clé API OpenRouteService manquante. Définis ORS_API_KEY dans Vercel → Settings → Environment Variables (voir openrouteservice.org/dev).', 'NO_KEY');
  }

  const res = await fetch(`${ORS_BASE}/${profile}/geojson`, {
    method: 'POST',
    headers: { Authorization: process.env.ORS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* réponse non-JSON */ }

  if (!res.ok) {
    const message = data?.error?.message || data?.error || `Erreur OpenRouteService (${res.status})`;
    const code = res.status === 401 || res.status === 403 ? 'AUTH' : res.status === 429 ? 'QUOTA' : 'UNKNOWN';
    const retryAfter = Number(res.headers?.get?.('retry-after'));
    throw orsError(message, code, { status: res.status, retryAfterSec: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null });
  }

  const feature = data?.features?.[0];
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    throw new Error("OpenRouteService n'a pas réussi à générer de boucle à cette distance depuis ce point de départ.");
  }

  // GeoJSON = [lon, lat, ele?] — on reconstruit une distance cumulée nous-mêmes pour rester
  // cohérent avec le format {lat, lon, distKm} utilisé partout (voir lib/gpx.js:parseGPX).
  let cumKm = 0;
  const points = coords.map((c, i) => {
    const point = { lat: c[1], lon: c[0], ele: Number.isFinite(c[2]) ? c[2] : null };
    if (i > 0) cumKm += haversineKm({ lat: coords[i - 1][1], lon: coords[i - 1][0] }, point);
    return { ...point, distKm: cumKm };
  });

  const summary = feature?.properties?.summary;
  const ascentM = feature?.properties?.ascent;
  return {
    points,
    distanceKm: Number.isFinite(summary?.distance) ? summary.distance / 1000 : cumKm,
    ascentM: Number.isFinite(ascentM) ? Math.round(ascentM) : null,
    raw: data,
  };
}

/**
 * Génère UNE boucle candidate `round_trip` depuis un point de départ.
 * @param {{lat:number, lon:number}} start
 * @param {number} distanceKm longueur DEMANDÉE à ORS (plafonnée à 100 km, limite de l'API hébergée)
 * @param {number} seed graine ORS (entier) : le seul levier pour varier la géométrie
 * @param {string} [profile] profil ORS (défaut 'cycling-road', comme avant l'ajout des sports)
 * @returns {Promise<{points: Array<{lat:number, lon:number, ele:number|null, distKm:number}>, distanceKm:number, ascentM:number|null, raw:object}>}
 */
export async function fetchRoundTripRoute(start, distanceKm, seed, profile = DEFAULT_PROFILE) {
  if (!Number.isFinite(start?.lat) || !Number.isFinite(start?.lon)) throw new Error('Point de départ invalide.');
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) throw new Error('Distance invalide.');

  return postDirections(profile, {
    coordinates: [[start.lon, start.lat]],
    options: {
      round_trip: {
        length: Math.round(Math.min(distanceKm, ORS_ROUND_TRIP_MAX_KM) * 1000), // en MÈTRES, plafonné
        points: 5, // points de passage internes générés par ORS (valeur recommandée par leur doc)
        seed: Number.isFinite(seed) ? Math.round(seed) : 0,
      },
    },
    elevation: true,
    instructions: false,
  });
}

/** Point à `km` du point `p` dans la direction `bearingDeg` (formule de la destination orthodromique). */
function destination(p, bearingDeg, km) {
  const d = km / 6371;
  const brng = toRad(bearingDeg);
  const lat1 = toRad(p.lat);
  const lon1 = toRad(p.lon);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng));
  const lon2 = lon1 + Math.atan2(Math.sin(brng) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: toDeg(lat2), lon: ((toDeg(lon2) + 540) % 360) - 180 };
}

/**
 * Polygone de points de passage d'une boucle : le départ, `vertices - 1` points sortants répartis
 * sur un cercle qui passe par le départ (centre à un rayon r du départ, dans la direction
 * `bearingDeg`), puis le retour au départ. Le rayon est déduit du périmètre à vol d'oiseau voulu :
 * périmètre = N x 2r x sin(pi/N). Fonction pure (testée), sans appel réseau.
 * @param {{lat:number, lon:number}} start
 * @param {number} perimeterKm périmètre du polygone à vol d'oiseau (la route réelle sera plus longue)
 * @param {{bearingDeg?: number, vertices?: number}} opts direction du centre ; 3 sommets = 2 points sortants, 4 = 3
 * @returns {Array<{lat:number, lon:number}>} `vertices + 1` points, premier = dernier = départ
 */
export function buildWaypointLoop(start, perimeterKm, { bearingDeg = 0, vertices = WAYPOINT_VERTICES } = {}) {
  const n = Math.max(3, Math.round(vertices));
  const radiusKm = perimeterKm / (2 * n * Math.sin(Math.PI / n));
  const center = destination(start, bearingDeg, radiusKm);
  const toStart = (bearingDeg + 180) % 360; // cap du centre vers le départ
  const loop = [{ lat: start.lat, lon: start.lon }];
  for (let k = 1; k < n; k++) loop.push(destination(center, (toStart + (360 * k) / n) % 360, radiusKm));
  loop.push({ lat: start.lat, lon: start.lon });
  return loop;
}

/**
 * Génère UNE boucle candidate par points de passage (voir l'en-tête : au-delà de la limite
 * `round_trip`). `perimeterKm` = périmètre du polygone, pas la distance finale.
 */
export async function fetchWaypointLoopRoute(start, perimeterKm, { profile = DEFAULT_PROFILE, bearingDeg = 0 } = {}) {
  if (!Number.isFinite(start?.lat) || !Number.isFinite(start?.lon)) throw new Error('Point de départ invalide.');
  if (!Number.isFinite(perimeterKm) || perimeterKm <= 0) throw new Error('Distance invalide.');
  const loop = buildWaypointLoop(start, perimeterKm, { bearingDeg });
  return postDirections(profile, {
    coordinates: loop.map((p) => [p.lon, p.lat]),
    elevation: true,
    instructions: false,
  });
}

/**
 * Appelle `fetchOnce(paramKm)` avec une première estimation, puis une seconde fois avec un
 * paramètre corrigé du ratio réel/visé si le résultat sort de la tolérance ; garde le meilleur.
 * La 2e passe est abandonnée sans bruit si elle échoue (on garde alors le premier essai).
 */
async function calibrated(targetKm, firstParamKm, fetchOnce) {
  const first = await fetchOnce(firstParamKm);
  const firstRatio = first.distanceKm / targetKm;
  if (Math.abs(firstRatio - 1) <= DISTANCE_TOLERANCE) return first;
  try {
    const second = await fetchOnce(Math.max(1, firstParamKm / firstRatio));
    return Math.abs(second.distanceKm / targetKm - 1) <= Math.abs(firstRatio - 1) ? second : first;
  } catch {
    return first;
  }
}

/** Réunit les résultats `Promise.allSettled` : candidats valides + erreurs ; lève si aucun candidat. */
function collect(settled, extras) {
  const candidates = [];
  const errors = [];
  const errorCodes = [];
  let retryAfterSec = null;
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') candidates.push({ ...r.value, ...extras[i] });
    else {
      errors.push(r.reason?.message || String(r.reason));
      errorCodes.push(r.reason?.code);
      retryAfterSec = retryAfterSec ?? r.reason?.retryAfterSec ?? null;
    }
  });
  if (candidates.length === 0) {
    // Code lu directement sur l'erreur posée par postDirections (statut HTTP réel) plutôt que par
    // regex sur le message ; priorité clé refusée > quota > autre.
    const code = errorCodes.includes('NO_KEY') ? 'NO_KEY' : errorCodes.includes('AUTH') ? 'AUTH' : errorCodes.includes('QUOTA') ? 'QUOTA' : 'UNKNOWN';
    throw orsError(code === 'NO_KEY' ? errors[0] : `Aucune boucle générée par OpenRouteService. Détails : ${errors[0] || 'inconnu'}`, code, { retryAfterSec });
  }
  return { candidates, errors, errorCodes };
}

async function generateLoops(start, distanceKm, count, profile, method) {
  const seeds = Array.from({ length: count }, (_, i) => i * 977 + 13); // graines fixes, espacées pour la diversité
  const jobs = seeds.map((seed, i) => (method === 'waypoints'
    ? calibrated(distanceKm, distanceKm / WAYPOINT_TORTUOSITY, (km) => fetchWaypointLoopRoute(start, km, { profile, bearingDeg: (i * 360) / count }))
    : calibrated(distanceKm, distanceKm * ROUND_TRIP_OVERSHOOT_FACTOR, (km) => fetchRoundTripRoute(start, km, seed, profile))));
  const settled = await Promise.allSettled(jobs);
  return { ...collect(settled, seeds.map((seed) => ({ seed }))), method };
}

/**
 * Génère `count` boucles `round_trip` avec des graines différentes, en parallèle (API historique,
 * conservée : profil route par défaut). Une boucle qui échoue est écartée sans faire échouer le lot.
 */
export async function fetchRoundTripCandidates(start, distanceKm, count = 4, { profile = DEFAULT_PROFILE } = {}) {
  return generateLoops(start, distanceKm, count, profile, 'round_trip');
}

/**
 * Génère `count` boucles pour un sport (LOOP_SPORTS) : `round_trip` ORS tant que la longueur
 * demandée respecte le plafond de 100 km, boucle par points de passage au-delà (~161 km visés).
 * @returns {Promise<{candidates: Array, errors: string[], errorCodes: string[], method: 'round_trip'|'waypoints'}>}
 */
export async function fetchLoopCandidates(start, distanceKm, count = 4, { sport = 'road' } = {}) {
  const method = needsWaypointLoop(distanceKm) ? 'waypoints' : 'round_trip';
  return generateLoops(start, distanceKm, count, orsProfileForSport(sport), method);
}
