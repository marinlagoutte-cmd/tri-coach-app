// lib/routes/validate.js — validation des entrées du proxy /api/route-build (aucun accès réseau).
import { haversineKm } from '../geo';
import { sportById } from './sports';

export const MAX_POINTS = 50; // limite ORS (points de passage par requête)
export const MAX_TOTAL_KM = { bike: 600, foot: 300 }; // somme des distances à vol d'oiseau entre points consécutifs
export const MAX_ROUTED_RUNS = 10; // appels fournisseur par requête (une alternance route / ligne droite = un appel)
const MIN_GAP_KM = 0.001; // deux points à moins d'1 m : le routeur échoue

const isCoord = (p) => Array.isArray(p) && p.length >= 2
  && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

/** Découpe les points en tronçons : { straight, from, to } (indices inclus). Les segments routés consécutifs fusionnent. */
export function splitRuns(points, straightSegments = []) {
  const runs = [];
  for (let i = 0; i < points.length - 1; i++) {
    const straight = Boolean(straightSegments[i]);
    const last = runs[runs.length - 1];
    if (last && !straight && !last.straight) last.to = i + 1;
    else runs.push({ straight, from: i, to: i + 1 });
  }
  return runs;
}

/**
 * @param {object} body corps JSON : { sport, points: [[lon,lat],…], straightSegments?: boolean[] }
 * @returns {{ ok: true, value: {sport, points, straightSegments} } | { ok: false, error: string }}
 */
export function validateRouteRequest(body) {
  const fail = (error) => ({ ok: false, error });
  const sport = sportById(body?.sport);
  if (!sport) return fail('Sport inconnu : choisis route, gravel, VTT, course ou trail.');
  const points = body?.points;
  if (!Array.isArray(points) || points.length < 2) return fail('Place au moins deux points sur la carte.');
  if (points.length > MAX_POINTS) return fail(`Trop de points (${points.length}) : ${MAX_POINTS} au maximum.`);
  if (!points.every(isCoord)) return fail('Un point a des coordonnées invalides.');
  const straight = body?.straightSegments ?? [];
  if (!Array.isArray(straight) || straight.length > points.length - 1 || straight.some((v) => typeof v !== 'boolean')) {
    return fail('Les segments en ligne droite sont mal formés.');
  }
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = haversineKm({ lat: points[i - 1][1], lon: points[i - 1][0] }, { lat: points[i][1], lon: points[i][0] });
    if (d < MIN_GAP_KM) return fail(`Les points ${i} et ${i + 1} sont confondus : déplace l'un des deux.`);
    total += d;
  }
  const max = MAX_TOTAL_KM[sport.kind];
  if (total > max) return fail(`Parcours trop long pour un seul calcul (${Math.round(total)} km à vol d'oiseau, ${max} km au maximum).`);
  const flags = points.slice(1).map((_, i) => Boolean(straight[i]));
  const routed = splitRuns(points, flags).filter((r) => !r.straight).length;
  if (routed > MAX_ROUTED_RUNS) return fail('Trop d\'alternances entre « suivre les routes » et « ligne droite » : regroupe les segments.');
  return { ok: true, value: { sport: sport.id, points: points.map((p) => [p[0], p[1]]), straightSegments: flags } };
}
