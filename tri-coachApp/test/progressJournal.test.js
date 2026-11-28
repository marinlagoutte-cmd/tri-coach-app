import { describe, it, expect } from 'vitest';
import { buildJournal, formatMetric, dotSize, weekSentence } from '../lib/progress/journal';

let id = 0;
const act = (date, sport, min, km = 0, dplus = 0, time = '08:00') => ({
  id: ++id, sport_type: sport, name: `${sport} ${date}`, start_date_local: `${date}T${time}:00Z`,
  moving_time_s: min * 60, distance_m: km * 1000, total_elevation_m: dplus,
});

// Jeudi 26/11/2026 ; semaine en cours = lundi 23 → dimanche 29.
const TODAY = new Date(2026, 10, 26);
const ACTS = [
  act('2026-11-24', 'Run', 40, 8, 50, '18:00'), // enchaînement du mardi, dans le désordre
  act('2026-11-24', 'Swim', 45, 2.5, 0, '07:00'),
  act('2026-11-24', 'Ride', 90, 45, 300, '12:00'),
  act('2026-11-26', 'WeightTraining', 30),
  act('2026-11-02', 'Run', 60, 12, 120),
  act('2026-10-30', 'Ride', 120, 60, 800),
  act('2026-09-01', 'Run', 50, 10), // hors fenêtre
];
const journal = (opts = {}) => buildJournal(ACTS, { start: new Date(2026, 9, 20), end: TODAY, today: TODAY, ...opts });

describe('journal : semaines lundi → dimanche', () => {
  it('ordre du calendrier : la plus ancienne en haut, la semaine en cours en dernier, aujourd\'hui repéré', () => {
    const { weeks } = journal();
    const cur = weeks.at(-1);
    expect(cur).toMatchObject({ key: '2026-11-23', isCurrent: true });
    expect(cur.days.map((d) => d.dayOfMonth)).toEqual([23, 24, 25, 26, 27, 28, 29]);
    expect(cur.days[3].isToday).toBe(true);
    expect(cur.days[4].isFuture).toBe(true);
    expect(cur.days[2].isFuture).toBe(false);
    expect(weeks.at(-2).isCurrent).toBe(false);
    expect(weeks[0].key).toBe('2026-10-19');
  });

  it('un jour à 3 activités : triées dans l\'ordre de la journée, totaux de semaine', () => {
    const tue = journal().weeks.at(-1).days[1];
    expect(tue.acts.map((a) => a.sport_type)).toEqual(['Swim', 'Ride', 'Run']);
    expect(journal().weeks.at(-1).totals).toEqual({ count: 4, time: (40 + 45 + 90 + 30) * 60, distance: 55500, elevation: 350 });
  });

  it('changement de mois : semaine rangée dans le mois de son jeudi, en-tête au premier rang du mois', () => {
    const byKey = Object.fromEntries(journal().weeks.map((w) => [w.key, w]));
    expect(byKey['2026-10-19']).toMatchObject({ monthKey: '2026-10', monthLabel: 'octobre 2026', monthStart: true });
    expect(byKey['2026-10-26']).toMatchObject({ monthKey: '2026-10', monthStart: false }); // 26/10 → 1/11 : jeudi 29/10
    expect(byKey['2026-11-02']).toMatchObject({ monthKey: '2026-11', monthLabel: 'novembre 2026', monthStart: true });
    expect(byKey['2026-11-16'].monthStart).toBe(false);
    expect(byKey['2026-11-23'].monthStart).toBe(false);
    expect(byKey['2026-10-26'].days[4].acts).toHaveLength(1);
  });

  it('au moins 4 semaines même sur 1S', () => {
    const { weeks } = buildJournal(ACTS, { start: new Date(2026, 10, 20), end: TODAY, today: TODAY });
    expect(weeks.map((w) => w.key)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23']);
  });

  it('sports pratiqués et filtre', () => {
    expect(journal().sports).toEqual(['C.A.P', 'CYCLISME', 'NATATION', 'AUTRE']);
    const swim = journal({ sport: 'NATATION' });
    expect(swim.weeks.at(-1).totals.count).toBe(1);
    expect(swim.weeks.at(-1).days[1].acts[0].sport_type).toBe('Swim');
    // Sport absent de la fenêtre → filtre ignoré.
    const short = buildJournal(ACTS, { start: TODAY, end: TODAY, today: TODAY, minWeeks: 1, sport: 'CYCLISME' });
    expect(short.sports).toEqual(['C.A.P', 'CYCLISME', 'NATATION', 'AUTRE']);
    const noSwim = buildJournal(ACTS.slice(3), { start: TODAY, end: TODAY, today: TODAY, sport: 'NATATION' });
    expect(noSwim.sport).toBe('all');
  });
});

describe('journal : affichage', () => {
  it('formats de total', () => {
    expect(formatMetric(460 * 60, 'time')).toBe('7h40');
    expect(formatMetric(45 * 60, 'time')).toBe('0h45');
    expect(formatMetric(3200, 'distance')).toBe('3,2 km');
    expect(formatMetric(42195, 'distance')).toBe('42 km');
    expect(formatMetric(849.6, 'elevation')).toBe('850 m');
  });

  it('pastilles bornées pour tenir dans la cellule', () => {
    expect(dotSize(100, 100, 1)).toBe(32);
    expect(dotSize(25, 100, 1)).toBe(16); // aire ∝ valeur
    expect(dotSize(100, 100, 3)).toBe(18);
    expect(dotSize(1, 100, 1)).toBe(8);
    expect(dotSize(0, 100, 1)).toBe(8);
    expect(dotSize(100, 100, 7)).toBe(11);
  });

  it('phrase de la semaine', () => {
    const byKey = Object.fromEntries(journal().weeks.map((w) => [w.key, w]));
    const [cur, prev, nov2] = [byKey['2026-11-23'], byKey['2026-11-16'], byKey['2026-11-02']];
    expect(weekSentence(cur, prev)).toBe('4 séances cette semaine, dont 1 course, 1 sortie vélo, 1 nage et 1 autre séance.');
    expect(weekSentence(prev)).toBe('Pas encore de séance cette semaine.');
    expect(weekSentence(nov2)).toBe('1 course cette semaine.');
    expect(weekSentence(prev, nov2)).toBe('Pas encore de séance cette semaine (1 séance la semaine dernière).');
  });
});
