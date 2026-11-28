import { describe, it, expect } from 'vitest';
import { defaultHrZones, defaultPowerZones, defaultPaceZones, estimateZonesFromActivities } from '../lib/zones';
import {
  activityZoneSeconds, computeZoneTime, zoneOptions, resolveZoneSets, zonesForActivity,
  formatHM, zoneRangeLabel, speedToPaceLabel, paceLabelToSpeed, zoneSetKey,
} from '../lib/progress/zones';

const hr = defaultHrZones(200); // Z1 0, Z2 120, Z3 144, Z4 164, Z5 178
const { zones: sets } = resolveZoneSets({ profile: { fcMax: 200, ftp: 300, vma: 18 } });
const period = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 28) };

const run = (over = {}) => ({ id: 1, sport_type: 'Run', name: 'Footing', start_date_local: '2026-11-10T08:00:00Z', moving_time_s: 3600, average_heartrate: 130, ...over });

describe('activityZoneSeconds', () => {
  it('flux : compte le temps réellement passé dans chaque zone', () => {
    // 0→20 s à 110 bpm (Z1), 20→40 s à 150 (Z3), 40→60 s à 190 (Z5), alors que la moyenne est en Z2
    const streams = { time: { data: [0, 20, 40, 60] }, heartrate: { data: [110, 150, 190, 190] } };
    const res = activityZoneSeconds(run({ streams }), hr, 'hr');
    expect(res).toEqual({ seconds: { Z1: 20, Z3: 20, Z5: 20 }, measured: true });
  });

  it('flux : ignore les trous (pause) et la FC perdue', () => {
    const streams = { time: { data: [0, 10, 300, 310] }, heartrate: { data: [130, 0, 130, 130] } };
    const res = activityZoneSeconds(run({ streams }), hr, 'hr');
    expect(res).toEqual({ seconds: { Z2: 20 }, measured: true });
  });

  it('sans flux : toute la sortie dans la zone de sa moyenne', () => {
    expect(activityZoneSeconds(run(), hr, 'hr')).toEqual({ seconds: { Z2: 3600 }, measured: false });
  });

  it('allure : vitesse m/s convertie en km/h', () => {
    const pace = defaultPaceZones(18); // Z2 dès 11,16 km/h
    expect(activityZoneSeconds(run({ average_speed_ms: 3.2 }), pace, 'pace').seconds).toEqual({ Z2: 3600 });
  });

  it('puissance : 0 W (roue libre) compte en Z1', () => {
    const streams = { time: { data: [0, 30, 60] }, watts: { data: [0, 320, 320] } };
    const res = activityZoneSeconds({ sport_type: 'Ride', streams, moving_time_s: 60 }, defaultPowerZones(300), 'power');
    expect(res.seconds).toEqual({ Z1: 30, Z5: 30 });
  });

  it('aucune donnée : null', () => {
    expect(activityZoneSeconds(run({ average_heartrate: null }), hr, 'hr')).toBeNull();
  });
});

describe('computeZoneTime', () => {
  const acts = [
    run({ id: 1, average_heartrate: 130 }), // Z2, 1 h
    run({ id: 2, average_heartrate: 170, moving_time_s: 1800 }), // Z4, 30 min
    { id: 3, sport_type: 'Ride', name: 'Vélo', start_date_local: '2026-11-12T08:00:00Z', moving_time_s: 7200, average_heartrate: 110, average_watts: 200 }, // Z1, 2 h
    run({ id: 4, start_date_local: '2026-10-01T08:00:00Z' }), // hors période
    { id: 5, sport_type: 'WeightTraining', start_date_local: '2026-11-12T08:00:00Z', moving_time_s: 3600, average_heartrate: 100 }, // sport non compté
  ];

  it('tous sports : % de temps, endurance, sorties estimées', () => {
    const r = computeZoneTime(acts, { metric: 'hr', group: 'all', sets, ...period });
    expect(r.totalSeconds).toBe(3600 + 1800 + 7200);
    expect(r.enduranceSeconds).toBe(3600 + 7200);
    expect(r.zones.map((z) => z.pct)).toEqual([57, 29, 0, 14, 0]);
    expect(r.estimated).toBe(3);
    expect(r.measured).toBe(0);
    expect(r.contributions.Z1[0].act.id).toBe(3);
  });

  it('filtre par sport et puissance vélo seulement', () => {
    const r = computeZoneTime(acts, { metric: 'power', group: 'bike', sets, ...period });
    expect(r.totalSeconds).toBe(7200);
    expect(r.zones.find((z) => z.seconds).zone).toBe('Z2'); // 200 W / FTP 300 = 67 %
  });

  it('contributions triées par apport décroissant', () => {
    const r = computeZoneTime([run({ id: 'a', moving_time_s: 600 }), run({ id: 'b', moving_time_s: 4000 })], { metric: 'hr', sets, ...period });
    expect(r.contributions.Z2.map((c) => c.act.id)).toEqual(['b', 'a']);
  });
});

describe('zoneOptions', () => {
  it('ne propose que les sports pratiqués et les types avec données', () => {
    const opts = zoneOptions([
      run({ average_speed_ms: 3 }),
      { sport_type: 'Ride', start_date_local: '2026-11-12', moving_time_s: 60, average_watts: 200 },
    ], period);
    expect(opts).toEqual([
      { id: 'all', label: 'Tous', metrics: ['hr'] },
      { id: 'run', label: 'Course', metrics: ['hr', 'pace'] },
      { id: 'bike', label: 'Vélo', metrics: ['power'] },
    ]);
  });

  it('rien sur la période : aucune option', () => {
    expect(zoneOptions([run({ start_date_local: '2025-01-01' })], period)).toEqual([]);
  });
});

describe('resolveZoneSets', () => {
  it('manuel : valeur enregistrée plausible > profil', () => {
    const stored = { hrRun: defaultHrZones(180), hrBike: [{ zone: 'Z1', min: 382 }] };
    const r = resolveZoneSets({ stored, profile: { fcMax: 200 } });
    expect(r.sources.hrRun).toBe('manual');
    expect(r.zones.hrRun[1].min).toBe(108);
    expect(r.sources.hrBike).toBe('profile'); // valeur corrompue ignorée
    expect(r.sources.powerBike).toBe('generic');
  });

  it('auto : estimation Strava, sinon profil', () => {
    const acts = [{ sport_type: 'Ride', moving_time_s: 1800, average_watts: 300, average_heartrate: 160 }];
    const r = resolveZoneSets({ profile: { fcMax: 200 }, autoBike: estimateZonesFromActivities(acts, 'bike'), mode: 'auto' });
    expect(r.sources.powerBike).toBe('auto');
    expect(r.zones.powerBike[4].min).toBe(Math.round(285 * 1.06));
    expect(r.sources.hrRun).toBe('auto-fallback');
  });

  it('natation : bornes FC de la course ; pas de puissance en course', () => {
    expect(zonesForActivity({ sport_type: 'Swim' }, 'hr', sets)).toBe(sets.hrRun);
    expect(zonesForActivity({ sport_type: 'Run' }, 'power', sets)).toBeNull();
    expect(zoneSetKey('power', 'bike')).toBe('powerBike');
  });
});

describe('formats', () => {
  it('durées au format de l\'app, allures et plages', () => {
    expect(formatHM(7500)).toBe('2h05');
    expect(formatHM(1740)).toBe('29 min');
    expect(speedToPaceLabel(12)).toBe('5:00');
    expect(paceLabelToSpeed('5:00')).toBe(12);
    expect(zoneRangeLabel(hr, 0, 'hr')).toBe('< 120 bpm');
    expect(zoneRangeLabel(hr, 1, 'hr')).toBe('120–144 bpm');
    expect(zoneRangeLabel(hr, 4, 'hr')).toBe('≥ 178 bpm');
    expect(zoneRangeLabel(defaultPaceZones(18), 4, 'pace')).toBe('≤ 3:37 /km');
  });
});
