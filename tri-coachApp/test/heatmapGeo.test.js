import { describe, it, expect } from 'vitest';
import { sunTimes, isDaylight } from '../lib/heatmap/sun';
import { applyFilters, periodStart } from '../lib/heatmap/filters';
import {
  TILE, mercator, unmercator, toTrack, accumulateTile, colorize, buildLut, parseColor, hitTest, focusBounds, zoomGain,
} from '../lib/heatmap/grid';
import { buildActivity } from '../lib/heatmap/simplify';

const CPH = { lat: 55.676, lon: 12.568 };
const utc = (s) => Date.parse(s);
const minutes = (ms, ref) => (ms - ref) / 60000;

// ── Soleil ──────────────────────────────────────────────────────────────────────────────────────
describe('lever et coucher du soleil (NOAA simplifiée)', () => {
  const day = (iso) => Math.floor(utc(`${iso}T12:00:00Z`) / 86400000);

  it('Copenhague au solstice d\'été : ≈ 04:26 et ≈ 22:00 heure d\'été (02:26 et 20:00 UTC), à ±5 min', () => {
    const t = sunTimes(day('2026-06-21'), CPH.lat, CPH.lon);
    expect(Math.abs(minutes(t.rise, utc('2026-06-21T02:26:00Z')))).toBeLessThan(5);
    expect(Math.abs(minutes(t.set, utc('2026-06-21T20:00:00Z')))).toBeLessThan(5);
  });

  it('Copenhague au solstice d\'hiver : ≈ 08:37 et ≈ 15:37 (07:37 et 14:37 UTC), à ±5 min', () => {
    const t = sunTimes(day('2026-12-21'), CPH.lat, CPH.lon);
    expect(Math.abs(minutes(t.rise, utc('2026-12-21T07:37:00Z')))).toBeLessThan(5);
    expect(Math.abs(minutes(t.set, utc('2026-12-21T14:37:00Z')))).toBeLessThan(5);
  });

  it('équinoxe : jour d\'environ 12 h, midi solaire près de 12:00 UTC à 0° de longitude', () => {
    const t = sunTimes(day('2026-03-20'), 0, 0);
    expect(Math.abs((t.set - t.rise) / 3600000 - 12.1)).toBeLessThan(0.15);
    expect(Math.abs(minutes((t.rise + t.set) / 2, utc('2026-03-20T12:00:00Z')))).toBeLessThan(10);
  });

  it('isDaylight : jour, nuit, et heure de départ juste avant le lever', () => {
    expect(isDaylight(utc('2026-06-21T10:00:00Z'), CPH.lat, CPH.lon)).toBe(true);
    expect(isDaylight(utc('2026-06-21T23:30:00Z'), CPH.lat, CPH.lon)).toBe(false);
    expect(isDaylight(utc('2026-12-21T06:30:00Z'), CPH.lat, CPH.lon)).toBe(false); // 07:30 locale : encore nuit
    expect(isDaylight(utc('2026-12-21T09:00:00Z'), CPH.lat, CPH.lon)).toBe(true);
    expect(isDaylight(utc('2026-12-21T15:30:00Z'), CPH.lat, CPH.lon)).toBe(false); // 16:30 locale : déjà nuit
  });

  it('fuseau lointain (Sydney, UTC+11 en décembre) : le jour UTC ne coïncide pas avec le jour local', () => {
    const syd = { lat: -33.87, lon: 151.21 };
    expect(isDaylight(utc('2026-12-20T19:00:00Z'), syd.lat, syd.lon)).toBe(true); // 06:00 le 21 à Sydney
    expect(isDaylight(utc('2026-12-21T10:30:00Z'), syd.lat, syd.lon)).toBe(false); // 21:30 à Sydney
    expect(isDaylight(utc('2026-12-21T02:00:00Z'), syd.lat, syd.lon)).toBe(true); // 13:00
  });

  it('régions polaires : jour polaire et nuit polaire', () => {
    expect(isDaylight(utc('2026-06-21T23:00:00Z'), 69.65, 18.96)).toBe(true); // Tromsø, soleil de minuit
    expect(isDaylight(utc('2026-12-21T11:00:00Z'), 69.65, 18.96)).toBe(false);
  });
});

// ── Filtres ─────────────────────────────────────────────────────────────────────────────────────
describe('filtres sport / période / moment', () => {
  const NOW = utc('2026-11-28T12:00:00Z');
  const rec = (id, sport, start, lat = 55.7, lon = 12.5) => ({ id, sport, start, pts: Int32Array.from([Math.round(lat * 1e6), Math.round(lon * 1e6), Math.round(lat * 1e6), Math.round((lon + 0.01) * 1e6)]) });
  const rows = [
    rec('run-hier', 'run', utc('2026-11-27T09:00:00Z')), // jour
    rec('bike-2m', 'bike', utc('2026-09-20T14:00:00Z')),
    rec('run-8m', 'run', utc('2026-03-01T10:00:00Z')),
    rec('swim-2a', 'swim', utc('2024-07-01T08:00:00Z')),
    rec('run-nuit', 'run', utc('2026-11-20T17:30:00Z')), // 18:30 locale en novembre : nuit
    rec('run-sans-date', 'run', null),
  ];
  const ids = (f) => applyFilters(rows, f, NOW).map((r) => r.id);

  it('sport', () => {
    expect(ids({ sport: 'bike' })).toEqual(['bike-2m']);
    expect(ids({ sport: 'run' })).toEqual(['run-hier', 'run-8m', 'run-nuit', 'run-sans-date']);
    expect(ids({ sport: 'other' })).toEqual([]);
  });
  it('période relative à aujourd\'hui ; une activité sans date n\'apparaît que sur « toute la période »', () => {
    expect(ids({ period: '30d' })).toEqual(['run-hier', 'run-nuit']);
    expect(ids({ period: '3m' })).toEqual(['run-hier', 'bike-2m', 'run-nuit']);
    expect(ids({ period: '12m' })).toEqual(['run-hier', 'bike-2m', 'run-8m', 'run-nuit']);
    expect(ids({ period: 'all' })).toHaveLength(6);
    expect(periodStart('all', NOW)).toBeNull();
  });
  it('moment jour / nuit d\'après l\'heure de départ et le lieu', () => {
    expect(ids({ moment: 'day' })).toEqual(['run-hier', 'bike-2m', 'run-8m', 'swim-2a']);
    expect(ids({ moment: 'night' })).toEqual(['run-nuit']);
  });
  it('filtres combinés', () => {
    expect(ids({ sport: 'run', period: '30d', moment: 'night' })).toEqual(['run-nuit']);
  });
});

// ── Projection ──────────────────────────────────────────────────────────────────────────────────
describe('projection Web Mercator', () => {
  it('origine, aller-retour', () => {
    expect(mercator(0, 0)).toEqual([0.5, 0.5]);
    const [x, y] = mercator(55.7, 12.5);
    const [lat, lon] = unmercator(x, y);
    expect(lat).toBeCloseTo(55.7, 8);
    expect(lon).toBeCloseTo(12.5, 8);
  });
  it('le nord est en haut (y diminue), l\'est à droite (x augmente)', () => {
    expect(mercator(56, 12)[1]).toBeLessThan(mercator(55, 12)[1]);
    expect(mercator(55, 13)[0]).toBeGreaterThan(mercator(55, 12)[0]);
  });
});

// ── Accumulation, palette, toucher ──────────────────────────────────────────────────────────────
const mk = (id, pts, start = 0) => toTrack(buildActivity({ id, sport: 'run', start, lat: pts.map((p) => p[0]), lon: pts.map((p) => p[1]) }, { tolM: 0.2 }).rec);
// Ligne est-ouest de 12,50° à 12,53° (≈ 1,9 km) à 55,70° N.
const eastWest = (id = 'ew', start = 0) => mk(id, Array.from({ length: 31 }, (_, i) => [55.7, 12.5 + i * 0.001]), start);
const tileOf = (lat, lon, z) => { const [x, y] = mercator(lat, lon); return [Math.floor(x * 2 ** z), Math.floor(y * 2 ** z)]; };
const sum = (a) => a.reduce((s, v) => s + v, 0);

describe('toTrack', () => {
  it('tronçons séparés par les pauses, emprise en Mercator', () => {
    const t = mk('cut', [...Array.from({ length: 8 }, (_, i) => [55.7, 12.5 + i * 0.001]), ...Array.from({ length: 8 }, (_, i) => [55.7, 12.6 + i * 0.001])]);
    expect(t.segs).toHaveLength(2);
    expect(t.segs[0][1]).toBe(t.segs[1][0]);
    expect(t.box[0]).toBeLessThan(t.box[2]);
  });
  it('mémorisé par enregistrement', () => {
    const t = eastWest();
    expect(toTrack(t.rec)).toBe(t);
  });
});

describe('accumulateTile', () => {
  const [tx, ty] = tileOf(55.7, 12.515, 14);

  it('compte les passages dans la tuile qui contient la trace, rien dans une tuile voisine éloignée', () => {
    const counts = accumulateTile([eastWest()], 14, tx, ty);
    expect(sum(counts)).toBeGreaterThan(100);
    expect(sum(accumulateTile([eastWest()], 14, tx, ty - 5))).toBe(0);
  });

  it('deux passages au même endroit = le double de comptes', () => {
    const one = sum(accumulateTile([eastWest('a')], 14, tx, ty));
    const two = sum(accumulateTile([eastWest('a'), eastWest('b')], 14, tx, ty));
    expect(two).toBe(one * 2);
  });

  it('une trace à cheval sur deux tuiles apparaît dans les deux, sans trou à la jonction (marge de lissage)', () => {
    // zoom 12 : tuile ≈ 0,088° de large ; on vise la limite entre deux colonnes.
    const z = 12;
    const edgeLon = ((tileOf(55.7, 12.5, z)[0] + 1) / 2 ** z) * 360 - 180;
    const t = mk('edge', Array.from({ length: 21 }, (_, i) => [55.7, edgeLon - 0.01 + i * 0.001]));
    const [lx, ly] = tileOf(55.7, edgeLon - 0.005, z);
    const left = accumulateTile([t], z, lx, ly);
    const right = accumulateTile([t], z, lx + 1, ly);
    expect(sum(left)).toBeGreaterThan(0);
    expect(sum(right)).toBeGreaterThan(0);
  });

  it('au zoom éloigné, la trace tient en quelques pixels sans erreur', () => {
    const [x, y] = tileOf(55.7, 12.515, 3);
    const counts = accumulateTile([eastWest()], 3, x, y);
    expect(sum(counts)).toBeGreaterThan(0);
    expect(sum(counts)).toBeLessThan(40);
  });

  it('échelle 2 (écran dense) : grille plus fine, même trace', () => {
    const c1 = accumulateTile([eastWest()], 14, tx, ty, { scale: 1 });
    const c2 = accumulateTile([eastWest()], 14, tx, ty, { scale: 2 });
    expect(c2.length).toBeGreaterThan(c1.length * 3);
    expect(sum(c2)).toBeGreaterThan(sum(c1) * 1.5);
  });
});

describe('palette et coloration', () => {
  const stops = ['#307BBF', '#8DA55A', '#C9855F', '#F5F1EA'];
  const lut = buildLut(stops);
  const alpha = (v) => v >>> 24;
  const rgb = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255];

  it('parseColor : #hex, #hex court et rgb() avec espaces ou virgules', () => {
    expect(parseColor('#307BBF')).toEqual([0x30, 0x7b, 0xbf]);
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('rgb(20 20 18)')).toEqual([20, 20, 18]);
    expect(parseColor('rgb(20, 20, 18)')).toEqual([20, 20, 18]);
  });

  it('palette : transparente à 0, première teinte puis dégradé jusqu\'à la dernière, opaque', () => {
    expect(alpha(lut[0])).toBe(0);
    expect(rgb(lut[255])).toEqual([0xf5, 0xf1, 0xea]);
    expect(alpha(lut[255])).toBe(255);
    const mid = rgb(lut[85]); // fin du premier palier : le vert forêt clair
    expect(Math.abs(mid[0] - 0x8d) + Math.abs(mid[1] - 0xa5) + Math.abs(mid[2] - 0x5a)).toBeLessThan(12);
    const a = (i) => alpha(lut[i]);
    for (let i = 1; i < 256; i++) expect(a(i)).toBeGreaterThanOrEqual(a(i - 1));
  });

  it('plus il y a de passages, plus c\'est lumineux (et plus l\'intensité règle le gain)', () => {
    const [tx, ty] = tileOf(55.7, 12.515, 14);
    const few = colorize(accumulateTile([eastWest('a')], 14, tx, ty), { lut });
    const many = colorize(accumulateTile(Array.from({ length: 30 }, (_, i) => eastWest(`m${i}`)), 14, tx, ty), { lut });
    const brightest = (px) => px.reduce((m, v) => Math.max(m, rgb(v).reduce((s, c) => s + c, 0) * (alpha(v) ? 1 : 0)), 0);
    expect(brightest(many)).toBeGreaterThan(brightest(few));
    const boosted = colorize(accumulateTile([eastWest('a')], 14, tx, ty), { lut, gain: 4 });
    expect(brightest(boosted)).toBeGreaterThan(brightest(few));
    expect(few.some((v) => v !== 0)).toBe(true);
    expect(few.filter((v) => v !== 0).length).toBeLessThan(few.length / 10); // un trait mince, le reste reste transparent
  });

  it('une tuile vide reste entièrement transparente', () => {
    const empty = colorize(accumulateTile([], 14, 0, 0), { lut });
    expect(empty.every((v) => v === 0)).toBe(true);
    expect(empty.length).toBe(TILE * TILE);
  });

  it('gain selon le zoom : borné', () => {
    expect(zoomGain(0)).toBeGreaterThanOrEqual(0.35);
    expect(zoomGain(0)).toBeLessThan(zoomGain(12));
    expect(zoomGain(12)).toBe(1);
    expect(zoomGain(19)).toBeLessThanOrEqual(2);
  });
});

describe('hitTest (toucher une zone)', () => {
  const near = eastWest('proche', 3000);
  const old = eastWest('ancienne', 1000);
  const far = mk('loin', Array.from({ length: 12 }, (_, i) => [55.75, 12.5 + i * 0.001]), 2000);
  const [ux, uy] = mercator(55.7, 12.515);

  it('trouve les activités passées près du point, la plus récente d\'abord', () => {
    const r = hitTest([old, far, near], ux, uy, 14);
    expect(r.map((h) => h.track.id)).toEqual(['proche', 'ancienne']);
  });
  it('tolérance en pixels d\'écran : 22 px à gauche ou à droite, dépend du zoom', () => {
    // 15 px au nord au zoom 14 (≈ 0,0006° ≈ 66 m) : dedans ; 40 px : dehors
    const px = (n, z) => n / (256 * 2 ** z);
    expect(hitTest([near], ux, uy - px(15, 14), 14, 22)).toHaveLength(1);
    expect(hitTest([near], ux, uy - px(40, 14), 14, 22)).toHaveLength(0);
    // même écart en mètres, mais zoom 3 niveaux plus loin = 8 fois moins de pixels : dedans
    expect(hitTest([near], ux, uy - px(40, 14), 11, 22)).toHaveLength(1);
  });
});

describe('cadrage initial', () => {
  it('une seule activité : son emprise', () => {
    const rec = eastWest().rec;
    expect(focusBounds([rec])).toEqual({ south: rec.bb[0], west: rec.bb[1], north: rec.bb[2], east: rec.bb[3] });
  });
  it('une escapade lointaine ne dézoome pas la carte', () => {
    const home = Array.from({ length: 5 }, (_, i) => mk(`h${i}`, Array.from({ length: 10 }, (_, k) => [55.7 + i * 0.01, 12.5 + k * 0.001])).rec);
    const holiday = mk('tokyo', Array.from({ length: 10 }, (_, k) => [35.68, 139.7 + k * 0.001])).rec;
    const b = focusBounds([...home, holiday]);
    expect(b.east).toBeLessThan(13);
    expect(b.south).toBeGreaterThan(55);
  });
  it('aucune activité : null', () => {
    expect(focusBounds([])).toBeNull();
  });
});
