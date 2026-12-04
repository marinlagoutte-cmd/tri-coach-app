// lib/progress/volume.js — calculs de la carte « Volume » de l'onglet Progression (28/11/2026).
// Module pur (pas de React) : sports pratiqués, découpage de la période en barres (jours,
// semaines lundi → dimanche, mois), totaux par barre et par période, période d'avant.
// Tout vient des sorties Strava synchronisées (`strava_activities`) : rien n'est estimé.
import { stravaSportToDiscipline } from '../stravaClient';

export const SPORTS = [
  { id: 'ALL', label: 'Tout' },
  { id: 'C.A.P', label: 'Course' },
  { id: 'CYCLISME', label: 'Vélo' },
  { id: 'NATATION', label: 'Natation' },
  { id: 'ESCALIER', label: 'Escalier' },
  { id: 'AUTRE', label: 'Autre' },
];

export const METRICS = [
  { id: 'time', label: 'Temps' },
  { id: 'distance', label: 'Distance' },
  { id: 'elevation', label: 'D+' },
  { id: 'count', label: 'Séances' },
];

// Métriques qui ont du sens pour chaque sport (pas de D+ en natation, ni de distance en renfo).
const SPORT_METRICS = {
  ALL: ['time', 'distance', 'elevation', 'count'],
  'C.A.P': ['distance', 'time', 'elevation', 'count'],
  CYCLISME: ['distance', 'time', 'elevation', 'count'],
  NATATION: ['distance', 'time', 'count'],
  ESCALIER: ['elevation', 'time', 'count'], // saisie manuelle : le D+ (étages × 3 m) est la mesure, pas de distance
  AUTRE: ['time', 'count'],
};

export const metricsFor = (sport) => (SPORT_METRICS[sport] || SPORT_METRICS.ALL).map((id) => METRICS.find((m) => m.id === id));

/** Groupe d'une sortie Strava : C.A.P, CYCLISME, NATATION, ESCALIER, ou AUTRE (renfo, yoga, ski…). */
export const sportGroup = (act) => stravaSportToDiscipline(act?.sport_type || act?.type) || 'AUTRE';

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));

// Même lecture que activityDay() du kit (le kit contient du JSX, donc non importable ici).
function dayOf(act) {
  const s = String(act?.start_date_local || act?.start_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Sports réellement pratiqués sur les 52 dernières semaines (« Tout » toujours en tête). */
export function practicedSports(activities, today = new Date()) {
  const end = dayStart(today);
  const from = addDays(end, -363);
  const seen = new Set();
  for (const a of activities || []) {
    const d = dayOf(a);
    if (d && d >= from && d <= end) seen.add(sportGroup(a));
  }
  return SPORTS.filter((s) => s.id === 'ALL' || seen.has(s.id));
}

// Découpage : 1S → 7 jours ; 1M/3M/6M → 4/12/24 semaines entières (la semaine en cours est la
// dernière) ; Année → mois depuis janvier ; 1A → 12 mois (le mois en cours est le dernier).
function layout(period) {
  const end = dayStart(period.end);
  if (period.id === '1w') return { unit: 'day', n: 7, first: addDays(end, -6) };
  if (period.id === 'ytd') return { unit: 'month', n: end.getMonth() + 1, first: new Date(end.getFullYear(), 0, 1) };
  if (period.id === '1y') return { unit: 'month', n: 12, first: new Date(end.getFullYear(), end.getMonth() - 11, 1) };
  const n = Math.max(1, Math.round(period.days / 7));
  return { unit: 'week', n, first: addDays(monday(end), -7 * (n - 1)) };
}

function slots(unit, first, n) {
  return Array.from({ length: n }, (_, i) => {
    if (unit === 'month') {
      return { start: new Date(first.getFullYear(), first.getMonth() + i, 1), end: new Date(first.getFullYear(), first.getMonth() + i + 1, 0) };
    }
    const len = unit === 'week' ? 7 : 1;
    const start = addDays(first, i * len);
    return { start, end: addDays(start, len - 1) };
  });
}

// Même position dans la période d'avant (n jours, n semaines ou un an plus tôt).
// Un 29 février recule au 1er mars de l'année d'avant : un jour de plus au pire, sans effet visible.
function back(unit, n, d) {
  if (unit === 'month') return new Date(d.getFullYear() - 1, d.getMonth(), d.getDate());
  return addDays(d, -n * (unit === 'week' ? 7 : 1));
}

const empty = () => ({ distance_m: 0, time_s: 0, elevation_m: 0, count: 0 });
function add(t, a) {
  t.distance_m += Number(a.distance_m) || 0;
  t.time_s += Number(a.moving_time_s) || 0;
  t.elevation_m += Number(a.total_elevation_m) || 0;
  t.count += 1;
}

const DM = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const DMY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const LONG_DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const MONTH = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
const MONTH_YEAR = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** « 2 nov. – 28 nov. » (avec l'année quand la plage change d'année). */
export function rangeLabel(start, end) {
  const f = start.getFullYear() === end.getFullYear() ? DM : DMY;
  return `${f.format(start)} – ${f.format(end)}`;
}

export const shortDay = (d) => DM.format(d);

function labels(unit, s, today) {
  if (unit === 'day') return { tick: WEEKDAY.format(s.start), title: cap(LONG_DAY.format(s.start)) };
  const ongoing = s.end > today ? ' (en cours)' : '';
  if (unit === 'month') return { tick: MONTH.format(s.start), title: cap(MONTH_YEAR.format(s.start)) + ongoing };
  const from = s.start.getMonth() === s.end.getMonth() ? String(s.start.getDate()) : DM.format(s.start);
  return { tick: DM.format(s.start), title: `Semaine du ${from} au ${DM.format(s.end)}${ongoing}` };
}

/**
 * Volume d'une période pour un sport.
 * @param {Array} activities lignes strava_activities
 * @param {{id: string, end: Date, days: number}} period sortie de periodRange() (kit)
 * @param {string} sport 'ALL' | 'C.A.P' | 'CYCLISME' | 'NATATION' | 'ESCALIER' | 'AUTRE'
 * @returns {{unit, n, kind, start, end, bars, total, coverage, partial, previous}}
 *   bars[i] = { start, end, tick, title, distance_m, time_s, elevation_m, count, activities, known } ;
 *   coverage = jour de la plus ancienne sortie chargée (tous sports) ; previous = null si
 *   l'historique chargé ne couvre pas toute la période d'avant (pas de comparaison inventée).
 */
export function buildVolume(activities, period, sport = 'ALL') {
  const end = dayStart(period.end);
  const { unit, n, first } = layout(period);
  const prevFirst = back(unit, n, first);
  const prevCut = back(unit, n, end); // période d'avant arrêtée au même stade (même jour de la semaine)

  let coverage = null;
  const mine = [];
  for (const a of activities || []) {
    const day = dayOf(a);
    if (!day) continue;
    if (!coverage || day < coverage) coverage = day;
    if (sport === 'ALL' || sportGroup(a) === sport) mine.push({ a, day });
  }

  const bars = slots(unit, first, n).map((s) => ({
    ...s, ...labels(unit, s, end), ...empty(), activities: [], known: !!coverage && s.end >= coverage,
  }));
  const prevBars = slots(unit, prevFirst, n).map((s) => ({ ...s, ...empty() }));
  const prevLast = prevBars[n - 1].end;
  const total = empty();
  const prevStage = empty();
  const prevFull = empty();

  for (const { a, day } of mine) {
    if (day >= first && day <= end) {
      const b = bars.find((x) => day >= x.start && day <= x.end);
      add(b, a);
      b.activities.push(a);
      add(total, a);
    } else if (day >= prevFirst && day <= prevLast) {
      add(prevFull, a);
      if (day <= prevCut) add(prevStage, a);
    }
  }
  const byDateDesc = (x, y) => String(y.start_date_local || '').localeCompare(String(x.start_date_local || ''));
  bars.forEach((b) => b.activities.sort(byDateDesc));

  const comparable = !!coverage && coverage <= prevFirst;
  const avg = Object.fromEntries(Object.entries(prevFull).map(([k, v]) => [k, v / n]));
  return {
    unit, n, kind: period.id, start: first, end, bars, total, coverage,
    partial: !!coverage && coverage > first,
    previous: comparable ? { start: prevFirst, end: prevCut, total: prevStage, avg } : null,
  };
}

/** Valeur brute d'une métrique (m, s, m, nombre). */
export function rawValue(t, metric) {
  if (!t) return 0;
  if (metric === 'distance') return t.distance_m;
  if (metric === 'elevation') return t.elevation_m;
  if (metric === 'count') return t.count;
  return t.time_s;
}

/** Valeur dans l'unité des graphes : km, h, m, séances. */
export function chartValue(metric, raw) {
  if (metric === 'distance') return Math.round(raw / 100) / 10;
  if (metric === 'time') return Math.round(raw / 360) / 10;
  if (metric === 'elevation') return Math.round(raw);
  return raw; // séances : entier par barre, décimal pour la moyenne d'avant
}

export const AXIS_UNIT = { distance: 'km', time: 'h', elevation: 'm', count: '' };

const nf = (v, digits = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: digits });

/** Chiffre affiché : { num, unit } (ex. { num: '12h40', unit: '' }, { num: '124', unit: 'km' }), format « 12h40 » du reste de l'app. */
export function formatMetric(metric, raw) {
  if (metric === 'time') {
    const min = Math.round(raw / 60);
    if (min < 60) return { num: String(min), unit: 'min' };
    return { num: `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`, unit: '' };
  }
  if (metric === 'distance') {
    const km = raw / 1000;
    return { num: nf(km, km < 100 ? 1 : 0), unit: 'km' };
  }
  if (metric === 'elevation') return { num: nf(Math.round(raw)), unit: 'm' };
  return { num: nf(raw, 1), unit: raw >= 2 ? 'séances' : 'séance' };
}

export const metricText = (metric, raw) => {
  const { num, unit } = formatMetric(metric, raw);
  return unit ? `${num} ${unit}` : num;
};

/** Variation en % par rapport à la période d'avant (null si rien à comparer). */
export function deltaPercent(vol, metric) {
  if (!vol.previous) return null;
  const prev = rawValue(vol.previous.total, metric);
  if (!prev) return null;
  return Math.round(((rawValue(vol.total, metric) - prev) / prev) * 100);
}

/** Phrase de lecture : « 12 h 40 sur 4 semaines, 1 h 30 de plus que les 4 semaines d'avant. » */
export function volumeSentence(vol, metric) {
  if (!vol.coverage) return null;
  const span = { '1w': 'sur 7 jours', ytd: 'depuis le 1er janvier', '1y': 'sur 12 mois' }[vol.kind] || `sur ${vol.n} semaines`;
  const ref = { '1w': "les 7 jours d'avant", ytd: "l'an dernier à la même date", '1y': "les 12 mois d'avant" }[vol.kind] || `les ${vol.n} semaines d'avant`;
  const cur = rawValue(vol.total, metric);
  const what = vol.total.count ? `${metricText(metric, cur)}${metric === 'elevation' ? ' de D+' : ''}` : 'Aucune séance';
  const head = `${what} ${vol.partial ? `depuis le ${shortDay(vol.coverage)}` : span}`;
  if (!vol.previous) return `${head.replace(/\.$/, '')}. Pas assez d'historique synchronisé pour comparer.`;
  const prev = rawValue(vol.previous.total, metric);
  if (!vol.total.count) return prev ? `${head}, contre ${metricText(metric, prev)} ${ref}.` : `${head}, comme ${ref}.`;
  if (metricText(metric, cur) === metricText(metric, prev)) return `${head}, autant que ${ref}.`;
  return `${head}, ${metricText(metric, Math.abs(cur - prev))} de ${cur > prev ? 'plus' : 'moins'} que ${ref}.`;
}
