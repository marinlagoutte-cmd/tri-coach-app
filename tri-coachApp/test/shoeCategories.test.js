import { describe, it, expect } from 'vitest';
import { guessShoeCategory, lifespanAfterMove, shoeCategoryOf, bikeGroupOf, shoeCategoryDefaultKm } from '../lib/shoeCategories';

describe('catégories de chaussures', () => {
  it('durées de vie par défaut : carbone 500, trail 600, fractionné et footing 800', () => {
    expect(['carbone', 'trail', 'fractionne', 'footing'].map(shoeCategoryDefaultKm)).toEqual([500, 600, 800, 800]);
  });
  it('propose une catégorie d\'après le nom', () => {
    expect(guessShoeCategory('Adidas Adizero Adios Pro 3')).toBe('carbone');
    expect(guessShoeCategory('Saucony Peregrine 13')).toBe('trail');
    expect(guessShoeCategory('Adidas Boston 13')).toBe('fractionne');
    expect(guessShoeCategory('On Cloud Monster 2')).toBe('footing');
    expect(guessShoeCategory('Brooks Adrenaline', true)).toBe('inactif');
  });
  it('la durée suit la catégorie sauf si elle a été réglée à la main', () => {
    expect(lifespanAfterMove(600, 'carbone')).toBe(500);
    expect(lifespanAfterMove(700, 'carbone')).toBeNull();
    expect(lifespanAfterMove(500, 'footing')).toBe(800);
    expect(lifespanAfterMove(800, 'inactif')).toBeNull();
  });
  it('lit la catégorie et le groupe de vélo enregistrés', () => {
    expect(shoeCategoryOf({ zone_notes: { shoe_category: 'trail' } })).toBe('trail');
    expect(shoeCategoryOf({ zone_notes: null })).toBeNull();
    expect(bikeGroupOf({ retired: true })).toBe('inactif');
    expect(bikeGroupOf({ retired: true, zone_notes: { bike_group: 'actif' } })).toBe('actif');
  });
});
