// lib/routes/providers/brouter.js — fournisseur BRouter auto-hébergé, activé par BROUTER_URL (ex. http://mon-serveur:17777).
// Aucun quota. Profils : fastbike (route), gravel, mtb, hiking-beta (course), hiking-mountain (trail) ; voir ROUTING_SETUP.md.
// NON VÉRIFIÉ contre une instance réelle (aucune disponible au moment de l'écriture) : le format GeoJSON de BRouter
// (coordonnées [lon, lat, ele], propriété `messages` avec WayTags) est lu de façon défensive.
import { RouteError, fetchWithTimeout, osmSurfaceCategory } from './shared';
import { pathLengthKm, elevationStats } from '../geometry';
import { haversineKm } from '../../geo';

export const id = 'brouter';
export const name = 'BRouter';
export const isConfigured = (env) => Boolean(env.BROUTER_URL);

// Indice du point du tracé le plus proche d'un point de passage, en cherchant à partir de `from` (le tracé avance).
function nearestForward(coords, point, from) {
  let best = from;
  let bestD = Infinity;
  for (let i = from; i < coords.length; i++) {
    const d = haversineKm({ lat: coords[i][1], lon: coords[i][0] }, { lat: point[1], lon: point[0] });
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** Réponse GeoJSON de BRouter → tronçon normalisé (exporté pour les tests). */
export function parseBrouterFeature(data, points) {
  const f = data?.features?.[0];
  const raw = f?.geometry?.coordinates;
  if (!Array.isArray(raw) || raw.length < 2) throw new RouteError('BRouter n\'a pas trouvé d\'itinéraire entre ces points.', 'NOT_ROUTABLE', 422);
  const coordinates = raw.map((c) => [c[0], c[1], Number.isFinite(Number(c[2])) ? Number(c[2]) : null]);
  const wayPoints = [0];
  for (let k = 1; k < points.length - 1; k++) wayPoints.push(nearestForward(coordinates, points[k], wayPoints[k - 1]));
  wayPoints.push(coordinates.length - 1);

  // messages = tableau de lignes ; la première est l'en-tête (Distance en mètres, WayTags « highway=… surface=… »).
  const msgs = f.properties?.messages;
  let surfaces;
  if (Array.isArray(msgs) && Array.isArray(msgs[0])) {
    const iD = msgs[0].indexOf('Distance');
    const iW = msgs[0].indexOf('WayTags');
    if (iD >= 0 && iW >= 0) {
      surfaces = msgs.slice(1).map((row) => ({
        id: osmSurfaceCategory(/surface=([^\s]+)/.exec(row[iW] || '')?.[1]),
        km: (Number(row[iD]) || 0) / 1000,
      }));
    }
  }
  const trackLen = Number(f.properties?.['track-length']);
  const total = Number(f.properties?.['total-time']);
  return {
    coordinates,
    distanceKm: Number.isFinite(trackLen) && trackLen > 0 ? trackLen / 1000 : pathLengthKm(coordinates),
    durationS: Number.isFinite(total) && total > 0 ? total : null,
    ...elevationStats(coordinates),
    wayPoints,
    surfaces: surfaces || [],
    slopes: [],
  };
}

export async function routeRun({ profile, points, env, fetchFn }) {
  const base = String(env.BROUTER_URL).replace(/\/+$/, '');
  const url = `${base}/brouter?lonlats=${points.map((p) => `${p[0]},${p[1]}`).join('|')}&profile=${encodeURIComponent(profile)}&alternativeidx=0&format=geojson`;
  const res = await fetchWithTimeout(fetchFn, url, {}, 25000);
  const text = await res.text();
  if (!res.ok) {
    // BRouter répond en texte brut (« no track found », « from-position not mapped in existing datafile »…).
    if (/not mapped|no track found|island|datafile/i.test(text)) {
      throw new RouteError('BRouter ne trouve pas d\'itinéraire : un point est hors des zones installées ou trop loin d\'un chemin. Déplace-le, ou passe ce segment en « ligne droite ».', 'NOT_ROUTABLE', 422);
    }
    throw new RouteError(`BRouter a renvoyé une erreur (${res.status}).`, 'UPSTREAM', 502);
  }
  let data;
  try { data = JSON.parse(text); } catch { throw new RouteError('Réponse illisible de BRouter.', 'UPSTREAM', 502); }
  return parseBrouterFeature(data, points);
}
