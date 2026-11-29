// lib/heatmap/filters.js — filtres de la carte de chaleur : sport, période (relative à aujourd'hui), moment (jour/nuit).
import { isDaylight } from './sun';

export const SPORT_FILTERS = [
  { id: 'all', label: 'Tous les sports' },
  { id: 'run', label: 'Course' },
  { id: 'bike', label: 'Vélo' },
  { id: 'swim', label: 'Natation' },
  { id: 'other', label: 'Autre' },
];
export const PERIOD_FILTERS = [
  { id: '30d', label: '30 jours' },
  { id: '3m', label: '3 mois' },
  { id: '12m', label: '12 mois' },
  { id: 'all', label: 'Toute la période' },
];
export const MOMENT_FILTERS = [
  { id: 'all', label: 'Jour et nuit' },
  { id: 'day', label: 'Jour' },
  { id: 'night', label: 'Nuit' },
];

/** Début (ms) de la période, ou null pour « toute la période ». */
export function periodStart(period, now = Date.now()) {
  const d = new Date(now);
  if (period === '30d') return now - 30 * 86400000;
  if (period === '3m') { d.setMonth(d.getMonth() - 3); return d.getTime(); }
  if (period === '12m') { d.setFullYear(d.getFullYear() - 1); return d.getTime(); }
  return null;
}

/**
 * @param {Array} rows activités stockées
 * @param {{sport?:string, period?:string, moment?:string}} f
 * Une activité sans date n'apparaît que sans filtre de période ni de moment.
 */
export function applyFilters(rows, { sport = 'all', period = 'all', moment = 'all' } = {}, now = Date.now()) {
  const from = periodStart(period, now);
  return rows.filter((r) => {
    if (sport !== 'all' && r.sport !== sport) return false;
    if (from != null && (r.start == null || r.start < from)) return false;
    if (moment !== 'all') {
      if (r.start == null || !r.pts.length) return false;
      const day = isDaylight(r.start, r.pts[0] / 1e6, r.pts[1] / 1e6);
      if ((moment === 'day') !== day) return false;
    }
    return true;
  });
}
