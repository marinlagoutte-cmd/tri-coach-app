import { describe, it, expect } from 'vitest';
import {
  practicedSports, metricsFor, buildVolume, formatMetric, volumeSentence, deltaPercent, chartValue,
} from '../lib/progress/volume';

const act = (date, sport, min, km = 0, dplus = 0) => ({
  id: `${date}-${sport}-${min}`, sport_type: sport, name: `${sport} ${date}`, start_date_local: `${date}T08:00:00Z`,
  moving_time_s: min * 60, distance_m: km * 1000, total_elevation_m: dplus,
});
// Comme periodRange() du kit : la période se termine aujourd'hui (samedi 28/11/2026).
const SAT = new Date(2026, 10, 28);
const P = (id, days, end = SAT) => ({ id, days, end });
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ANCHOR = act('2025-01-05', 'Run', 30, 5); // historique chargé assez ancien pour comparer

describe('sports pratiqués', () => {
  it('ne propose que les sports des 52 dernières semaines, regroupés', () => {
    const ids = practicedSports([
      act('2026-11-20', 'TrailRun', 60, 10), act('2026-06-01', 'WeightTraining', 45),
      act('2025-11-01', 'Swim', 60, 3), // plus de 52 semaines : ignorée
    ], SAT).map((s) => s.id);
    expect(ids).toEqual(['ALL', 'C.A.P', 'AUTRE']);
  });
  it('métriques utiles par sport', () => {
    expect(metricsFor('NATATION').map((m) => m.id)).toEqual(['distance', 'time', 'count']);
    expect(metricsFor('AUTRE').map((m) => m.id)).toEqual(['time', 'count']);
    expect(metricsFor('ALL').map((m) => m.id)).toEqual(['time', 'distance', 'elevation', 'count']);
  });
});

describe('découpage selon la période', () => {
  it('1S : 7 barres par jour, la dernière = aujourd\'hui', () => {
    const v = buildVolume([ANCHOR, act('2026-11-28', 'Run', 40, 8)], P('1w', 7), 'ALL');
    expect(v.unit).toBe('day');
    expect(v.bars.map((b) => ymd(b.start))).toEqual(['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28']);
    expect(v.bars[6].title).toBe('Samedi 28 novembre');
    expect(v.bars[6].count).toBe(1);
  });
  it('1M = 4 semaines, 3M = 12, 6M = 24, du lundi au dimanche', () => {
    const m1 = buildVolume([], P('1m', 30));
    expect(m1.bars).toHaveLength(4);
    expect(ymd(m1.start)).toBe('2026-11-02');
    const m3 = buildVolume([], P('3m', 84));
    expect(m3.bars).toHaveLength(12);
    expect(ymd(m3.bars[0].start)).toBe('2026-09-07');
    expect(ymd(m3.bars[11].end)).toBe('2026-11-29');
    expect(m3.bars[11].title).toBe('Semaine du 23 au 29 nov. (en cours)');
    expect(buildVolume([], P('6m', 168)).bars).toHaveLength(24);
  });
  it('semaine à cheval sur deux mois : une seule barre', () => {
    const v = buildVolume([ANCHOR, act('2026-10-31', 'Ride', 120, 60, 400), act('2026-11-01', 'Run', 60, 12, 100)], P('3m', 84), 'ALL');
    const wk = v.bars.find((b) => ymd(b.start) === '2026-10-26');
    expect(wk.title).toBe('Semaine du 26 oct. au 1 nov.');
    expect(wk).toMatchObject({ count: 2, distance_m: 72000, time_s: 10800, elevation_m: 500 });
    expect(wk.activities.map((a) => a.sport_type)).toEqual(['Run', 'Ride']); // plus récente d'abord
  });
  it('1A : 12 mois, Année : mois depuis janvier', () => {
    const y1 = buildVolume([], P('1y', 364));
    expect(y1.bars.map((b) => b.tick)[0]).toBe('déc.');
    expect(y1.bars[11].title).toBe('Novembre 2026 (en cours)');
    expect(buildVolume([], P('ytd', 332)).bars).toHaveLength(11);
  });
  it('Année au 1er janvier : un seul mois, la veille n\'y compte pas', () => {
    const jan1 = new Date(2027, 0, 1);
    const v = buildVolume([ANCHOR, act('2026-01-01', 'Run', 50, 10), act('2026-12-31', 'Run', 60, 12), act('2027-01-01', 'Swim', 45, 2)], P('ytd', 1, jan1), 'ALL');
    expect(v.bars).toHaveLength(1);
    expect(v.total).toMatchObject({ count: 1, time_s: 2700 });
    expect(ymd(v.previous.start)).toBe('2026-01-01');
    expect(ymd(v.previous.end)).toBe('2026-01-01');
    expect(v.previous.total.count).toBe(1); // le 01/01/2026 seulement, pas le 31/12
  });
});

describe('période d\'avant', () => {
  const acts = [
    ANCHOR,
    act('2026-11-02', 'Run', 60, 10), act('2026-11-28', 'Ride', 120, 50), act('2026-11-29', 'Run', 30, 5), // le 29 est demain : hors période
    act('2026-10-05', 'Run', 60, 10), // 4 semaines d'avant, même stade
    act('2026-10-31', 'Ride', 60, 30), // samedi : même stade que samedi 28/11
    act('2026-11-01', 'Swim', 60, 3), // dimanche d'avant : au-delà du même stade, compté dans la moyenne seulement
    act('2026-09-30', 'Run', 600, 100), // avant la fenêtre d'avant
  ];
  it('compare au même stade et donne la moyenne des barres entières', () => {
    const v = buildVolume(acts, P('1m', 30), 'ALL');
    expect(v.total.time_s).toBe(180 * 60);
    expect(ymd(v.previous.start)).toBe('2026-10-05');
    expect(ymd(v.previous.end)).toBe('2026-10-31');
    expect(v.previous.total.time_s).toBe(120 * 60);
    expect(v.previous.avg.time_s).toBe((180 * 60) / 4);
    expect(deltaPercent(v, 'time')).toBe(50);
    expect(volumeSentence(v, 'time')).toBe("3h00 sur 4 semaines, 1h00 de plus que les 4 semaines d'avant.");
  });
  it('filtre par sport', () => {
    const v = buildVolume(acts, P('1m', 30), 'CYCLISME');
    expect(v.total).toMatchObject({ count: 1, distance_m: 50000 });
    expect(v.previous.total.count).toBe(1);
    expect(volumeSentence(v, 'distance')).toBe("50 km sur 4 semaines, 20 km de plus que les 4 semaines d'avant.");
  });
  it('historique trop court : pas de comparaison inventée', () => {
    const v = buildVolume([act('2026-11-10', 'Run', 60, 12)], P('3m', 84), 'ALL');
    expect(v.previous).toBeNull();
    expect(v.partial).toBe(true);
    expect(v.bars[0].known).toBe(false);
    expect(v.bars[11].known).toBe(true);
    expect(deltaPercent(v, 'time')).toBeNull();
    expect(volumeSentence(v, 'time')).toBe("1h00 depuis le 10 nov. Pas assez d'historique synchronisé pour comparer.");
  });
  it('aucune sortie : pas de phrase', () => {
    expect(volumeSentence(buildVolume([], P('3m', 84)), 'time')).toBeNull();
  });
  it('sport arrêté sur la période : phrase neutre, sans « 0 km de moins »', () => {
    const v = buildVolume([ANCHOR, act('2026-10-10', 'Swim', 60, 3)], P('1m', 30), 'NATATION');
    expect(volumeSentence(v, 'distance')).toBe("Aucune séance sur 4 semaines, contre 3 km les 4 semaines d'avant.");
  });
});

describe('affichage', () => {
  it('formate en français', () => {
    expect(formatMetric('time', 45 * 60)).toEqual({ num: '45', unit: 'min' });
    expect(formatMetric('time', 760 * 60)).toEqual({ num: '12h40', unit: '' });
    expect(formatMetric('distance', 2400)).toEqual({ num: '2,4', unit: 'km' });
    expect(formatMetric('distance', 1234567).num).toMatch(/^1\s235$/);
    expect(formatMetric('count', 1)).toEqual({ num: '1', unit: 'séance' });
    expect(chartValue('time', 5400)).toBe(1.5);
    expect(chartValue('distance', 12345)).toBe(12.3);
  });
});
