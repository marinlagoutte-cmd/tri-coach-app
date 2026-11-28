// lib/progress/period.js — périodes communes de l'onglet Progression (sans JSX : utilisable dans
// les modules de calcul et les tests). Ré-exporté par components/progress/kit.js.

// Comme Strava : 1S · 1M · 3M · 6M · Année (depuis le 1er janvier) · 1A.
export const PERIODS = [
  { id: '1w', label: '1S', long: '7 derniers jours', days: 7 },
  { id: '1m', label: '1M', long: '30 derniers jours', days: 30 },
  { id: '3m', label: '3M', long: '3 derniers mois', days: 84 },
  { id: '6m', label: '6M', long: '6 derniers mois', days: 168 },
  { id: 'ytd', label: 'Année', long: 'Depuis le 1er janvier', days: null },
  { id: '1y', label: '1A', long: '12 derniers mois', days: 364 },
];

/**
 * Bornes d'une période qui se termine aujourd'hui (incluse), en dates locales à minuit.
 * `previous` = la période de même longueur juste avant (pour les comparaisons).
 */
export function periodRange(periodId, today = new Date()) {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const p = PERIODS.find((x) => x.id === periodId) || PERIODS[2];
  const start = p.days == null ? new Date(end.getFullYear(), 0, 1) : new Date(end.getFullYear(), end.getMonth(), end.getDate() - (p.days - 1));
  const days = Math.round((end - start) / 86400000) + 1;
  const prevEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1);
  const prevStart = new Date(prevEnd.getFullYear(), prevEnd.getMonth(), prevEnd.getDate() - (days - 1));
  return { id: p.id, label: p.label, start, end, days, previous: { start: prevStart, end: prevEnd } };
}

/** Date locale (minuit) d'une activité Strava (start_date_local). */
export function activityDay(act) {
  const s = String(act?.start_date_local || act?.start_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
