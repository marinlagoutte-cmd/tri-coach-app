// lib/routePlanning.js
//
// Boucles tous sports (vélo route, gravel, VTT, course, trail) : table des sports, seuil ORS,
// et notation des candidats générés par lib/routing.js. Tout est déterministe, sans IA.
//
// CONFORMITÉ STRAVA (remise en conformité du 28/11/2026) : ce module et pages/api/plan-route.js
// n'utilisent plus AUCUNE donnée Strava (ni segments, ni effort_count, ni activités, ni polylines)
// et n'envoient plus rien à une IA. Strava API Policy 2026 (https://www.strava.com/legal/api_policy) :
//   §5.3 interdit les données Strava, même dérivées, dans une application d'IA (« ingestion into a
//        context window ») : l'ancien flux segments Strava -> Gemini/Groq (coPickRoute) y tombait ;
//   §6.2 limite le cache des données Strava à 7 jours ; §5.7 interdit de stocker des localisations.
// La popularité repose désormais sur deux sources libres :
//   a) les itinéraires officiels OpenStreetMap (lib/osmCycleRoutes.js : route=bicycle/mtb/hiking),
//      mesurés côté serveur (`osmCoverage`) ;
//   b) la FAMILIARITÉ : part du tracé qui passe sur des lieux où l'athlète est déjà passé, d'après
//      ses propres fichiers importés dans la carte de chaleur (lib/heatmap/familiarity.js). Elle se
//      calcule dans le NAVIGATEUR : le serveur ne reçoit jamais ces traces.
//
// Critères de classement :
//   1. VENT (vélo seulement) — même méthodologie que components/WeatherRadarMap.js:computeRouteWind :
//      on échantillonne le tracé, on interroge le vent horaire (lib/windMap.js, Open-Meteo) à l'heure
//      estimée de passage, on classe chaque tronçon dos/face/travers et on cumule les distances.
//      Score = distTailKm - distHeadKm (km « nets » favorables). Sans sens à pied : non calculé.
//   2. POPULARITÉ — moyenne des sources disponibles (familiarité, itinéraires balisés OSM).

import { sampleRoute } from './gpx';
import { fetchWindForPoints, classifyWindImpact, nearestHourIndex } from './windMap';
import { haversineKm, toRad } from './geo';

// ── Sports ───────────────────────────────────────────────────────────────────────────────────
// `profile` = profil OpenRouteService ; `osmRoutes` = valeurs du tag OSM route=* qui comptent comme
// « itinéraire balisé » pour ce sport ; `windRelevant` : le vent n'est noté (et affiché) qu'à vélo ;
// `effortKmPerAscentM` : km-effort par mètre de D+ (trail : km + D+/100, voir la recherche
// .impeccable/research-route-builder-heatmap.md §5.1) pour estimer la durée. Vitesses par défaut et
// bornes de distance : choix d'interface, modifiables par l'athlète (vitesse) ou au clavier (distance).
export const LOOP_SPORTS = {
  road: { id: 'road', label: 'Vélo route', profile: 'cycling-road', osmRoutes: ['bicycle'], windRelevant: true, defaultKm: 60, minKm: 5, maxKm: 300, defaultSpeedKmh: 28, speedRange: [10, 50], effortKmPerAscentM: 0 },
  gravel: { id: 'gravel', label: 'Gravel', profile: 'cycling-regular', osmRoutes: ['bicycle'], windRelevant: true, defaultKm: 50, minKm: 5, maxKm: 250, defaultSpeedKmh: 22, speedRange: [8, 40], effortKmPerAscentM: 0 },
  mtb: { id: 'mtb', label: 'VTT', profile: 'cycling-mountain', osmRoutes: ['bicycle', 'mtb'], windRelevant: true, defaultKm: 30, minKm: 5, maxKm: 120, defaultSpeedKmh: 15, speedRange: [5, 30], effortKmPerAscentM: 0 },
  run: { id: 'run', label: 'Course à pied', profile: 'foot-walking', osmRoutes: ['hiking'], windRelevant: false, defaultKm: 10, minKm: 3, maxKm: 60, defaultSpeedKmh: 10, speedRange: [5, 20], effortKmPerAscentM: 0 },
  trail: { id: 'trail', label: 'Trail', profile: 'foot-hiking', osmRoutes: ['hiking'], windRelevant: false, defaultKm: 20, minKm: 5, maxKm: 100, defaultSpeedKmh: 8, speedRange: [3, 16], effortKmPerAscentM: 0.01 },
};
export const LOOP_SPORT_LIST = Object.values(LOOP_SPORTS);

// ── Plafond ORS des boucles automatiques ──────────────────────────────────────────────────────
// L'API hébergée d'OpenRouteService limite `round_trip.length` à 100 km (voir
// https://giscience.github.io/openrouteservice/hosted-api-restrictions). Comme ORS dépasse
// systématiquement la longueur demandée, lib/routing.js demande `cible x 0,62` ; la boucle
// automatique n'est donc possible que jusqu'à cible = 100 / 0,62, soit ~161 km. Au-delà, la
// boucle est construite par points de passage (départ -> points sortants -> retour) via l'API de
// directions (lib/routing.js:fetchWaypointLoopRoute), plutôt que d'échouer.
export const ORS_ROUND_TRIP_MAX_KM = 100;
export const ROUND_TRIP_OVERSHOOT_FACTOR = 0.62;
export const WAYPOINT_LOOP_THRESHOLD_KM = ORS_ROUND_TRIP_MAX_KM / ROUND_TRIP_OVERSHOOT_FACTOR;

/** true si une boucle de `targetKm` dépasserait le plafond `round_trip` d'ORS (voir ci-dessus). */
export function needsWaypointLoop(targetKm) {
  return Number.isFinite(targetKm) && targetKm * ROUND_TRIP_OVERSHOOT_FACTOR > ORS_ROUND_TRIP_MAX_KM;
}

/** Durée estimée en minutes à vitesse constante ; au trail, la distance est en km-effort (km + D+/100). */
export function estimateDurationMin({ sport, distanceKm, ascentM, speedKmh }) {
  const cfg = LOOP_SPORTS[sport] || LOOP_SPORTS.road;
  if (!Number.isFinite(distanceKm) || !Number.isFinite(speedKmh) || speedKmh <= 0) return null;
  const effortKm = distanceKm + (Number.isFinite(ascentM) ? ascentM : 0) * cfg.effortKmPerAscentM;
  return Math.round((effortKm / speedKmh) * 60);
}

/**
 * Calcule l'impact vent d'un tracé — reprend exactement la logique de
 * components/WeatherRadarMap.js:computeRouteWind (mêmes seuils, même méthode
 * d'échantillonnage) pour que le récap "vent" d'un parcours généré ici soit directement
 * comparable à celui affiché pour un GPX importé dans l'onglet Météo.
 * @param {Array<{lat:number, lon:number, distKm:number}>} points tracé complet (dense)
 * @param {number} avgSpeedKmh vitesse moyenne estimée (pour convertir distance -> heure de passage)
 * @param {Date} departureDate heure de départ estimée
 * @returns {Promise<{distTailKm:number, distHeadKm:number, distCrossKm:number, netScore:number, samples:Array}>}
 */
export async function scoreRouteWind(points, avgSpeedKmh, departureDate) {
  if (!points?.length) return { distTailKm: 0, distHeadKm: 0, distCrossKm: 0, netScore: 0, samples: [] };

  const totalDistanceKm = points[points.length - 1].distKm;
  // Même règle d'échantillonnage que WeatherRadarMap (~35 flèches sur tout le tracé, jamais
  // moins d'une tous les 300m) : assez dense pour ne pas rater un changement de cap notable
  // sans multiplier inutilement les appels à l'API vent (déjà groupés par lots de 40 points,
  // voir lib/windMap.js:fetchWindForPoints).
  const stepKm = Math.max(0.3, totalDistanceKm / 35);
  const samples = sampleRoute(points, stepKm);
  const windResults = await fetchWindForPoints(samples.map((s) => ({ lat: s.lat, lon: s.lon })));

  let distTailKm = 0;
  let distHeadKm = 0;
  let distCrossKm = 0;

  const enriched = samples.map((s, i) => {
    const hourly = windResults[i]?.hourly;
    const etaHours = s.distKm / Math.max(5, avgSpeedKmh);
    const etaDate = new Date(departureDate.getTime() + etaHours * 3600 * 1000);
    const hIdx = hourly?.time ? nearestHourIndex(hourly.time, etaDate) : 0;
    const windSpeed = hourly?.wind_speed_10m?.[hIdx];
    const windDir = hourly?.wind_direction_10m?.[hIdx];
    const impact = Number.isFinite(windSpeed) && Number.isFinite(windDir)
      ? classifyWindImpact(windDir, windSpeed, s.heading)
      : null;

    const next = samples[i + 1];
    const segKm = next ? next.distKm - s.distKm : 0;
    if (impact) {
      if (impact.type === 'tail') distTailKm += segKm;
      else if (impact.type === 'head') distHeadKm += segKm;
      else distCrossKm += segKm;
    }
    return { ...s, eta: etaDate, windSpeed, windDir, impact };
  });

  return {
    distTailKm: Math.round(distTailKm * 10) / 10,
    distHeadKm: Math.round(distHeadKm * 10) / 10,
    distCrossKm: Math.round(distCrossKm * 10) / 10,
    // Score net = ce qu'on cherche à maximiser (double objectif de l'athlète ramené à un
    // seul chiffre) : plus de vent dans le dos ET moins de vent de face vont dans le même
    // sens ici, jamais en conflit l'un avec l'autre pour ce score.
    netScore: Math.round((distTailKm - distHeadKm) * 10) / 10,
    samples: enriched,
  };
}

/** Boîte englobante (bbox) [minLat, minLon, maxLat, maxLon] d'un ensemble de points, avec marge. */
export function routeBoundingBox(points, marginDeg = 0.01) {
  // Boucle (pas Math.min(...tableau)) : une boucle de 300 km compte des dizaines de milliers de points.
  let minLat = Infinity; let minLon = Infinity; let maxLat = -Infinity; let maxLon = -Infinity;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  return [minLat - marginDeg, minLon - marginDeg, maxLat + marginDeg, maxLon + marginDeg];
}

/**
 * Fraction de la distance totale du tracé passant à moins de `thresholdKm` d'au moins un
 * point de référence (ici : le réseau d'itinéraires balisés OSM) — mesure simple de
 * recouvrement, suffisante pour classer des candidats entre eux. Index spatial en grille
 * (cellule >= seuil, 9 cellules voisines testées) : exact et rapide même avec des dizaines de
 * milliers de points de référence, là où le balayage complet devenait quadratique.
 * @param {Array<{lat:number, lon:number, distKm:number}>} routeSamples tracé échantillonné (resampleRoute)
 * @param {Array<{lat:number, lon:number}>} referencePoints points de référence
 */
export function coverageFraction(routeSamples, referencePoints, thresholdKm = 0.08) {
  if (!routeSamples?.length || !referencePoints?.length) return 0;
  const cellLat = thresholdKm / 111.32;
  const meanLat = routeSamples.reduce((a, s) => a + s.lat, 0) / routeSamples.length;
  const cellLon = cellLat / Math.max(0.1, Math.cos(toRad(meanLat)));
  const index = new Map();
  for (const r of referencePoints) {
    const key = `${Math.floor(r.lat / cellLat)}:${Math.floor(r.lon / cellLon)}`;
    const bucket = index.get(key);
    if (bucket) bucket.push(r); else index.set(key, [r]);
  }
  const isNear = (s) => {
    const i = Math.floor(s.lat / cellLat);
    const j = Math.floor(s.lon / cellLon);
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const bucket = index.get(`${i + di}:${j + dj}`);
        if (bucket && bucket.some((r) => haversineKm(s, r) <= thresholdKm)) return true;
      }
    }
    return false;
  };
  let coveredKm = 0;
  for (let i = 0; i < routeSamples.length; i++) {
    const s = routeSamples[i];
    const next = routeSamples[i + 1];
    const segKm = next ? next.distKm - s.distKm : 0;
    if (segKm > 0 && isNear(s)) coveredKm += segKm;
  }
  const totalKm = routeSamples[routeSamples.length - 1]?.distKm || 1;
  return Math.min(1, coveredKm / totalKm);
}

/**
 * Ré-échantillonne un tracé à pas régulier (interpolation linéaire), premier et dernier point
 * inclus. Sert à mesurer la fraction « déjà parcourue » / « balisée » à résolution constante
 * (un point tous les ~100 m), quel que soit l'espacement des points renvoyés par le routeur.
 * @returns {Array<{lat:number, lon:number, distKm:number}>}
 */
export function resampleRoute(points, stepKm = 0.1) {
  if (!points?.length) return [];
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + haversineKm(points[i - 1], points[i]));
  const total = cum[cum.length - 1];
  const out = [{ lat: points[0].lat, lon: points[0].lon, distKm: 0 }];
  if (total === 0 || !(stepKm > 0)) return out;
  let seg = 1;
  for (let d = stepKm; d < total; d += stepKm) {
    while (seg < cum.length - 1 && cum[seg] < d) seg++;
    const a = points[seg - 1];
    const b = points[seg];
    const t = (d - cum[seg - 1]) / ((cum[seg] - cum[seg - 1]) || 1);
    out.push({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, distKm: d });
  }
  const last = points[points.length - 1];
  out.push({ lat: last.lat, lon: last.lon, distKm: total });
  return out;
}

/**
 * Allège un tracé à `maxPoints` points au plus (un point au moins tous les total/maxPoints km),
 * premier et dernier conservés : une boucle de 300 km pèse sinon plusieurs Mo en JSON, au-delà de
 * la limite de réponse (4,5 Mo) des fonctions Vercel. Inchangé s'il est déjà assez léger.
 */
export function thinRoute(points, maxPoints = 2500) {
  if (!points || points.length <= maxPoints) return points || [];
  let total = 0;
  for (let i = 1; i < points.length; i++) total += haversineKm(points[i - 1], points[i]);
  const stepKm = total / maxPoints;
  const out = [points[0]];
  let sinceKm = 0;
  for (let i = 1; i < points.length - 1; i++) {
    sinceKm += haversineKm(points[i - 1], points[i]);
    if (sinceKm >= stepKm) { out.push(points[i]); sinceKm = 0; }
  }
  out.push(points[points.length - 1]);
  return out;
}

const round3 = (n) => Math.round(n * 1000) / 1000;

/**
 * Score de popularité [0, 1], moyenne des sources DISPONIBLES : `familiarity` (part du tracé sur
 * des lieux déjà parcourus par l'athlète, calculée dans le navigateur) et `osmCoverage` (part sur
 * des itinéraires balisés OSM). Une source indisponible vaut `null` et n'entre pas dans la
 * moyenne (elle ne tire pas l'autre vers le bas) ; sans aucune source, renvoie `null`.
 * (Ancienne signature : combinePopularityScore(stravaCoverage, osmCoverage), retirée, voir en-tête.)
 */
export function combinePopularityScore({ familiarity = null, osmCoverage = null } = {}) {
  const parts = [familiarity, osmCoverage].filter((v) => Number.isFinite(v));
  if (!parts.length) return null;
  return round3(parts.reduce((a, b) => a + b, 0) / parts.length);
}

/**
 * Classe les candidats du meilleur au pire (tri stable). Pondération 60 % vent / 40 % popularité
 * quand les deux existent (le vent reste le critère principal, à vélo) ; un critère absent
 * (vent à pied, popularité sans données) est écarté et les poids restants sont renormalisés.
 * Sans aucun critère, l'ordre d'arrivée est conservé.
 * @param {Array<{wind?:{netScore:number}|null, popularityScore?:number|null}>} candidates
 * @param {{useWind?: boolean}} opts `useWind: false` pour la course et le trail
 */
export function rankCandidates(candidates, { useWind = true } = {}) {
  const maxAbsWind = Math.max(1, ...candidates.map((c) => Math.abs(c.wind?.netScore ?? 0)));
  return candidates
    .map((c) => {
      const terms = [];
      if (useWind && c.wind && Number.isFinite(c.wind.netScore)) terms.push([0.6, c.wind.netScore / maxAbsWind]); // [-1, 1]
      if (Number.isFinite(c.popularityScore)) terms.push([0.4, c.popularityScore * 2 - 1]); // recentré sur [-1, 1]
      const weight = terms.reduce((a, [w]) => a + w, 0);
      const composite = weight ? terms.reduce((a, [w, v]) => a + w * v, 0) / weight : 0;
      return { ...c, compositeScore: round3(composite) };
    })
    .sort((a, b) => b.compositeScore - a.compositeScore);
}

/**
 * Note et classe les candidats renvoyés par /api/plan-route. `familiarityOf(samples)` (fournie
 * par le navigateur : lib/heatmap/familiarity.js:familiarityFraction sur les lieux déjà parcourus)
 * renvoie 0..1, ou `null`/absente quand l'athlète n'a rien importé : la familiarité vaut alors
 * `null` (indisponible), pas 0.
 */
export function scoreLoopCandidates(candidates, { windRelevant = true, familiarityOf = null, stepKm = 0.1 } = {}) {
  const scored = candidates.map((c) => {
    const f = familiarityOf ? familiarityOf(resampleRoute(c.points, stepKm)) : null;
    const familiarity = Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : null;
    const osmCoverage = Number.isFinite(c.osmCoverage) ? c.osmCoverage : null;
    return { ...c, familiarity, osmCoverage, popularityScore: combinePopularityScore({ familiarity, osmCoverage }) };
  });
  return rankCandidates(scored, { useWind: windRelevant });
}

const NBSP = '\u00a0';
const pct = (v) => `${Math.round(v * 100)}${NBSP}%`;
const fmtKm = (v) => Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

/**
 * Explication fabriquée localement, sans IA : « 62 % déjà parcouru, 18 % sur itinéraire balisé,
 * vent de face sur 9 km. » Les parties sans donnée sont omises ; chaîne vide s'il n'y en a aucune.
 */
export function describeCandidate(c, { windRelevant = true } = {}) {
  const parts = [];
  if (Number.isFinite(c.familiarity)) parts.push(`${pct(c.familiarity)} déjà parcouru`);
  if (Number.isFinite(c.osmCoverage)) parts.push(`${pct(c.osmCoverage)} sur itinéraire balisé`);
  if (windRelevant && c.wind) {
    if (c.wind.distHeadKm >= 0.5) parts.push(`vent de face sur ${fmtKm(c.wind.distHeadKm)}${NBSP}km`);
    if (c.wind.distTailKm >= 0.5) parts.push(`vent de dos sur ${fmtKm(c.wind.distTailKm)}${NBSP}km`);
  }
  if (!parts.length) return '';
  const text = parts.join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
