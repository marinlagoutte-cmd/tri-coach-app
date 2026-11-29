// lib/heatmap/grid.js — calculs de la carte de chaleur, sans DOM ni Leaflet (donc testables) :
// projection, accumulation des passages par pixel d'une tuile, lissage + palette, toucher d'une zone, cadrage initial.
import { haversineKm } from '../geo';

export const TILE = 256;
const MAX_LAT = 85.0511287798;

/** lat/lon → coordonnées Web Mercator normalisées [0, 1[ (x vers l'est, y vers le sud). */
export function mercator(lat, lon) {
  const s = Math.sin((Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

export function unmercator(x, y) {
  const n = Math.PI - 2 * Math.PI * y;
  return [(180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), x * 360 - 180];
}

const trackCache = new WeakMap();

/**
 * Prépare une activité stockée pour le dessin : points en Mercator (Float64Array), tronçons [début, fin[, emprise.
 * Mémorisé par enregistrement (les enregistrements en mémoire ne changent pas).
 */
export function toTrack(rec) {
  let t = trackCache.get(rec);
  if (t) return t;
  const n = rec.pts.length / 2;
  const u = new Float64Array(n * 2);
  let x0 = 1; let y0 = 1; let x1 = 0; let y1 = 0;
  for (let i = 0; i < n; i++) {
    const [x, y] = mercator(rec.pts[2 * i] / 1e6, rec.pts[2 * i + 1] / 1e6);
    u[2 * i] = x; u[2 * i + 1] = y;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const starts = [0, ...(rec.cuts || [])];
  const segs = starts.map((a, i) => [a, i + 1 < starts.length ? starts[i + 1] : n]);
  t = { rec, id: rec.id, sport: rec.sport, start: rec.start, name: rec.name, km: rec.km, u, segs, box: [x0, y0, x1, y1] };
  trackCache.set(rec, t);
  return t;
}

// Trace [x0,y0]→[x1,y1] (pixels de grille) dans counts (W×W) : +1 par pixel traversé, après découpe au cadre.
function stamp(counts, W, x0, y0, x1, y1, skipFirst) {
  const max = W - 1e-6;
  let t0 = 0; let t1 = 1;
  const dx = x1 - x0; const dy = y1 - y0;
  const clip = (p, q) => { // Liang-Barsky
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  if (!(clip(-dx, x0) && clip(dx, max - x0) && clip(-dy, y0) && clip(dy, max - y0))) return;
  const sx = x0 + t0 * dx; const sy = y0 + t0 * dy;
  const ex = x0 + t1 * dx; const ey = y0 + t1 * dy;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(ex - sx), Math.abs(ey - sy))));
  for (let k = skipFirst && t0 === 0 ? 1 : 0; k <= steps; k++) {
    const ix = Math.floor(sx + ((ex - sx) * k) / steps);
    const iy = Math.floor(sy + ((ey - sy) * k) / steps);
    const i = iy * W + ix;
    if (counts[i] < 65535) counts[i] += 1;
  }
}

/** Rayon du lissage (en pixels de grille) pour une échelle de rendu (1 = écran normal, 2 = écran dense). */
export const blurRadius = (scale) => Math.max(1, Math.round(scale));

/**
 * Accumule les passages de `tracks` (sorties de toTrack) dans la tuile (z, tx, ty).
 * La grille déborde de `blurRadius` pixels sur chaque bord pour que le lissage ne laisse pas de coutures entre tuiles.
 * @returns {Uint16Array} grille de (TILE·scale + 2·pad)² compteurs
 */
export function accumulateTile(tracks, z, tx, ty, { scale = 1 } = {}) {
  const pad = blurRadius(scale);
  const W = TILE * scale + 2 * pad;
  const counts = new Uint16Array(W * W);
  const N = TILE * 2 ** z; // taille du monde en pixels à ce zoom
  const ox = tx * TILE;
  const oy = ty * TILE;
  const m = (pad + 2) / scale / N; // marge en unités Mercator
  const bx0 = ox / N - m; const by0 = oy / N - m;
  const bx1 = (ox + TILE) / N + m; const by1 = (oy + TILE) / N + m;
  const minD2 = (0.75 * scale) ** 2; // au zoom éloigné, les points à moins de ¾ de pixel du précédent sont sautés
  for (const t of tracks) {
    const [x0, y0, x1, y1] = t.box;
    if (x1 < bx0 || x0 > bx1 || y1 < by0 || y0 > by1) continue;
    const u = t.u;
    for (const [a, b] of t.segs) {
      let px = 0; let py = 0;
      let first = true; // le point de jonction entre deux traits n'est compté qu'une fois
      for (let i = a; i < b; i++) {
        const x = (u[2 * i] * N - ox) * scale + pad;
        const y = (u[2 * i + 1] * N - oy) * scale + pad;
        if (i === a) { px = x; py = y; continue; }
        const dx = x - px; const dy = y - py;
        if (dx * dx + dy * dy < minD2 && i !== b - 1) continue;
        stamp(counts, W, px, py, x, y, !first);
        first = false;
        px = x; py = y;
      }
    }
  }
  return counts;
}

// Lissage séparable (rayon r) : moyenne glissante horizontale puis somme verticale = filtre boîte (2r+1)² × (2r+1).
// Un trait d'un pixel devient une bande de 2r+1 pixels qui garde son compte de passages, quelle que soit sa direction.
function blur(counts, W, r) {
  const tmp = new Float32Array(W * W);
  const out = new Float32Array(W * W);
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < W; y++) {
    let sum = 0;
    for (let x = 0; x < r; x++) sum += counts[y * W + x];
    for (let x = 0; x < W; x++) {
      if (x + r < W) sum += counts[y * W + x + r];
      if (x - r - 1 >= 0) sum -= counts[y * W + x - r - 1];
      tmp[y * W + x] = sum * inv;
    }
  }
  for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let y = 0; y < r; y++) sum += tmp[y * W + x];
    for (let y = 0; y < W; y++) {
      if (y + r < W) sum += tmp[(y + r) * W + x];
      if (y - r - 1 >= 0) sum -= tmp[(y - r - 1) * W + x];
      out[y * W + x] = sum;
    }
  }
  return out;
}

/** Facteur de gain selon le zoom : plus on dézoome, plus les passages se superposent dans un même pixel. */
export const zoomGain = (z) => Math.max(0.35, Math.min(2, 2 ** ((z - 12) * 0.12)));

const REF = 40; // nombre de passages (à gain 1) où la trace atteint la couleur la plus claire
const LOG_REF = Math.log1p(REF);

/**
 * Transforme les compteurs d'une tuile en pixels RGBA (Uint32, little-endian) : lissage, échelle logarithmique
 * (1 passage = bleu, une dizaine = vert puis terre, une quarantaine et plus = le ton le plus clair), palette.
 * @param {Uint16Array} counts sortie d'accumulateTile
 * @param {Uint32Array} lut palette de 256 couleurs (buildLut)
 * @returns {Uint32Array} (TILE·scale)² pixels
 */
export function colorize(counts, { scale = 1, gain = 1, lut }) {
  const pad = blurRadius(scale);
  const W = TILE * scale + 2 * pad;
  const size = TILE * scale;
  const sm = blur(counts, W, pad);
  const px = new Uint32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = sm[(y + pad) * W + x + pad];
      if (v < 0.04) continue;
      const t = Math.min(1, Math.log1p(v * gain) / LOG_REF);
      px[y * size + x] = lut[Math.round(t * 255)];
    }
  }
  return px;
}

/** '#rrggbb' ou 'rgb(r g b)' / 'rgb(r, g, b)' → [r, g, b]. */
export function parseColor(c) {
  const s = String(c).trim();
  if (s[0] === '#') {
    const h = s.length === 4 ? s.slice(1).replace(/./g, '$&$&') : s.slice(1, 7);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const m = s.match(/[\d.]+/g) || ['0', '0', '0'];
  return [Number(m[0]), Number(m[1]), Number(m[2])];
}

/**
 * Palette de 256 entrées (RGBA little-endian) : dégradé par paliers égaux entre `stops` ; transparente aux faibles
 * valeurs (le fond de carte reste lisible), presque opaque aux fortes.
 */
export function buildLut(stops) {
  const cols = stops.map(parseColor);
  const lut = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const p = Math.min(cols.length - 1 - 1e-9, t * (cols.length - 1));
    const k = Math.floor(p);
    const f = p - k;
    const c = cols[k].map((v, j) => Math.round(v + (cols[k + 1][j] - v) * f));
    const alpha = Math.round(255 * Math.min(1, 0.4 + 0.6 * t) * Math.min(1, t / 0.07));
    lut[i] = ((alpha << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
  }
  return lut;
}

function distSeg2(px, py, ax, ay, bx, by) {
  const dx = bx - ax; const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
}

/**
 * Activités passées près d'un point (coordonnées Mercator) : tolérance en pixels d'écran au zoom z.
 * @returns {Array<{track:object, distPx:number}>} triées de la plus récente à la plus ancienne
 */
export function hitTest(tracks, ux, uy, z, tolPx = 22) {
  const N = TILE * 2 ** z;
  const tol = tolPx / N;
  const out = [];
  for (const t of tracks) {
    const [x0, y0, x1, y1] = t.box;
    if (ux < x0 - tol || ux > x1 + tol || uy < y0 - tol || uy > y1 + tol) continue;
    let best = Infinity;
    for (const [a, b] of t.segs) {
      if (b - a === 1) best = Math.min(best, (t.u[2 * a] - ux) ** 2 + (t.u[2 * a + 1] - uy) ** 2);
      for (let i = a; i + 1 < b; i++) {
        const d = distSeg2(ux, uy, t.u[2 * i], t.u[2 * i + 1], t.u[2 * i + 2], t.u[2 * i + 3]);
        if (d < best) best = d;
      }
    }
    const distPx = Math.sqrt(best) * N;
    if (distPx <= tolPx) out.push({ track: t, distPx });
  }
  return out.sort((a, b) => (b.track.start ?? 0) - (a.track.start ?? 0));
}

/**
 * Cadre initial : l'étendue des traces, sans qu'une escapade lointaine (vacances à l'autre bout du monde)
 * dézoome toute la carte — on garde les activités commençant à moins de ≈ 400 km de la médiane des départs.
 * @returns {{south:number, west:number, north:number, east:number}|null}
 */
export function focusBounds(rows) {
  if (!rows.length) return null;
  const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const c = { lat: med(rows.map((r) => r.pts[0] / 1e6)), lon: med(rows.map((r) => r.pts[1] / 1e6)) };
  let near = rows.filter((r) => haversineKm(c, { lat: r.pts[0] / 1e6, lon: r.pts[1] / 1e6 }) < 400);
  if (!near.length) near = rows;
  let south = 90; let west = 180; let north = -90; let east = -180;
  for (const r of near) {
    south = Math.min(south, r.bb[0]); west = Math.min(west, r.bb[1]);
    north = Math.max(north, r.bb[2]); east = Math.max(east, r.bb[3]);
  }
  return { south, west, north, east };
}
