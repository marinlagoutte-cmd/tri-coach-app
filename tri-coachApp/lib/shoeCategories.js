// lib/shoeCategories.js — catégories de chaussures (menus déroulants de Outils > Matériel).
// Stockée dans equipment.zone_notes.shoe_category (colonne JSON déjà en base : aucune migration
// à lancer) ; la durée de vie par défaut dépend de la catégorie (demande du 28/11/2026).

export const SHOE_CATEGORY_KEY = 'shoe_category';

export const SHOE_CATEGORIES = [
  { id: 'carbone', label: 'Compétition · plaque carbone', lifespan: 500 },
  { id: 'trail', label: 'Trail', lifespan: 600 },
  { id: 'fractionne', label: 'Fractionné', lifespan: 800 },
  { id: 'footing', label: 'Footing', lifespan: 800 },
  { id: 'inactif', label: 'Plus utilisées', lifespan: null },
];

const BY_ID = Object.fromEntries(SHOE_CATEGORIES.map((c) => [c.id, c]));
// Durées de vie posées par défaut (anciennes 600 km pour tout le monde comprises) : une durée
// qui en fait partie suit la catégorie, une durée réglée à la main (ex. 700) n'est jamais écrasée.
const KNOWN_DEFAULTS = [500, 600, 800];

export const isShoeCategory = (id) => Boolean(BY_ID[id]);
export const shoeCategoryLabel = (id) => BY_ID[id]?.label || '';
export const shoeCategoryDefaultKm = (id) => BY_ID[id]?.lifespan ?? null;

/** Catégorie enregistrée pour cette paire, ou null si jamais classée. */
export function shoeCategoryOf(equipment) {
  const id = equipment?.zone_notes?.[SHOE_CATEGORY_KEY];
  return isShoeCategory(id) ? id : null;
}

/** Première proposition d'après le nom (modifiable ensuite en glissant la paire ailleurs). */
export function guessShoeCategory(name, retired = false) {
  if (retired) return 'inactif';
  const n = String(name || '').toLowerCase();
  if (/peregrine|s\/lab|genesis|speedcross|trail|mafate|speedgoat|hierro|cascadia|ultraventure/.test(n)) return 'trail';
  if (/adios pro|rocket x|vaporfly|alphafly|metaspeed|cielo|endorphin pro|carbon|sc elite|rebellion pro|adizero pro|takumi/.test(n)) return 'carbone';
  if (/boston|streak|tempo|hyperion/.test(n)) return 'fractionne';
  return 'footing';
}

/** Durée de vie à appliquer en changeant de catégorie (null = on ne touche à rien). */
export function lifespanAfterMove(currentLifespanKm, newCategory) {
  const target = shoeCategoryDefaultKm(newCategory);
  if (target === null) return null;
  const cur = Number(currentLifespanKm) || 0;
  return KNOWN_DEFAULTS.includes(cur) && cur !== target ? target : null;
}

// --- Vélos : « Mes vélos » / « Vélos que je n'utilise plus » (même glisser-déposer que les paires) ---
export const BIKE_GROUP_KEY = 'bike_group';
export const BIKE_GROUPS = [
  { id: 'actif', label: 'Mes vélos' },
  { id: 'inactif', label: "Vélos que je n'utilise plus" },
];

/** Groupe d'un vélo : celui choisi par l'athlète, sinon « plus utilisé » si Strava l'a retiré. */
export function bikeGroupOf(equipment) {
  const id = equipment?.zone_notes?.[BIKE_GROUP_KEY];
  if (BIKE_GROUPS.some((g) => g.id === id)) return id;
  return equipment?.retired ? 'inactif' : 'actif';
}
