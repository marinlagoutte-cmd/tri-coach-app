// lib/forecastFetch.js — réseau + cache mémoire de la vue « Vent & pluie » (Open-Meteo, sans clé).
// Un point = un appel facturé au quota gratuit (600/min, 5 000/h, 10 000/j) : on regroupe les points
// en requêtes multi-positions (≤ 50), on garde chaque point en cache quelques minutes, et on ne
// redemande que ce qui manque. Les calculs sont dans lib/forecast.js.
import { MODES, MODELS, pickModel, buildParams, normalizeSeries, windowSteps, alignSeries } from './forecast';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const BATCH = 50;
const CACHE_MAX = 600;

const cache = new Map(); // `${mode}|${lat}|${lon}` -> { at, steps, model }

const cacheKey = (mode, p) => `${mode}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}`;

export function clearForecastCache() {
  cache.clear();
}

function remember(key, entry) {
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); // le plus ancien d'abord
}

async function requestBatch(points, mode, model, { signal, fetchImpl }) {
  const url = `${FORECAST_URL}?${new URLSearchParams(buildParams(points, mode, model)).toString()}`;
  let res;
  try {
    res = await fetchImpl(url, { signal });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new Error('Réseau indisponible : impossible de charger la prévision.');
  }
  if (res.status === 429) throw new Error('Quota Open-Meteo atteint : réessaie dans quelques minutes.');
  if (!res.ok) {
    // Point hors du domaine du modèle haute résolution : on retente avec le modèle automatique.
    if (model?.id) return requestBatch(points, mode, MODELS.auto, { signal, fetchImpl });
    throw new Error('Prévision indisponible pour le moment.');
  }
  const data = await res.json();
  const list = Array.isArray(data) ? data : [data];
  return list.map((raw) => ({ steps: normalizeSeries(raw, mode), model }));
}

/**
 * Prévision (étapes fenêtrées à partir de maintenant) pour une liste de points.
 * @param {Array<{lat:number, lon:number}>} points
 * @param {'24h'|'2h'} mode
 * @param {{signal?:AbortSignal, now?:number, ttlMs?:number}} [opts] ttlMs : âge maximal d'un point en cache (défaut : MODES[mode].ttlMs)
 * @returns {Promise<{series: Array<Array>, models: Array<{id:string|null,label:string}>}>}
 *   `series[i]` correspond à `points[i]` ; `models` = modèles réellement utilisés.
 * @throws Error au message affichable (réseau, quota)
 */
export async function fetchForecastPoints(points, mode, { signal, now = Date.now(), fetchImpl = fetch, ttlMs } = {}) {
  const ttl = ttlMs ?? MODES[mode].ttlMs; // chaque appelant choisit la fraîcheur qu'il exige du cache
  const entries = new Array(points.length);
  const missing = new Map(); // id du modèle -> [{ i, p }]
  const modelOf = new Map();
  points.forEach((p, i) => {
    const hit = cache.get(cacheKey(mode, p));
    if (hit && now - hit.at < ttl) {
      entries[i] = hit;
      return;
    }
    const model = pickModel(p.lat, p.lon);
    modelOf.set(model.id, model);
    if (!missing.has(model.id)) missing.set(model.id, []);
    missing.get(model.id).push({ i, p });
  });

  const jobs = [];
  for (const [modelId, items] of missing) {
    for (let k = 0; k < items.length; k += BATCH) {
      const chunk = items.slice(k, k + BATCH);
      jobs.push(
        requestBatch(chunk.map((c) => c.p), mode, modelOf.get(modelId), { signal, fetchImpl }).then((rows) => {
          chunk.forEach((c, n) => {
            const row = rows[n];
            if (!row) throw new Error('Prévision incomplète.');
            const entry = { at: now, steps: row.steps, model: row.model };
            entries[c.i] = entry;
            remember(cacheKey(mode, c.p), entry);
          });
        })
      );
    }
  }
  await Promise.all(jobs);

  const used = new Map();
  entries.forEach((e) => used.set(e.model.id, e.model));
  return {
    series: alignSeries(entries.map((e) => windowSteps(e.steps, mode, now))),
    models: [...used.values()],
  };
}
