// lib/raceGear.js
//
// Données et logique pures (sans React) de l'outil « Matériel de course » (components/RaceGear.js) :
//   - Triathlon : checklist par format (XS à XL, lib/trailRaces.js:TRI_FORMATS) = catégories de
//     lib/raceChecklist.js + éléments propres aux formats longs, et sacs de transition (T1, T2, départ).
//   - Trail : matériel présélectionné par catégorie de distance (TRAIL_CATEGORIES) : obligatoire,
//     conseillé, sac de course et, pour les ultras, sacs d'allègement / bases de vie.
//   - État mémorisé par course (STORAGE_KEYS.raceGear) : cochés, ajouts, éléments masqués.
//
// « Rien d'inventé » : les listes génériques sont des LISTES TYPE, à confirmer sur le règlement
// officiel de la course. Seule exception : TRAIL_RACE_DATA ci-dessous, où une liste officielle est
// reprise avec sa source ; elle reste à reconfirmer pour l'édition suivante.

import { migrateChecklistState, CHECKLIST_CATEGORIES } from './raceChecklist';
import { TRAIL_CATEGORIES, TRI_FORMATS, trailCategory } from './trailRaces';

export const TYPE_LIST_NOTE = 'Liste type, à confirmer sur le règlement officiel de la course.';

// ---------------------------------------------------------------------------------------------
// TRIATHLON
// ---------------------------------------------------------------------------------------------

const formatIndex = (id) => TRI_FORMATS.findIndex((f) => f.id === id);

// Éléments ajoutés aux catégories de base à partir d'un format donné (génériques et factuels).
export const TRI_EXTRAS = [
  { cat: 'velo', from: 'm', item: "Nutrition fixée au vélo (gels ou barres) et boisson d'effort dans le bidon" },
  { cat: 'velo', from: 'l', item: 'Deuxième chambre à air et mini-outil multifonction (clés Allen)' },
  { cat: 'velo', from: 'l', item: 'Piles ou batteries du compteur, du capteur de puissance et des vitesses électroniques vérifiées' },
  { cat: 'natation', from: 'l', item: "Lunettes de natation adaptées à la lumière (teintées ou claires selon l'orientation du soleil)" },
  { cat: 'course', from: 'l', item: 'Ceinture ou poches pour porter les gels en course à pied' },
  { cat: 'divers', from: 'l', item: 'Plan de nutrition écrit : glucides par heure et ravitaillements prévus' },
  { cat: 'divers', from: 'l', item: "Pastilles de sel ou d'électrolytes selon la chaleur" },
  { cat: 'velo', from: 'xl', item: 'Nutrition solide et liquide pour plusieurs heures de vélo (bidons, gels, barres)' },
  { cat: 'tenue', from: 'xl', item: 'Tenue et chaussettes de rechange pour la course à pied' },
  { cat: 'divers', from: 'xl', item: 'Crème solaire et anti-frottements à remettre en transition' },
];

/** Catégories de la checklist triathlon / duathlon pour un format : base commune + extras des formats longs. */
export function triGroups(formatId, sport = 'triathlon') {
  const idx = formatIndex(formatId);
  return CHECKLIST_CATEGORIES
    .filter((c) => c.sports.includes(sport))
    .map((c) => ({
      id: c.id,
      label: c.label,
      items: [...c.items, ...TRI_EXTRAS.filter((e) => e.cat === c.id && formatIndex(e.from) <= idx).map((e) => e.item)],
    }));
}

// Sacs de transition : contenu type, éditable. Fourniture, taille, dépôt et récupération des sacs
// dépendent de l'organisation.
export const TRI_BAG_FORMATS = ['m', 'l', 'xl'];
export const TRI_BAGS_NOTE = "Contenu type, modifiable. Sacs fournis, taille, dépôt la veille ou le matin, récupération : à confirmer selon l'organisation.";
export const TRI_BAGS = [
  {
    id: 'depart', label: 'Sac de départ', hint: "affaires déposées avant la course",
    items: [
      'Combinaison, bonnet et lunettes de natation pour le départ',
      'Tongs ou sandales',
      "Tenue chaude et sèche pour l'après-course",
      'Serviette',
      'Boisson et nutrition de récupération',
      'Papiers, clés et téléphone (selon la consigne)',
    ],
  },
  {
    id: 't1', label: 'Sac T1', hint: 'natation → vélo',
    items: [
      'Casque (numéro collé, jugulaire réglée)',
      'Lunettes de vélo',
      'Chaussures de vélo',
      'Chaussettes (selon ton choix)',
      'Porte-dossard (dossard dans le dos à vélo si exigé)',
      'Nutrition vélo : gels, barres',
      'Manchettes ou coupe-vent selon la météo',
      "Serviette pour t'essuyer (si autorisée)",
      'Un sac pour la combinaison mouillée, le bonnet et les lunettes de natation',
    ],
  },
  {
    id: 't2', label: 'Sac T2', hint: 'vélo → course',
    items: [
      'Chaussures de course (lacets élastiques ou rapides)',
      'Chaussettes de rechange (selon ton choix)',
      'Casquette ou visière',
      'Ceinture porte-dossard (dossard devant)',
      'Gels et nutrition pour la course à pied',
      'Crème solaire et anti-frottements',
    ],
  },
];

const SWIM_RE = /natation|combinaison|bonnet/i;

/** Sacs de transition d'un format (vide pour XS et S). En duathlon, sans le matériel de natation. */
export function triBags(formatId, sport = 'triathlon') {
  if (!TRI_BAG_FORMATS.includes(formatId)) return [];
  return TRI_BAGS.map((b) => ({
    ...b,
    hint: b.id === 't1' && sport === 'duathlon' ? 'course → vélo' : b.hint,
    items: sport === 'triathlon' ? b.items : b.items.filter((i) => !SWIM_RE.test(i)),
  })).filter((b) => b.items.length);
}

/** Résumé d'un format ; les distances ne sont données qu'en triathlon (celles d'un duathlon diffèrent). */
export function formatSummary(fmt, sport = 'triathlon') {
  if (!fmt) return '';
  if (sport !== 'triathlon') return `Format ${fmt.label}`;
  const fr = (n) => String(n).replace('.', ',');
  const swim = fmt.swimM >= 1000 ? `${fr(fmt.swimM / 1000)} km` : `${fmt.swimM} m`;
  return `${swim} · ${fmt.bikeKm} km · ${fr(fmt.runKm)} km`;
}

// ---------------------------------------------------------------------------------------------
// TRAIL
// ---------------------------------------------------------------------------------------------

const LEVEL = Object.fromEntries(TRAIL_CATEGORIES.map((c, i) => [c.id, i]));
const BASES_FROM = LEVEL.ultra; // sacs d'allègement : ultras (100 km et plus)

// from = première catégorie de distance où l'élément apparaît (court < moyen < long < ultra < ultra160).
export const TRAIL_MANDATORY = [
  { from: 'court', item: "Réserve d'eau : flasques ou poche à eau pleines au départ" },
  { from: 'court', item: "Gobelet ou flasque personnelle (les ravitaillements n'en fournissent pas toujours)" },
  { from: 'court', item: 'Couverture de survie' },
  { from: 'court', item: 'Sifflet' },
  { from: 'court', item: "Téléphone portable chargé, numéro de l'organisation enregistré" },
  { from: 'court', item: "Pièce d'identité et licence ou certificat médical selon l'inscription" },
  { from: 'moyen', item: 'Réserve alimentaire (gels, barres)' },
  { from: 'moyen', item: 'Veste imperméable à capuche (ou coupe-vent selon la météo annoncée)' },
  { from: 'moyen', item: 'Bande élastique adhésive (type bande de contention)' },
  { from: 'moyen', item: 'Lampe frontale + piles ou batterie de rechange (si passage de nuit)' },
  { from: 'long', item: 'Haut chaud à manches longues (polaire ou couche chaude)' },
  { from: 'long', item: 'Collant long, corsaire ou pantalon léger' },
  { from: 'long', item: 'Bonnet ou buff, et gants' },
  { from: 'ultra', item: "Deuxième source d'éclairage (frontale de secours)" },
  { from: 'ultra', item: 'Poche imperméable pour le téléphone et les papiers' },
];

export const TRAIL_ADVISED = [
  { from: 'court', item: 'Crème solaire, lunettes de soleil et casquette' },
  { from: 'court', item: 'Montre GPS chargée et trace GPX téléchargée' },
  { from: 'court', item: 'Crème anti-frottements' },
  { from: 'moyen', item: 'Bâtons de trail (autorisés ou non selon la course : à vérifier)' },
  { from: 'moyen', item: "Pastilles de sel ou d'électrolytes" },
  { from: 'moyen', item: 'Pansements, dont pansements pour ampoules' },
  { from: 'moyen', item: "Un peu d'argent liquide ou une carte" },
  { from: 'long', item: 'Chaussettes de rechange' },
  { from: 'long', item: 'Batterie externe et câble de charge' },
  { from: 'long', item: 'Cape de pluie légère' },
];

export const TRAIL_PACK = [
  { from: 'court', item: 'Sac ou gilet de course réglé, déjà porté en sortie longue' },
  { from: 'court', item: 'Flasques souples remplies' },
  { from: 'court', item: "Nutrition de course prévue (gels, barres, boisson d'effort)" },
  { from: 'court', item: 'Pochette étanche pour le téléphone et les papiers' },
  { from: 'moyen', item: 'Bâtons rangés ou fixés sur le sac' },
  { from: 'moyen', item: 'Mouchoirs et petit sac pour les déchets' },
  { from: 'long', item: 'Frontale et veste accessibles sans retirer le sac' },
];

// Contenu type d'un sac d'allègement (base de vie).
export const BASE_BAG_ITEMS = [
  'Tenue de rechange complète (haut, short ou collant, sous-vêtements)',
  'Chaussettes propres',
  'Chaussures de rechange',
  'Lampe frontale de rechange + piles ou batterie chargées',
  'Batterie externe et câble de charge (montre, téléphone)',
  "Nutrition à ton goût (gels, barres, salé, boisson d'effort)",
  'Haut chaud ou veste de rechange',
  'Crème anti-frottements et pansements pour ampoules',
  'Flasques ou poche à eau de rechange',
];
export const BASES_NOTE = "Nombre de bases de vie, taille et contenu des sacs : à confirmer selon l'organisation.";
export const MAX_BASES = 6;

// Données propres à une course (reconnue par son nom). `official` = liste reprise d'un règlement avec
// sa source ; sans `official`, la liste type s'affiche avec « règlement officiel à vérifier ».
export const TRAIL_RACE_DATA = [
  {
    // Liste reprise du guide de saison du plan (fiche Échappée Belle), lui-même sourcé sur le règlement 2026.
    match: /chapp[ée]e\s+belle.*int[ée]grale/i,
    official: {
      year: 2026,
      source: 'https://www.lechappeebelledonne.com/materiel-obligatoire/',
      mandatory: [
        'Récipient pour boire (pas de gobelets aux ravitaillements)',
        'Contenants liquide : au moins 1,5 L',
        'Au moins 2 barres énergétiques',
        'Sifflet',
        'Bande élastique 100 × 6 cm',
        'Bonnet ou buff',
        'Gants',
        'Couverture de survie entière',
        'Veste imperméable à capuche (membrane type Gore-Tex)',
        'Pantalon ou collant long (3/4 accepté)',
        'Polaire ou couche chaude',
        'Sous-couche sèche de secours',
        'Téléphone chargé, numéro des secours enregistré',
        'Frontale + piles ou batterie de rechange',
        "Carte d'identité",
        'Sac à déchets',
        'Poche imperméable',
      ],
      recommended: [
        "Frontale d'au moins 300 lm + deuxième lampe",
        'Bâtons (interdits dans la réserve du Luitel)',
        'Trace GPS / altimètre',
        'Cape de pluie',
        'Guêtres',
        'Crème anti-frottements',
        'Crème solaire et lunettes',
        'Argent liquide',
        'Pastilles purifiantes',
      ],
    },
    bases: 2,
    basesNote: "D'après la fiche du plan (règlement 2026) : sac d'allègement fourni (environ 35 L), déposé au départ, récupérable à Fond-de-France (km 67 environ) et à Super Collet (km 100 environ) ; le matériel obligatoire reste sur toi. À reconfirmer pour 2027.",
  },
  {
    match: /ut4m/i,
    verifyUrl: 'https://ut4m.fr/Informations/Coureurs/Ut4M2026-Briefing_FR.pdf',
    verifyNote: "Le briefing 2026 de l'organisation indique que la liste finale du matériel obligatoire est donnée au briefing.",
  },
];

/**
 * Matériel d'une course de trail à partir de sa distance (km) et de son nom.
 * Renvoie { category, groups: [{ id, label, items, basis }], bases, verify } ;
 * basis = 'official' (règlement, avec source) ou 'type' (liste type à confirmer).
 */
export function trailGear({ km, name = '' } = {}) {
  const n = Number(String(km).replace(',', '.'));
  const cat = n > 0 ? trailCategory(n) : null;
  if (!cat) return null;
  const level = LEVEL[cat.id];
  const data = TRAIL_RACE_DATA.find((d) => d.match.test(name)) || null;
  const official = data?.official || null;
  const pick = (list) => list.filter((x) => LEVEL[x.from] <= level).map((x) => x.item);
  const groups = [
    { id: 'mandatory', label: 'Matériel obligatoire', items: official ? official.mandatory : pick(TRAIL_MANDATORY), basis: official ? 'official' : 'type' },
    { id: 'advised', label: 'Matériel conseillé', items: official ? official.recommended : pick(TRAIL_ADVISED), basis: official ? 'official' : 'type' },
    { id: 'pack', label: 'Sac de course', items: pick(TRAIL_PACK), basis: 'type' },
  ];
  const bases = level >= BASES_FROM
    ? { defaultCount: data?.bases || 1, items: BASE_BAG_ITEMS, note: data?.basesNote || BASES_NOTE }
    : null;
  return {
    category: cat,
    official: official ? { year: official.year, source: official.source } : null,
    verify: data?.verifyUrl ? { url: data.verifyUrl, note: data.verifyNote } : null,
    groups,
    bases,
  };
}

export const clampBases = (n) => Math.min(MAX_BASES, Math.max(1, Math.round(Number(n)) || 1));

// ---------------------------------------------------------------------------------------------
// ÉTAT MÉMORISÉ (STORAGE_KEYS.raceGear), une liste { custom, hidden, checked } par course / sac.
// ---------------------------------------------------------------------------------------------

export const emptyList = () => ({ custom: [], hidden: [], checked: [] });

export function normalizeGearState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    version: 1,
    mode: s.mode === 'trail' ? 'trail' : s.mode === 'tri' ? 'tri' : null,
    tri: { raceId: s.tri?.raceId ?? null, formatId: s.tri?.formatId ?? null },
    trail: { raceId: s.trail?.raceId ?? null, km: s.trail?.km ?? '', dplus: s.trail?.dplus ?? '' },
    lists: s.lists && typeof s.lists === 'object' ? s.lists : {},
    meta: s.meta && typeof s.meta === 'object' ? s.meta : {},
    legacyDone: !!s.legacyDone,
  };
}

// Clés de liste : une par course (ou par format si la course n'est pas dans le plan), une par sac.
export const triScope = (raceId, formatId) => (raceId ? `tri:${raceId}` : `tri:fmt-${formatId}`);
export const trailScope = (raceId) => (raceId ? `trail:${raceId}` : 'trail:autre');
export const bagKey = (scope, bagId) => `${scope}#${bagId}`;

const isMainTriKey = (key) => key.startsWith('tri:') && !key.includes('#');

/**
 * Liste d'une clé. L'ancienne liste « Transitions » (STORAGE_KEYS.transitionsChecklist) est reprise,
 * via migrateChecklistState, par la première liste triathlon modifiée (voir updateList).
 */
export function listFor(state, key, legacyRaw = null) {
  if (state.lists[key]) return { ...emptyList(), ...state.lists[key] };
  if (isMainTriKey(key) && !state.legacyDone) return migrateChecklistState(legacyRaw);
  return emptyList();
}

/** Applique fn à la liste d'une clé ; la première modification d'une liste triathlon « consomme » l'ancienne liste. */
export function updateList(state, key, fn, legacyRaw = null) {
  const next = fn(listFor(state, key, legacyRaw));
  return { ...state, lists: { ...state.lists, [key]: next }, legacyDone: state.legacyDone || isMainTriKey(key) };
}

export const toggleChecked = (list, item) => ({
  ...list,
  checked: list.checked.includes(item) ? list.checked.filter((i) => i !== item) : [...list.checked, item],
});

/** Retire un ajout perso (supprimé) ou masque un élément de la liste type (restaurable). */
export const removeItem = (list, item) => ({
  custom: list.custom.filter((i) => i !== item),
  hidden: list.custom.includes(item) || list.hidden.includes(item) ? list.hidden : [...list.hidden, item],
  checked: list.checked.filter((i) => i !== item),
});

/** Ajoute un élément perso ; ignoré s'il est vide ou déjà présent (`existing` = éléments visibles). */
export function addItem(list, text, existing = []) {
  const v = String(text || '').trim();
  if (!v || existing.includes(v) || list.custom.includes(v)) return list;
  return { ...list, custom: [...list.custom, v] };
}

/** Groupes à afficher : éléments type moins les masqués, puis « Mes ajouts ». */
export function visibleGroups(groups, list) {
  return [
    ...groups.map((g) => ({ ...g, items: g.items.filter((i) => !list.hidden.includes(i)) })),
    { id: 'perso', label: 'Mes ajouts', items: list.custom },
  ].filter((g) => g.items.length);
}

/** Éléments cochés / total d'une liste, sur les groupes visibles. */
export function progress(groups, list) {
  const all = visibleGroups(groups, list).flatMap((g) => g.items);
  return { done: all.filter((i) => list.checked.includes(i)).length, total: all.length };
}
