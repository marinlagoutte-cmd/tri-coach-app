// lib/stair.js
//
// Séances d'escalier (Technogym Climb Excite Live), publiées sur Strava en saisie manuelle :
// durée + dénivelé, ni distance ni FC ni puissance (celles-ci sont dans la description).
// Discipline canonique de l'app : 'ESCALIER' (libellé court 'STAIR', voir lib/workouts.js).
import { stravaSportToDiscipline } from './stravaClient';

export const STAIR_SPORT = 'StairStepper';
// Convention : 1 étage = 3 m de D+ (le D+ Strava vient de étages × 3 m) ; hypothèse, d'où le « ≈ » à l'affichage.
export const METERS_PER_FLOOR = 3;

export const isStairSport = (sportType) => stravaSportToDiscipline(sportType) === 'ESCALIER';

/**
 * Activité Strava d'escalier. Reconnue au sport_type (« StairStepper ») ET au nom : l'activité
 * 21228881452 (« Stair-Stepper », 633 m, sans distance) est lue « TrailRun » par le connecteur Strava,
 * et une séance sans distance ne peut pas être une sortie de trail.
 * shortcut: heuristique de nom, à retirer si l'API Strava renvoie toujours StairStepper.
 */
export function isStairActivity(act) {
  if (isStairSport(act?.sport_type || act?.type)) return true;
  return /stair[\s-]?stepper|escalier/i.test(String(act?.name || '')) && !(Number(act?.distance_m ?? act?.distance) > 0);
}

/** Même activité avec sport_type « StairStepper » si c'en est une (à l'import et au chargement). */
export const normalizeStairActivity = (act) => (act && act.sport_type !== STAIR_SPORT && isStairActivity(act) ? { ...act, sport_type: STAIR_SPORT } : act);

/** Titre d'une séance PRÉVUE d'escalier (plan v16 : « C10 · Escalier D+ (Technogym Climb) »). Ni « escaliers » (pluriel) ni « Escalier du Sacré-Cœur » (en extérieur). */
export const isStairTitle = (title) => /\bescalier\b(?!\s+(?:du|de|des|d['’]))|\bstair[\s-]?(?:stepper|master)\b|technogym/i.test(String(title || ''));

/** Nombre d'étages équivalent à un dénivelé en mètres (entier, ≈). */
export const stairFloors = (elevationM) => Math.round((Number(elevationM) || 0) / METERS_PER_FLOOR);

/** « 47 min » ou « 1h05 » (minutes entières, comme Strava : 47 min 44 s → 47 min). */
export function formatStairDuration(seconds) {
  const min = Math.floor((Number(seconds) || 0) / 60);
  return min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}` : `${min} min`;
}

/** « Escalier · 47 min · 633 m D+ · ≈ 211 étages » (parties absentes omises). */
export function formatStairSummary(act) {
  const dplus = Math.round(Number(act?.total_elevation_m) || 0);
  const floors = stairFloors(dplus);
  return [
    'Escalier',
    Number(act?.moving_time_s) >= 60 && formatStairDuration(act.moving_time_s),
    dplus > 0 && `${dplus} m D+`,
    floors > 0 && `≈ ${floors} ${floors > 1 ? 'étages' : 'étage'}`,
  ].filter(Boolean).join(' · ');
}
