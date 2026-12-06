// lib/routes/providers/ors.js — fournisseur OpenRouteService (API hébergée, clé serveur ORS_API_KEY).
// Quota gratuit : 2 000 requêtes/jour, 40/minute, 50 points de passage par requête. Un « tronçon » = un appel.
import { RouteError, fetchWithTimeout, orsSurfaceCategory, orsSlopeCategory } from './shared';

const ORS_BASE = 'https://api.heigit.org/openrouteservice/v2/directions';

export const id = 'ors';
export const name = 'OpenRouteService';
export const isConfigured = (env) => Boolean(env.ORS_API_KEY);

/** Erreur HTTP d'ORS → RouteError en français (exporté pour les tests). */
export function mapOrsError(status, data) {
  const code = data?.error?.code;
  const msg = String(data?.error?.message || data?.error || '');
  if (status === 401 || status === 403) return new RouteError('Clé OpenRouteService refusée : vérifie ORS_API_KEY dans les variables d\'environnement.', 'AUTH', 502);
  if (status === 429) return new RouteError('Quota OpenRouteService atteint (40 requêtes par minute, 2 000 par jour). Réessaie plus tard.', 'QUOTA', 429);
  if (code === 2010 || code === 2009 || /could not find routable point|unable to find a route/i.test(msg)) {
    return new RouteError('Un point est trop loin d\'une route ou d\'un chemin connu (350 m maximum), ou aucun itinéraire ne les relie. Déplace le point, ou passe ce segment en « ligne droite ».', 'NOT_ROUTABLE', 422);
  }
  if (code === 2004 || /exceeds the server configuration limits|distance/i.test(msg)) {
    return new RouteError('Ce tronçon est trop long pour OpenRouteService. Ajoute des points intermédiaires.', 'TOO_FAR', 422);
  }
  return new RouteError(`OpenRouteService a renvoyé une erreur (${status}).`, 'UPSTREAM', 502);
}

/** Réponse GeoJSON d'ORS → tronçon normalisé (exporté pour les tests). */
export function parseOrsFeature(data) {
  const f = data?.features?.[0];
  const coordinates = f?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) throw new RouteError('OpenRouteService n\'a pas trouvé d\'itinéraire entre ces points.', 'NOT_ROUTABLE', 422);
  const p = f.properties || {};
  const num = (v) => (Number.isFinite(v) ? v : null);
  const extra = (key, toId) => (p.extras?.[key]?.summary || []).map((s) => ({ id: toId(s.value), km: (s.distance || 0) / 1000 }));
  return {
    coordinates: coordinates.map((c) => [c[0], c[1], Number.isFinite(c[2]) ? c[2] : null]),
    distanceKm: num(p.summary?.distance) != null ? p.summary.distance / 1000 : null,
    durationS: num(p.summary?.duration),
    ascentM: num(p.ascent) != null ? Math.round(p.ascent) : null,
    descentM: num(p.descent) != null ? Math.round(p.descent) : null,
    wayPoints: Array.isArray(p.way_points) ? p.way_points : [0, coordinates.length - 1],
    surfaces: extra('surface', orsSurfaceCategory),
    slopes: extra('steepness', orsSlopeCategory),
  };
}

export async function routeRun({ profile, points, env, fetchFn }) {
  const res = await fetchWithTimeout(fetchFn, `${ORS_BASE}/${profile}/geojson`, {
    method: 'POST',
    headers: { Authorization: env.ORS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ coordinates: points, elevation: true, extra_info: ['surface', 'steepness'], instructions: false }),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* réponse non JSON */ }
  if (!res.ok) throw mapOrsError(res.status, data);
  return parseOrsFeature(data);
}
