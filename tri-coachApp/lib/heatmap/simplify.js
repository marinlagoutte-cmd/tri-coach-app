// lib/heatmap/simplify.js — de points GPS bruts à une activité compacte : filtre des points aberrants, coupure aux
// pauses et sauts, kilomètres, simplification Douglas-Peucker (lat/lon seulement, pas d'altitude).
import { haversineKm } from '../geo';

const M_LAT = 110574; // mètres par degré de latitude (approximation locale suffisante à cette échelle)
const M_LON = 111320; // mètres par degré de longitude à l'équateur

/**
 * Douglas-Peucker itératif sur des coordonnées planes (mètres). Renvoie les index conservés (extrémités comprises).
 */
export function douglasPeucker(xs, ys, tolM) {
  const n = xs.length;
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const tol2 = tolM * tolM;
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b <= a + 1) continue;
    const dx = xs[b] - xs[a];
    const dy = ys[b] - ys[a];
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let worstD2 = tol2;
    for (let i = a + 1; i < b; i++) {
      let d2;
      if (len2 === 0) {
        d2 = (xs[i] - xs[a]) ** 2 + (ys[i] - ys[a]) ** 2;
      } else {
        const t = Math.max(0, Math.min(1, ((xs[i] - xs[a]) * dx + (ys[i] - ys[a]) * dy) / len2));
        d2 = (xs[i] - xs[a] - t * dx) ** 2 + (ys[i] - ys[a] - t * dy) ** 2;
      }
      if (d2 > worstD2) { worstD2 = d2; worst = i; }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

/**
 * Simplifie un tracé { lat[], lon[] } en degrés ; renvoie les index conservés.
 */
export function simplifyLatLon(lat, lon, tolM = 3) {
  const n = lat.length;
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);
  const lat0 = lat[0];
  const k = Math.cos((lat0 * Math.PI) / 180) * M_LON;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) { xs[i] = (lon[i] - lon[0]) * k; ys[i] = (lat[i] - lat0) * M_LAT; }
  return douglasPeucker(xs, ys, tolM);
}

const validPoint = (la, lo) => Number.isFinite(la) && Number.isFinite(lo)
  && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && !(Math.abs(la) < 1e-6 && Math.abs(lo) < 1e-6);

/**
 * Construit l'enregistrement stocké à partir de points bruts.
 * @param {{id:string, sport:string, start:number|null, name?:string, km?:number, lat:ArrayLike<number>, lon:ArrayLike<number>}} src
 *   `km` : distance déclarée par le fichier (FIT : total de la session), sinon calculée sur les points
 * @param {{tolM?:number, minStepM?:number, gapM?:number, minExtentM?:number}} [opt]
 * @returns {{rec:object}|{reason:'no-gps'}}
 *   tolM : tolérance de simplification (0,5 m ≈ un point tous les 10-15 m sur une sortie à pied) · minStepM : on ignore un point à moins de 2 m du précédent gardé ·
 *   gapM : un saut de plus de 1 km coupe le tracé (pause, tunnel, train) · minExtentM : en dessous de 100 m
 *   d'étendue, ce n'est pas une sortie en extérieur (salle, tapis, bruit GPS à l'arrêt).
 */
export function buildActivity(src, opt = {}) {
  const { tolM = 0.5, minStepM = 2, gapM = 1000, minExtentM = 100 } = opt;
  const segs = []; // tronçons de points gardés après filtrage
  let cur = null;
  let lastRaw = null;
  let lastKept = null;
  let km = 0;
  for (let i = 0; i < src.lat.length; i++) {
    const la = src.lat[i];
    const lo = src.lon[i];
    if (!validPoint(la, lo)) continue;
    const p = { lat: la, lon: lo };
    if (lastRaw && haversineKm(lastRaw, p) * 1000 > gapM) { cur = null; lastKept = null; }
    lastRaw = p;
    if (!cur) { cur = { lat: [la], lon: [lo] }; segs.push(cur); lastKept = p; continue; }
    const d = haversineKm(lastKept, p) * 1000;
    if (d < minStepM) continue;
    km += d / 1000;
    cur.lat.push(la);
    cur.lon.push(lo);
    lastKept = p;
  }
  const real = segs.filter((s) => s.lat.length >= 2);
  if (!real.length) return { reason: 'no-gps' };

  let south = 90; let north = -90; let west = 180; let east = -180;
  const flat = [];
  const cuts = [];
  for (const s of real) {
    const keep = simplifyLatLon(s.lat, s.lon, tolM);
    if (flat.length) cuts.push(flat.length / 2);
    for (const i of keep) {
      const la = s.lat[i]; const lo = s.lon[i];
      flat.push(Math.round(la * 1e6), Math.round(lo * 1e6));
      if (la < south) south = la; if (la > north) north = la;
      if (lo < west) west = lo; if (lo > east) east = lo;
    }
  }
  const diagM = haversineKm({ lat: south, lon: west }, { lat: north, lon: east }) * 1000;
  if (diagM < minExtentM) return { reason: 'no-gps' };

  return {
    rec: {
      id: src.id,
      sport: src.sport,
      start: src.start ?? null,
      name: src.name || '',
      km: Math.round((Number.isFinite(src.km) && src.km > 0 ? src.km : km) * 100) / 100,
      pts: Int32Array.from(flat),
      cuts,
      bb: [south, west, north, east],
    },
  };
}
