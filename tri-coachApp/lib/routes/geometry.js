// lib/routes/geometry.js — géométrie des traces. Coordonnées au format GeoJSON : [lon, lat, ele?].
// Modules purs, sans accès réseau ni DOM.
import { haversineKm } from '../geo';

const ll = (c) => ({ lat: c[1], lon: c[0] });

/** Longueur du tracé en km. */
export function pathLengthKm(coords) {
  let d = 0;
  for (let i = 1; i < coords.length; i++) d += haversineKm(ll(coords[i - 1]), ll(coords[i]));
  return d;
}

/**
 * D+ et D− en mètres, avec un seuil d'hystérésis (le bruit d'un capteur ou d'un MNT ne compte pas).
 * Les points sans altitude sont ignorés. Renvoie null/null s'il n'y a pas assez d'altitudes.
 */
export function elevationStats(coords, thresholdM = 3) {
  const eles = coords.map((c) => c[2]).filter(Number.isFinite);
  if (eles.length < 2) return { ascentM: null, descentM: null };
  let up = 0;
  let down = 0;
  let ref = eles[0];
  for (const e of eles) {
    if (e - ref >= thresholdM) { up += e - ref; ref = e; }
    else if (ref - e >= thresholdM) { down += ref - e; ref = e; }
  }
  return { ascentM: Math.round(up), descentM: Math.round(down) };
}

// Projection locale (mètres) : suffisante pour comparer des distances à quelques mètres près.
function project(c, lat0) {
  const k = Math.PI / 180;
  return [c[0] * k * 6371000 * Math.cos(lat0 * k), c[1] * k * 6371000];
}

function distToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// Douglas-Peucker itératif ; renvoie les indices conservés (toujours le premier et le dernier).
function douglasPeucker(coords, tolM) {
  const n = coords.length;
  if (n <= 2) return coords.map((_, i) => i);
  const lat0 = coords[Math.floor(n / 2)][1];
  const xy = coords.map((c) => project(c, lat0));
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let max = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = distToSegment(xy[i], xy[s], xy[e]);
      if (d > max) { max = d; idx = i; }
    }
    if (idx !== -1 && max > tolM) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  return [...keep].map((k, i) => (k ? i : -1)).filter((i) => i >= 0);
}

/**
 * Simplifie un tracé (tolérance en mètres) en gardant les indices `pinned` (points de passage) tels quels.
 * Si le résultat dépasse `maxPoints`, la tolérance double jusqu'à passer sous la limite.
 * @returns {{ coordinates: number[][], indexMap: number[] }} indexMap[i] = nouvel indice de l'ancien indice pinned i
 */
export function simplifyTrack(coords, { tolM = 4, maxPoints = 1200, pinned = [] } = {}) {
  if (coords.length <= 2) return { coordinates: coords.slice(), indexMap: pinned.map((i) => Math.min(i, coords.length - 1)) };
  const cuts = [...new Set([0, ...pinned.filter((i) => i > 0 && i < coords.length - 1), coords.length - 1])].sort((a, b) => a - b);
  let tol = tolM;
  for (let guard = 0; guard < 20; guard++) {
    const kept = [];
    for (let k = 0; k < cuts.length - 1; k++) {
      const piece = coords.slice(cuts[k], cuts[k + 1] + 1);
      douglasPeucker(piece, tol).forEach((i) => { if (!(k > 0 && i === 0)) kept.push(cuts[k] + i); });
    }
    if (kept.length <= maxPoints || kept.length <= cuts.length) {
      const pos = new Map(kept.map((old, i) => [old, i]));
      return { coordinates: kept.map((i) => coords[i]), indexMap: pinned.map((i) => pos.get(Math.max(0, Math.min(i, coords.length - 1))) ?? 0) };
    }
    tol *= 2;
  }
  return { coordinates: coords.slice(), indexMap: pinned.slice() };
}

/** Arrondit pour le stockage : ~1 m en lon/lat (5 décimales), altitude au mètre. */
export function roundCoords(coords) {
  return coords.map((c) => (Number.isFinite(c[2])
    ? [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5, Math.round(c[2])]
    : [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5]));
}

/**
 * Rééchantillonne le tracé tous les (longueur / n) km pour le profil d'altitude.
 * L'altitude est interpolée seulement entre deux points qui en ont une, sinon null (trou dans le graphe).
 * @returns {Array<{distKm:number, ele:number|null, lon:number, lat:number}>}
 */
export function resampleProfile(coords, n = 240) {
  if (coords.length < 2) return [];
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversineKm(ll(coords[i - 1]), ll(coords[i])));
  const total = cum[cum.length - 1];
  if (!(total > 0)) return [];
  const out = [];
  let j = 0;
  const count = Math.min(n, Math.max(2, coords.length));
  for (let s = 0; s < count; s++) {
    const d = (total * s) / (count - 1);
    while (j < coords.length - 2 && cum[j + 1] < d) j++;
    const a = coords[j];
    const b = coords[j + 1];
    const span = cum[j + 1] - cum[j];
    const t = span > 0 ? (d - cum[j]) / span : 0;
    let ele = null;
    if (Number.isFinite(a[2]) && Number.isFinite(b[2])) ele = a[2] + (b[2] - a[2]) * t;
    else if (t < 1e-9 && Number.isFinite(a[2])) ele = a[2]; // échantillon pile sur un point connu, voisin sans altitude
    else if (t > 1 - 1e-9 && Number.isFinite(b[2])) ele = b[2];
    out.push({ distKm: d, lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, ele });
  }
  return out;
}

/** Pente locale en % autour de l'échantillon i (±2 échantillons), null si l'altitude manque. */
export function gradeAt(profile, i) {
  const a = profile[Math.max(0, i - 2)];
  const b = profile[Math.min(profile.length - 1, i + 2)];
  if (!a || !b || !Number.isFinite(a.ele) || !Number.isFinite(b.ele) || b.distKm <= a.distKm) return null;
  return ((b.ele - a.ele) / ((b.distKm - a.distKm) * 1000)) * 100;
}

/** Aller-retour par le même chemin : coordonnées + leur inverse (sans doubler le point de demi-tour). */
export function mirrorCoordinates(coords) {
  return coords.concat(coords.slice(0, -1).reverse());
}

// Métropole + Corse, large (un trait de côte en trop ne fait que proposer le Plan IGN un peu trop souvent).
export function isInFrance(lat, lon) {
  return lat >= 41.2 && lat <= 51.2 && lon >= -5.5 && lon <= 9.8;
}

export function boundsOf(coords) {
  let minLon = Infinity; let minLat = Infinity; let maxLon = -Infinity; let maxLat = -Infinity;
  for (const c of coords) {
    minLon = Math.min(minLon, c[0]); maxLon = Math.max(maxLon, c[0]);
    minLat = Math.min(minLat, c[1]); maxLat = Math.max(maxLat, c[1]);
  }
  return { minLon, minLat, maxLon, maxLat };
}
