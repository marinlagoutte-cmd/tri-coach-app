import { describe, it, expect } from 'vitest';
import { parseTrailFormat, trailCategory, trailRacesFromPlan, triRacesFromPlan } from '../lib/trailRaces';

describe('trailRaces', () => {
  it('lit km et D+ dans les formats du plan v13', () => {
    expect(parseTrailFormat('≈ 35 km / 2 631 m D+ (2026). Le grand format fait 57,8 km / 4 048 m D+')).toEqual({ km: 35, dplus: 2631 });
    expect(parseTrailFormat('2026 : 41,5 km / 2 741 m D+. Formats 2027 non publiés')).toEqual({ km: 41.5, dplus: 2741 });
    expect(parseTrailFormat('150 km, 11 200 m D+, 11 150 m D- (2026)')).toEqual({ km: 150, dplus: 11200 });
    expect(parseTrailFormat('Tu es bénévole')).toEqual({ km: null, dplus: null });
  });
  it('classe par distance', () => {
    expect(trailCategory(35).id).toBe('moyen');
    expect(trailCategory(150).id).toBe('ultra');
    expect(trailCategory(null)).toBe(null);
  });
  it('filtre trail et triathlon', () => {
    const races = [
      { id: 'a', name: 'A', type: 'Ultra-trail', format: '150 km, 11 200 m D+', date: '2027-08-20' },
      { id: 'b', name: 'B', type: 'Triathlon D3', format: 'S drafting : 750 m / 20 km / 5 km', date: '2027-05-09' },
      { id: 'c', name: 'C', type: 'Bénévolat club', format: 'Tu es bénévole', date: '2027-01-10' },
    ];
    expect(trailRacesFromPlan(races).map((r) => r.id)).toEqual(['a']);
    expect(triRacesFromPlan(races)[0].formatId).toBe('s');
  });
});
