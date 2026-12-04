// lib/strava.js
//
// Wrapper léger autour de l'API Strava (OAuth + endpoints activités), utilisé
// UNIQUEMENT côté serveur (pages/api/strava/*.js) — le client_secret et les
// tokens ne doivent jamais atteindre le navigateur.
//
// Variables d'environnement requises (voir STRAVA_SETUP.md) :
//   NEXT_PUBLIC_STRAVA_CLIENT_ID  (public : utilisé aussi côté navigateur pour
//                                  construire l'URL de connexion)
//   STRAVA_CLIENT_SECRET          (privé, serveur uniquement)
//   STRAVA_WEBHOOK_VERIFY_TOKEN   (privé, chaîne arbitraire choisie par toi,
//                                  utilisée pour valider l'abonnement webhook)

import { normalizeStairActivity } from './stair';

const STRAVA_TOKEN_URL = 'https://www.strava.com/oauth/token';
const STRAVA_API_BASE = 'https://www.strava.com/api/v3';

export function isStravaConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_STRAVA_CLIENT_ID && process.env.STRAVA_CLIENT_SECRET);
}

// La construction de l'URL d'autorisation elle-même ne touche à aucun secret
// serveur : elle vit dans lib/stravaClient.js (importable aussi bien depuis un
// composant client que depuis une route API), pour n'avoir qu'une seule
// implémentation. Re-exportée ici pour les routes serveur qui en ont besoin.
export { buildStravaAuthUrl } from './stravaClient';

async function stravaFetch(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* réponse non-JSON */ }
  if (!res.ok) {
    const err = new Error(data?.message || `Strava API error ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/** Échange le `code` OAuth initial contre les jetons access/refresh. */
export async function exchangeStravaCode(code) {
  const body = new URLSearchParams({
    client_id: process.env.NEXT_PUBLIC_STRAVA_CLIENT_ID,
    client_secret: process.env.STRAVA_CLIENT_SECRET,
    code,
    grant_type: 'authorization_code',
  });
  return stravaFetch(STRAVA_TOKEN_URL, { method: 'POST', body });
}

/** Rafraîchit un access_token expiré à partir du refresh_token stocké. */
export async function refreshStravaToken(refreshToken) {
  const body = new URLSearchParams({
    client_id: process.env.NEXT_PUBLIC_STRAVA_CLIENT_ID,
    client_secret: process.env.STRAVA_CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  return stravaFetch(STRAVA_TOKEN_URL, { method: 'POST', body });
}

/**
 * Retourne un access_token valide pour ce jeu de jetons stocké, en le
 * rafraîchissant d'abord si besoin (Strava expire l'access_token toutes les
 * 6h). Retourne aussi les nouveaux jetons si un refresh a eu lieu, pour que
 * l'appelant les persiste en base.
 */
export async function ensureValidStravaToken({ accessToken, refreshToken, expiresAt }) {
  const nowSec = Math.floor(Date.now() / 1000);
  // Marge de 5 min avant l'expiration réelle, pour éviter un 401 en plein appel.
  if (expiresAt && expiresAt - nowSec > 300) {
    return { accessToken, refreshToken, expiresAt, refreshed: false };
  }
  const data = await refreshStravaToken(refreshToken);
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_at,
    refreshed: true,
  };
}

export async function revokeStravaToken(accessToken) {
  const body = new URLSearchParams({ access_token: accessToken });
  return stravaFetch('https://www.strava.com/oauth/deauthorize', { method: 'POST', body });
}

export async function fetchStravaAthlete(accessToken) {
  return stravaFetch(`${STRAVA_API_BASE}/athlete`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export async function fetchStravaActivity(accessToken, activityId) {
  return stravaFetch(`${STRAVA_API_BASE}/activities/${activityId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

/**
 * Liste les activités de l'athlète (endpoint /athlete/activities, résumés "SummaryActivity" —
 * contient déjà tous les champs utilisés par toActivityRow ci-dessous, pas besoin d'un fetch
 * détaillé par activité comme pour un événement webhook unique). Utilisée UNIQUEMENT par
 * l'import manuel en masse (pages/api/strava/sync.js) — le webhook temps réel continue d'utiliser
 * fetchStravaActivity (une activité à la fois, sur événement).
 * `perPage` max autorisé par Strava : 200.
 */
export async function fetchStravaActivities(accessToken, { page = 1, perPage = 200, afterEpochSec } = {}) {
  const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
  if (afterEpochSec) params.set('after', String(afterEpochSec));
  return stravaFetch(`${STRAVA_API_BASE}/athlete/activities?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

/**
 * Met en forme une activité Strava brute (webhook OU liste) au format de la table
 * `strava_activities`. Partagée entre le webhook temps réel et l'import manuel en masse pour
 * n'avoir qu'une seule implémentation (auparavant dupliquée dans pages/api/strava/webhook.js).
 */
export function toActivityRow(raw, userId) {
  const typed = normalizeStairActivity(raw); // « Stair-Stepper » sans distance → StairStepper (lib/stair.js)
  return {
    id: raw.id,
    user_id: userId,
    sport_type: typed.sport_type || typed.type || null,
    name: raw.name || null,
    start_date: raw.start_date,
    start_date_local: raw.start_date_local,
    timezone: raw.timezone || null,
    distance_m: raw.distance ?? null,
    moving_time_s: raw.moving_time ?? null,
    elapsed_time_s: raw.elapsed_time ?? null,
    total_elevation_m: raw.total_elevation_gain ?? null,
    average_speed_ms: raw.average_speed ?? null,
    max_speed_ms: raw.max_speed ?? null,
    average_heartrate: raw.average_heartrate ?? null,
    max_heartrate: raw.max_heartrate ?? null,
    average_watts: raw.average_watts ?? null,
    max_watts: raw.max_watts ?? null,
    summary_polyline: raw.map?.summary_polyline || null,
    // Id du matériel Strava utilisé pour cette sortie ("b..." vélo, "g..." chaussures) —
    // voir lib/equipment.js pour le rattachement au total de kilométrage par matériel.
    gear_id: raw.gear_id || null,
  };
}

/**
 * Normalise `athlete.bikes` / `athlete.shoes` (retournés par fetchStravaAthlete, endpoint
 * /athlete) en une liste plate de matériel : [{ stravaGearId, kind, name, distanceM }, ...].
 * `distance` Strava est déjà un TOTAL À VIE en mètres pour ce matériel (pas une activité) —
 * c'est la source de vérité utilisée par lib/equipment.js pour le kilométrage des pièces,
 * plutôt qu'une somme des activités locales (qui ne couvrent que depuis la liaison du compte).
 */
export function extractStravaGear(athlete) {
  const bikes = Array.isArray(athlete?.bikes) ? athlete.bikes : [];
  const shoes = Array.isArray(athlete?.shoes) ? athlete.shoes : [];
  return [
    ...bikes.map((b) => ({ stravaGearId: b.id, kind: 'bike', name: b.name || 'Vélo', distanceM: b.distance ?? 0, retired: Boolean(b.retired) })),
    ...shoes.map((s) => ({ stravaGearId: s.id, kind: 'shoe', name: s.name || 'Chaussures', distanceM: s.distance ?? 0, retired: Boolean(s.retired) })),
  ];
}

/**
 * Laps (tours) d'une activité — endpoint dédié, séparé du détail d'activité
 * (fetchStravaActivity ci-dessus ne les inclut pas). Chaque lap contient ses
 * propres moyennes (FC, puissance, cadence, vitesse, dénivelé) et sa durée :
 * c'est la donnée qui permet de décortiquer une séance (répétitions, effort vs
 * récup) au lieu de se limiter aux moyennes globales de l'activité — voir
 * lib/lapsAnalysis.js:describeLaps, utilisée par analyzeStravaActivity
 * (lib/gemini.js) pour construire une analyse IA détaillée lap par lap.
 * Un seul appel (léger), fait UNIQUEMENT sur événement webhook temps réel
 * (une activité à la fois) — jamais lors de l'import en masse (sync.js), qui
 * utilise volontairement les résumés de liste pour ne pas exploser le quota
 * Strava sur des dizaines/centaines d'activités d'un coup.
 */
export async function fetchStravaActivityLaps(accessToken, activityId) {
  return stravaFetch(`${STRAVA_API_BASE}/activities/${activityId}/laps`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

const STREAM_KEYS = ['time', 'latlng', 'distance', 'altitude', 'heartrate', 'watts', 'velocity_smooth', 'cadence'];

export async function fetchStravaActivityStreams(accessToken, activityId) {
  const params = new URLSearchParams({ keys: STREAM_KEYS.join(','), key_by_type: 'true' });
  return stravaFetch(`${STRAVA_API_BASE}/activities/${activityId}/streams?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

/**
 * Segments Strava (créés par la communauté) dans une zone rectangulaire — utilisé par le
 * planificateur de parcours (lib/routePlanning.js) comme signal de "route fréquentée par
 * de vrais cyclistes" : demande explicite de l'athlète ("tracer un parcours... en prenant
 * en compte les outils de Strava pour... les routes les plus populaires"). ATTENTION :
 * Strava n'expose PAS sa vraie heatmap globale (fonctionnalité Summit réservée à l'app
 * Strava elle-même) via l'API publique tierce — `/segments/explore` est le seul signal de
 * fréquentation réellement accessible ici, un proxy imparfait mais réel (voir
 * lib/osmCycleRoutes.js pour la seconde source, complémentaire, qui compense son biais
 * "segments de performance" plutôt que "routes agréables").
 * @param {[number,number,number,number]} bbox [minLat, minLon, maxLat, maxLon]
 * @param {'riding'|'running'} activityType
 */
export async function exploreSegments(accessToken, bbox, activityType = 'riding') {
  const [minLat, minLon, maxLat, maxLon] = bbox;
  const params = new URLSearchParams({
    bounds: `${minLat},${minLon},${maxLat},${maxLon}`,
    activity_type: activityType,
  });
  const data = await stravaFetch(`${STRAVA_API_BASE}/segments/explore?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return data?.segments || [];
}

/**
 * Détail d'un segment — SEULE façon d'obtenir un vrai compteur de fréquentation
 * (`effort_count`/`athlete_count`) : `/segments/explore` ne les renvoie pas directement.
 * Volontairement appelé seulement sur une poignée de segments déjà présélectionnés (voir
 * lib/routePlanning.js) — un appel par segment, pas question d'interroger le détail de
 * tous les segments d'une zone entière.
 */
export async function fetchSegmentDetail(accessToken, segmentId) {
  return stravaFetch(`${STRAVA_API_BASE}/segments/${segmentId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

// Re-exportée pour les routes serveur qui importent déjà lib/strava.js — voir
// lib/stravaClient.js pour l'implémentation (fonction pure, sans secret).
export { stravaSportToDiscipline } from './stravaClient';
