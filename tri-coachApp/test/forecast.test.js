import { describe, it, expect } from 'vitest';
import {
  MODES, MODELS, pickModel, buildLattice, latticePoints, buildParams, normalizeSeries, windowSteps,
  rainClass, rainColor, rasterizeRain, fmtDuration, fmtNum, summarizeForecast, windSentence,
  chartScales, axisTicks, chartAriaLabel, alignSeries, indexAtTime, trimPast,
} from '../lib/forecast';

const NOW = Date.UTC(2026, 10, 29, 10, 40); // 10:40 UTC

// Étapes de 15 min se terminant à 10:45, 11:00, … ; `mmPerStep` = cumul de 15 min.
function steps15(mmPerStep, extra = {}) {
  return mmPerStep.map((mm, i) => ({
    t: NOW + (5 + i * 15) * 60e3, mm, rate: mm * 4, wind: 18, dir: 225, gust: 30, ...extra,
  }));
}

describe('modèle météo', () => {
  it('AROME HD sur la France, ICON-D2 au Danemark, automatique ailleurs', () => {
    expect(pickModel(44.84, -0.58)).toBe(MODELS.arome); // Bordeaux
    expect(pickModel(48.85, 2.35)).toBe(MODELS.arome); // Paris
    expect(pickModel(55.68, 12.57)).toBe(MODELS.icon); // Copenhague : hors AROME, dans ICON-D2
    expect(pickModel(40.7, -74)).toBe(MODELS.auto); // New York
  });
});

describe('grille de points', () => {
  const view = { south: 44.7, north: 45.0, west: -0.8, east: -0.4 };

  it('reste calée sur un quadrillage régulier, bords inclus avec une cellule de marge', () => {
    const l = buildLattice(view, MODES['2h']);
    expect(l.lats[0]).toBeLessThan(view.south);
    expect(l.lats[l.lats.length - 1]).toBeGreaterThan(view.north);
    expect(l.lons[0]).toBeLessThan(view.west);
    expect(l.lons[l.lons.length - 1]).toBeGreaterThan(view.east);
    const d = l.lats[1] - l.lats[0];
    l.lats.forEach((v, i) => i && expect(v - l.lats[i - 1]).toBeCloseTo(d, 4));
  });

  it('un petit glissé de la carte réutilise les mêmes nœuds (cache)', () => {
    const a = buildLattice(view, MODES['2h']);
    const b = buildLattice({ ...view, west: -0.79, east: -0.39 }, MODES['2h']);
    const ka = new Set(latticePoints(a).map((p) => `${p.lat}|${p.lon}`));
    const shared = latticePoints(b).filter((p) => ka.has(`${p.lat}|${p.lon}`)).length;
    expect(shared / latticePoints(b).length).toBeGreaterThan(0.7);
  });

  it('plus dense en 2 h qu\'en 24 h et jamais au-delà du plafond de points', () => {
    const n24 = latticePoints(buildLattice(view, MODES['24h'])).length;
    const n2 = latticePoints(buildLattice(view, MODES['2h'])).length;
    expect(n2).toBeGreaterThanOrEqual(n24);
    for (const bounds of [view, { south: 41, north: 51, west: -5, east: 9 }, { south: -60, north: 70, west: -170, east: 170 }]) {
      for (const m of Object.values(MODES)) {
        expect(latticePoints(buildLattice(bounds, m)).length).toBeLessThanOrEqual(m.maxPoints);
      }
    }
  });

  it('ordre des nœuds : ligne par ligne, du sud au nord', () => {
    const l = { lats: [1, 2], lons: [10, 20, 30] };
    expect(latticePoints(l).map((p) => `${p.lat},${p.lon}`)).toEqual(['1,10', '1,20', '1,30', '2,10', '2,20', '2,30']);
  });
});

describe('requête et normalisation', () => {
  it('2 h = minutely_15 ; 24 h = hourly ; modèle et unités explicites', () => {
    const pts = [{ lat: 44.84, lon: -0.58 }, { lat: 44.9, lon: -0.5 }];
    const p2 = buildParams(pts, '2h', MODELS.arome);
    expect(p2).toMatchObject({ latitude: '44.8400,44.9000', longitude: '-0.5800,-0.5000', models: 'meteofrance_arome_france_hd', wind_speed_unit: 'kmh', timeformat: 'unixtime' });
    expect(p2.minutely_15).toContain('wind_gusts_10m');
    expect(p2.hourly).toBeUndefined();
    const p24 = buildParams(pts, '24h', MODELS.auto);
    expect(p24.hourly).toContain('precipitation');
    expect(p24.models).toBeUndefined();
    expect(p24.minutely_15).toBeUndefined();
  });

  it('convertit le cumul de pas en mm/h (x4 en 15 min, x1 en horaire)', () => {
    const raw15 = { minutely_15: { time: [1000, 1900], precipitation: [0.3, null], wind_speed_10m: [10, 12], wind_direction_10m: [200, 210], wind_gusts_10m: [20, null] } };
    const s = normalizeSeries(raw15, '2h');
    expect(s[0]).toMatchObject({ t: 1000000, mm: 0.3, rate: 1.2, wind: 10, dir: 200, gust: 20 });
    expect(s[1]).toMatchObject({ mm: 0, rate: 0, gust: null });
    const sh = normalizeSeries({ hourly: { time: [3600], precipitation: [1.7] } }, '24h');
    expect(sh[0].rate).toBeCloseTo(1.7);
    expect(normalizeSeries({}, '24h')).toEqual([]);
  });

  it('la fenêtre commence à la première étape qui se termine maintenant ou après, et se borne', () => {
    const times = Array.from({ length: 12 }, (_, i) => (NOW - 20 * 60e3 + i * 15 * 60e3) / 1000);
    const s = normalizeSeries({ minutely_15: { time: times, precipitation: times.map(() => 0) } }, '2h');
    const w = windowSteps(s, '2h', NOW);
    expect(w.length).toBe(8);
    expect(w[0].t).toBeGreaterThanOrEqual(NOW);
    expect(w[0].t - NOW).toBeLessThan(15 * 60e3);
    expect(windowSteps(s, '2h', NOW + 99 * 3600e3)).toEqual([]);
  });
});

describe('alignement et curseur', () => {
  const mk = (...ts) => ts.map((t) => ({ t, mm: 0, rate: 0 }));
  it('aligne les séries sur le même départ et la même longueur', () => {
    const out = alignSeries([mk(1, 2, 3, 4), mk(2, 3, 4), mk(1, 2, 3, 4, 5)]);
    expect(out.map((s) => s.map((x) => x.t))).toEqual([[2, 3, 4], [2, 3, 4], [2, 3, 4]]);
    expect(alignSeries([mk(1, 2), []])).toEqual([[], []]);
  });
  it('retire les étapes déjà passées', () => {
    expect(trimPast(mk(1000, 2000, 3000), 2000).map((x) => x.t)).toEqual([2000, 3000]);
    expect(trimPast(mk(1000), 5000)).toEqual([]);
  });
  it('le curseur retrouve l\'étape la plus proche, la première par défaut', () => {
    const s = mk(1000, 2000, 3000);
    expect(indexAtTime(s, null)).toBe(0);
    expect(indexAtTime(s, 2100)).toBe(1);
    expect(indexAtTime(s, 9999)).toBe(2);
    expect(indexAtTime([], 5)).toBe(0);
  });
});

describe('échelle et trame de pluie', () => {
  it('classes d\'intensité de la bruine à la forte pluie', () => {
    expect(rainClass(0.05)).toBeNull();
    expect(rainClass(0.3).label).toBe('Bruine');
    expect(rainClass(1.2).label).toBe('Faible');
    expect(rainClass(4).label).toBe('Modérée');
    expect(rainClass(12).label).toBe('Forte');
  });

  it('dégradé continu : transparent sans pluie, de plus en plus opaque avec l\'intensité', () => {
    expect(rainColor(0)[3]).toBe(0);
    const a = rainColor(0.3)[3];
    const b = rainColor(3)[3];
    const c = rainColor(30)[3];
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThanOrEqual(b);
    expect(rainColor(1.0)).not.toEqual(rainColor(1.1)); // pas de paliers
  });

  it('trame : vide s\'il ne pleut pas, lissée entre les nœuds, localisée sur la pluie', () => {
    const lats = [44, 45, 46];
    const lons = [0, 1, 2];
    const dry = rasterizeRain({ values: new Array(9).fill(0), lats, lons, width: 16, height: 16 });
    expect(dry.any).toBe(false);

    // Averse de 6 mm/h au nœud central seulement
    const values = [0, 0, 0, 0, 6, 0, 0, 0, 0];
    const r = rasterizeRain({ values, lats, lons, width: 33, height: 33 });
    expect(r.any).toBe(true);
    const alpha = (x, y) => r.data[(y * 33 + x) * 4 + 3];
    expect(alpha(16, 16)).toBeGreaterThan(alpha(10, 16)); // plus fort au centre
    expect(alpha(10, 16)).toBeGreaterThan(alpha(6, 16)); // décroît en douceur
    expect(alpha(0, 0)).toBe(0); // coin sec
  });

  it('trame : le centre d\'une zone pluvieuse suit bien la latitude (Mercator)', () => {
    // Pluie sur la rangée du nord seulement : les lignes du haut de l'image sont colorées, celles du bas non.
    const r = rasterizeRain({ values: [0, 0, 0, 0, 0, 0, 5, 5, 5], lats: [44, 45, 46], lons: [0, 1, 2], width: 8, height: 8 });
    const rowAlpha = (y) => r.data[(y * 8 + 4) * 4 + 3];
    expect(rowAlpha(0)).toBeGreaterThan(0);
    expect(rowAlpha(7)).toBe(0);
  });
});

describe('textes', () => {
  it('durées et nombres à la française', () => {
    expect(fmtDuration(35)).toBe('35 min');
    expect(fmtDuration(60)).toBe('1 h');
    expect(fmtDuration(135)).toBe('2 h 15');
    expect(fmtNum(1.24)).toBe('1,2');
    expect(fmtNum(3)).toBe('3');
  });

  it('pluie à venir : début, intensité moyenne et durée', () => {
    // 10:45 sec, 11:00 sec, 11:15 -> 0,3 mm (1,2 mm/h), 11:30 -> 0,3, 11:45 -> 0,3, puis sec
    const s = steps15([0, 0, 0.3, 0.3, 0.3, 0, 0, 0]);
    const sum = summarizeForecast(s, '2h', NOW);
    // La 1re étape pluvieuse (11:15) couvre 11:00-11:15 : pluie dans 20 min, ~1,2 mm/h pendant 45 min.
    expect(sum.rain).toBe('Pluie dans 20 min, ~1,2 mm/h pendant 45 min');
    expect(sum.totalMm).toBeCloseTo(0.9);
    expect(sum.peakMmh).toBeCloseTo(1.2);
  });

  it('pluie longue : le pic est signalé quand il dépasse nettement la moyenne', () => {
    const rates = [0.3, 0.3, 1.7, 1.7, 0.3, 0.3, 0, 0]; // cumul de 15 min
    const sum = summarizeForecast(steps15(rates), '2h', NOW);
    expect(sum.rain).toMatch(/^Pluie en cours, ~[\d,]+ mm\/h \(pic 6,8 mm\/h\), encore 1 h 20$/);
  });

  it('pluie en cours, jusqu\'à la fin de la période, ou sec', () => {
    expect(summarizeForecast(steps15([0.5, 0.5, 0, 0, 0, 0, 0, 0]), '2h', NOW).rain).toBe('Pluie en cours, ~2 mm/h, encore 20 min');
    expect(summarizeForecast(steps15([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]), '2h', NOW).rain).toBe('Pluie en cours, ~2 mm/h sur toute la période');
    expect(summarizeForecast(steps15([0, 0, 0, 0, 0, 0, 0.25, 0.25]), '2h', NOW).rain).toMatch(/^Pluie dans 1 h 20, ~1 mm\/h jusqu'à la fin/);
    expect(summarizeForecast(steps15(new Array(8).fill(0)), '2h', NOW).rain).toBe('Sec pour les 2 prochaines heures');
    const day = Array.from({ length: 24 }, (_, i) => ({ t: NOW + (20 + i * 60) * 60e3, mm: 0, rate: 0, wind: 10, dir: 90, gust: 15 }));
    expect(summarizeForecast(day, '24h', NOW).rain).toBe('Sec pour les 24 prochaines heures');
  });

  it('vent : direction d\'où il vient, rafales seulement si elles comptent', () => {
    expect(windSentence([{ wind: 18, dir: 225, gust: 22 }])).toBe('Vent SO 18 km/h');
    expect(windSentence([{ wind: 18, dir: 225, gust: 40 }])).toBe("Vent SO 18 km/h, rafales jusqu'à 40 km/h");
    expect(windSentence([{ wind: 8, dir: 90, gust: 12 }, { wind: 25, dir: 100, gust: 30 }])).toBe('Vent E 8 à 25 km/h');
    expect(windSentence([{ wind: null, dir: null, gust: null }])).toBe('');
  });
});

describe('graphique', () => {
  it('échelles rondes pour la pluie (mm/h) et le vent (km/h)', () => {
    expect(chartScales(steps15([0, 0]))).toEqual({ rainMax: 2.5, windMax: 40 });
    expect(chartScales(steps15([0.5, 2.5]))).toMatchObject({ rainMax: 10 });
    expect(chartScales([{ rate: 0, wind: 70, gust: 95 }]).windMax).toBe(120);
  });

  it('graduations : toutes les 30 min en 2 h, toutes les 6 h en 24 h', () => {
    const quarter = Array.from({ length: 8 }, (_, i) => ({ t: new Date(2026, 10, 29, 10, 45).getTime() + i * 15 * 60e3 }));
    const t2 = axisTicks(quarter, '2h');
    expect(t2.length).toBeGreaterThan(0);
    t2.forEach((t) => expect(t.label).toMatch(/^\d{2}:(00|30)$/));
    const hourly = Array.from({ length: 24 }, (_, i) => ({ t: new Date(2026, 10, 29, 11 + i).getTime() }));
    expect(axisTicks(hourly, '24h').map((t) => t.label)).toEqual(['12 h', '18 h', '0 h', '6 h']);
  });

  it('texte alternatif : horizon, pluie, vent et cumul', () => {
    const sum = summarizeForecast(steps15([0, 0.3, 0.3, 0, 0, 0, 0, 0]), '2h', NOW);
    const label = chartAriaLabel(sum, '2h');
    expect(label).toContain('2 prochaines heures');
    expect(label).toContain('Pluie dans');
    expect(label).toContain('Vent SO');
    expect(label).toContain('Cumul 0,6 mm');
    expect(chartAriaLabel(summarizeForecast(steps15(new Array(8).fill(0)), '2h', NOW), '2h')).toContain('Aucune pluie');
  });
});

describe('grille : nœuds stables', () => {
  it('les nœuds sont des multiples exacts du pas, identiques d\'une vue à l\'autre', () => {
    const a = buildLattice({ south: 44.71, north: 45.0, west: -0.8, east: -0.3 }, MODES['2h']);
    const b = buildLattice({ south: 44.72, north: 45.01, west: -0.79, east: -0.29 }, MODES['2h']);
    expect(a.step).toEqual(b.step);
    const sa = new Set(a.lons);
    expect(b.lons.filter((v) => sa.has(v)).length).toBeGreaterThanOrEqual(b.lons.length - 1);
    a.lons.forEach((v) => expect(Math.abs(v / a.step.lon - Math.round(v / a.step.lon))).toBeLessThan(1e-3));
  });
});
