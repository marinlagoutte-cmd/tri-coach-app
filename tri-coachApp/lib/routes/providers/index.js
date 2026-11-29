// lib/routes/providers/index.js — moteur de routage derrière /api/route-build.
//
//   route({ sport, points, straightSegments }) → {
//     coordinates [[lon, lat, ele|null]], distanceKm, ascentM, descentM, durationS (indicatif, fournisseur, sinon null),
//     surfaces? [{ id, label, km, pct }], slopes? (idem), warnings [string],
//     waypointIndexes (indice de chaque point de passage dans coordinates), segments [{ from, to, straight }],
//     provider, profile, mock }
//
// Choix du fournisseur (variables d'environnement, voir ROUTING_SETUP.md) :
//   ROUTING_MOCK=1 → démonstration ; BROUTER_URL → BRouter (puis repli sur ORS si ORS_API_KEY existe) ;
//   ORS_API_KEY → OpenRouteService ; rien en développement → démonstration ; rien en production → erreur claire.
import { splitRuns } from '../validate';
import { profileForSport } from '../sports';
import { pathLengthKm } from '../geometry';
import * as ors from './ors';
import * as brouter from './brouter';
import * as mock from './mock';
import { RouteError, memoize, aggregateKm, SURFACE_LABELS, SLOPE_LABELS } from './shared';

export { RouteError } from './shared';

const truthy = (v) => /^(1|true|yes|on)$/i.test(String(v || '').trim());

export function selectProviders(env) {
  if (truthy(env.ROUTING_MOCK)) return [mock];
  const list = [brouter, ors].filter((p) => p.isConfigured(env));
  if (!list.length && env.NODE_ENV !== 'production') list.push(mock);
  return list;
}

const compact = (c) => [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5, Number.isFinite(c[2]) ? Math.round(c[2] * 10) / 10 : null];

async function runWith(provider, { sport, points, straightSegments }, ctx) {
  const profile = provider.id === 'mock' ? 'demo' : profileForSport(sport, provider.id, ctx.env);
  const coordinates = [];
  const waypointIndexes = [0];
  const segments = [];
  const surfaceItems = [];
  const slopeItems = [];
  let distanceKm = 0;
  let ascentM = 0;
  let descentM = 0;
  let elevationKnown = false;
  let elevationMissing = false;
  let durationS = 0;
  let durationKnown = true;
  let hasSurfaceData = false;

  for (const run of splitRuns(points, straightSegments)) {
    const pts = points.slice(run.from, run.to + 1);
    let piece;
    if (run.straight) {
      const coords = pts.map((p) => [p[0], p[1], null]);
      piece = { coordinates: coords, distanceKm: pathLengthKm(coords), ascentM: null, descentM: null, durationS: null, wayPoints: pts.map((_, i) => i), surfaces: [], slopes: [] };
    } else {
      // Clé de cache : fournisseur + profil + points (arrondis à ~1 m) ; un tronçon inchangé ne consomme pas de quota.
      const key = `${provider.id}|${profile}|${pts.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(';')}`;
      piece = await memoize(key, () => provider.routeRun({ profile, points: pts, env: ctx.env, fetchFn: ctx.fetchFn }));
    }
    const offset = coordinates.length ? coordinates.length - 1 : 0;
    for (let i = coordinates.length ? 1 : 0; i < piece.coordinates.length; i++) coordinates.push(piece.coordinates[i]); // pas de push(...) : trop d'arguments sur un long tracé
    piece.wayPoints.slice(1).forEach((i) => waypointIndexes.push(offset + i));
    segments.push({ from: offset, to: coordinates.length - 1, straight: run.straight });

    distanceKm += Number.isFinite(piece.distanceKm) ? piece.distanceKm : pathLengthKm(piece.coordinates);
    if (Number.isFinite(piece.ascentM) && Number.isFinite(piece.descentM)) { elevationKnown = true; ascentM += piece.ascentM; descentM += piece.descentM; } else elevationMissing = true;
    if (Number.isFinite(piece.durationS)) durationS += piece.durationS; else durationKnown = false;
    if (piece.surfaces.length) hasSurfaceData = true;
    // Un segment en ligne droite n'a ni surface ni pente connues : il compte comme « Inconnu » dans les surfaces.
    surfaceItems.push(...(run.straight ? [{ id: 'unknown', km: piece.distanceKm }] : piece.surfaces));
    slopeItems.push(...piece.slopes);
  }

  const warnings = [];
  if (provider.id === 'mock') warnings.push('Mode démonstration : le tracé est interpolé entre les points et l\'altitude est synthétique. Rien de tout cela n\'est réel.');
  else if (elevationMissing && elevationKnown) warnings.push('D+ et D− ne comptent pas les segments en ligne droite (pas d\'altitude disponible).');
  else if (elevationMissing) warnings.push('Pas d\'altitude disponible pour ce tracé (segments en ligne droite).');

  return {
    coordinates: coordinates.map(compact),
    distanceKm: Math.round(distanceKm * 1000) / 1000,
    ascentM: elevationKnown ? ascentM : null,
    descentM: elevationKnown ? descentM : null,
    durationS: durationKnown ? Math.round(durationS) : null,
    ...(hasSurfaceData ? { surfaces: aggregateKm(surfaceItems, SURFACE_LABELS) } : {}),
    ...(slopeItems.length ? { slopes: aggregateKm(slopeItems, SLOPE_LABELS) } : {}),
    warnings,
    waypointIndexes,
    segments,
    provider: provider.id,
    profile,
    mock: provider.id === 'mock',
  };
}

/**
 * @param {{ sport: string, points: number[][], straightSegments: boolean[] }} req requête DÉJÀ validée (lib/routes/validate.js)
 * @param {{ env?: object, fetchFn?: Function }} ctx injectables pour les tests
 */
export async function route(req, { env = process.env, fetchFn = fetch } = {}) {
  const providers = selectProviders(env);
  if (!providers.length) {
    throw new RouteError('Aucun service de routage configuré : définis ORS_API_KEY (ou BROUTER_URL) dans les variables d\'environnement. Voir ROUTING_SETUP.md.', 'NO_PROVIDER', 503);
  }
  let firstError = null;
  for (const [i, provider] of providers.entries()) {
    try {
      const result = await runWith(provider, req, { env, fetchFn });
      if (firstError) result.warnings.push(`${firstError.name} indisponible : calcul repris par ${provider.name}.`);
      return result;
    } catch (e) {
      // Une erreur « utilisateur » (point hors réseau, trop long) ne change pas avec un autre fournisseur.
      const providerProblem = e instanceof RouteError && ['UPSTREAM', 'TIMEOUT', 'AUTH'].includes(e.code);
      if (!providerProblem || i === providers.length - 1) throw e;
      firstError = provider;
    }
  }
  return null; // inatteignable : la boucle renvoie ou lève
}
