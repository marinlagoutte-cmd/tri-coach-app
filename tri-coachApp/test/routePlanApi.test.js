import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Le garde (auth Supabase + limite) est hors sujet ici.
vi.mock('../lib/aiGuard', () => ({ guardAiRoute: async () => ({ allowed: true, status: 200, message: null }) }));

import handler from '../pages/api/plan-route';

const START = { startLat: 55.676, startLon: 12.568 };

function orsBody(coordinates, meters) {
  return { features: [{ geometry: { coordinates: coordinates.map(([lon, lat], i) => [lon, lat, 8 + (i % 5)]) }, properties: { summary: { distance: meters }, ascent: 85 } }] };
}
// Boucle d'environ 30 km (rectangle) échantillonnée finement.
function loop() {
  const pts = [];
  for (let i = 0; i <= 60; i++) pts.push([12.5 + i * 0.002, 55.7]);
  for (let i = 1; i <= 60; i++) pts.push([12.62, 55.7 - i * 0.001]);
  for (let i = 1; i <= 60; i++) pts.push([12.62 - i * 0.002, 55.64]);
  for (let i = 1; i <= 60; i++) pts.push([12.5, 55.64 + i * 0.001]);
  return pts;
}
function openMeteo(url) {
  const n = (url.match(/latitude=([^&]+)/)?.[1].split('%2C').length) || 1;
  const time = Array.from({ length: 48 }, (_, h) => new Date(Date.now() + (h - 1) * 3600_000).toISOString().slice(0, 16));
  const one = { hourly: { time, wind_speed_10m: time.map(() => 18), wind_direction_10m: time.map(() => 270), wind_gusts_10m: time.map(() => 30), precipitation: time.map(() => 0), precipitation_probability: time.map(() => 0) } };
  return n > 1 ? Array.from({ length: n }, () => one) : one;
}

let urls;
function stubNetwork({ ors, overpass, meteo } = {}) {
  vi.stubGlobal('fetch', async (url) => {
    const u = String(url);
    urls.push(u);
    if (u.includes('openrouteservice')) return ors ? ors() : { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(orsBody(loop(), 30_000)) };
    if (u.includes('overpass')) return overpass ? overpass() : { ok: true, status: 200, json: async () => ({ elements: [{ type: 'way', geometry: [{ lat: 55.7, lon: 12.5 }, { lat: 55.7, lon: 12.56 }] }] }) };
    if (u.includes('open-meteo')) return meteo ? meteo() : { ok: true, json: async () => openMeteo(decodeURIComponent(u).replace(/,/g, '%2C')) };
    throw new Error(`appel réseau inattendu : ${u}`);
  });
}

async function call(body) {
  const res = { statusCode: 0, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method: 'POST', headers: {}, body }, res);
  return res;
}

beforeEach(() => { process.env.ORS_API_KEY = 'test-key'; urls = []; });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.ORS_API_KEY; });

describe('POST /api/plan-route', () => {
  it('vélo : candidats avec vent et % balisé, sans GPX serveur, sans Strava ni IA', async () => {
    stubNetwork();
    const res = await call({ ...START, sport: 'road', distanceKm: 30, avgSpeedKmh: 28, departure: new Date().toISOString() });
    expect(res.statusCode).toBe(200);
    expect(res.body.method).toBe('round_trip');
    expect(res.body.windRelevant).toBe(true);
    expect(res.body.candidates).toHaveLength(4);
    const c = res.body.candidates[0];
    expect(c.wind.samples.length).toBeGreaterThan(5);
    expect(c.wind.distTailKm + c.wind.distHeadKm + c.wind.distCrossKm).toBeGreaterThan(20);
    expect(c.osmCoverage).toBeGreaterThan(0.1);
    expect(c.osmCoverage).toBeLessThan(0.6);
    expect(c.ascentM).toBe(85);
    expect(c.gpx).toBeUndefined();
    expect(Object.keys(res.body)).not.toContain('stravaAvailable');
    expect(Object.keys(res.body)).not.toContain('strategyNote');
    // Aucune donnée Strava, aucun appel IA.
    expect(urls.some((u) => /strava|generativelanguage|groq|mistral|anthropic/i.test(u))).toBe(false);
    expect(urls.some((u) => u.includes('/cycling-road/'))).toBe(true);
  });

  it('trail : profil foot-hiking, relations route=hiking, aucun appel vent', async () => {
    stubNetwork();
    const res = await call({ ...START, sport: 'trail', distanceKm: 20 });
    expect(res.statusCode).toBe(200);
    expect(res.body.windRelevant).toBe(false);
    expect(res.body.candidates.every((c) => c.wind === null)).toBe(true);
    expect(urls.some((u) => u.includes('open-meteo'))).toBe(false);
    expect(urls.some((u) => u.includes('/foot-hiking/'))).toBe(true);
    expect(urls.filter((u) => u.includes('overpass'))).toHaveLength(1);
  });

  it('au-delà de ~161 km : boucle par points de passage, signalée dans la réponse', async () => {
    stubNetwork();
    const res = await call({ ...START, sport: 'road', distanceKm: 200 });
    expect(res.statusCode).toBe(200);
    expect(res.body.method).toBe('waypoints');
  });

  it('Overpass en panne : la génération continue, % balisé masqué et signalé', async () => {
    stubNetwork({ overpass: () => ({ ok: false, status: 504 }) });
    const res = await call({ ...START, sport: 'run', distanceKm: 10 });
    expect(res.statusCode).toBe(200);
    expect(res.body.osmAvailable).toBe(false);
    expect(res.body.candidates.every((c) => c.osmCoverage === null)).toBe(true);
    expect(res.body.warnings.join(' ')).toMatch(/balisés/);
  });

  it('Open-Meteo en panne : candidats renvoyés sans vent, avec un avertissement', async () => {
    stubNetwork({ meteo: () => ({ ok: false, status: 500 }) });
    const res = await call({ ...START, sport: 'gravel', distanceKm: 30 });
    expect(res.statusCode).toBe(200);
    expect(res.body.candidates.every((c) => c.wind === null)).toBe(true);
    expect(res.body.warnings.join(' ')).toMatch(/vent/i);
  });

  it('quota ORS : 429 avec un message clair, sans nouvelle tentative', async () => {
    stubNetwork({ ors: () => ({ ok: false, status: 429, headers: { get: () => null }, text: async () => '{}' }) });
    const res = await call({ ...START, sport: 'road', distanceKm: 30 });
    expect(res.statusCode).toBe(429);
    expect(res.body.error).toMatch(/40 requêtes par minute/);
    expect(res.body.error).toMatch(/2 000 par jour/);
    expect(urls.filter((u) => u.includes('openrouteservice'))).toHaveLength(4);
  });

  it('valide le sport et les bornes de distance du sport', async () => {
    stubNetwork();
    expect((await call({ ...START, sport: 'curling', distanceKm: 30 })).statusCode).toBe(400);
    expect((await call({ ...START, sport: 'run', distanceKm: 100 })).statusCode).toBe(400);
    expect((await call({ ...START, sport: 'road', distanceKm: 3 })).statusCode).toBe(400);
    expect((await call({ sport: 'road', distanceKm: 30 })).statusCode).toBe(400);
    expect(urls).toHaveLength(0);
  });
});
