// lib/trainerElevation.js
//
// D+ des séances sur tapis. Strava met `total_elevation_gain` à 0 pour une sortie « tapis » (trainer)
// même quand la montre a enregistré l'inclinaison dans le flux d'altitude ; sa page Progression, elle,
// compte ce dénivelé. Sans correctif, Tri-Coach affichait 0 m là où Strava en comptait ~700 m
// (27/11 et 1/12/2026). On déduit donc le D+ du flux d'altitude à la réception de la séance.
import { fetchStravaActivityStreams } from './strava';

const TREADMILL_SPORTS = new Set(['Run', 'TrailRun', 'VirtualRun', 'Walk', 'Hike']);
// Sous cette amplitude, l'altitude n'est que du bruit de baromètre (tapis à plat) : D+ = 0.
const MIN_RANGE_M = 10;
// Au plus 20 flux lus par import en masse, pour ménager le quota Strava (voir lib/stravaSync.js).
export const MAX_TRAINER_LOOKUPS = 20;

/**
 * D+ d'un flux d'altitude : somme des montées, en mètres entiers. Sur tapis la courbe est une rampe
 * lisse (pas de lissage nécessaire) : 707 m le 1/12/2026, comme sur la page Progression de Strava.
 * shortcut: pas de lissage ni de seuil par pas — à ajouter si on l'applique un jour à de l'altitude GPS.
 */
export function altitudeGainM(altitude) {
  const a = (Array.isArray(altitude) ? altitude : []).filter(Number.isFinite);
  if (a.length < 2) return 0;
  let min = a[0];
  let max = a[0];
  let gain = 0;
  for (let i = 1; i < a.length; i += 1) {
    if (a[i] < min) min = a[i];
    if (a[i] > max) max = a[i];
    if (a[i] > a[i - 1]) gain += a[i] - a[i - 1];
  }
  return max - min < MIN_RANGE_M ? 0 : Math.round(gain);
}

/** Sortie sur tapis dont Strava annonce 0 m de D+ : le flux d'altitude peut en contenir. */
export const needsTrainerElevation = (raw) =>
  raw?.trainer === true && TREADMILL_SPORTS.has(raw.sport_type || raw.type) && !(Number(raw.total_elevation_gain) > 0);

/**
 * Renvoie `row` avec le D+ déduit de l'altitude si la séance en a besoin, `row` inchangée sinon.
 * Le flux lui-même n'est pas conservé (une seule valeur en sort) et un échec de lecture ne bloque
 * jamais l'enregistrement de la séance.
 */
export async function withTrainerElevation(accessToken, raw, row, fetchStreams = fetchStravaActivityStreams) {
  if (!needsTrainerElevation(raw)) return row;
  try {
    const streams = await fetchStreams(accessToken, raw.id);
    const gain = altitudeGainM(streams?.altitude?.data);
    return gain > 0 ? { ...row, total_elevation_m: gain } : row;
  } catch (err) {
    console.error('[trainerElevation] flux d\'altitude indisponible:', { activityId: raw.id, message: err?.message });
    return row;
  }
}
