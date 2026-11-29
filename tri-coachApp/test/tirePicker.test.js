import { describe, it, expect } from 'vitest';
import { computeTirePressure } from '../lib/tirePressure';
import { tireById, rimById, tireModels, inputsFromSetup, effectiveMaxBar, fitWarnings, AEROAD_SETUP } from '../lib/tirePicker';

describe('catalogue → calculateur', () => {
  it('la configuration de l\'Aeroad existe dans le catalogue', () => {
    expect(rimById(AEROAD_SETUP.rimId)?.internalMm).toBe(22);
    expect(tireById(AEROAD_SETUP.frontTireId)?.nominalWidthMm).toBe(28);
    expect(tireById(AEROAD_SETUP.rearTireId)?.nominalWidthMm).toBe(26);
  });
  it('remplit largeur réelle, type, carcasse et pression max depuis le pneu et la jante', () => {
    const rim = rimById(AEROAD_SETUP.rimId);
    const front = inputsFromSetup(tireById(AEROAD_SETUP.frontTireId), rim);
    expect(front.tireType).toBe('tubeless');
    expect(front.maxBar).toBe(6.5); // jante à crochets : max du flanc
    expect(front.tireWidthMm).toBeGreaterThanOrEqual(28);
    expect(front.tireWidthMm).toBeLessThanOrEqual(31);
    expect(inputsFromSetup(tireById(AEROAD_SETUP.rearTireId), rim).maxBar).toBe(7);
  });
  it('jante hookless : limite le maxi (flanc hookless et plafond par largeur)', () => {
    const tire = tireById('continental-grand-prix-5000-s-tr-black-32');
    expect(effectiveMaxBar(tire, { hookless: true }, 32)).toBe(4.5);
    expect(effectiveMaxBar(tire, { hookless: false }, 32)).toBe(5);
  });
  it('avertit si le poids ou la largeur sortent des plages', () => {
    const rim = { internalMm: 22, tireWidthRangeMm: [26, 34], maxSystemKg: 110, hookless: false };
    const tire25 = { nominalWidthMm: 25, rimRangeMm: [15, 23] };
    expect(fitWarnings({ tire: tire25, rim, systemWeightKg: 120 })).toHaveLength(2);
    expect(fitWarnings({ tire: { nominalWidthMm: 28, rimRangeMm: [15, 23] }, rim, systemWeightKg: 80 })).toEqual([]);
  });
  it('liste les modèles avec leurs largeurs triées', () => {
    const m = tireModels().find((x) => x.label.startsWith('Grand Prix 5000 S TR'));
    expect(m.widths.map((w) => w.nominalMm)).toEqual([...m.widths.map((w) => w.nominalMm)].sort((a, b) => a - b));
  });
});

describe('pneu arrière différent', () => {
  it('calcule l\'arrière avec sa propre largeur et sa propre pression max', () => {
    const base = { systemWeightKg: 75, tireWidthMm: 28, tireType: 'tubeless', knownMaxBar: 6.5 };
    const same = computeTirePressure(base);
    const narrowRear = computeTirePressure({ ...base, rearTireWidthMm: 26, rearKnownMaxBar: 7 });
    expect(narrowRear.front.bar).toBe(same.front.bar);
    expect(narrowRear.rear.bar).toBeGreaterThan(same.rear.bar);
  });
});
