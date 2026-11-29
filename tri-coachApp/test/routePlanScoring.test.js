import { describe, it, expect } from 'vitest';
import {
  combinePopularityScore, rankCandidates, scoreLoopCandidates, describeCandidate,
  coverageFraction, resampleRoute, thinRoute, routeBoundingBox,
} from '../lib/routePlanning';
import { osmWaysToPoints } from '../lib/osmCycleRoutes';
import { haversineKm } from '../lib/geo';

// Tracé rectiligne plein est de ~`km` km, un point tous les `stepKm`.
function eastLine(km, stepKm = 1, lat = 55.7, lon0 = 12.5) {
  const kmPerDegLon = 111.32 * Math.cos((lat * Math.PI) / 180);
  const pts = [];
  for (let d = 0; d <= km + 1e-9; d += stepKm) pts.push({ lat, lon: lon0 + d / kmPerDegLon, ele: 5 });
  return pts;
}
const wind = (tail, head, cross = 0) => ({ distTailKm: tail, distHeadKm: head, distCrossKm: cross, netScore: tail - head });

describe('score de popularité sans Strava', () => {
  it('moyenne des sources disponibles', () => {
    expect(combinePopularityScore({ familiarity: 0.6, osmCoverage: 0.2 })).toBe(0.4);
  });

  it('une source indisponible (null) ne tire pas l\'autre vers le bas', () => {
    expect(combinePopularityScore({ familiarity: null, osmCoverage: 0.3 })).toBe(0.3);
    expect(combinePopularityScore({ familiarity: 0.5, osmCoverage: null })).toBe(0.5);
  });

  it('sans aucune source : null (pas 0)', () => {
    expect(combinePopularityScore({})).toBeNull();
    expect(combinePopularityScore({ familiarity: null, osmCoverage: undefined })).toBeNull();
    expect(combinePopularityScore()).toBeNull();
  });

  it('0 % reste un vrai 0 (source disponible)', () => {
    expect(combinePopularityScore({ familiarity: 0, osmCoverage: 0.4 })).toBe(0.2);
  });
});

describe('classement', () => {
  it('à vélo : 60 % vent, 40 % popularité', () => {
    const ranked = rankCandidates([
      { id: 'a', wind: wind(10, 20), popularityScore: 0.9 }, // net -10
      { id: 'b', wind: wind(30, 5), popularityScore: 0.2 }, // net +25
    ]);
    expect(ranked.map((c) => c.id)).toEqual(['b', 'a']);
    expect(ranked[0].compositeScore).toBeCloseTo(0.6 * 1 + 0.4 * (0.2 * 2 - 1), 3);
  });

  it('à pied (useWind: false) : seule la popularité compte', () => {
    const ranked = rankCandidates([
      { id: 'a', wind: wind(0, 40), popularityScore: 0.8 },
      { id: 'b', wind: wind(40, 0), popularityScore: 0.1 },
    ], { useWind: false });
    expect(ranked.map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('popularité indisponible : le vent décide seul', () => {
    const ranked = rankCandidates([
      { id: 'a', wind: wind(0, 10), popularityScore: null },
      { id: 'b', wind: wind(12, 0), popularityScore: null },
    ]);
    expect(ranked.map((c) => c.id)).toEqual(['b', 'a']);
  });

  it('aucun critère : l\'ordre d\'arrivée est conservé', () => {
    const ranked = rankCandidates([{ id: 'x' }, { id: 'y' }, { id: 'z' }], { useWind: false });
    expect(ranked.map((c) => c.id)).toEqual(['x', 'y', 'z']);
    expect(ranked.every((c) => c.compositeScore === 0)).toBe(true);
  });

  it('scoreLoopCandidates : la familiarité injectée par le navigateur fait remonter la boucle connue', () => {
    const known = eastLine(10, 0.5);
    const unknown = eastLine(10, 0.5, 55.8);
    // « Visité » = tout ce qui est à la latitude 55,7 (stub de familiarityFraction).
    const familiarityOf = (samples) => samples.filter((s) => Math.abs(s.lat - 55.7) < 0.01).length / samples.length;
    const ranked = scoreLoopCandidates(
      [{ id: 'unknown', points: unknown, osmCoverage: 0.1 }, { id: 'known', points: known, osmCoverage: 0.1 }],
      { windRelevant: false, familiarityOf },
    );
    expect(ranked.map((c) => c.id)).toEqual(['known', 'unknown']);
    expect(ranked[0].familiarity).toBe(1);
    expect(ranked[1].familiarity).toBe(0);
    expect(ranked[0].popularityScore).toBeCloseTo(0.55, 3);
  });

  it('scoreLoopCandidates sans trace importée : familiarité null, popularité = OSM seul, bornes respectées', () => {
    const [c] = scoreLoopCandidates([{ points: eastLine(5), osmCoverage: 0.3 }], { windRelevant: false, familiarityOf: null });
    expect(c.familiarity).toBeNull();
    expect(c.popularityScore).toBe(0.3);
    const [d] = scoreLoopCandidates([{ points: eastLine(5), osmCoverage: null }], { windRelevant: false, familiarityOf: () => 1.7 });
    expect(d.familiarity).toBe(1); // recadrée dans [0, 1]
    const [e] = scoreLoopCandidates([{ points: eastLine(5), osmCoverage: null }], { windRelevant: false, familiarityOf: () => NaN });
    expect(e.familiarity).toBeNull();
  });
});

describe('explication locale (sans IA)', () => {
  it('assemble les parties disponibles', () => {
    const text = describeCandidate({ familiarity: 0.62, osmCoverage: 0.18, wind: wind(0, 9) });
    expect(text).toBe('62 % déjà parcouru, 18 % sur itinéraire balisé, vent de face sur 9 km.');
  });

  it('omet ce qui manque et le vent à pied', () => {
    expect(describeCandidate({ familiarity: null, osmCoverage: 0.5, wind: wind(0, 9) }, { windRelevant: false })).toBe('50 % sur itinéraire balisé.');
    expect(describeCandidate({ familiarity: null, osmCoverage: null }, { windRelevant: false })).toBe('');
    expect(describeCandidate({ wind: wind(12.5, 0) })).toBe('Vent de dos sur 12,5 km.');
  });
});

describe('mesures géométriques', () => {
  it('resampleRoute : pas régulier, extrémités conservées, distance totale exacte', () => {
    const line = eastLine(10, 3); // points espacés de 3 km
    const total = haversineKm(line[0], line[line.length - 1]);
    const s = resampleRoute(line, 0.1);
    expect(s[0].distKm).toBe(0);
    expect(s[s.length - 1].distKm).toBeCloseTo(total, 1);
    expect(total).toBeCloseTo(9, 0); // points à 0, 3, 6, 9 km
    expect(s.length).toBe(Math.floor(total / 0.1) + 2); // un point par pas + l'arrivée
    for (let i = 1; i < s.length - 1; i++) expect(s[i].distKm - s[i - 1].distKm).toBeCloseTo(0.1, 6);
    expect(resampleRoute([], 0.1)).toEqual([]);
  });

  it('coverageFraction : part du tracé à moins du seuil d\'un point de référence', () => {
    const route = resampleRoute(eastLine(10, 1), 0.1);
    // Référence : la première moitié du tracé (points tous les 20 m).
    const reference = resampleRoute(eastLine(5, 1), 0.02);
    const f = coverageFraction(route, reference, 0.05);
    expect(f).toBeGreaterThan(0.48);
    expect(f).toBeLessThan(0.53);
    expect(coverageFraction(route, [], 0.05)).toBe(0);
    // Référence à ~1 km de là : rien de couvert.
    const far = eastLine(10, 0.05, 55.71);
    expect(coverageFraction(route, far, 0.05)).toBe(0);
  });

  it('thinRoute : plafonne le nombre de points sans toucher aux extrémités', () => {
    const line = eastLine(100, 0.01); // 10 001 points
    const thin = thinRoute(line, 2500);
    expect(thin.length).toBeLessThanOrEqual(2501);
    expect(thin.length).toBeGreaterThan(2000);
    expect(thin[0]).toBe(line[0]);
    expect(thin[thin.length - 1]).toBe(line[line.length - 1]);
    const small = eastLine(10, 1);
    expect(thinRoute(small, 2500)).toBe(small);
  });

  it('routeBoundingBox : boucle, avec marge, sur un très grand nombre de points', () => {
    const many = Array.from({ length: 300_000 }, (_, i) => ({ lat: 55 + (i % 100) / 100, lon: 12 + (i % 50) / 50 }));
    const [minLat, minLon, maxLat, maxLon] = routeBoundingBox(many, 0.5);
    expect(minLat).toBeCloseTo(54.5, 6);
    expect(maxLat).toBeCloseTo(55.99 + 0.5, 6);
    expect(minLon).toBeCloseTo(11.5, 6);
    expect(maxLon).toBeCloseTo(12.98 + 0.5, 6);
  });
});

describe('itinéraires OSM (Overpass, fixture)', () => {
  const elements = [
    { type: 'way', id: 1, geometry: [{ lat: 55.7, lon: 12.5 }, { lat: 55.7, lon: 12.51 }] }, // ~640 m sans nœud intermédiaire
    { type: 'way', id: 2, geometry: [{ lat: 55.8, lon: 12.5 }] },
    { type: 'relation', id: 3 },
    { type: 'way', id: 4, geometry: [{ lat: 'x', lon: 12 }, { lat: 55.9, lon: 12 }] },
  ];

  it('densifie les ways (un point au moins tous les 40 m) et ignore les éléments invalides', () => {
    const pts = osmWaysToPoints(elements);
    const way1 = pts.filter((p) => p.lat === 55.7 || (p.lat > 55.69 && p.lat < 55.71));
    expect(way1.length).toBeGreaterThan(15);
    for (let i = 1; i < way1.length; i++) expect(haversineKm(way1[i - 1], way1[i])).toBeLessThanOrEqual(0.0401);
    expect(pts.some((p) => p.lat === 55.8)).toBe(true);
    expect(pts.some((p) => p.lat === 55.9)).toBe(true);
    expect(pts.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))).toBe(true);
    expect(osmWaysToPoints(undefined)).toEqual([]);
  });
});
