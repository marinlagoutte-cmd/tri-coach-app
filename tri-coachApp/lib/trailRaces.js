// lib/trailRaces.js — contrat commun aux outils « Matériel de course » et « Nutrition » :
// les courses de trail du plan de saison importé (seasonPlan.races), leur distance / D+
// lus dans la fiche, et les catégories de distance qui pilotent les présélections.
// Rien n'est inventé : les valeurs viennent de la fiche de course du plan ; une course
// absente du plan se saisit à la main (km + D+).

export const TRAIL_CATEGORIES = [
  { id: 'court', label: 'Trail court (moins de 30 km)', maxKm: 30 },
  { id: 'moyen', label: 'Trail moyen (30 à 59 km)', maxKm: 60 },
  { id: 'long', label: 'Trail long (60 à 99 km)', maxKm: 100 },
  { id: 'ultra', label: 'Ultra (100 à 159 km)', maxKm: 160 },
  { id: 'ultra160', label: 'Ultra (160 km et plus)', maxKm: Infinity },
];

// Formats FFTri usuels (distances nominales).
export const TRI_FORMATS = [
  { id: 'xs', label: 'XS', swimM: 400, bikeKm: 10, runKm: 2.5 },
  { id: 's', label: 'S', swimM: 750, bikeKm: 20, runKm: 5 },
  { id: 'm', label: 'M', swimM: 1500, bikeKm: 40, runKm: 10 },
  { id: 'l', label: 'L', swimM: 1900, bikeKm: 90, runKm: 21.1 },
  { id: 'xl', label: 'XL', swimM: 3800, bikeKm: 180, runKm: 42.2 },
];

const num = (s) => Number(String(s).replace(/[\s  ]/g, '').replace(',', '.'));

/** Première distance (km) et premier dénivelé (m D+) cités dans le champ « format » d'une fiche. */
export function parseTrailFormat(format = '') {
  const km = /(\d[\d\s  ]*(?:[.,]\d+)?)\s*km/i.exec(format);
  const d = /(\d[\d\s  ]*)\s*m\s*D\+/i.exec(format);
  return { km: km ? num(km[1]) : null, dplus: d ? num(d[1]) : null };
}

export function trailCategory(km) {
  if (!Number.isFinite(km)) return null;
  return TRAIL_CATEGORIES.find((c) => km < c.maxKm) || TRAIL_CATEGORIES[TRAIL_CATEGORIES.length - 1];
}

/** Courses de trail / ultra du plan, triées par date. */
export function trailRacesFromPlan(races = []) {
  return (races || [])
    .filter((r) => /trail/i.test(r?.type || ''))
    .map((r) => {
      const { km, dplus } = parseTrailFormat(r.format);
      return { id: r.id, name: r.name, date: r.date, place: r.place || '', priority: r.priority, km, dplus, category: trailCategory(km)?.id || null, sheet: r };
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/** Triathlons / duathlons du plan, avec le format reconnu (XS, S, M, L, XL) quand la fiche le dit. */
export function triRacesFromPlan(races = []) {
  return (races || [])
    .filter((r) => /triathlon|duathlon/i.test(r?.type || ''))
    .map((r) => {
      const m = /(?:^|[\s:(])(XS|S|M|L|XL)\s*(?:drafting|avec|:|\b)/.exec(r.format || '');
      return { id: r.id, name: r.name, date: r.date, formatId: m ? m[1].toLowerCase() : null, sport: /duathlon/i.test(r.type) ? 'duathlon' : 'triathlon', sheet: r };
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
