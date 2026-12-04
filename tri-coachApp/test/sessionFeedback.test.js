import { describe, it, expect } from 'vitest';
import { upsertSessionFeedback, FEEDBACK_NOTE_MAX } from '../lib/feedback';

const W = { id: 'w1', day: 'Mardi', rpe: 'RPE 5/10', title: 'Footing' };
const OTHER = { workoutId: 'w0', day: 'Lundi', difficulty: 5, capacity: 6, expectedDifficulty: 5, timestamp: 100 };

describe('ressenti d\'une séance (upsertSessionFeedback)', () => {
  it('ajoute un ressenti neuf avec sa note nettoyée', () => {
    const r = upsertSessionFeedback([OTHER], W, { difficulty: 6, capacity: 7, note: '  jambes lourdes  ' }, { now: 500 });
    expect(r.isEdit).toBe(false);
    expect(r.history).toHaveLength(2);
    expect(r.entry).toEqual({ workoutId: 'w1', day: 'Mardi', difficulty: 6, capacity: 7, expectedDifficulty: 5, timestamp: 500, note: 'jambes lourdes' });
  });

  it('une note vide est omise, une note trop longue est tronquée', () => {
    expect(upsertSessionFeedback([], W, { difficulty: 5, capacity: 5, note: '   ' }, { now: 1 }).entry).not.toHaveProperty('note');
    expect(upsertSessionFeedback([], W, { difficulty: 5, capacity: 5, note: 'x'.repeat(1000) }, { now: 1 }).entry.note).toHaveLength(FEEDBACK_NOTE_MAX);
  });

  it('corrige le ressenti existant à sa place, avec sa date d\'origine', () => {
    const first = upsertSessionFeedback([OTHER], W, { difficulty: 6, capacity: 7 }, { now: 500 }).history;
    const after = upsertSessionFeedback([...first, { ...OTHER, workoutId: 'w2', timestamp: 600 }], W, { difficulty: 8, capacity: 5, note: 'finalement dur' }, { now: 900 });
    expect(after.isEdit).toBe(true);
    expect(after.history.map((f) => f.workoutId)).toEqual(['w0', 'w1', 'w2']);
    expect(after.entry).toMatchObject({ difficulty: 8, capacity: 5, note: 'finalement dur', timestamp: 500, editedAt: 900 });
  });

  it('l\'ancien ressenti de la séance ne fausse pas la calibration du nouveau', () => {
    const history = [{ workoutId: 'w1', day: 'Mardi', difficulty: 9, capacity: 6, expectedDifficulty: 3, timestamp: 1 }];
    // Sans l'exclusion, l'écart habituel (+6) masquerait ce mauvais jour : dureté 8 contre 5 prévu, forme 3.
    const r = upsertSessionFeedback(history, W, { difficulty: 8, capacity: 3 }, { now: 2 });
    expect(r.analysis.needsCheck).toBe(true);
  });

  it('ramène à un seul ressenti les doublons hérités de l\'ancien enregistrement', () => {
    const dup = [{ ...OTHER, workoutId: 'w1', timestamp: 1 }, OTHER, { ...OTHER, workoutId: 'w1', timestamp: 2 }];
    const r = upsertSessionFeedback(dup, W, { difficulty: 4, capacity: 4 }, { now: 9 });
    expect(r.history.filter((f) => f.workoutId === 'w1')).toHaveLength(1);
    expect(r.history).toHaveLength(2);
  });
});
