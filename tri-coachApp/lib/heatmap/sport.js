// lib/heatmap/sport.js — sports de la carte de chaleur : course / vélo / natation libre / autre.
// Déduits du fichier (FIT, TCX, GPX) ou du libellé de l'archive Strava (activities.csv, dans la langue du compte).

export const SPORTS = [
  { id: 'run', label: 'Course' },
  { id: 'bike', label: 'Vélo' },
  { id: 'swim', label: 'Natation' },
  { id: 'other', label: 'Autre' },
];

export function sportLabel(id) {
  return SPORTS.find((s) => s.id === id)?.label || 'Autre';
}

const strip = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Libellé libre (« Run », « Course à pied », « Sortie à vélo », « running », « cycling-road », « Natation »…) → id.
 * Renvoie null si le libellé est vide, 'other' s'il est reconnu comme autre chose (marche, rando, ski…).
 */
export function sportFromLabel(label) {
  const t = strip(label).trim();
  if (!t) return null;
  if (/swim|natation|nage|schwimm|nuoto|nata[cç]ao|natacion/.test(t)) return 'swim';
  if (/e-?bike|ebike|bike|biking|cycl|ride|velo|vtt|mtb|gravel|fahrrad|\brad\b|ciclis|bicicleta|bici\b/.test(t)) return 'bike';
  if (/\brun|running|jog|trail|course|foot-?(running|walking|hiking)?\b|lauf|corsa|corrida|correr|carrera/.test(t)) return 'run';
  return 'other';
}

// Enum « sport » du protocole FIT (profil public) : 1 course, 2 vélo, 5 natation, 21 vélo électrique.
export function sportFromFit(sport) {
  if (sport === 1) return 'run';
  if (sport === 2 || sport === 21) return 'bike';
  if (sport === 5) return 'swim';
  if (sport === 18 || sport == null) return null; // multisport / absent : décidé ailleurs
  return 'other';
}

/** Accepte un id déjà normalisé ou un libellé (profils de routage inclus) ; null si inconnu. */
export function normalizeSport(x) {
  if (!x) return null;
  if (SPORTS.some((s) => s.id === x)) return x;
  return sportFromLabel(x);
}
