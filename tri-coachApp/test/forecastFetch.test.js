import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchForecastPoints, clearForecastCache } from '../lib/forecastFetch';

const NOW = Date.UTC(2026, 10, 29, 10, 40);

// Réponse Open-Meteo minutely_15 pour un point : 10 étapes de 15 min à partir de 10:30.
function raw(rainMm = 0) {
  const t0 = Date.UTC(2026, 10, 29, 10, 30) / 1000;
  const time = Array.from({ length: 10 }, (_, i) => t0 + i * 900);
  const fill = (v) => time.map(() => v);
  return { minutely_15: { time, precipitation: fill(rainMm), wind_speed_10m: fill(12), wind_direction_10m: fill(200), wind_gusts_10m: fill(25) } };
}

// Faux fetch : un objet par position (tableau si plusieurs), comme Open-Meteo.
function fakeFetch(handler) {
  return vi.fn(async (url) => {
    const q = new URL(url).searchParams;
    const n = q.get('latitude').split(',').length;
    const out = handler(q, n);
    if (out.status) return { ok: false, status: out.status, json: async () => ({ error: true }) };
    const list = Array.from({ length: n }, () => raw(out.rain ?? 0));
    return { ok: true, status: 200, json: async () => (n === 1 ? list[0] : list) };
  });
}

const bordeaux = (n) => Array.from({ length: n }, (_, i) => ({ lat: 44.8 + i * 0.1, lon: -0.6 }));

beforeEach(() => clearForecastCache());

describe('forecastFetch', () => {
  it('regroupe les points en une requête par modèle et fenêtre 8 étapes de 15 min', async () => {
    const f = fakeFetch(() => ({ rain: 0.2 }));
    const { series, models } = await fetchForecastPoints(bordeaux(10), '2h', { now: NOW, fetchImpl: f });
    expect(f).toHaveBeenCalledTimes(1);
    const q = new URL(f.mock.calls[0][0]).searchParams;
    expect(q.get('models')).toBe('meteofrance_arome_france_hd');
    expect(q.get('minutely_15')).toContain('precipitation');
    expect(q.get('latitude').split(',')).toHaveLength(10);
    expect(series).toHaveLength(10);
    expect(series[0]).toHaveLength(8);
    expect(series[0][0].rate).toBeCloseTo(0.8); // 0,2 mm / 15 min = 0,8 mm/h
    expect(models.map((m) => m.id)).toEqual(['meteofrance_arome_france_hd']);
  });

  it('découpe les gros lots (≤ 50 points) et sépare les modèles', async () => {
    const f = fakeFetch(() => ({}));
    const pts = [...bordeaux(60), { lat: 55.68, lon: 12.57 }]; // 60 en France + Copenhague
    await fetchForecastPoints(pts, '2h', { now: NOW, fetchImpl: f });
    const calls = f.mock.calls.map((c) => new URL(c[0]).searchParams);
    expect(calls).toHaveLength(3); // 50 + 10 AROME, 1 ICON-D2
    expect(calls.map((q) => q.get('models')).sort()).toEqual(['icon_d2', 'meteofrance_arome_france_hd', 'meteofrance_arome_france_hd']);
    expect(Math.max(...calls.map((q) => q.get('latitude').split(',').length))).toBeLessThanOrEqual(50);
  });

  it('cache mémoire : un second appel identique ne touche pas le réseau, ni après expiration à tort', async () => {
    const f = fakeFetch(() => ({}));
    await fetchForecastPoints(bordeaux(4), '2h', { now: NOW, fetchImpl: f });
    await fetchForecastPoints(bordeaux(4), '2h', { now: NOW + 60e3, fetchImpl: f });
    expect(f).toHaveBeenCalledTimes(1);
    await fetchForecastPoints(bordeaux(4), '2h', { now: NOW + 6 * 60e3, fetchImpl: f }); // TTL 5 min en 2 h
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('chaque appelant choisit la fraîcheur exigée (ttlMs) sur le même cache', async () => {
    const f = fakeFetch(() => ({}));
    await fetchForecastPoints(bordeaux(3), '2h', { now: NOW, fetchImpl: f });
    // 20 min plus tard : trop vieux pour le TTL par défaut (5 min) mais accepté pour la grille (30 min)
    await fetchForecastPoints(bordeaux(3), '2h', { now: NOW + 20 * 60e3, fetchImpl: f, ttlMs: 30 * 60e3 });
    expect(f).toHaveBeenCalledTimes(1);
    await fetchForecastPoints(bordeaux(3), '2h', { now: NOW + 20 * 60e3, fetchImpl: f });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('ne redemande que les points manquants', async () => {
    const f = fakeFetch(() => ({}));
    await fetchForecastPoints(bordeaux(4), '2h', { now: NOW, fetchImpl: f });
    await fetchForecastPoints(bordeaux(6), '2h', { now: NOW, fetchImpl: f });
    const q = new URL(f.mock.calls[1][0]).searchParams;
    expect(q.get('latitude').split(',')).toHaveLength(2);
  });

  it('modèle haute résolution refusé : retente avec le modèle automatique et le signale', async () => {
    const f = fakeFetch((q) => (q.get('models') ? { status: 400 } : { rain: 0 }));
    const { models } = await fetchForecastPoints(bordeaux(2), '2h', { now: NOW, fetchImpl: f });
    expect(f).toHaveBeenCalledTimes(2);
    expect(models.map((m) => m.id)).toEqual([null]);
  });

  it('quota dépassé : erreur affichable, sans retenter', async () => {
    const f = fakeFetch(() => ({ status: 429 }));
    await expect(fetchForecastPoints(bordeaux(2), '24h', { now: NOW, fetchImpl: f })).rejects.toThrow(/Quota/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('erreur réseau : message en français pour le composant ; annulation transmise telle quelle', async () => {
    const f = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(fetchForecastPoints(bordeaux(1), '24h', { now: NOW, fetchImpl: f })).rejects.toThrow(/Réseau indisponible/);
    const abort = vi.fn(async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); });
    await expect(fetchForecastPoints(bordeaux(1), '24h', { now: NOW, fetchImpl: abort })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
