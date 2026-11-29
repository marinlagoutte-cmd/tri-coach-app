// lib/routes/providers/shared.js — briques communes aux fournisseurs de routage (ORS, BRouter, démonstration).

export class RouteError extends Error {
  /** @param {string} message en français, affiché tel quel à l'athlète ; code : NO_PROVIDER | AUTH | QUOTA | NOT_ROUTABLE | TOO_FAR | TIMEOUT | UPSTREAM */
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const HTTP_STATUS_FOR_CODE = { NO_PROVIDER: 503, AUTH: 502, QUOTA: 429, NOT_ROUTABLE: 422, TOO_FAR: 422, TIMEOUT: 504, UPSTREAM: 502 };

/** fetch avec délai maximum ; un dépassement devient une RouteError TIMEOUT. */
export async function fetchWithTimeout(fetchFn, url, options = {}, timeoutMs = 15000) {
  try {
    return await fetchFn(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new RouteError('Le service de routage met trop de temps à répondre. Réessaie dans un instant.', 'TIMEOUT', 504);
    throw new RouteError('Le service de routage est injoignable. Réessaie dans un instant.', 'UPSTREAM', 502);
  }
}

// Surfaces regroupées en 5 catégories lisibles (même vocabulaire quel que soit le fournisseur).
export const SURFACE_LABELS = { paved: 'Revêtu', cobble: 'Pavés', gravel: 'Gravier', natural: 'Terre et sentier', unknown: 'Inconnu' };
// ORS extra_info « surface » : 0 inconnu, 1 revêtu, 2 non revêtu, 3 asphalte, 4 béton, 5 pavés, 6 métal, 7 bois,
// 8 gravier compacté, 9 gravier fin, 10 gravier, 11 terre, 12 sol, 13 glace, 14 pavés plats, 15 sable, 16 copeaux, 17 herbe, 18 dalles-gazon.
const ORS_SURFACE = { 1: 'paved', 3: 'paved', 4: 'paved', 6: 'paved', 14: 'paved', 5: 'cobble', 8: 'gravel', 9: 'gravel', 10: 'gravel', 2: 'natural', 7: 'natural', 11: 'natural', 12: 'natural', 13: 'natural', 15: 'natural', 16: 'natural', 17: 'natural', 18: 'natural' };
export const orsSurfaceCategory = (v) => ORS_SURFACE[v] || 'unknown';
// Valeurs OSM « surface=* » (BRouter les renvoie dans WayTags).
const OSM_SURFACE = {
  asphalt: 'paved', paved: 'paved', concrete: 'paved', 'concrete:plates': 'paved', 'concrete:lanes': 'paved', paving_stones: 'paved', metal: 'paved',
  sett: 'cobble', cobblestone: 'cobble', unhewn_cobblestone: 'cobble',
  compacted: 'gravel', fine_gravel: 'gravel', gravel: 'gravel', pebblestone: 'gravel',
  unpaved: 'natural', dirt: 'natural', earth: 'natural', ground: 'natural', grass: 'natural', sand: 'natural', mud: 'natural', wood: 'natural', woodchips: 'natural', rock: 'natural', ice: 'natural', snow: 'natural',
};
export const osmSurfaceCategory = (v) => OSM_SURFACE[v] || 'unknown';

// Pentes ORS extra_info « steepness » : de −5 (descente > 16 %) à +5 (montée > 16 %).
export const SLOPE_LABELS = { 'down-steep': 'Descente > 7 %', down: 'Descente 1–7 %', flat: 'Plat (± 1 %)', up: 'Montée 1–7 %', 'up-steep': 'Montée 7–10 %', 'up-very': 'Montée > 10 %' };
export function orsSlopeCategory(v) {
  if (v <= -3) return 'down-steep';
  if (v < 0) return 'down';
  if (v === 0) return 'flat';
  if (v <= 2) return 'up';
  if (v === 3) return 'up-steep';
  return 'up-very';
}

/** Additionne des [{ id, km }] par id et renvoie [{ id, label, km, pct }] triés par km décroissants (undefined si vide). */
export function aggregateKm(items, labels) {
  const sums = new Map();
  for (const it of items) if (it.km > 0) sums.set(it.id, (sums.get(it.id) || 0) + it.km);
  const total = [...sums.values()].reduce((a, b) => a + b, 0);
  if (!(total > 0)) return undefined;
  return [...sums.entries()]
    .map(([id, km]) => ({ id, label: labels[id] || id, km: Math.round(km * 100) / 100, pct: Math.round((km / total) * 1000) / 10 }))
    .sort((a, b) => b.km - a.km);
}

// Cache mémoire court (même tronçon demandé plusieurs fois : économise le quota ORS de 2 000 requêtes/jour).
// shortcut: cache par instance serverless (pas partagé, vidé à chaque démarrage à froid) ; suffisant tant qu'un seul athlète s'en sert.
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 100;
const cache = new Map();
export function memoize(key, fn, now = Date.now()) {
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.promise;
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  const promise = fn();
  cache.set(key, { at: now, promise });
  promise.catch(() => { if (cache.get(key)?.promise === promise) cache.delete(key); });
  return promise;
}
export const clearRouteCache = () => cache.clear();
