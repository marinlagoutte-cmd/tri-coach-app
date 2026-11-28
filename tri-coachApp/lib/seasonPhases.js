// lib/seasonPhases.js
//
// Vues dérivées du plan de saison importé (lib/seasonImport.js) pour l'onglet Objectif :
// aucune donnée nouvelle, on regroupe et on relie ce que `seasonPlan.weeks` contient déjà.
import { addDaysIso, mondayOfIso } from './seasonImport';

/**
 * Phases de la saison : semaines consécutives portant la même `phase` regroupées en blocs
 * { name, startDate, endDate, weeksCount, codeFrom, codeTo, status }. Le statut est recalculé
 * à partir de `todayIso` (AAAA-MM-JJ). Les semaines sans `phase` sont ignorées ; sans aucune
 * phase renseignée, renvoie [] (l'appelant retombe alors sur trainingPlan.cycles).
 */
export function groupSeasonPhases(weeks, todayIso) {
  const out = [];
  for (const w of weeks || []) {
    if (!w.phase) continue;
    const last = out[out.length - 1];
    if (last && last.name === w.phase) {
      last.endDate = addDaysIso(w.weekStart, 6);
      last.weeksCount += 1;
      last.codeTo = w.code || last.codeTo;
    } else {
      out.push({ name: w.phase, startDate: w.weekStart, endDate: addDaysIso(w.weekStart, 6), weeksCount: 1, codeFrom: w.code || '', codeTo: w.code || '' });
    }
  }
  return out.map((p) => ({ ...p, status: todayIso > p.endDate ? 'Terminé' : todayIso >= p.startDate ? 'En cours' : 'À venir' }));
}

/** Semaine du plan qui contient la date d'une course : { weekStart, code, phase, label } ou null si hors plan. */
export function raceWeekInPlan(weeks, raceDate) {
  const monday = mondayOfIso(String(raceDate).slice(0, 10));
  const w = (weeks || []).find((x) => x.weekStart === monday);
  return w ? { weekStart: monday, code: w.code || '', phase: w.phase || '', label: w.label || '' } : null;
}
