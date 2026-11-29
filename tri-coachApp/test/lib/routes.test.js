import { describe, it, expect, beforeEach, vi } from 'vitest';
import { profileForSport, estimateDurationS, timeParams, formatDuration, formatPace, DEFAULT_TIME_PARAMS } from '../../lib/routes/sports';
import { validateRouteRequest, splitRuns, MAX_POINTS } from '../../lib/routes/validate';
import { simplifyTrack, elevationStats, resampleProfile, pathLengthKm, mirrorCoordinates, isInFrance, gradeAt } from '../../lib/routes/geometry';
import { applyLoop, requestPoints, makeRecord, recordToResult, toApi, fromApi } from '../../lib/routes/model';
import { route, selectProviders, RouteError } from '../../lib/routes/providers';
import { clearRouteCache } from '../../lib/routes/providers/shared';
import { parseOrsFeature, mapOrsError } from '../../lib/routes/providers/ors';
import { parseBrouterFeature } from '../../lib/routes/providers/brouter';

describe('profil de routage par sport', () => {
  it('ORS : route, gravel, VTT, course, trail', () => {
    expect(profileForSport('road')).toBe('cycling-road');
    expect(profileForSport('gravel')).toBe('cycling-regular');
    expect(profileForSport('mtb')).toBe('cycling-mountain');
    expect(profileForSport('run')).toBe('foot-walking');
    expect(profileForSport('trail')).toBe('foot-hiking');
    expect(profileForSport('swim')).toBeNull();
  });
  it('BRouter : profils par défaut et surcharge par variable', () => {
    expect(profileForSport('road', 'brouter')).toBe('fastbike');
    expect(profileForSport('trail', 'brouter')).toBe('hiking-mountain');
    expect(profileForSport('gravel', 'brouter', { BROUTER_PROFILE_GRAVEL: 'trekking' })).toBe('trekking');
  });
});

describe('estimation du temps', () => {
  it('vélo : distance / vitesse moyenne', () => {
    expect(estimateDurationS({ sport: 'road', distanceKm: 50, ascentM: 900 })).toBe(7200); // 25 km/h
    expect(estimateDurationS({ sport: 'gravel', distanceKm: 40 })).toBe(7200); // 20 km/h
    expect(estimateDurationS({ sport: 'mtb', distanceKm: 30 })).toBe(7200); // 15 km/h
  });
  it('course : allure seule, sans terme de montée', () => {
    expect(estimateDurationS({ sport: 'run', distanceKm: 10, ascentM: 500 })).toBe(3300); // 5'30/km
  });
  it('trail : allure + D+ / vitesse de montée', () => {
    expect(estimateDurationS({ sport: 'trail', distanceKm: 10, ascentM: 800 })).toBe(4200 + 3600); // 7'/km + 800 m à 800 m/h
    expect(estimateDurationS({ sport: 'trail', distanceKm: 10, ascentM: null })).toBe(4200);
  });
  it('réglages de l\'athlète pris en compte, valeurs invalides ignorées', () => {
    const p = timeParams('road', { road: { speedKmh: 30 } });
    expect(estimateDurationS({ sport: 'road', distanceKm: 60 }, p)).toBe(7200);
    expect(timeParams('road', { road: { speedKmh: -3 } })).toEqual(DEFAULT_TIME_PARAMS.road);
    expect(estimateDurationS({ sport: 'inconnu', distanceKm: 5 })).toBeNull();
  });
  it('formats', () => {
    expect(formatDuration(3725)).toBe('1h02');
    expect(formatDuration(2700)).toBe('45 min');
    expect(formatPace(330)).toBe("5'30");
  });
});

describe('validation du proxy', () => {
  const ok = { sport: 'road', points: [[2.35, 48.85], [2.4, 48.9]] };
  it('accepte une requête valide et normalise les segments', () => {
    const v = validateRouteRequest(ok);
    expect(v.ok).toBe(true);
    expect(v.value.straightSegments).toEqual([false]);
  });
  it('refuse sport inconnu, trop peu ou trop de points, coordonnées invalides', () => {
    expect(validateRouteRequest({ ...ok, sport: 'ski' }).ok).toBe(false);
    expect(validateRouteRequest({ ...ok, points: [[2, 48]] }).ok).toBe(false);
    const many = Array.from({ length: MAX_POINTS + 1 }, (_, i) => [2 + i * 0.001, 48]);
    expect(validateRouteRequest({ ...ok, points: many }).error).toMatch(/Trop de points/);
    expect(validateRouteRequest({ ...ok, points: [[2, 48], [NaN, 48]] }).ok).toBe(false);
    expect(validateRouteRequest({ ...ok, points: [[2, 48], [2, 95]] }).ok).toBe(false);
    expect(validateRouteRequest({ ...ok, points: [[2, 48], ['3', 48]] }).ok).toBe(false);
  });
  it('refuse des points confondus et une distance déraisonnable', () => {
    expect(validateRouteRequest({ ...ok, points: [[2, 48], [2, 48]] }).error).toMatch(/confondus/);
    expect(validateRouteRequest({ sport: 'run', points: [[2, 48], [12, 48]] }).error).toMatch(/trop long/);
    expect(validateRouteRequest({ sport: 'road', points: [[2, 48], [7, 48]] }).ok).toBe(true); // ~370 km à vol d'oiseau, < 600
  });
  it('refuse des segments mal formés ou trop d\'alternances', () => {
    expect(validateRouteRequest({ ...ok, straightSegments: ['x'] }).ok).toBe(false);
    expect(validateRouteRequest({ ...ok, straightSegments: [true, true] }).ok).toBe(false);
    const pts = Array.from({ length: 30 }, (_, i) => [2 + i * 0.01, 48]);
    const alt = Array.from({ length: 29 }, (_, i) => i % 2 === 1);
    expect(validateRouteRequest({ sport: 'road', points: pts, straightSegments: alt }).error).toMatch(/alternances/);
  });
  it('découpe en tronçons : les segments routés consécutifs fusionnent', () => {
    const pts = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]];
    expect(splitRuns(pts, [false, false, true, false])).toEqual([
      { straight: false, from: 0, to: 2 }, { straight: true, from: 2, to: 3 }, { straight: false, from: 3, to: 4 },
    ]);
  });
});

describe('géométrie : simplification, profil, D+', () => {
  // Ligne droite de 200 points avec un seul coude marqué.
  const line = Array.from({ length: 200 }, (_, i) => [2 + i * 0.0001, 48 + (i > 100 ? (i - 100) * 0.0001 : 0), 100 + i]);
  it('garde le coude, supprime les points alignés, garde premier et dernier', () => {
    const { coordinates } = simplifyTrack(line, { tolM: 4 });
    expect(coordinates.length).toBeLessThan(8);
    expect(coordinates[0]).toEqual(line[0]);
    expect(coordinates[coordinates.length - 1]).toEqual(line[199]);
    expect(coordinates.some((c) => c === line[100] || c === line[101])).toBe(true);
    expect(coordinates[1][2]).toBeGreaterThan(100); // l'altitude est conservée
  });
  it('respecte la limite de points en doublant la tolérance', () => {
    const wavy = Array.from({ length: 500 }, (_, i) => [2 + i * 0.0001, 48 + Math.sin(i / 3) * 0.0003]);
    expect(simplifyTrack(wavy, { tolM: 0.5, maxPoints: 60 }).coordinates.length).toBeLessThanOrEqual(60);
  });
  it('conserve les points épinglés et renvoie leur nouvel indice', () => {
    const { coordinates, indexMap } = simplifyTrack(line, { tolM: 4, pinned: [0, 50, 199] });
    expect(coordinates[indexMap[1]]).toEqual(line[50]);
    expect(indexMap[0]).toBe(0);
    expect(indexMap[2]).toBe(coordinates.length - 1);
  });
  it('D+ / D− avec seuil d\'hystérésis, null sans altitude', () => {
    expect(elevationStats([[0, 0, 100], [0, 0, 101], [0, 0, 100], [0, 0, 110], [0, 0, 104]])).toEqual({ ascentM: 10, descentM: 6 });
    expect(elevationStats([[0, 0], [0, 0.1]])).toEqual({ ascentM: null, descentM: null });
  });
  it('profil rééchantillonné : distance croissante, altitude interpolée, trou si altitude absente', () => {
    const p = resampleProfile([[2, 48, 100], [2.01, 48, 200], [2.02, 48, null]], 3);
    expect(p).toHaveLength(3);
    expect(p[0]).toMatchObject({ distKm: 0, ele: 100 });
    expect(p[1].ele).toBeCloseTo(200, 0); // à mi-parcours = le point intermédiaire
    expect(p[2].ele).toBeNull();
    expect(resampleProfile([[2, 48, 100], [2.01, 48, 200]], 5)).toHaveLength(2); // jamais plus d'échantillons que de points
    const full = resampleProfile(line, 50);
    expect(full[49].distKm).toBeCloseTo(pathLengthKm(line), 6);
    expect(full[25].ele).toBeGreaterThan(full[24].ele); // altitude interpolée entre les points
    expect(gradeAt(full, 10)).toBeGreaterThan(0);
  });
  it('aller-retour même chemin et France', () => {
    expect(mirrorCoordinates([[0, 0], [1, 1], [2, 2]])).toEqual([[0, 0], [1, 1], [2, 2], [1, 1], [0, 0]]);
    expect(isInFrance(48.85, 2.35)).toBe(true);
    expect(isInFrance(55.68, 12.57)).toBe(false); // Copenhague
  });
});

describe('modèle : retours et enregistrement', () => {
  const result = {
    coordinates: [[2, 48, 100], [2.01, 48, 150], [2.02, 48, 120]],
    distanceKm: 1.5, ascentM: 50, descentM: 30, durationS: 600, warnings: [],
    segments: [{ from: 0, to: 1, straight: false }, { from: 1, to: 2, straight: true }],
    surfaces: [{ id: 'paved', label: 'Revêtu', km: 1.5, pct: 100 }],
  };
  it('aller-retour : distance doublée, D+ = D−, segments symétriques, pentes retirées', () => {
    const m = applyLoop({ ...result, slopes: [{ id: 'up', km: 1 }] }, 'mirror');
    expect(m.coordinates).toHaveLength(5);
    expect(m.distanceKm).toBe(3);
    expect(m.ascentM).toBe(80);
    expect(m.descentM).toBe(80);
    expect(m.slopes).toBeUndefined();
    expect(m.segments).toEqual([{ from: 0, to: 1, straight: false }, { from: 1, to: 2, straight: true }, { from: 2, to: 3, straight: true }, { from: 3, to: 4, straight: false }]);
    expect(applyLoop(result, 'none')).toBe(result);
  });
  it('retour au départ : ajoute le premier point à la fin', () => {
    const pts = fromApi([[2, 48], [2.1, 48.1]], [true]);
    expect(pts[1].straight).toBe(true);
    const req = requestPoints(pts, 'return');
    expect(req).toHaveLength(3);
    expect([req[2].lon, req[2].lat]).toEqual([2, 48]);
    expect(requestPoints(pts, 'none')).toBe(pts);
    expect(toApi(pts)).toEqual({ points: [[2, 48], [2.1, 48.1]], straightSegments: [true] });
  });
  it('enregistrement : format, arrondi, drapeau démonstration, aller-retour vers résultat', () => {
    const pts = fromApi([[2, 48], [2.02, 48]]);
    const rec = makeRecord({ id: 'a', name: '  Test  ', sport: 'road', points: pts, loop: 'none', result: { ...result, mock: true }, basemap: 'topo', now: 1000 });
    expect(rec).toMatchObject({ id: 'a', name: 'Test', sport: 'road', createdAt: 1000, distanceKm: 1.5, ascentM: 50, descentM: 30, basemap: 'topo', demo: true, loop: 'none' });
    expect(rec.points).toEqual([[2, 48], [2.02, 48]]);
    expect(rec.segments).toEqual(result.segments);
    expect(rec.coordinates[1]).toEqual([2.01, 48, 150]);
    const back = recordToResult(rec);
    expect(back.coordinates[0]).toEqual([2, 48, 100]);
    expect(back.mock).toBe(true);
  });
});

describe('fournisseurs de routage', () => {
  beforeEach(() => clearRouteCache());
  const req = { sport: 'trail', points: [[2.35, 48.85], [2.36, 48.86], [2.37, 48.86]], straightSegments: [false, true] };

  it('sélection : mock explicite, BRouter avant ORS, rien en production = erreur claire', async () => {
    expect(selectProviders({ ROUTING_MOCK: '1', ORS_API_KEY: 'k' }).map((p) => p.id)).toEqual(['mock']);
    expect(selectProviders({ BROUTER_URL: 'http://x', ORS_API_KEY: 'k' }).map((p) => p.id)).toEqual(['brouter', 'ors']);
    expect(selectProviders({ NODE_ENV: 'development' }).map((p) => p.id)).toEqual(['mock']);
    expect(selectProviders({ NODE_ENV: 'production' })).toEqual([]);
    await expect(route(req, { env: { NODE_ENV: 'production' } })).rejects.toMatchObject({ code: 'NO_PROVIDER' });
  });

  it('démonstration : tracé marqué, altitude synthétique, segment droit reconnu', async () => {
    const r = await route(req, { env: { ROUTING_MOCK: '1' } });
    expect(r.mock).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/démonstration/i);
    expect(r.coordinates.length).toBeGreaterThan(10);
    expect(r.distanceKm).toBeGreaterThan(1);
    expect(r.segments).toHaveLength(2);
    expect(r.segments[1].straight).toBe(true);
    expect(r.waypointIndexes).toHaveLength(3);
    expect(r.surfaces).toBeUndefined();
  });

  it('ORS : une requête par tronçon routé, clé en en-tête, segment droit sans altitude, cache', async () => {
    const feature = (coords, extra = {}) => ({ features: [{ geometry: { coordinates: coords }, properties: { summary: { distance: 1000, duration: 300 }, ascent: 12.4, descent: 3, way_points: [0, coords.length - 1], extras: { surface: { summary: [{ value: 3, distance: 800 }, { value: 11, distance: 200 }] }, steepness: { summary: [{ value: 0, distance: 1000 }] } }, ...extra } }] });
    const fetchFn = vi.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify(feature([[2.35, 48.85, 30], [2.355, 48.855, 35], [2.36, 48.86, 33]])) }));
    const env = { ORS_API_KEY: 'secret', NODE_ENV: 'production' };
    const r = await route(req, { env, fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1); // un seul tronçon routé, le second est en ligne droite
    const [url, opts] = fetchFn.mock.calls[0];
    expect(url).toContain('/foot-hiking/geojson');
    expect(opts.headers.Authorization).toBe('secret');
    expect(JSON.parse(opts.body).coordinates).toEqual([[2.35, 48.85], [2.36, 48.86]]);
    expect(r.provider).toBe('ors');
    expect(r.ascentM).toBe(12);
    expect(r.warnings.join(' ')).toMatch(/ligne droite/);
    expect(r.surfaces.find((s) => s.id === 'paved').km).toBeCloseTo(0.8, 2);
    expect(r.surfaces.find((s) => s.id === 'unknown')).toBeTruthy();
    expect(r.slopes[0].id).toBe('flat');
    await route(req, { env, fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1); // même requête : servie par le cache
  });

  it('ORS : erreurs en français', () => {
    expect(mapOrsError(429, null).code).toBe('QUOTA');
    expect(mapOrsError(403, null).code).toBe('AUTH');
    const e = mapOrsError(404, { error: { code: 2010, message: 'Could not find routable point' } });
    expect(e.code).toBe('NOT_ROUTABLE');
    expect(e.message).toMatch(/ligne droite/);
    expect(mapOrsError(500, null)).toBeInstanceOf(RouteError);
    expect(() => parseOrsFeature({ features: [] })).toThrow(/itinéraire/);
  });

  it('BRouter : lecture du GeoJSON (altitude, surfaces des WayTags) et repli sur ORS', async () => {
    const data = { features: [{ geometry: { coordinates: [[2.35, 48.85, 30], [2.36, 48.86, 40], [2.37, 48.86, 35]] }, properties: { 'track-length': '2000', 'total-time': '600', messages: [['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags'], ['2.36', '48.86', '40', '1200', '', '', '', '', '', 'highway=track surface=gravel'], ['2.37', '48.86', '35', '800', '', '', '', '', '', 'highway=residential surface=asphalt']] } }] };
    const p = parseBrouterFeature(data, [[2.35, 48.85], [2.37, 48.86]]);
    expect(p.distanceKm).toBe(2);
    expect(p.surfaces).toEqual([{ id: 'gravel', km: 1.2 }, { id: 'paved', km: 0.8 }]);
    expect(p.wayPoints).toEqual([0, 2]);

    const fetchFn = vi.fn(async (url) => (String(url).includes('brouter')
      ? { ok: false, status: 502, text: async () => 'bad gateway' }
      : { ok: true, status: 200, text: async () => JSON.stringify({ features: [{ geometry: { coordinates: [[2.35, 48.85, 1], [2.37, 48.86, 2]] }, properties: { summary: { distance: 1500 }, ascent: 1, descent: 0 } }] }) }));
    const r = await route({ sport: 'road', points: [[2.35, 48.85], [2.37, 48.86]], straightSegments: [false] }, { env: { BROUTER_URL: 'http://b:17777/', ORS_API_KEY: 'k' }, fetchFn });
    expect(r.provider).toBe('ors');
    expect(r.warnings.join(' ')).toMatch(/BRouter indisponible/);
    expect(String(fetchFn.mock.calls[0][0])).toContain('http://b:17777/brouter?lonlats=2.35,48.85|2.37,48.86&profile=fastbike');
  });
});
