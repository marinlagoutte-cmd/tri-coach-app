// lib/progress/journal.js — données de la carte « Journal » de l'onglet Progression (équivalent
// du Training Log de Strava, 28/11/2026) : semaines lundi → dimanche de la période, sorties
// Strava par jour, totaux de semaine par métrique, sports pratiqués. Module pur (testé dans
// test/progressJournal.test.js) ; uniquement des sorties réellement synchronisées.
import { stravaSportToDiscipline } from '../stravaClient';

// Filtre de sport : mêmes groupes que le reste de l'app (stravaSportToDiscipline), « AUTRE » sinon.
export const JOURNAL_SPORTS = [
  { id: 'C.A.P', label: 'Course' },
  { id: 'CYCLISME', label: 'Vélo' },
  { id: 'NATATION', label: 'Natation' },
  { id: 'ESCALIER', label: 'Escalier' },
  { id: 'AUTRE', label: 'Autre' },
];

// Métrique qui donne la taille des pastilles et le total de semaine.
export const JOURNAL_METRICS = [
  { id: 'time', label: 'Temps', field: 'moving_time_s' },
  { id: 'distance', label: 'Distance', field: 'distance_m' },
  { id: 'elevation', label: 'D+', field: 'total_elevation_m' },
];

export const sportGroup = (act) => stravaSportToDiscipline(act?.sport_type) || 'AUTRE';

/** Valeur brute d'une sortie pour la métrique (s, m ou m) ; 0 si absente. */
export function metricValue(act, metricId) {
  const m = JOURNAL_METRICS.find((x) => x.id === metricId) || JOURNAL_METRICS[0];
  const v = Number(act?.[m.field]);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** « 7h40 », « 3,2 km », « 42 km », « 850 m ». */
export function formatMetric(value, metricId) {
  if (metricId === 'distance') {
    const km = value / 1000;
    return `${km >= 10 ? Math.round(km) : String(Math.round(km * 10) / 10).replace('.', ',')} km`;
  }
  if (metricId === 'elevation') return `${Math.round(value)} m`;
  const min = Math.round(value / 60);
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
}

/**
 * Diamètre (px) d'une pastille : aire ∝ valeur (32 px pour la plus grosse sortie affichée),
 * bornée selon le nombre de sorties du jour pour tenir dans une cellule de 44 × 56 px.
 */
export function dotSize(value, max, count = 1) {
  const cap = count <= 1 ? 32 : count === 2 ? 19 : count <= 4 ? 18 : 11;
  if (!(value > 0) || !(max > 0)) return 8;
  return Math.max(8, Math.min(cap, Math.round(32 * Math.sqrt(value / max))));
}

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const mondayOf = (d) => addDays(midnight(d), -((d.getDay() + 6) % 7));
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const MONTH_FMT = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

/**
 * Semaines (la plus récente d'abord) couvrant [start, end], au moins `minWeeks`.
 * `sport` = 'all' ou un id de JOURNAL_SPORTS ; ignoré s'il n'est pas pratiqué sur la fenêtre.
 * Chaque semaine est rangée dans le mois de son jeudi (règle ISO : le mois qui a le plus de jours).
 */
export function buildJournal(activities, { start, end, today = new Date(), sport = 'all', minWeeks = 4 } = {}) {
  const lastMonday = mondayOf(end);
  const firstMonday = new Date(Math.min(mondayOf(start), addDays(lastMonday, -7 * (minWeeks - 1))));
  const lastDay = ymd(addDays(lastMonday, 6));
  const firstDay = ymd(firstMonday);
  const todayKey = ymd(today);

  // Même lecture de date que activityDay du kit : la date locale de start_date_local.
  const inWindow = (activities || [])
    .map((act) => ({ act, key: String(act?.start_date_local || act?.start_date || '').slice(0, 10) }))
    .filter(({ key }) => /^\d{4}-\d{2}-\d{2}$/.test(key) && key >= firstDay && key <= lastDay);

  const practiced = new Set(inWindow.map(({ act }) => sportGroup(act)));
  const sports = JOURNAL_SPORTS.map((s) => s.id).filter((id) => practiced.has(id));
  const effectiveSport = sports.includes(sport) ? sport : 'all';

  const byDay = new Map();
  inWindow
    .filter(({ act }) => effectiveSport === 'all' || sportGroup(act) === effectiveSport)
    .sort((a, b) => String(a.act.start_date_local || a.act.start_date).localeCompare(String(b.act.start_date_local || b.act.start_date)))
    .forEach(({ act, key }) => byDay.set(key, [...(byDay.get(key) || []), act]));

  const weeks = [];
  let prevMonth = null;
  // Ordre d'un vrai calendrier : de la semaine la plus ancienne (en haut) à la semaine en cours (en bas).
  for (let monday = firstMonday; monday <= lastMonday; monday = addDays(monday, 7)) {
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      const key = ymd(date);
      return { key, date, dayOfMonth: date.getDate(), acts: byDay.get(key) || [], isToday: key === todayKey, isFuture: key > todayKey };
    });
    const acts = days.flatMap((d) => d.acts);
    const thursday = addDays(monday, 3);
    const monthKey = ymd(thursday).slice(0, 7);
    weeks.push({
      key: ymd(monday),
      start: monday,
      isCurrent: days.some((d) => d.isToday),
      monthKey,
      monthLabel: MONTH_FMT.format(thursday),
      monthStart: monthKey !== prevMonth,
      days,
      totals: Object.fromEntries([
        ['count', acts.length],
        ...JOURNAL_METRICS.map((m) => [m.id, acts.reduce((s, a) => s + metricValue(a, m.id), 0)]),
      ]),
    });
    prevMonth = monthKey;
  }
  return { weeks, sports, sport: effectiveSport };
}

const NOUNS = {
  NATATION: ['nage', 'nages'],
  CYCLISME: ['sortie vélo', 'sorties vélo'],
  'C.A.P': ['course', 'courses'],
  ESCALIER: ["séance d'escalier", "séances d'escalier"],
  AUTRE: ['autre séance', 'autres séances'],
};
const plural = (n, [one, many]) => `${n} ${n > 1 ? many : one}`;

/** Phrase de l'aperçu : « 6 séances cette semaine, dont 2 nages, 2 sorties vélo et 2 courses. » */
export function weekSentence(week, previousWeek) {
  const acts = week.days.flatMap((d) => d.acts);
  if (!acts.length) {
    const prev = previousWeek?.totals.count;
    return prev ? `Pas encore de séance cette semaine (${plural(prev, ['séance', 'séances'])} la semaine dernière).` : 'Pas encore de séance cette semaine.';
  }
  const parts = JOURNAL_SPORTS
    .map((s) => [s.id, acts.filter((a) => sportGroup(a) === s.id).length])
    .filter(([, n]) => n > 0)
    .map(([id, n]) => plural(n, NOUNS[id]));
  if (parts.length === 1) return `${parts[0]} cette semaine.`;
  const list = `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}`;
  return `${plural(acts.length, ['séance', 'séances'])} cette semaine, dont ${list}.`;
}
