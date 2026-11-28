import { describe, it, expect } from 'vitest';
import { feelSummary, keyMetricsWithSince } from '../lib/progress/feel';

const ts = (m, d, h = 12) => new Date(2026, m - 1, d, h).getTime();
const period = {
  start: new Date(2026, 10, 1),
  end: new Date(2026, 10, 28),
  previous: { start: new Date(2026, 9, 4), end: new Date(2026, 9, 31) },
};

describe('feelSummary', () => {
  const history = [
    { workoutId: 'a', timestamp: ts(11, 3, 8), capacity: 6, difficulty: 5 },
    { workoutId: 'b', timestamp: ts(11, 3, 18), capacity: 8, difficulty: 7 },
    { workoutId: 'c', timestamp: ts(11, 20), capacity: 7, difficulty: null },
    { workoutId: 'old', timestamp: ts(10, 15), capacity: 5, difficulty: 4 }, // période précédente
    { workoutId: 'x', timestamp: ts(12, 2), capacity: 1 }, // hors période
    { workoutId: 'bad' }, // sans date
  ];

  it('un point par jour validé, moyennes et variation vs période précédente', () => {
    const r = feelSummary(history, period);
    expect(r.points.map((p) => [p.date, p.capacity, p.difficulty, p.entries.length])).toEqual([
      ['2026-11-03', 7, 6, 2],
      ['2026-11-20', 7, null, 1],
    ]);
    expect(r.count).toBe(3);
    expect(r.capacityMean).toBe(7);
    expect(r.difficultyMean).toBe(6);
    expect(r.delta).toBe(2);
  });

  it('pas de période précédente renseignée : pas de variation', () => {
    expect(feelSummary(history.slice(0, 3), period).delta).toBeNull();
  });

  it('rien sur la période', () => {
    const r = feelSummary([], period);
    expect(r).toMatchObject({ points: [], count: 0, capacityMean: null, delta: null });
  });
});

describe('keyMetricsWithSince', () => {
  const profile = { ftp: 300, vma: 18, fcMax: 189, weight: 70 };

  it('variation datée par la mesure précédente', () => {
    const health = [
      { date: '2026-09-01', metric: 'ftp', value: 290 },
      { date: '2026-11-10', metric: 'ftp', value: 300 },
    ];
    const ftp = keyMetricsWithSince(profile, health, 'triathlon').find((r) => r.label.startsWith('FTP'));
    expect(ftp).toMatchObject({ value: '300 W', delta: '+10 W', since: '2026-09-01' });
  });

  it('pas de variation sans historique daté ni quand le profil diffère de la dernière mesure', () => {
    const health = [
      { date: '2026-09-01', metric: 'weight', value: 72 },
      { date: '2026-11-10', metric: 'weight', value: 71 },
    ];
    const rows = keyMetricsWithSince(profile, health, 'triathlon');
    const fc = rows.find((r) => r.label.startsWith('FC max'));
    expect(fc).toMatchObject({ delta: null, since: null }); // « stable » sans historique : masqué
    expect(rows.find((r) => r.label.startsWith('Poids'))).toMatchObject({ delta: null, since: null });
  });

  it('chaque libellé de computeKeyMetrics avec variation possible est reconnu', () => {
    const health = ['ftp', 'vma', 'fcMax', 'weight'].flatMap((metric) => [
      { date: '2026-01-01', metric, value: 1 },
      { date: '2026-02-01', metric, value: profile[metric] },
    ]);
    const rows = keyMetricsWithSince(profile, health, 'triathlon');
    expect(rows.filter((r) => r.since).map((r) => r.label.split(' ')[0])).toEqual(['FTP', 'Allure', 'VO2max', 'FC', 'Poids']);
  });
});
