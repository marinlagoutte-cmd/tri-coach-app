// lib/osmCycleRoutes.js
//
// Itinéraires officiels OpenStreetMap (via Overpass API) : source de « popularité » des boucles,
// avec la familiarité de l'athlète (lib/routePlanning.js). Depuis la remise en conformité Strava
// du 28/11/2026 (Strava API Policy §5.3 et §6.2), c'est la seule source externe de popularité.
//
// Les relations OSM `route=bicycle` (EuroVelo, véloroutes, réseaux national/régional/local),
// `route=mtb` (itinéraires VTT) et `route=hiking` (sentiers de randonnée balisés) sont des routes
// RECOMMANDÉES, entretenues par la communauté cartographique : un signal de qualité et de sécurité,
// pas un comptage de fréquentation. Même méthode pour tous les sports : on demande les ways membres
// des relations du type voulu, dans la bbox.
//
// Gratuit, sans clé API — endpoint public Overpass. Utilisé UNIQUEMENT côté serveur
// (pages/api/plan-route.js) : Overpass impose une limite de débit par IP qu'on préfère maîtriser
// depuis une seule origine serveur. Seule la bbox de la zone part vers Overpass.

import { haversineKm } from './geo';

const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';
// Overpass peut être lent (serveur public partagé) — on ne bloque jamais tout le scoring dessus :
// un timeout désactive juste cette composante (voir pages/api/plan-route.js : « % balisé » masqué).
const OVERPASS_TIMEOUT_MS = 12_000;
// Valeurs de route=* acceptées (liste fermée : elles sont insérées dans la requête Overpass).
const ALLOWED_ROUTE_TYPES = new Set(['bicycle', 'mtb', 'hiking']);
// Les ways OSM ont des nœuds parfois espacés de plusieurs centaines de mètres sur les lignes
// droites : on intercale des points pour que la mesure de recouvrement ne rate pas ces tronçons.
const MAX_GAP_KM = 0.04;

/**
 * Points (densifiés) des ways renvoyés par Overpass (`out geom`). Fonction pure, testée sur fixture.
 * @param {Array<object>} elements `elements` de la réponse Overpass
 * @param {number} [maxGapKm] écart maximal entre deux points consécutifs d'un way
 * @returns {Array<{lat:number, lon:number}>}
 */
export function osmWaysToPoints(elements, maxGapKm = MAX_GAP_KM) {
  const points = [];
  for (const el of elements || []) {
    if (el.type !== 'way' || !Array.isArray(el.geometry)) continue;
    const geom = el.geometry.filter((g) => Number.isFinite(g.lat) && Number.isFinite(g.lon));
    geom.forEach((g, i) => {
      points.push({ lat: g.lat, lon: g.lon });
      const next = geom[i + 1];
      if (!next) return;
      const steps = Math.floor(haversineKm(g, next) / maxGapKm);
      for (let s = 1; s <= steps; s++) {
        const t = s / (steps + 1);
        points.push({ lat: g.lat + (next.lat - g.lat) * t, lon: g.lon + (next.lon - g.lon) * t });
      }
    });
  }
  return points;
}

/**
 * Récupère les points des itinéraires balisés OSM d'un ou plusieurs types dans une bbox.
 * @param {[number,number,number,number]} bbox [minLat, minLon, maxLat, maxLon]
 * @param {Array<'bicycle'|'mtb'|'hiking'>} routeTypes valeurs de route=* (voir LOOP_SPORTS[sport].osmRoutes)
 * @returns {Promise<Array<{lat:number, lon:number}>>} points des itinéraires (pas les relations complètes : suffisant pour un recouvrement approximatif, voir lib/routePlanning.js:coverageFraction)
 */
export async function fetchOsmRoutePoints(bbox, routeTypes = ['bicycle']) {
  const types = routeTypes.filter((t) => ALLOWED_ROUTE_TYPES.has(t));
  if (!types.length) return [];
  const [minLat, minLon, maxLat, maxLon] = bbox;
  const box = `${minLat},${minLon},${maxLat},${maxLon}`;
  // Relations du type voulu dans la bbox, puis leurs ways RESTREINTS à la bbox (sans ce filtre, une
  // relation longue distance renverrait tout son tracé, bien au-delà de la zone). On ne demande que
  // la géométrie, pas les tags complets, pour garder la réponse légère.
  const query = `
    [out:json][timeout:10];
    (
      relation["route"~"^(${types.join('|')})$"](${box});
    );
    way(r)(${box})->.routeways;
    .routeways out geom;
  `.trim();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
  try {
    const res = await fetch(OVERPASS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Overpass API error ${res.status}`);
    const data = await res.json();
    return osmWaysToPoints(data.elements);
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Réseau cyclable officiel (route=bicycle) — API historique, conservée. */
export function fetchOsmCycleNetworkPoints(bbox) {
  return fetchOsmRoutePoints(bbox, ['bicycle']);
}
