// lib/forecast.js — calculs PURS de la vue « Vent & pluie » (aucun réseau, aucun DOM) :
// choix du modèle météo, grille de points, normalisation des réponses Open-Meteo, trame de pluie
// lissée, échelle d'intensité, phrase de synthèse, échelles du graphique.
// Le réseau et le cache sont dans lib/forecastFetch.js.
//
// Deux horizons, une seule donnée par point :
//   24 h : pas d'1 h  (hourly)        — 24 étapes
//   2 h  : pas de 15 min (minutely_15) — 8 étapes
// Convention Open-Meteo : l'horodatage d'une étape est la FIN de sa période ; la pluie est le cumul
// de la période précédente (1 h ou 15 min), le vent est instantané à l'horodatage.
import { compassFr } from './todayWeather';

export const MODES = {
  '24h': { id: '24h', label: '24 h', stepMin: 60, steps: 24, targetCells: 4, maxPoints: 49, ttlMs: 10 * 60e3 },
  '2h': { id: '2h', label: '2 h', stepMin: 15, steps: 8, targetCells: 6, maxPoints: 81, ttlMs: 5 * 60e3 },
};
export const DEFAULT_MODE = '24h';

/** Seuil à partir duquel une étape est « pluvieuse » (mm/h). */
export const RAIN_MIN_MMH = 0.1;

// ---------------------------------------------------------------------------------------------
// Modèles (paramètre `models=` d'Open-Meteo)
// ---------------------------------------------------------------------------------------------
export const MODELS = {
  arome: { id: 'meteofrance_arome_france_hd', label: 'Météo-France AROME France HD (1,5 km)' },
  icon: { id: 'icon_d2', label: 'DWD ICON-D2 (2 km)' },
  auto: { id: null, label: 'Open-Meteo, modèle automatique (résolution plus faible)' },
};

/**
 * Modèle haute résolution à utiliser pour un point. AROME HD couvre la France et ses abords
 * (jusqu'à 55,4° N côté API : Copenhague renvoie « No data »), ICON-D2 l'Europe centrale et du
 * Nord (Danemark, Allemagne, Benelux, Alpes) ; ailleurs, `best_match` d'Open-Meteo.
 */
export function pickModel(lat, lon) {
  if (lat >= 41 && lat <= 51.6 && lon >= -5.8 && lon <= 10) return MODELS.arome;
  if (lat >= 43.3 && lat <= 58 && lon >= -3.8 && lon <= 20.2) return MODELS.icon;
  return MODELS.auto;
}

// ---------------------------------------------------------------------------------------------
// Grille de points : calée sur un quadrillage régulier, pour que le cache serve
// encore quand on déplace un peu la carte, et bornée en nombre de points (quota Open-Meteo).
// ---------------------------------------------------------------------------------------------
// Pas possibles de la grille (degrés) : suite géométrique de raison 1,2 (0,02° … 90°). Le pas ne change que
// quand la vue change vraiment de taille, donc les nœuds restent les mêmes pendant un déplacement (cache).
const r4 = (n) => Math.round(n * 1e4) / 1e4;
const NICE_STEPS = Array.from({ length: 49 }, (_, k) => Math.min(90, r4(0.02 * 1.2 ** k)));

function niceStepAtLeast(minStep, from = 0) {
  for (let i = from; i < NICE_STEPS.length; i += 1) if (NICE_STEPS[i] >= minStep) return i;
  return NICE_STEPS.length - 1;
}

// Nœuds = multiples exacts du pas (jamais une somme cumulée : les nœuds restent identiques d'une vue à l'autre).
function axis(min, max, step, limit) {
  const out = [];
  for (let k = Math.floor(min / step) - 1; k <= Math.ceil(max / step) + 1; k += 1) { // une cellule de marge de chaque côté
    const v = r4(k * step);
    if (v >= -limit && v <= limit) out.push(v);
  }
  return out;
}

/**
 * @param {{south:number, west:number, north:number, east:number}} bounds zone visible
 * @param {{targetCells:number, maxPoints:number}} opts
 * @returns {{lats:number[], lons:number[], step:{lat:number, lon:number}}} lats/lons croissants
 */
export function buildLattice(bounds, { targetCells, maxPoints }) {
  const south = Math.max(-85, bounds.south);
  const north = Math.min(85, bounds.north);
  const west = Math.max(-180, bounds.west);
  const east = Math.min(180, bounds.east);
  const cells = Math.max(2, targetCells - 1);
  let iLat = niceStepAtLeast((north - south) / cells);
  let iLon = niceStepAtLeast((east - west) / cells);
  const last = NICE_STEPS.length - 1;
  // Le plafond se juge sur la TAILLE de la vue (pas sur l'alignement des nœuds) : un petit glissé ne change pas le pas.
  const count = (span, i) => Math.ceil(span / NICE_STEPS[i]) + 4;
  while (count(north - south, iLat) * count(east - west, iLon) > maxPoints && (iLat < last || iLon < last)) {
    // Trop de points : on grossit l'axe qui en a le plus.
    if ((count(north - south, iLat) >= count(east - west, iLon) && iLat < last) || iLon === last) iLat += 1;
    else iLon += 1;
  }
  return {
    lats: axis(south, north, NICE_STEPS[iLat], 90),
    lons: axis(west, east, NICE_STEPS[iLon], 180),
    step: { lat: NICE_STEPS[iLat], lon: NICE_STEPS[iLon] },
  };
}

/** Nœuds du quadrillage, ligne par ligne du sud au nord : index = i * lons.length + j. */
export function latticePoints({ lats, lons }) {
  const pts = [];
  for (const lat of lats) for (const lon of lons) pts.push({ lat, lon });
  return pts;
}

export const latticeKey = (l, mode) => `${mode}|${l.lats[0]}|${l.lats[l.lats.length - 1]}|${l.lons[0]}|${l.lons[l.lons.length - 1]}|${l.lats.length}x${l.lons.length}`;

// ---------------------------------------------------------------------------------------------
// Requête et normalisation Open-Meteo
// ---------------------------------------------------------------------------------------------
const VARS = 'precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m';

/** Paramètres de requête pour un lot de points, dans un horizon et avec un modèle donnés. */
export function buildParams(points, mode, model) {
  const params = {
    latitude: points.map((p) => p.lat.toFixed(4)).join(','),
    longitude: points.map((p) => p.lon.toFixed(4)).join(','),
    wind_speed_unit: 'kmh',
    timeformat: 'unixtime',
  };
  if (mode === '2h') {
    params.minutely_15 = VARS;
    params.forecast_minutely_15 = '16'; // 8 étapes à venir + marge : la grille reste valable 30 min en cache
  } else {
    params.hourly = VARS;
    params.forecast_hours = '28'; // 24 étapes à venir + marge : la grille reste valable 30 min en cache
  }
  if (model?.id) params.models = model.id;
  return params;
}

const num = (v) => (Number.isFinite(v) ? v : null);

/**
 * Réponse Open-Meteo d'UN point -> étapes {t (ms), mm, rate (mm/h), wind, dir, gust} triées.
 * Renvoie [] si le bloc attendu est absent.
 */
export function normalizeSeries(raw, mode) {
  const block = mode === '2h' ? raw?.minutely_15 : raw?.hourly;
  if (!block?.time?.length) return [];
  const perHour = 60 / MODES[mode].stepMin;
  return block.time.map((t, i) => {
    const mm = Number.isFinite(block.precipitation?.[i]) ? Math.max(0, block.precipitation[i]) : 0;
    return {
      t: t * 1000,
      mm,
      rate: mm * perHour,
      wind: num(block.wind_speed_10m?.[i]),
      dir: num(block.wind_direction_10m?.[i]),
      gust: num(block.wind_gusts_10m?.[i]),
    };
  });
}

/** Garde les étapes dont la période se termine maintenant ou plus tard, au plus `steps` d'entre elles. */
export function windowSteps(steps, mode, nowMs) {
  const first = steps.findIndex((s) => s.t >= nowMs);
  if (first === -1) return [];
  return steps.slice(first, first + MODES[mode].steps);
}

/** Retire les étapes déjà passées (la prévision en cache vieillit pendant que la page reste ouverte). */
export function trimPast(steps, nowMs) {
  return steps.filter((s) => s.t >= nowMs);
}

/**
 * Aligne plusieurs séries (points récupérés à des moments différents) sur le même départ et la
 * même longueur : à une frontière d'heure, deux entrées de cache peuvent différer d'une étape.
 */
export function alignSeries(list) {
  const starts = list.map((s) => s[0]?.t).filter((t) => t != null);
  if (!starts.length || starts.length < list.length) return list.map(() => []);
  const start = Math.max(...starts);
  const cut = list.map((s) => s.filter((x) => x.t >= start));
  const len = Math.min(...cut.map((s) => s.length));
  return cut.map((s) => s.slice(0, len));
}

/** Index de l'étape la plus proche d'un instant (null = première étape). */
export function indexAtTime(steps, t) {
  if (!steps?.length) return 0;
  if (t == null) return 0;
  let best = 0;
  for (let i = 1; i < steps.length; i += 1) if (Math.abs(steps[i].t - t) < Math.abs(steps[best].t - t)) best = i;
  return best;
}

// ---------------------------------------------------------------------------------------------
// Pluie : échelle d'intensité (mm/h) et trame lissée
// ---------------------------------------------------------------------------------------------
export const RAIN_CLASSES = [
  { max: 0.5, label: 'Bruine', range: '< 0,5' },
  { max: 2.5, label: 'Faible', range: '0,5 – 2,5' },
  { max: 7.5, label: 'Modérée', range: '2,5 – 7,5' },
  { max: Infinity, label: 'Forte', range: '> 7,5' },
];

export function rainClass(mmh) {
  if (!(mmh >= RAIN_MIN_MMH)) return null;
  return RAIN_CLASSES.find((c) => mmh < c.max);
}

// Arrêts de la rampe (mm/h -> RGBA) : bleu clair -> bleu -> violet -> magenta. Interpolée en
// logarithmique entre deux arrêts, donc un dégradé continu et non des paliers.
export const RAIN_STOPS = [
  { mmh: 0.1, rgba: [125, 211, 252, 0.26] },
  { mmh: 0.5, rgba: [56, 189, 248, 0.5] },
  { mmh: 2.5, rgba: [37, 99, 235, 0.7] },
  { mmh: 7.5, rgba: [139, 92, 246, 0.8] },
  { mmh: 20, rgba: [217, 70, 239, 0.88] },
];

/** Couleur [r, g, b, alpha 0..1] d'une intensité ; alpha 0 en dessous de 0,05 mm/h (bord doux). */
export function rainColor(mmh) {
  const first = RAIN_STOPS[0];
  const last = RAIN_STOPS[RAIN_STOPS.length - 1];
  if (!(mmh > 0.05)) return [0, 0, 0, 0];
  if (mmh < first.mmh) {
    const k = (mmh - 0.05) / (first.mmh - 0.05);
    return [...first.rgba.slice(0, 3), first.rgba[3] * k];
  }
  if (mmh >= last.mmh) return last.rgba.slice();
  for (let i = 1; i < RAIN_STOPS.length; i += 1) {
    const a = RAIN_STOPS[i - 1];
    const b = RAIN_STOPS[i];
    if (mmh <= b.mmh) {
      const k = (Math.log(mmh) - Math.log(a.mmh)) / (Math.log(b.mmh) - Math.log(a.mmh));
      return a.rgba.map((c, n) => c + (b.rgba[n] - c) * k);
    }
  }
  return last.rgba.slice();
}

const mercY = (latDeg) => Math.log(Math.tan(Math.PI / 4 + (latDeg * Math.PI) / 360));
const unMercY = (y) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

/**
 * Trame RGBA lissée de la pluie : interpolation bilinéaire entre les nœuds de la grille, une ligne
 * de pixels par pas régulier en Mercator (donc exacte une fois posée sur la carte, même en
 * étendue large). `values[i * lons.length + j]` = mm/h au nœud (lats[i], lons[j]).
 * @returns {{data: Uint8ClampedArray, width: number, height: number, any: boolean}}
 */
export function rasterizeRain({ values, lats, lons, width, height }) {
  const nLat = lats.length;
  const nLon = lons.length;
  const data = new Uint8ClampedArray(width * height * 4);
  const yTop = mercY(lats[nLat - 1]);
  const yBottom = mercY(lats[0]);
  const lat0 = lats[0];
  const dLat = (lats[nLat - 1] - lat0) / Math.max(1, nLat - 1);
  const lon0 = lons[0];
  const dLon = (lons[nLon - 1] - lon0) / Math.max(1, nLon - 1);
  let any = false;
  for (let y = 0; y < height; y += 1) {
    const lat = unMercY(yTop + ((yBottom - yTop) * (y + 0.5)) / height);
    const gi = Math.min(nLat - 1, Math.max(0, (lat - lat0) / dLat));
    const i0 = Math.min(nLat - 2, Math.floor(gi));
    const fi = gi - i0;
    for (let x = 0; x < width; x += 1) {
      const gj = Math.min(nLon - 1, Math.max(0, ((x + 0.5) / width) * (nLon - 1)));
      const j0 = Math.min(nLon - 2, Math.floor(gj));
      const fj = gj - j0;
      const v00 = values[i0 * nLon + j0];
      const v01 = values[i0 * nLon + j0 + 1];
      const v10 = values[(i0 + 1) * nLon + j0];
      const v11 = values[(i0 + 1) * nLon + j0 + 1];
      const v = v00 * (1 - fi) * (1 - fj) + v01 * (1 - fi) * fj + v10 * fi * (1 - fj) + v11 * fi * fj;
      const [r, g, b, a] = rainColor(v);
      if (a > 0) {
        const k = (y * width + x) * 4;
        data[k] = r;
        data[k + 1] = g;
        data[k + 2] = b;
        data[k + 3] = Math.round(a * 255);
        any = true;
      }
    }
  }
  return { data, width, height, any };
}

// ---------------------------------------------------------------------------------------------
// Texte : durées, synthèse, libellés
// ---------------------------------------------------------------------------------------------
export const fmtNum = (n) => String(Math.round(n * 10) / 10).replace('.', ',');

export function fmtDuration(min) {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h} h` : `${h} h ${String(rest).padStart(2, '0')}`;
}

export function fmtClock(ms) {
  return new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

/** « 14:45 · dans 12 min » (le début de l'horizon est « maintenant »). */
export function stepLabel(ms, nowMs) {
  const min = Math.round((ms - nowMs) / 60000);
  return min <= 0 ? `${fmtClock(ms)} · maintenant` : `${fmtClock(ms)} · dans ${fmtDuration(min)}`;
}

/** Phrase sur le vent : « Vent SO 18 km/h, rafales 32 km/h ». */
export function windSentence(steps) {
  const first = steps.find((s) => s.wind != null);
  if (!first) return '';
  const speeds = steps.map((s) => s.wind).filter((v) => v != null);
  const lo = Math.round(Math.min(...speeds));
  const hi = Math.round(Math.max(...speeds));
  const dir = first.dir != null ? ` ${compassFr(first.dir)}` : '';
  const speed = hi - lo >= 8 ? `${lo} à ${hi} km/h` : `${Math.round(first.wind)} km/h`;
  const maxGust = Math.max(...steps.map((s) => s.gust ?? 0));
  const gust = maxGust >= Math.max(25, hi * 1.3) ? `, rafales jusqu'à ${Math.round(maxGust)} km/h` : '';
  return `Vent${dir} ${speed}${gust}`;
}

/**
 * Synthèse de l'horizon : phrase de pluie + phrase de vent + chiffres bruts.
 * @param {Array} steps étapes déjà fenêtrées (windowSteps)
 */
export function summarizeForecast(steps, mode, nowMs) {
  if (!steps?.length) return { rain: '', wind: '', totalMm: 0, peakMmh: 0 };
  const stepMs = MODES[mode].stepMin * 60e3;
  const horizon = mode === '2h' ? 'les 2 prochaines heures' : 'les 24 prochaines heures';
  const totalMm = steps.reduce((s, x) => s + x.mm, 0);
  const peakMmh = Math.max(...steps.map((s) => s.rate));
  const first = steps.findIndex((s) => s.rate >= RAIN_MIN_MMH);
  let rain;
  if (first === -1) {
    rain = `Sec pour ${horizon}`;
  } else {
    let last = first;
    while (last + 1 < steps.length && steps[last + 1].rate >= RAIN_MIN_MMH) last += 1;
    const run = steps.slice(first, last + 1);
    const mean = run.reduce((s, x) => s + x.rate, 0) / run.length;
    const round5 = (m) => (m < 10 ? Math.round(m) : Math.round(m / 5) * 5); // pas de fausse précision à la minute
    const startMin = Math.max(0, round5((steps[first].t - stepMs - nowMs) / 60000));
    const endMin = Math.max(startMin, round5((steps[last].t - nowMs) / 60000));
    const untilEnd = last === steps.length - 1;
    const peak = Math.max(...run.map((x) => x.rate));
    const showPeak = run.length > 2 && peak >= mean * 1.5 && peak - mean >= 1;
    const intensity = `~${fmtNum(mean)} mm/h${showPeak ? ` (pic ${fmtNum(peak)} mm/h)` : ''}`;
    if (startMin === 0) {
      rain = untilEnd ? `Pluie en cours, ${intensity} sur toute la période` : `Pluie en cours, ${intensity}, encore ${fmtDuration(endMin)}`;
    } else {
      rain = untilEnd
        ? `Pluie dans ${fmtDuration(startMin)}, ${intensity} jusqu'à la fin de la période`
        : `Pluie dans ${fmtDuration(startMin)}, ${intensity} pendant ${fmtDuration(endMin - startMin)}`;
    }
  }
  return { rain, wind: windSentence(steps), totalMm, peakMmh };
}

// ---------------------------------------------------------------------------------------------
// Graphique combiné : échelles « rondes » et graduations
// ---------------------------------------------------------------------------------------------
const pickScale = (value, scales) => scales.find((s) => value <= s) ?? scales[scales.length - 1];

export function chartScales(steps) {
  const maxRain = Math.max(0, ...steps.map((s) => s.rate));
  const maxWind = Math.max(0, ...steps.map((s) => Math.max(s.wind ?? 0, s.gust ?? 0)));
  return { rainMax: pickScale(maxRain, [2.5, 5, 10, 20, 40]), windMax: pickScale(maxWind, [20, 40, 60, 80, 120]) };
}

/** Index des graduations de l'axe des temps : toutes les 6 h (24 h) ou toutes les 30 min (2 h). */
export function axisTicks(steps, mode) {
  const out = [];
  steps.forEach((s, i) => {
    const d = new Date(s.t);
    const on = mode === '2h' ? d.getMinutes() % 30 === 0 : d.getHours() % 6 === 0 && d.getMinutes() === 0;
    if (on) out.push({ index: i, label: mode === '2h' ? fmtClock(s.t) : `${d.getHours()} h` });
  });
  return out;
}

/** Texte alternatif du graphique (lecteur d'écran) : l'essentiel de l'horizon en une phrase. */
export function chartAriaLabel(summary, mode) {
  const horizon = mode === '2h' ? '2 prochaines heures' : '24 prochaines heures';
  const cumul = summary.totalMm >= 0.1 ? `Cumul ${fmtNum(summary.totalMm)} mm.` : 'Aucune pluie.';
  return `Prévision pour les ${horizon}. ${summary.rain}. ${summary.wind}. ${cumul}`.replace(/\.\./g, '.');
}
