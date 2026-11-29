// lib/routes/sports.js — sports du créateur de traces : profil de routage et estimation du temps.
// Aucun appel réseau ici (module pur, utilisé côté serveur ET côté client).

// Profils : ORS = nom exact de l'API directions ; BRouter = profil de l'instance auto-hébergée
// (surchargeable par BROUTER_PROFILE_<SPORT>, voir ROUTING_SETUP.md).
export const SPORTS = [
  { id: 'road', label: 'Vélo route', kind: 'bike', ors: 'cycling-road', brouter: 'fastbike' },
  // shortcut: ORS n'a pas de vrai profil gravel, « cycling-regular » peut passer par du bitume ou des chemins
  // impraticables ; BRouter (profil « gravel ») règle le problème. À revoir si une instance BRouter est déployée.
  { id: 'gravel', label: 'Gravel', kind: 'bike', ors: 'cycling-regular', brouter: 'gravel' },
  { id: 'mtb', label: 'VTT', kind: 'bike', ors: 'cycling-mountain', brouter: 'mtb' },
  { id: 'run', label: 'Course à pied', kind: 'foot', ors: 'foot-walking', brouter: 'hiking-beta' },
  { id: 'trail', label: 'Trail', kind: 'foot', ors: 'foot-hiking', brouter: 'hiking-mountain' },
];

export const SPORT_IDS = SPORTS.map((s) => s.id);

export function sportById(id) {
  return SPORTS.find((s) => s.id === id) || null;
}

/** Profil de routage d'un sport pour un fournisseur ('ors' | 'brouter'). null si le sport est inconnu. */
export function profileForSport(sportId, provider = 'ors', env = {}) {
  const sport = sportById(sportId);
  if (!sport) return null;
  if (provider === 'brouter') return env[`BROUTER_PROFILE_${sport.id.toUpperCase()}`] || sport.brouter;
  return sport.ors;
}

// Repères de temps, tous affichés et modifiables dans l'écran (aucune valeur cachée).
//  vélo : vitesse moyenne (km/h), montées comprises ; course : allure (s/km) ;
//  trail : allure sur le plat (s/km) + vitesse de montée (m de D+ par heure) ajoutée au temps.
// 800 m/h ≈ règle du « km-effort » (100 m de D+ = 1 km) à 7'/km (≈ 860 m/h), arrondie.
export const DEFAULT_TIME_PARAMS = {
  road: { speedKmh: 25 },
  gravel: { speedKmh: 20 },
  mtb: { speedKmh: 15 },
  run: { paceSecPerKm: 330 },
  trail: { paceSecPerKm: 420, climbMPerH: 800 },
};

/** Paramètres de temps effectifs d'un sport : défauts surchargés par les réglages valides de l'athlète. */
export function timeParams(sportId, overrides = {}) {
  const base = DEFAULT_TIME_PARAMS[sportId] || {};
  const out = { ...base };
  const o = overrides?.[sportId] || {};
  for (const k of Object.keys(base)) if (Number.isFinite(o[k]) && o[k] > 0) out[k] = o[k];
  return out;
}

/** Temps estimé en secondes (null si distance inconnue ou sport inconnu). */
export function estimateDurationS({ sport, distanceKm, ascentM }, params) {
  const sp = sportById(sport);
  if (!sp || !Number.isFinite(distanceKm) || distanceKm < 0) return null;
  const p = params || timeParams(sport);
  if (sp.kind === 'bike') return Math.round((distanceKm / p.speedKmh) * 3600);
  let s = distanceKm * p.paceSecPerKm;
  if (p.climbMPerH && Number.isFinite(ascentM) && ascentM > 0) s += (ascentM / p.climbMPerH) * 3600;
  return Math.round(s);
}

/** 3725 → « 1h02 » ; moins d'une heure → « 45 min ». */
export function formatDuration(totalS) {
  if (!Number.isFinite(totalS)) return '—';
  const min = Math.round(totalS / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
}

/** 330 → « 5'30 ». */
export function formatPace(secPerKm) {
  if (!Number.isFinite(secPerKm)) return '—';
  const m = Math.floor(secPerKm / 60);
  return `${m}'${String(Math.round(secPerKm - m * 60)).padStart(2, '0')}`;
}
