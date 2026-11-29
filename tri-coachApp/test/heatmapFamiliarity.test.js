import { describe, it, expect, vi, beforeEach } from 'vitest';

// Le stockage est simulé : les tests ne dépendent pas d'IndexedDB (absent de Node).
const rows = [];
vi.mock('../lib/heatmap/store', () => ({
  getAll: vi.fn(async () => rows),
}));

import { cellKey, familiarityFraction, getVisitedCells, countVisitedCells, forEachCell } from '../lib/heatmap/familiarity';
import * as store from '../lib/heatmap/store';

// Activité : ligne droite vers l'est le long de 55,70° N, de 12,50° E à 12,52° E (≈ 1,25 km), 2 points seulement.
function straight(sport = 'run', lat = 55.7, lon0 = 12.5, lon1 = 12.52) {
  return {
    id: `${sport}-${lat}`, sport, start: null, name: '', km: 1.25,
    pts: Int32Array.from([Math.round(lat * 1e6), Math.round(lon0 * 1e6), Math.round(lat * 1e6), Math.round(lon1 * 1e6)]),
    cuts: [], bb: [lat, lon0, lat, lon1],
  };
}

beforeEach(() => { rows.length = 0; });

describe('cellKey', () => {
  it('donne latIndex:lonIndex, négatifs compris (floor)', () => {
    expect(cellKey(55.7, 12.5, 0.002)).toBe(`${Math.floor(55.7 / 0.002)}:${Math.floor(12.5 / 0.002)}`);
    expect(cellKey(-0.001, -0.001, 0.002)).toBe('-1:-1');
    expect(cellKey(0.001, 0.003, 0.002)).toBe('0:1');
  });
  it('deux points proches partagent la cellule, deux points éloignés non', () => {
    expect(cellKey(55.7001, 12.5001)).toBe(cellKey(55.7002, 12.5002));
    expect(cellKey(55.7, 12.5)).not.toBe(cellKey(55.71, 12.5));
  });
});

describe('forEachCell', () => {
  it('ne saute aucune cellule sur un long segment droit', () => {
    const seen = new Set();
    forEachCell(straight(), 0.002, (a, o) => seen.add(`${a}:${o}`));
    // 0,02° de longitude = 10 cellules de 0,002° (+1 selon l'alignement)
    expect(seen.size).toBeGreaterThanOrEqual(10);
    expect(seen.size).toBeLessThanOrEqual(11);
  });
  it('ne relie pas deux tronçons séparés par une pause (cuts)', () => {
    const rec = straight();
    rec.pts = Int32Array.from([55700000, 12500000, 55700000, 12501000, 55700000, 12520000, 55700000, 12521000]);
    rec.cuts = [2];
    const seen = new Set();
    forEachCell(rec, 0.002, (a, o) => seen.add(o));
    expect(seen.size).toBeLessThanOrEqual(4); // aucune cellule entre 12,501° et 12,52°
  });
});

describe('getVisitedCells', () => {
  it('renvoie un Set vide si la base est vide', async () => {
    const v = await getVisitedCells({ bounds: { south: 55, west: 12, north: 56, east: 13 } });
    expect(v).toBeInstanceOf(Set);
    expect(v.size).toBe(0);
  });

  it('renvoie un Set vide, sans erreur, si le stockage échoue', async () => {
    store.getAll.mockRejectedValueOnce(new Error('IndexedDB indisponible'));
    const v = await getVisitedCells({ bounds: { south: 55, west: 12, north: 56, east: 13 } });
    expect(v.size).toBe(0);
  });

  it('renvoie un Set vide en Node, avec le vrai stockage (pas d\'IndexedDB)', async () => {
    const real = await vi.importActual('../lib/heatmap/store');
    expect(real.storageAvailable()).toBe(false);
    await expect(real.getAll()).rejects.toThrow();
  });

  it('liste les cellules traversées dans la zone, au format "latIndex:lonIndex"', async () => {
    rows.push(straight());
    const v = await getVisitedCells({ bounds: { south: 55.69, west: 12.49, north: 55.71, east: 12.53 } });
    expect(v.size).toBeGreaterThanOrEqual(10);
    expect(v.has(cellKey(55.7, 12.51))).toBe(true);
    for (const k of v) expect(k).toMatch(/^-?\d+:-?\d+$/);
  });

  it('ne garde que la zone demandée', async () => {
    rows.push(straight());
    const v = await getVisitedCells({ bounds: { south: 55.69, west: 12.5, north: 55.71, east: 12.51 } });
    expect(v.has(cellKey(55.7, 12.505))).toBe(true);
    expect(v.has(cellKey(55.7, 12.515))).toBe(false);
  });

  it('ignore une activité hors de la zone', async () => {
    rows.push(straight());
    const v = await getVisitedCells({ bounds: { south: 48, west: 2, north: 49, east: 3 } });
    expect(v.size).toBe(0);
  });

  it('filtre par sport (ids ou libellés usuels)', async () => {
    rows.push(straight('run', 55.7), straight('bike', 55.8));
    const bounds = { south: 55.6, west: 12.4, north: 55.9, east: 12.6 };
    const run = await getVisitedCells({ bounds, sports: ['run'] });
    expect(run.has(cellKey(55.7, 12.51))).toBe(true);
    expect(run.has(cellKey(55.8, 12.51))).toBe(false);
    const bike = await getVisitedCells({ bounds, sports: ['cycling-road'] });
    expect(bike.has(cellKey(55.8, 12.51))).toBe(true);
    expect(bike.has(cellKey(55.7, 12.51))).toBe(false);
    const all = await getVisitedCells({ bounds, sports: null });
    expect(all.has(cellKey(55.7, 12.51)) && all.has(cellKey(55.8, 12.51))).toBe(true);
  });

  it('respecte cellDeg', async () => {
    rows.push(straight());
    const fine = await getVisitedCells({ cellDeg: 0.0005 });
    const coarse = await getVisitedCells({ cellDeg: 0.01 });
    expect(fine.size).toBeGreaterThan(coarse.size * 5);
  });
});

describe('familiarityFraction', () => {
  const visited = new Set([cellKey(55.7, 12.5), cellKey(55.7, 12.502)]);
  it('0 si rien n\'est visité ou si le tracé est vide', () => {
    expect(familiarityFraction([{ lat: 55.7, lon: 12.5 }], new Set())).toBe(0);
    expect(familiarityFraction([], visited)).toBe(0);
    expect(familiarityFraction(null, visited)).toBe(0);
  });
  it('1 si tous les points sont dans des cellules visitées', () => {
    expect(familiarityFraction([{ lat: 55.7001, lon: 12.5001 }, { lat: 55.7002, lon: 12.5021 }], visited)).toBe(1);
  });
  it('la moitié des points visités → 0,5', () => {
    const s = [{ lat: 55.7, lon: 12.5 }, { lat: 55.7, lon: 12.5 }, { lat: 55.9, lon: 12.9 }, { lat: 55.9, lon: 12.9 }];
    expect(familiarityFraction(s, visited)).toBe(0.5);
  });
  it('accepte des paires [lat, lon] et ignore les points invalides', () => {
    expect(familiarityFraction([[55.7, 12.5], [NaN, 1], [55.9, 12.9]], visited)).toBe(0.5);
  });
});

describe('countVisitedCells', () => {
  it('compte les cellules distinctes, une activité répétée ne compte qu\'une fois', () => {
    const a = straight();
    const b = { ...straight(), id: 'again' };
    expect(countVisitedCells([a, b], 0.002)).toBe(countVisitedCells([a], 0.002));
    expect(countVisitedCells([], 0.002)).toBe(0);
  });
});
