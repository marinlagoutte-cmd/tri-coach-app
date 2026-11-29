// lib/heatmap/familiarity.js — CONTRAT avec le générateur de boucles (lib/routePlanning.js) : « par où l'athlète est
// déjà passé ». S'appuie sur la carte de chaleur personnelle (IndexedDB du navigateur, fichiers fournis par l'athlète,
// aucune donnée de l'API Strava). À appeler côté navigateur uniquement ; renvoie un ensemble vide, sans erreur, si
// la base est vide, absente (SSR, Node) ou bloquée (navigation privée).
//
// Une cellule est un carré de `cellDeg` degrés (0,002° ≈ 220 m de haut sur ≈ 125 m de large vers 55° N), repérée
// par la clé "latIndex:lonIndex" avec latIndex = floor(lat / cellDeg), lonIndex = floor(lon / cellDeg).
//
// Usage :
//   const visited = await getVisitedCells({ bounds: { south, west, north, east }, sports: ['run'] });
//   const part = familiarityFraction(samples, visited);      // 0 à 1
// `samples` : points du tracé candidat échantillonnés assez finement (≤ 100 m) ; chaque point est {lat, lon} ou [lat, lon].
import { getAll } from './store';
import { normalizeSport } from './sport';

export const DEFAULT_CELL_DEG = 0.002;

/** Clé « latIndex:lonIndex » de la cellule qui contient (lat, lon). */
export function cellKey(lat, lon, cellDeg = DEFAULT_CELL_DEG) {
  return `${Math.floor(lat / cellDeg)}:${Math.floor(lon / cellDeg)}`;
}

/**
 * Appelle fn(latIndex, lonIndex) pour chaque cellule traversée par une activité stockée. Les segments sont
 * densifiés au demi-cellule : une ligne droite de 2 km ne saute aucune cellule. Les pauses (rec.cuts) ne sont pas reliées.
 */
export function forEachCell(rec, cellDeg, fn) {
  const { pts, cuts } = rec;
  const n = pts.length / 2;
  const cutSet = cuts && cuts.length ? new Set(cuts) : null;
  const step = cellDeg / 2;
  let pLat = 0;
  let pLon = 0;
  for (let i = 0; i < n; i++) {
    const lat = pts[2 * i] / 1e6;
    const lon = pts[2 * i + 1] / 1e6;
    if (i > 0 && !(cutSet && cutSet.has(i))) {
      const k = Math.ceil(Math.max(Math.abs(lat - pLat), Math.abs(lon - pLon)) / step);
      for (let j = 1; j < k; j++) {
        fn(Math.floor((pLat + ((lat - pLat) * j) / k) / cellDeg), Math.floor((pLon + ((lon - pLon) * j) / k) / cellDeg));
      }
    }
    fn(Math.floor(lat / cellDeg), Math.floor(lon / cellDeg));
    pLat = lat;
    pLon = lon;
  }
}

/** Nombre de cellules distinctes traversées par ces activités (le chiffre « lieux visités » de la carte). */
export function countVisitedCells(rows, cellDeg = DEFAULT_CELL_DEG) {
  const seen = new Set();
  for (const r of rows) forEachCell(r, cellDeg, (a, o) => seen.add(a * 1e7 + o));
  return seen.size;
}

/**
 * Cellules déjà parcourues par l'athlète dans `bounds` ({south, west, north, east}, degrés).
 * `sports` : null (tous) ou liste d'ids ('run' | 'bike' | 'swim' | 'other') ou de libellés usuels
 * ('running', 'cycling-road', 'trail', 'gravel'…), reconnus par normalizeSport.
 * @returns {Promise<Set<string>>}
 */
export async function getVisitedCells({ bounds = null, sports = null, cellDeg = DEFAULT_CELL_DEG } = {}) {
  try {
    const wanted = Array.isArray(sports) && sports.length ? new Set(sports.map(normalizeSport).filter(Boolean)) : null;
    const rows = await getAll();
    const out = new Set();
    const b = bounds && [bounds.south, bounds.west, bounds.north, bounds.east].every(Number.isFinite) ? bounds : null;
    const lo = b ? [Math.floor(b.south / cellDeg), Math.floor(b.west / cellDeg)] : null;
    const hi = b ? [Math.floor(b.north / cellDeg), Math.floor(b.east / cellDeg)] : null;
    for (const r of rows) {
      if (wanted && !wanted.has(r.sport)) continue;
      if (b && r.bb && (r.bb[2] < b.south || r.bb[0] > b.north || r.bb[3] < b.west || r.bb[1] > b.east)) continue;
      forEachCell(r, cellDeg, (a, o) => {
        if (!b || (a >= lo[0] && a <= hi[0] && o >= lo[1] && o <= hi[1])) out.add(`${a}:${o}`);
      });
    }
    return out;
  } catch {
    return new Set();
  }
}

/** Part (0 à 1) des points échantillonnés d'un tracé qui tombent dans une cellule déjà visitée. */
export function familiarityFraction(samples, visited, cellDeg = DEFAULT_CELL_DEG) {
  if (!samples || !samples.length || !visited || !visited.size) return 0;
  let hit = 0;
  let total = 0;
  for (const p of samples) {
    const lat = Array.isArray(p) ? p[0] : p?.lat;
    const lon = Array.isArray(p) ? p[1] : (p?.lon ?? p?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    total += 1;
    if (visited.has(cellKey(lat, lon, cellDeg))) hit += 1;
  }
  return total ? hit / total : 0;
}
