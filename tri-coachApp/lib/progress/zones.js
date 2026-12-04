// lib/progress/zones.js — temps passé dans chaque zone sur une période (carte « Zones » de
// Progression, 28/11/2026, d'après Strava Training Zones). Calcul honnête : si la sortie a un
// flux (streams Strava mis en cache quand l'athlète a ouvert son détail), on compte le temps
// réellement passé dans chaque zone ; sinon toute la sortie va dans la zone de sa moyenne
// (méthode historique de lib/zones.js) et elle est comptée comme « estimée ».
import { STORAGE_KEYS, loadFromStorage } from '../storage';
import { STAIR_SPORT } from '../stair';
import {
  ZONE_META, RUN_SPORTS, BIKE_SPORTS, SWIM_SPORTS, zoneForValue, resolveSeedZones,
  defaultHrZones, defaultPowerZones, defaultPaceZones,
  isPlausibleHrZones, isPlausiblePowerZones, isPlausiblePaceZones,
} from '../zones';

// Couleurs de zones de la charte : dégradé Étel → forêt → terrain (facile → dur).
// Teintes claires en thème sombre pour garder ≥ 3:1 sur la carte #151719.
export const ZONE_COLORS = {
  light: ['#4F93CC', '#245F96', '#566331', '#C9855F', '#6E3D25'],
  dark: ['#A9CBE9', '#5B9BD3', '#8DA55A', '#C9855F', '#A0583A'],
};
export const zoneColor = (i, dark) => (dark ? ZONE_COLORS.dark : ZONE_COLORS.light)[i];

export const METRICS = {
  hr: { label: 'FC', unit: 'bpm', stream: 'heartrate', avg: 'average_heartrate' },
  power: { label: 'Puissance', unit: 'W', stream: 'watts', avg: 'average_watts' },
  pace: { label: 'Allure', unit: '/km', stream: 'velocity_smooth', avg: 'average_speed_ms' },
};

// Sports comptés et types de zones proposés pour chacun (natation : FC seulement).
export const ZONE_GROUPS = [
  { id: 'run', label: 'Course', sports: RUN_SPORTS, metrics: ['hr', 'pace'] },
  { id: 'bike', label: 'Vélo', sports: BIKE_SPORTS, metrics: ['hr', 'power'] },
  { id: 'swim', label: 'Natation', sports: SWIM_SPORTS, metrics: ['hr'] },
  // Escalier : FC seulement, et seulement si la sortie en a une (la saisie manuelle n'en a aucune : rien n'est compté).
  { id: 'stair', label: 'Escalier', sports: [STAIR_SPORT], metrics: ['hr'] },
];

export function sportGroupOf(act) {
  return ZONE_GROUPS.find((g) => g.sports.includes(act?.sport_type))?.id || null;
}

// Jeux de bornes : mêmes clés de stockage que l'ancien ZoneCharts.js.
export const ZONE_STORAGE = {
  hrRun: STORAGE_KEYS.hrZones,
  hrBike: STORAGE_KEYS.hrZonesBike,
  powerRun: STORAGE_KEYS.powerZones,
  powerBike: STORAGE_KEYS.powerZonesBike,
  pace: STORAGE_KEYS.paceZones,
};

export function zoneSetKey(metric, discipline) {
  if (metric === 'pace') return 'pace';
  return `${metric}${discipline === 'bike' ? 'Bike' : 'Run'}`;
}

// [valeur du profil, bornes par défaut, discipline de l'estimation auto, clé de l'estimation, test de vraisemblance]
const SEEDS = {
  hrRun: ['fcMax', defaultHrZones, 'run', 'hrZones', isPlausibleHrZones],
  hrBike: ['fcMax', defaultHrZones, 'bike', 'hrZones', isPlausibleHrZones],
  powerRun: ['ftp', defaultPowerZones, 'run', 'powerZones', isPlausiblePowerZones],
  powerBike: ['ftp', defaultPowerZones, 'bike', 'powerZones', isPlausiblePowerZones],
  pace: ['vma', defaultPaceZones, 'run', 'paceZones', isPlausiblePaceZones],
};

export function readStoredZones() {
  return Object.fromEntries(Object.entries(ZONE_STORAGE).map(([k, key]) => [k, loadFromStorage(key, null)]));
}

/**
 * Bornes en vigueur pour chaque jeu (même logique que l'ancien ZoneCharts.js).
 * Manuel : valeur enregistrée si plausible, sinon profil > estimation Strava > générique.
 * Auto : estimation Strava (`autoRun`/`autoBike` = estimateZonesFromActivities), sinon profil.
 * `sources[k]` : 'manual' | 'profile' | 'strava' | 'generic' | 'auto' | 'auto-fallback'.
 */
export function resolveZoneSets({ stored = {}, profile = {}, autoRun = null, autoBike = null, mode = 'manual' }) {
  const zones = {};
  const sources = {};
  for (const [k, [pKey, defFn, disc, estKey, plausible]] of Object.entries(SEEDS)) {
    const est = (disc === 'bike' ? autoBike : autoRun)?.[estKey] || null;
    if (mode === 'auto') {
      zones[k] = est || defFn(profile?.[pKey]);
      sources[k] = est ? 'auto' : 'auto-fallback';
    } else if (stored[k] && plausible(stored[k])) {
      zones[k] = stored[k];
      sources[k] = 'manual';
    } else {
      const seed = resolveSeedZones(profile?.[pKey], defFn, est);
      zones[k] = seed.zones;
      sources[k] = seed.source;
    }
  }
  return { zones, sources };
}

/** Bornes à appliquer à une sortie (null si ce type de zone n'a pas de sens pour ce sport). */
export function zonesForActivity(act, metric, sets) {
  const g = sportGroupOf(act);
  if (!g) return null;
  if (metric === 'hr') return g === 'bike' ? sets.hrBike : sets.hrRun; // natation : bornes FC de la course
  if (metric === 'power') return g === 'bike' ? sets.powerBike : null;
  if (metric === 'pace') return g === 'run' ? sets.pace : null;
  return null;
}

// shortcut: un trou de plus de 30 s dans le flux est traité comme une pause (pas de flux « moving »), à affiner si besoin.
const MAX_GAP_S = 30;

function sampleValue(metric, raw) {
  if (!Number.isFinite(raw)) return null;
  if (metric === 'power') return raw >= 0 ? raw : null; // 0 W = roue libre, compte en Z1
  if (raw <= 0) return null; // FC perdue ou arrêt
  return metric === 'pace' ? raw * 3.6 : raw;
}

/** Secondes par zone d'UNE sortie : { seconds: { Z1: s, … }, measured } ou null si aucune donnée. */
export function activityZoneSeconds(act, zones, metric) {
  if (!zones?.length) return null;
  const t = act?.streams?.time?.data;
  const v = act?.streams?.[METRICS[metric].stream]?.data;
  if (Array.isArray(t) && Array.isArray(v) && t.length > 1 && v.length === t.length) {
    const seconds = {};
    let total = 0;
    for (let i = 1; i < t.length; i += 1) {
      const dt = t[i] - t[i - 1];
      const x = sampleValue(metric, v[i - 1]);
      if (!(dt > 0) || dt > MAX_GAP_S || x == null) continue;
      const z = zoneForValue(zones, x);
      seconds[z.zone] = (seconds[z.zone] || 0) + dt;
      total += dt;
    }
    if (total > 0) return { seconds, measured: true };
  }
  const avg = sampleValue(metric, act?.[METRICS[metric].avg]);
  if (avg == null || !(act.moving_time_s > 0)) return null;
  return { seconds: { [zoneForValue(zones, avg).zone]: act.moving_time_s }, measured: false };
}

/** 'YYYY-MM-DD' local d'une Date (bornes de période). */
export function isoDay(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function inPeriod(act, from, to) {
  const day = String(act?.start_date_local || act?.start_date || '').slice(0, 10);
  return day >= from && day <= to;
}

/**
 * Temps par zone sur une période. `group` : 'all' | 'run' | 'bike' | 'swim'.
 * Renvoie { zones: [{ zone, label, seconds, pct }], totalSeconds, enduranceSeconds, measured, estimated,
 * contributions: { Z1: [{ act, seconds, measured }] (triées, plus gros apport d'abord) } }.
 */
export function computeZoneTime(activities, { metric = 'hr', group = 'all', sets, start, end }) {
  const from = isoDay(start);
  const to = isoDay(end);
  const byZone = Object.fromEntries(ZONE_META.map((z) => [z.zone, 0]));
  const contributions = Object.fromEntries(ZONE_META.map((z) => [z.zone, []]));
  let measured = 0;
  let estimated = 0;
  for (const act of activities || []) {
    const g = sportGroupOf(act);
    if (!g || (group !== 'all' && g !== group) || !inPeriod(act, from, to)) continue;
    const res = activityZoneSeconds(act, zonesForActivity(act, metric, sets), metric);
    if (!res) continue;
    if (res.measured) measured += 1; else estimated += 1;
    for (const [zone, s] of Object.entries(res.seconds)) {
      byZone[zone] += s;
      contributions[zone].push({ act, seconds: s, measured: res.measured });
    }
  }
  Object.values(contributions).forEach((list) => list.sort((a, b) => b.seconds - a.seconds));
  const totalSeconds = Object.values(byZone).reduce((a, b) => a + b, 0);
  return {
    zones: ZONE_META.map((z) => ({
      zone: z.zone,
      label: z.label,
      seconds: byZone[z.zone],
      pct: totalSeconds > 0 ? Math.round((byZone[z.zone] / totalSeconds) * 100) : 0,
    })),
    totalSeconds,
    enduranceSeconds: byZone.Z1 + byZone.Z2,
    measured,
    estimated,
    contributions,
  };
}

/** Sports pratiqués sur la période et types de zones qui ont des données (flux ou moyenne). */
export function zoneOptions(activities, { start, end }) {
  const from = isoDay(start);
  const to = isoDay(end);
  const has = (act, metric) => {
    const s = act.streams?.[METRICS[metric].stream]?.data;
    return (Array.isArray(s) && s.length > 1) || sampleValue(metric, act[METRICS[metric].avg]) != null;
  };
  const inRange = (activities || []).filter((a) => inPeriod(a, from, to));
  const groups = ZONE_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    metrics: g.metrics.filter((m) => inRange.some((a) => sportGroupOf(a) === g.id && has(a, m))),
  })).filter((g) => g.metrics.length);
  const all = groups.some((g) => g.metrics.includes('hr')) ? [{ id: 'all', label: 'Tous', metrics: ['hr'] }] : [];
  return [...all, ...groups];
}

/** Durée au format de l'app : « 2h05 », ou « 45 min » sous l'heure. */
export function formatHM(seconds) {
  const min = Math.round((seconds || 0) / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
}

// Les zones d'allure sont stockées en vitesse (km/h) ; conversion en m:ss /km pour l'affichage.
export function speedToPaceLabel(kmh) {
  if (!Number.isFinite(kmh) || kmh <= 0) return '-';
  const minPerKm = 60 / kmh;
  let min = Math.floor(minPerKm);
  let sec = Math.round((minPerKm - min) * 60);
  if (sec === 60) { min += 1; sec = 0; }
  return `${min}:${String(sec).padStart(2, '0')}`;
}

export function paceLabelToSpeed(label) {
  const m = String(label || '').match(/(\d+):(\d{1,2})/);
  if (!m) return null;
  const minPerKm = Number(m[1]) + Number(m[2]) / 60;
  if (!(minPerKm > 0)) return null;
  return Math.round((60 / minPerKm) * 100) / 100;
}

/** Plage lisible d'une zone : « 130–155 bpm », « < 113 bpm », « ≥ 175 bpm », « 5:10–4:40 /km ». */
export function zoneRangeLabel(zones, i, metric) {
  const z = zones?.[i];
  if (!z) return '';
  const next = zones[i + 1];
  const hi = Number.isFinite(z.max) ? z.max : next ? next.min : null;
  const pace = metric === 'pace';
  const f = (x) => (pace ? speedToPaceLabel(x) : String(Math.round(x)));
  const unit = METRICS[metric].unit;
  if (!(z.min > 0)) return hi == null ? '' : `${pace ? '>' : '<'} ${f(hi)} ${unit}`;
  if (hi == null) return `${pace ? '≤' : '≥'} ${f(z.min)} ${unit}`;
  return pace ? `${f(hi)}–${f(z.min)} ${unit}` : `${f(z.min)}–${f(hi)} ${unit}`;
}
