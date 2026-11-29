// lib/routes/model.js — forme des données du créateur de traces (module pur).
//
// Points de passage dans l'éditeur : { lon, lat, straight } où `straight` décrit le segment qui ARRIVE à ce point
// (vrai = ligne droite). Pour l'API et le stockage : points [[lon, lat]] + straightSegments [bool] (un par segment).
//
// Parcours enregistré : { id, name, sport, createdAt, updatedAt, points, straightSegments, loop, coordinates, segments,
//   distanceKm, ascentM, descentM, basemap, surfaces?, slopes?, demo? }
//   - `coordinates` = géométrie FINALE (aller-retour compris), simplifiée à 4 m, [lon, lat, ele?] ;
//   - `loop` : 'none' | 'return' (retour au départ par routage) | 'mirror' (retour par le même chemin) ;
//   - `demo: true` = tracé produit en mode démonstration (altitude synthétique, exclue de l'export GPX).
import { buildGPX, parseGPX } from '../gpx';
import { simplifyTrack, roundCoords, mirrorCoordinates, pathLengthKm, elevationStats } from './geometry';
import { sportById } from './sports';

export const LOOPS = [
  { id: 'none', label: 'Sans retour' },
  { id: 'mirror', label: 'Aller-retour (même chemin)' },
  { id: 'return', label: 'Retour au départ' },
];

export const toApi = (points) => ({
  points: points.map((p) => [p.lon, p.lat]),
  straightSegments: points.slice(1).map((p) => Boolean(p.straight)),
});

export const fromApi = (points, straightSegments = []) => points.map(([lon, lat], i) => ({ lon, lat, straight: i > 0 && Boolean(straightSegments[i - 1]) }));

/** Points envoyés au routeur : « retour au départ » ajoute le point de départ à la fin. */
export function requestPoints(points, loop) {
  return loop === 'return' && points.length >= 2 ? [...points, { ...points[0], straight: false }] : points;
}

/** Résultat du routeur → résultat à afficher selon le retour choisi (« mirror » est calculé ici, sans appel réseau). */
export function applyLoop(result, loop) {
  if (!result || loop !== 'mirror') return result;
  const last = result.coordinates.length - 1;
  const flip = (i) => 2 * last - i;
  const both = Number.isFinite(result.ascentM) && Number.isFinite(result.descentM) ? result.ascentM + result.descentM : null;
  return {
    ...result,
    coordinates: mirrorCoordinates(result.coordinates),
    distanceKm: Math.round(result.distanceKm * 2 * 1000) / 1000,
    // Ce qu'on monte à l'aller, on le descend au retour (et inversement) : D+ et D− sont égaux.
    ascentM: both,
    descentM: both,
    durationS: Number.isFinite(result.durationS) ? result.durationS * 2 : null,
    surfaces: result.surfaces?.map((s) => ({ ...s, km: Math.round(s.km * 2 * 100) / 100 })),
    slopes: undefined, // les pentes s'inversent au retour : non recalculées plutôt qu'inventées
    segments: [...result.segments, ...result.segments.map((s) => ({ from: flip(s.to), to: flip(s.from), straight: s.straight })).reverse()],
    waypointIndexes: undefined,
  };
}

const round1 = (v) => Math.round(v * 10) / 10;

/** Construit le parcours à enregistrer. `result` = résultat affiché (retour appliqué), `points` = points de l'éditeur. */
export function makeRecord({ id, name, sport, points, loop, result, basemap, createdAt, now = Date.now() }) {
  const pinned = [...new Set(result.segments.flatMap((s) => [s.from, s.to]))];
  const { coordinates, indexMap } = simplifyTrack(result.coordinates, { tolM: 4, maxPoints: 1200, pinned });
  const at = new Map(pinned.map((old, i) => [old, indexMap[i]]));
  const api = toApi(points);
  return {
    id,
    name: String(name || '').trim() || 'Parcours',
    sport,
    createdAt: createdAt || now,
    updatedAt: now,
    ...api,
    loop,
    coordinates: roundCoords(coordinates),
    segments: result.segments.map((s) => ({ from: at.get(s.from), to: at.get(s.to), straight: s.straight })),
    distanceKm: round1(result.distanceKm),
    ascentM: result.ascentM,
    descentM: result.descentM,
    basemap: basemap || 'osm',
    ...(result.surfaces ? { surfaces: result.surfaces } : {}),
    ...(result.slopes ? { slopes: result.slopes } : {}),
    ...(result.mock ? { demo: true } : {}),
  };
}

/** Parcours enregistré → résultat affichable dans l'éditeur (sans nouvel appel au routeur). */
export function recordToResult(r) {
  return {
    coordinates: r.coordinates.map((c) => [c[0], c[1], Number.isFinite(c[2]) ? c[2] : null]),
    distanceKm: r.distanceKm,
    ascentM: r.ascentM,
    descentM: r.descentM,
    durationS: null,
    surfaces: r.surfaces,
    slopes: r.slopes,
    warnings: [],
    segments: r.segments || [{ from: 0, to: r.coordinates.length - 1, straight: false }],
    mock: Boolean(r.demo),
  };
}

// ── GPX ───────────────────────────────────────────────────────────────────────────────────────────────────────

const slug = (s) => String(s || 'parcours').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'parcours';
export const gpxFilename = (name) => `${slug(name)}.gpx`;

/** GPX d'un tracé { name, coordinates, demo? } ; l'altitude d'un tracé de démonstration n'est jamais exportée. */
export function routeToGpx({ name, coordinates, demo }) {
  const pts = coordinates.map((c) => ({ lon: c[0], lat: c[1], ele: demo ? null : c[2] }));
  return buildGPX(pts, demo ? `DÉMO - ${name}` : name);
}

/**
 * Texte GPX → parcours prêt à enregistrer (via parseGPX, donc dans le navigateur).
 * Les points de passage sont déduits de la trace (≤ 25 sommets) : modifier le parcours le recalcule entre eux.
 */
export function gpxToRecord(xmlText, { id, sport = 'road', now = Date.now() } = {}) {
  const g = parseGPX(xmlText);
  const coords = g.points.map((p) => [p.lon, p.lat, Number.isFinite(p.ele) ? p.ele : null]);
  const { coordinates: verts } = simplifyTrack(coords, { tolM: 30, maxPoints: 25 });
  const last = coords.length - 1;
  const stats = elevationStats(coords);
  return makeRecord({
    id,
    name: g.name,
    sport: sportById(sport)?.id || 'road',
    points: fromApi(verts.map((v) => [v[0], v[1]])),
    loop: 'none',
    result: {
      coordinates: coords,
      distanceKm: g.totalDistanceKm || pathLengthKm(coords),
      ascentM: stats.ascentM,
      descentM: stats.descentM,
      segments: [{ from: 0, to: last, straight: false }],
    },
    basemap: 'osm',
    now,
  });
}
