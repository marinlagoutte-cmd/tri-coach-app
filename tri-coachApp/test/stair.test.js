import { describe, it, expect } from 'vitest';
import { stravaSportToDiscipline } from '../lib/stravaClient';
import { classifyDiscipline, shortLabel } from '../lib/workouts';
import { stravaSportGroup, computeActivityLoad } from '../lib/analytics';
import { WORKOUT_TYPES } from '../lib/planSchema';
import { parseSeasonPlan } from '../lib/seasonImport';
import { findAutoMatch } from '../lib/stravaMatch';
import { findPastUnconfirmedSessions } from '../lib/recentTraining';
import { toActivityRow } from '../lib/strava';
import { buildWeeklyRecap } from '../lib/weeklyRecap';
import { describeActivityFacts, activityDiscipline } from '../lib/activityFacts';
import { buildVolume, practicedSports, metricsFor, rawValue } from '../lib/progress/volume';
import { buildJournal, weekSentence } from '../lib/progress/journal';
import { buildLoadSeries } from '../lib/progress/fitness';
import { computeZoneTime, zoneOptions, resolveZoneSets } from '../lib/progress/zones';
import {
  isStairActivity, normalizeStairActivity, isStairTitle, stairFloors, formatStairSummary,
} from '../lib/stair';

// Activité réelle du 04/12/2026 (Strava 21228881452) : 47'44, 633 m, ni distance ni FC.
const STAIR = {
  id: 21228881452, sport_type: 'StairStepper', name: 'Stair-Stepper', start_date_local: '2026-12-04T17:00:00Z',
  moving_time_s: 2864, distance_m: 0, total_elevation_m: 633, average_heartrate: null,
};
const RUN = { id: 2, sport_type: 'Run', name: 'Footing', start_date_local: '2026-12-04T08:00:00Z', moving_time_s: 3600, distance_m: 10000, total_elevation_m: 80 };

describe('classification Escalier', () => {
  it('StairStepper → discipline ESCALIER, séance prévue ESCALIER/Stair → libellé STAIR', () => {
    expect(stravaSportToDiscipline('StairStepper')).toBe('ESCALIER');
    expect(classifyDiscipline('ESCALIER')).toBe('ESCALIER');
    expect(classifyDiscipline('Stair-Stepper')).toBe('ESCALIER');
    expect(shortLabel('ESCALIER')).toBe('STAIR');
    expect(WORKOUT_TYPES).toContain('ESCALIER');
  });
  it('les autres disciplines ne bougent pas', () => {
    expect(stravaSportToDiscipline('TrailRun')).toBe('C.A.P');
    expect(stravaSportToDiscipline('WeightTraining')).toBeNull();
    expect(classifyDiscipline('RENFO')).toBeNull();
    expect(classifyDiscipline('C.A.P')).toBe('C.A.P');
  });
  it('analytics : libellé Escalier, filtre propre', () => {
    expect(stravaSportGroup('StairStepper')).toMatchObject({ key: 'StairStepper', label: 'Escalier' });
  });
  it('activité lue « TrailRun » mais nommée Stair-Stepper et sans distance : reconnue et normalisée', () => {
    const asTrail = { ...STAIR, sport_type: 'TrailRun' };
    expect(isStairActivity(asTrail)).toBe(true);
    expect(normalizeStairActivity(asTrail).sport_type).toBe('StairStepper');
    // un vrai trail (avec distance) ou un autre nom n'est jamais touché
    expect(isStairActivity({ ...RUN, sport_type: 'TrailRun', name: 'Escalier du Sacré-Cœur' })).toBe(false);
    expect(isStairActivity({ sport_type: 'TrailRun', name: 'Trail', distance_m: 0 })).toBe(false);
    expect(toActivityRow({ id: 1, sport_type: 'TrailRun', name: 'Stair-Stepper', distance: 0, total_elevation_gain: 633, start_date: 'x', start_date_local: 'x' }, 'u').sport_type).toBe('StairStepper');
    expect(toActivityRow({ id: 1, sport_type: 'Run', name: 'Footing', distance: 5000, start_date: 'x', start_date_local: 'x' }, 'u').sport_type).toBe('Run');
  });
});

describe('affichage « Escalier · 47 min · 633 m D+ · ≈ 211 étages »', () => {
  it('3 m par étage, minutes entières', () => {
    expect(stairFloors(633)).toBe(211);
    expect(formatStairSummary(STAIR)).toBe('Escalier · 47 min · 633 m D+ · ≈ 211 étages');
  });
  it('heures, étage unique, parties absentes', () => {
    expect(formatStairSummary({ moving_time_s: 3900, total_elevation_m: 3 })).toBe('Escalier · 1h05 · 3 m D+ · ≈ 1 étage');
    expect(formatStairSummary({ moving_time_s: 1200, total_elevation_m: 0 })).toBe('Escalier · 20 min');
  });
});

describe('D+ dans la Progression', () => {
  const SAT = new Date(2026, 11, 5); // samedi 05/12/2026
  const period = { id: '1w', days: 7, end: SAT };
  const acts = [STAIR, RUN, { id: 9, sport_type: 'Run', start_date_local: '2025-01-05T08:00:00Z', moving_time_s: 1800, distance_m: 5000 }];

  it('Escalier est un sport proposé, avec D+ en première mesure', () => {
    expect(practicedSports(acts, SAT).map((s) => s.id)).toEqual(['ALL', 'C.A.P', 'ESCALIER']);
    expect(metricsFor('ESCALIER').map((m) => m.id)).toEqual(['elevation', 'time', 'count']);
  });
  it('volume : le D+ de l\'escalier compte dans « tous sports » et dans son propre sport', () => {
    const all = buildVolume(acts, period, 'ALL');
    expect(rawValue(all.total, 'elevation')).toBe(633 + 80);
    const stair = buildVolume(acts, period, 'ESCALIER');
    expect(rawValue(stair.total, 'elevation')).toBe(633);
    expect(stair.total.count).toBe(1);
    expect(rawValue(buildVolume(acts, period, 'C.A.P').total, 'elevation')).toBe(80);
  });
  it('journal : total de la semaine en D+, sport Escalier, phrase', () => {
    const j = buildJournal(acts, { start: new Date(2026, 11, 1), end: SAT, today: SAT });
    const week = j.weeks.at(-1);
    expect(week.totals.elevation).toBe(633 + 80);
    expect(j.sports).toContain('ESCALIER');
    expect(buildJournal(acts, { start: new Date(2026, 11, 1), end: SAT, today: SAT, sport: 'ESCALIER' }).weeks.at(-1).totals.elevation).toBe(633);
    expect(weekSentence(week, null)).toBe('2 séances cette semaine, dont 1 course et 1 séance d\'escalier.');
  });
});

describe('charge (forme / fatigue)', () => {
  it('sans FC : même règle que les autres sorties sans capteur, durée × 0,7 (Z2), signalée estimée', () => {
    expect(computeActivityLoad(STAIR, { fcMax: 190 })).toEqual({ load: Math.round((2864 / 60) * 0.7), zone: null, estimated: true });
    const s = buildLoadSeries([STAIR], { fcMax: 190 }, new Date(2026, 11, 5));
    expect(s.days.find((d) => d.key === '2026-12-04').load).toBe(33);
    expect(s).toMatchObject({ totalCount: 1, estimatedCount: 1 });
  });
  it('avec une FC moyenne (montre), la zone mesurée prime', () => {
    expect(computeActivityLoad({ ...STAIR, average_heartrate: 170 }, { fcMax: 190 }).estimated).toBe(false);
  });
});

describe('zones', () => {
  const { zones: sets } = resolveZoneSets({ profile: { fcMax: 200, ftp: 300, vma: 18 } });
  const period = { start: new Date(2026, 11, 1), end: new Date(2026, 11, 5) };
  it('saisie manuelle sans FC : rien n\'est compté, pas de groupe Escalier proposé', () => {
    expect(computeZoneTime([STAIR], { metric: 'hr', group: 'all', sets, ...period }).totalSeconds).toBe(0);
    expect(zoneOptions([STAIR], period)).toEqual([]);
  });
  it('avec une FC moyenne, l\'escalier a son groupe et ses bornes de FC course', () => {
    const withHr = { ...STAIR, average_heartrate: 150 };
    expect(zoneOptions([withHr], period).map((g) => g.id)).toEqual(['all', 'stair']);
    expect(computeZoneTime([withHr], { metric: 'hr', group: 'stair', sets, ...period }).totalSeconds).toBe(2864);
  });
});

describe('rapprochement séance prévue ↔ séance réalisée', () => {
  const stairPlanned = { id: 'w-stair', day: 'Vendredi', type: 'ESCALIER', title: 'Escalier D+ (Technogym Climb)', duration: '45 min', code: 'C10' };
  const runPlanned = { id: 'w-run', day: 'Vendredi', type: 'C.A.P', title: 'Footing', duration: '1h' };
  const week = { N: [runPlanned, stairPlanned], 'N+1': [] };

  it('une activité StairStepper se rapproche de la séance Escalier, jamais du footing', () => {
    expect(findAutoMatch(STAIR, week)).toEqual({ weekKey: 'N', workoutId: 'w-stair', confidence: 'exact' });
    expect(findAutoMatch(RUN, week)).toMatchObject({ workoutId: 'w-run', confidence: 'exact' });
  });
  it('autre jour de la semaine : suggestion approchée', () => {
    expect(findAutoMatch({ ...STAIR, start_date_local: '2026-12-02T17:00:00Z' }, week)).toMatchObject({ workoutId: 'w-stair', confidence: 'fuzzy' });
  });
  it('sans séance Escalier prévue : aucune suggestion (pas de rapprochement avec un footing)', () => {
    expect(findAutoMatch(STAIR, { N: [runPlanned], 'N+1': [] }).workoutId).toBeNull();
  });
  it('une séance Escalier passée faite le jour prévu est « done » (pas « manquée »)', () => {
    const [past] = findPastUnconfirmedSessions({
      workoutsN: [stairPlanned], activities: [STAIR], feedbackHistory: [], todayIso: '2026-12-05', weekStartIso: '2026-11-30',
    });
    expect(past.status).toBe('done');
  });
  it('le plan importé : titre « Escalier » → type ESCALIER, le tapis C9 reste C.A.P', () => {
    const plan = parseSeasonPlan({
      format: 'tri-coach-season-plan', version: 1, meta: {},
      weeks: [{
        weekStart: '2026-12-07', sessions: [
          { day: 'Mardi', type: 'C.A.P', title: 'Tapis D+ : marche et trot lent', duration: '45 min', code: 'C9' },
          { day: 'Mercredi', type: 'C.A.P', title: 'C10 · Escalier D+ (Technogym Climb)', duration: '45 min', code: 'C10' },
          { day: 'Jeudi', type: 'RENFO', title: 'Escalier du Sacré-Cœur : 5 montées (rues, escaliers)', duration: '40 min' },
        ],
      }],
    });
    const byDay = Object.fromEntries(plan.weeks[0].sessions.map((s) => [s.day, s.type]));
    expect(byDay).toMatchObject({ Mardi: 'C.A.P', Mercredi: 'ESCALIER', Jeudi: 'RENFO' });
    expect(isStairTitle('Footing + escaliers')).toBe(false);
    expect(isStairTitle('Escalier D+ (Technogym Climb)')).toBe(true);
  });
});

describe('récap hebdo et faits d\'activité', () => {
  it('le récap donne le D+ de l\'escalier', () => {
    const { body } = buildWeeklyRecap({ activities: [STAIR], plannedCount: 0 });
    expect(body).toContain('🪜 Escalier 1× 633 m D+');
  });
  it('faits pour le retour de séance : discipline ESCALIER avec D+', () => {
    expect(activityDiscipline(STAIR)).toBe('ESCALIER');
    expect(describeActivityFacts(STAIR)[0]).toContain('D+ 633 m');
  });
});
