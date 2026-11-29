import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  LOOP_SPORTS, LOOP_SPORT_LIST, ORS_ROUND_TRIP_MAX_KM, WAYPOINT_LOOP_THRESHOLD_KM, needsWaypointLoop, estimateDurationMin,
} from '../lib/routePlanning';
import { orsProfileForSport, buildWaypointLoop, fetchLoopCandidates, fetchRoundTripCandidates } from '../lib/routing';
import { haversineKm } from '../lib/geo';

const START = { lat: 55.676, lon: 12.568 }; // Copenhague

describe('profil ORS par sport', () => {
  it('associe chaque sport à son profil', () => {
    expect(orsProfileForSport('road')).toBe('cycling-road');
    expect(orsProfileForSport('gravel')).toBe('cycling-regular');
    expect(orsProfileForSport('mtb')).toBe('cycling-mountain');
    expect(orsProfileForSport('run')).toBe('foot-walking');
    expect(orsProfileForSport('trail')).toBe('foot-hiking');
  });

  it('retombe sur le vélo de route pour un sport inconnu', () => {
    expect(orsProfileForSport('curling')).toBe('cycling-road');
  });

  it('le vent ne compte qu\'à vélo ; chaque sport a des bornes et une vitesse par défaut cohérentes', () => {
    expect(LOOP_SPORT_LIST.filter((s) => s.windRelevant).map((s) => s.id)).toEqual(['road', 'gravel', 'mtb']);
    for (const s of LOOP_SPORT_LIST) {
      expect(s.minKm).toBeLessThan(s.defaultKm);
      expect(s.defaultKm).toBeLessThan(s.maxKm);
      expect(s.defaultSpeedKmh).toBeGreaterThanOrEqual(s.speedRange[0]);
      expect(s.defaultSpeedKmh).toBeLessThanOrEqual(s.speedRange[1]);
      expect(s.osmRoutes.length).toBeGreaterThan(0);
    }
    expect(LOOP_SPORTS.run.osmRoutes).toEqual(['hiking']);
  });

  it('estime la durée ; au trail, le D+ s\'ajoute en km-effort (100 m de D+ = 1 km)', () => {
    expect(estimateDurationMin({ sport: 'road', distanceKm: 60, ascentM: 900, speedKmh: 30 })).toBe(120);
    expect(estimateDurationMin({ sport: 'trail', distanceKm: 20, ascentM: 1000, speedKmh: 10 })).toBe(180); // 30 km-effort
    expect(estimateDurationMin({ sport: 'run', distanceKm: 10, speedKmh: 0 })).toBeNull();
  });
});

describe('seuil des boucles automatiques (plafond ORS de 100 km)', () => {
  it('reste en round_trip tant que la longueur demandée (cible x 0,62) tient sous 100 km', () => {
    expect(ORS_ROUND_TRIP_MAX_KM).toBe(100);
    expect(WAYPOINT_LOOP_THRESHOLD_KM).toBeCloseTo(161.3, 1);
    expect(needsWaypointLoop(60)).toBe(false);
    expect(needsWaypointLoop(100)).toBe(false);
    expect(needsWaypointLoop(160)).toBe(false);
    expect(needsWaypointLoop(162)).toBe(true);
    expect(needsWaypointLoop(300)).toBe(true);
    expect(needsWaypointLoop(NaN)).toBe(false);
  });
});

describe('plan de points de passage', () => {
  it('ferme la boucle : départ, 3 points sortants, retour au départ', () => {
    const loop = buildWaypointLoop(START, 150, { bearingDeg: 90 });
    expect(loop).toHaveLength(5);
    expect(loop[0]).toEqual(START);
    expect(loop[4]).toEqual(START);
    const names = new Set(loop.slice(0, 4).map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`));
    expect(names.size).toBe(4); // points distincts
  });

  it('respecte le périmètre demandé et un rayon constant autour du centre', () => {
    for (const perimeter of [60, 150, 230]) {
      const loop = buildWaypointLoop(START, perimeter, { bearingDeg: 200 });
      let sum = 0;
      for (let i = 1; i < loop.length; i++) sum += haversineKm(loop[i - 1], loop[i]);
      expect(sum / perimeter).toBeGreaterThan(0.99);
      expect(sum / perimeter).toBeLessThan(1.01);
    }
  });

  it('la direction place le centre du côté demandé : 4 directions = 4 boucles différentes', () => {
    const centroid = (loop) => ({
      lat: loop.slice(0, 4).reduce((a, p) => a + p.lat, 0) / 4,
      lon: loop.slice(0, 4).reduce((a, p) => a + p.lon, 0) / 4,
    });
    const north = centroid(buildWaypointLoop(START, 150, { bearingDeg: 0 }));
    const east = centroid(buildWaypointLoop(START, 150, { bearingDeg: 90 }));
    const south = centroid(buildWaypointLoop(START, 150, { bearingDeg: 180 }));
    expect(north.lat).toBeGreaterThan(START.lat);
    expect(south.lat).toBeLessThan(START.lat);
    expect(east.lon).toBeGreaterThan(START.lon);
  });

  it('accepte 3 sommets (deux points sortants)', () => {
    expect(buildWaypointLoop(START, 90, { vertices: 3 })).toHaveLength(4);
  });
});

// ── Faux ORS : renvoie un GeoJSON dont la longueur dépend de la requête (fixture) ────────────────
function lineAround(coords) {
  return coords.map(([lon, lat], i) => [lon, lat, 10 + i]);
}
function fakeOrsResponse(url, body, { detour = 1.3 } = {}) {
  let coordinates;
  let meters;
  if (body.options?.round_trip) {
    meters = body.options.round_trip.length * 1.2; // ORS surestime la longueur demandée
    coordinates = [[12.568, 55.676], [12.6, 55.7], [12.568, 55.676]];
  } else {
    let km = 0;
    for (let i = 1; i < body.coordinates.length; i++) {
      km += haversineKm({ lon: body.coordinates[i - 1][0], lat: body.coordinates[i - 1][1] }, { lon: body.coordinates[i][0], lat: body.coordinates[i][1] });
    }
    meters = km * 1000 * detour;
    coordinates = body.coordinates;
  }
  const json = { features: [{ geometry: { coordinates: lineAround(coordinates) }, properties: { summary: { distance: meters }, ascent: 120 } }] };
  return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(json) };
}

describe('génération de boucles (ORS simulé)', () => {
  const calls = [];
  beforeEach(() => { process.env.ORS_API_KEY = 'test-key'; calls.length = 0; });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.ORS_API_KEY; });

  const stubFetch = (impl) => vi.stubGlobal('fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    return impl(url, body);
  });

  it('utilise le profil du sport dans l\'URL et round_trip sous le seuil', async () => {
    stubFetch((url, body) => fakeOrsResponse(url, body));
    const { candidates, method } = await fetchLoopCandidates(START, 40, 2, { sport: 'trail' });
    expect(method).toBe('round_trip');
    expect(candidates).toHaveLength(2);
    expect(calls.every((c) => c.url.includes('/foot-hiking/geojson'))).toBe(true);
    expect(calls.every((c) => c.body.options.round_trip.length <= 100_000)).toBe(true);
    expect(candidates[0].ascentM).toBe(120);
  });

  it('ne demande jamais plus de 100 km à round_trip, même sur la seconde passe', async () => {
    stubFetch((url, body) => fakeOrsResponse(url, body));
    await fetchRoundTripCandidates(START, 160, 2);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.body.options.round_trip.length <= 100_000)).toBe(true);
  });

  it('garde le profil route par défaut de fetchRoundTripCandidates (compatibilité)', async () => {
    stubFetch((url, body) => fakeOrsResponse(url, body));
    await fetchRoundTripCandidates(START, 50, 1);
    expect(calls[0].url).toContain('/cycling-road/geojson');
  });

  it('au-delà du seuil, construit la boucle par points de passage (directions, sans round_trip)', async () => {
    stubFetch((url, body) => fakeOrsResponse(url, body, { detour: 1.3 }));
    const { candidates, method } = await fetchLoopCandidates(START, 200, 4, { sport: 'gravel' });
    expect(method).toBe('waypoints');
    expect(candidates).toHaveLength(4);
    expect(calls).toHaveLength(4); // détour 1,3 = hypothèse de départ : un seul appel par candidat
    for (const c of calls) {
      expect(c.url).toContain('/cycling-regular/geojson');
      expect(c.body.options).toBeUndefined();
      expect(c.body.coordinates).toHaveLength(5);
      expect(c.body.coordinates[0]).toEqual(c.body.coordinates[4]);
    }
    // 4 directions différentes
    expect(new Set(calls.map((c) => c.body.coordinates[2].join(','))).size).toBe(4);
    expect(Math.abs(candidates[0].distanceKm / 200 - 1)).toBeLessThan(0.02);
  });

  it('corrige la distance en seconde passe quand le détour réel diffère de l\'estimation', async () => {
    stubFetch((url, body) => fakeOrsResponse(url, body, { detour: 1.5 }));
    const { candidates } = await fetchLoopCandidates(START, 200, 2, { sport: 'road' });
    expect(calls).toHaveLength(4); // 2 candidats x 2 passes
    for (const c of candidates) expect(Math.abs(c.distanceKm / 200 - 1)).toBeLessThan(0.02);
  });

  it('quota (429) : message de code QUOTA et aucune nouvelle tentative', async () => {
    stubFetch(() => ({ ok: false, status: 429, headers: { get: (h) => (h === 'retry-after' ? '120' : null) }, text: async () => JSON.stringify({ error: { message: 'Rate limit exceeded' } }) }));
    await expect(fetchLoopCandidates(START, 50, 4, { sport: 'road' })).rejects.toMatchObject({ code: 'QUOTA', retryAfterSec: 120 });
    expect(calls).toHaveLength(4); // un appel par candidat, pas de seconde passe ni de retry
  });

  it('quota sur une partie des candidats : les autres sont conservés', async () => {
    let n = 0;
    stubFetch((url, body) => {
      n += 1;
      if (n % 2 === 0) return { ok: false, status: 429, headers: { get: () => null }, text: async () => '{}' };
      return fakeOrsResponse(url, body);
    });
    const { candidates, errorCodes } = await fetchLoopCandidates(START, 50, 4, { sport: 'road' });
    expect(candidates).toHaveLength(2);
    expect(errorCodes).toEqual(['QUOTA', 'QUOTA']);
  });

  it('clé refusée (401) : code AUTH ; clé absente : NO_KEY sans appel réseau', async () => {
    stubFetch(() => ({ ok: false, status: 401, headers: { get: () => null }, text: async () => '{}' }));
    await expect(fetchLoopCandidates(START, 50, 2)).rejects.toMatchObject({ code: 'AUTH' });
    delete process.env.ORS_API_KEY;
    calls.length = 0;
    await expect(fetchLoopCandidates(START, 50, 2)).rejects.toMatchObject({ code: 'NO_KEY' });
    expect(calls).toHaveLength(0);
  });
});
