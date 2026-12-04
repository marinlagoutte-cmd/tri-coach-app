import { describe, it, expect, vi } from 'vitest';
import { altitudeGainM, needsTrainerElevation, withTrainerElevation } from '../lib/trainerElevation';

// Rampe de tapis comme celle du 1/12/2026 : 20 m → 727 m (707 m de D+), avec un palier au milieu.
const ramp = (from, to, n) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
const TREADMILL_RAMP = [...ramp(20, 400, 500), ...Array(200).fill(400), ...ramp(400, 727, 300)];

const RUN = { id: 21193267916, sport_type: 'Run', trainer: true, total_elevation_gain: 0 };
const ROW = { id: 21193267916, total_elevation_m: 0, distance_m: 10000 };

describe('altitudeGainM', () => {
  it('somme les montées d\'une rampe de tapis', () => {
    expect(altitudeGainM(TREADMILL_RAMP)).toBe(707);
  });

  it('compte les montées seulement : une descente entre deux rampes ne retire rien', () => {
    expect(altitudeGainM([...ramp(0, 100, 50), ...ramp(100, 40, 20), ...ramp(40, 140, 50)])).toBe(200);
  });

  it('ignore le bruit d\'un tapis à plat (amplitude < 10 m) et les flux vides ou invalides', () => {
    expect(altitudeGainM([20, 20.4, 19.8, 20.6, 20.1, 20.9, 19.7, 20.3])).toBe(0);
    expect(altitudeGainM([])).toBe(0);
    expect(altitudeGainM([20])).toBe(0);
    expect(altitudeGainM(null)).toBe(0);
    expect(altitudeGainM([20, null, 30, undefined, 45])).toBe(25);
  });
});

describe('needsTrainerElevation', () => {
  it('tapis à 0 m : oui', () => {
    expect(needsTrainerElevation(RUN)).toBe(true);
    expect(needsTrainerElevation({ ...RUN, sport_type: 'Walk' })).toBe(true);
    expect(needsTrainerElevation({ ...RUN, total_elevation_gain: undefined })).toBe(true);
  });

  it('sortie en extérieur, D+ déjà connu, escalier ou autre sport : non', () => {
    expect(needsTrainerElevation({ ...RUN, trainer: false })).toBe(false);
    expect(needsTrainerElevation({ ...RUN, total_elevation_gain: 36 })).toBe(false);
    expect(needsTrainerElevation({ ...RUN, sport_type: 'Ride' })).toBe(false);
    expect(needsTrainerElevation({ ...RUN, sport_type: 'StairStepper' })).toBe(false);
    expect(needsTrainerElevation(null)).toBe(false);
  });
});

describe('withTrainerElevation', () => {
  it('renseigne le D+ d\'après l\'altitude et laisse le reste de la ligne intact', async () => {
    const fetchStreams = vi.fn(async () => ({ altitude: { data: TREADMILL_RAMP } }));
    const row = await withTrainerElevation('tok', RUN, ROW, fetchStreams);
    expect(fetchStreams).toHaveBeenCalledWith('tok', RUN.id);
    expect(row).toEqual({ ...ROW, total_elevation_m: 707 });
    expect(ROW.total_elevation_m).toBe(0); // la ligne d'origine n'est pas modifiée
  });

  it('n\'appelle pas Strava pour une sortie en extérieur', async () => {
    const fetchStreams = vi.fn();
    expect(await withTrainerElevation('tok', { ...RUN, trainer: false }, ROW, fetchStreams)).toBe(ROW);
    expect(fetchStreams).not.toHaveBeenCalled();
  });

  it('tapis à plat (pas d\'altitude) ou flux en erreur : la ligne reste telle quelle', async () => {
    expect(await withTrainerElevation('tok', RUN, ROW, async () => ({ time: { data: [1, 2] } }))).toBe(ROW);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await withTrainerElevation('tok', RUN, ROW, async () => { throw new Error('429'); })).toBe(ROW);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
