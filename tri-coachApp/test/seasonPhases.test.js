import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSeasonPlan } from '../lib/seasonImport';
import { groupSeasonPhases, raceWeekInPlan } from '../lib/seasonPhases';

const season = parseSeasonPlan(readFileSync(new URL('../plans/plan-marin-saison-2027-v13.json', import.meta.url), 'utf8'));

describe('phases de la saison (onglet Objectif)', () => {
  it('regroupe les semaines consécutives de même phase, sans perdre de semaine', () => {
    const phases = groupSeasonPhases(season.weeks, '2026-11-28');
    expect(phases.reduce((n, p) => n + p.weeksCount, 0)).toBe(season.weeks.length);
    expect(phases[0].startDate).toBe(season.meta.firstWeek);
    expect(phases[phases.length - 1].name).toBe('Récupération');
  });

  it('calcule le statut depuis la date du jour', () => {
    const phases = groupSeasonPhases(season.weeks, '2026-11-28');
    const current = phases.filter((p) => p.status === 'En cours');
    expect(current).toHaveLength(1);
    expect(current[0].name).toBe('Hiver — vitesse + foncier long');
    expect(current[0].codeFrom).toBe('S1');
    expect(phases[0].status).toBe('Terminé');
    expect(phases[phases.length - 1].status).toBe('À venir');
  });

  it('renvoie [] sans phase renseignée', () => {
    expect(groupSeasonPhases([{ weekStart: '2026-10-19', phase: '' }], '2026-11-28')).toEqual([]);
    expect(groupSeasonPhases(undefined, '2026-11-28')).toEqual([]);
  });

  it('retrouve la semaine du plan qui contient une course (dimanche inclus)', () => {
    const eb = raceWeekInPlan(season.weeks, '2027-08-20');
    expect(eb).toMatchObject({ weekStart: '2027-08-16', code: 'S39', phase: 'Affûtage + Échappée Belle' });
    expect(raceWeekInPlan(season.weeks, '2027-04-25')?.weekStart).toBe('2027-04-19');
    expect(raceWeekInPlan(season.weeks, '2030-01-01')).toBeNull();
  });
});
