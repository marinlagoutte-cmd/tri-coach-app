import { describe, it, expect } from 'vitest';
import { buildLoadSeries, weeklyLoads, sliceDays, ctlDelta, mondayKey, formSentence } from '../lib/progress/fitness';

// Sans FC ni puissance : charge estimée = durée × 0,7 (facteur Z2 de computeActivityLoad).
const act = (date, min, extra = {}) => ({ sport_type: 'Run', start_date_local: `${date}T08:00:00Z`, moving_time_s: min * 60, ...extra });
const TODAY = new Date(2026, 10, 28); // samedi 28/11/2026

describe('série Fitness / Fatigue', () => {
  const acts = [act('2026-10-01', 60), act('2026-11-10', 60), act('2026-11-10', 30)];
  const s = buildLoadSeries(acts, {}, TODAY);

  it('part de la plus ancienne sortie et va jusqu’à aujourd’hui', () => {
    expect(s.days[0].key).toBe('2026-10-01');
    expect(s.days[s.days.length - 1].key).toBe('2026-11-28');
    expect(s.days).toHaveLength(59);
  });

  it('cumule la charge du jour et laisse décroître après la dernière sortie', () => {
    const d = s.days.find((x) => x.key === '2026-11-10');
    expect(d.load).toBe(42 + 21);
    expect(d.acts).toHaveLength(2);
    const last = s.days[s.days.length - 1];
    expect(last.load).toBe(0);
    expect(last.ctl).toBeLessThan(d.ctl);
    expect(last.atl).toBeLessThan(d.atl);
    expect(last.tsb).toBeCloseTo(last.ctl - last.atl);
  });

  it('compte les sorties estimées et découpe la période', () => {
    expect(s).toMatchObject({ totalCount: 3, estimatedCount: 3, measuredCount: 0 });
    const slice = sliceDays(s, new Date(2026, 10, 22), TODAY);
    expect(slice.map((x) => x.key)).toEqual(['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28']);
    expect(ctlDelta(s, slice[6])).toBeCloseTo(slice[6].ctl - s.days[slice[6].i - 7].ctl);
    expect(ctlDelta(s, s.days[3])).toBeNull();
  });

  it('une FC mesurée n’est pas estimée', () => {
    const r = buildLoadSeries([act('2026-11-27', 60, { average_heartrate: 150 })], { fcMax: 190 }, TODAY);
    expect(r.measuredCount).toBe(1);
  });

  it('aucune sortie → série vide', () => {
    expect(buildLoadSeries([], {}, TODAY).days).toEqual([]);
  });

  it('phrase de lecture selon la Forme', () => {
    expect(formSentence(-25)).toMatch(/récupération/);
    expect(formSentence(10)).toMatch(/frais/);
    expect(formSentence(null)).toBeNull();
  });
});

describe('charge par semaine', () => {
  it('semaines du lundi au dimanche', () => {
    expect(mondayKey('2026-11-22')).toBe('2026-11-16'); // dimanche
    expect(mondayKey('2026-11-23')).toBe('2026-11-23'); // lundi
    const w = weeklyLoads(buildLoadSeries([act('2026-11-22', 60), act('2026-11-23', 60)], {}, TODAY));
    expect(w.map((x) => [x.start, x.end, x.load])).toEqual([['2026-11-16', '2026-11-22', 42], ['2026-11-23', '2026-11-29', 42]]);
    expect(w[1].days).toEqual([42, 0, 0, 0, 0, 0, null]); // dimanche 29 pas encore arrivé
  });

  it('fourchette = moyenne des 3 semaines précédentes ± 20 %', () => {
    const acts = [act('2026-10-19', 60), act('2026-10-26', 60), act('2026-11-02', 60), // 42 par semaine
      act('2026-11-09', 120), // 84 : au-dessus
      act('2026-11-16', 20), // 14 : en dessous
      act('2026-11-23', 70)]; // 49 : dans [37,3 ; 56]
    const w = weeklyLoads(buildLoadSeries(acts, {}, TODAY));
    expect(w).toHaveLength(6);
    expect(w.slice(0, 3).every((x) => x.status === null)).toBe(true);
    expect(w[3]).toMatchObject({ avg: 42, status: 'above' });
    expect(w[3].low).toBeCloseTo(33.6);
    expect(w[3].high).toBeCloseTo(50.4);
    expect(w[4].status).toBe('below');
    expect(w[5].avg).toBeCloseTo((42 + 84 + 14) / 3);
    expect(w[5].status).toBe('in');
  });
});
