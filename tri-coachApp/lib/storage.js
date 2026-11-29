export const STORAGE_KEYS = {
  profile: 'tri_profile',
  plan: 'tri_plan',
  workouts: 'tri_workouts',
  chat: 'tri_chat',
  healthHistory: 'tri_health_history',
  sportType: 'tri_sport_type',
  feedbackHistory: 'tri_feedback_history',
  onboarded: 'tri_onboarded',
  // Contraintes déclarées au wizard (séances/sem, heures/sem, jour de repos fixe,
  // discipline) — indispensables pour que le chat IA puisse les faire respecter
  // lors d'un ajustement, ce qu'il ne pouvait pas faire tant qu'elles n'étaient
  // connues qu'au moment de la génération initiale du plan.
  constraints: 'tri_constraints',
  // Stratégie de nutrition course construite dans l'onglet Nutrition (ravitos +
  // consommation par segment) — indépendante du plan d'entraînement, conservée
  // tant que l'athlète ne la réinitialise pas explicitement.
  nutritionPlan: 'tri_nutrition_plan',
  // Préférences d'affichage — synchronisées comme le reste via le snapshot cloud
  // (lib/cloudSync.js), donc la langue et le thème choisis suivent l'athlète
  // d'un appareil à l'autre une fois connecté.
  language: 'tri_language',
  theme: 'tri_theme',
  // Bornes des zones FC / Puissance — SÉPARÉES par discipline (Course à pied / Vélo,
  // voir components/ZoneCharts.js) car un même chiffre n'a pas le même sens dans les
  // deux : la puissance de seuil (FTP) vélo n'est pas sur la même échelle que la
  // puissance course (capteur type Stryd), et la FC max/zones ressenties diffèrent
  // aussi souvent d'une discipline à l'autre pour un même athlète. `tri_hr_zones` /
  // `tri_power_zones` (noms historiques, conservés tels quels pour ne pas perdre les
  // réglages déjà faits par les athlètes existants) portent désormais spécifiquement
  // sur la COURSE ; les clés "_bike" sont nouvelles et démarrent vierges (valeurs par
  // défaut recalculées depuis le profil) puisqu'aucune donnée vélo distincte n'existait
  // avant cette séparation.
  hrZones: 'tri_hr_zones',
  powerZones: 'tri_power_zones',
  hrZonesBike: 'tri_hr_zones_bike',
  powerZonesBike: 'tri_power_zones_bike',
  // Zones d'allure course à pied (CAP), éditables manuellement dans ZoneCharts.js —
  // initialisées depuis la VMA du profil puis indépendantes, exactement comme hrZones/
  // powerZones ci-dessus. Envoyées au coach IA (voir pages/index.js) où elles PRIMENT sur
  // le calcul théorique % VMA dès que l'athlète les a éditées (voir lib/gemini.js:computeRunZones).
  paceZones: 'tri_pace_zones',
  // Derniers réglages saisis dans l'outil "Pression pneus" (onglet Outils) — purement
  // local (pas de valeur physiologique en jeu), pour retrouver ses réglages d'un vélo
  // donné sans tout ressaisir à chaque ouverture.
  tirePressureInputs: 'tri_tire_pressure_inputs',
  // Mode de calcul des zones FC/Puissance/Allure (Réglages > Zones d'entraînement) :
  // 'manual' (défaut, comportement historique — bornes saisies/éditées à la main dans
  // ZoneCharts.js) ou 'auto' (bornes recalculées en continu depuis les séances Strava
  // réellement synchronisées, voir lib/zones.js:estimateZonesFromActivities). Voir
  // lib/zonesMode.js pour le contexte React qui expose ce réglage à SettingsModal.js
  // (où il se règle) ET ZoneCharts.js (où il change le comportement de l'onglet).
  zonesMode: 'tri_zones_mode',
  // Journal de douleurs/blessures (Point 5) : historique des gênes signalées par
  // l'athlète, exploité par lib/gemini.js pour adapter le plan (voir buildInjuryBlock)
  // et affiché/édité dans components/InjuryJournal.js.
  injuryLog: 'tri_injury_log',
  // Suivi cycle menstruel (Point 8, optionnel — jamais activé par défaut) : voir
  // components/CycleTracker.js. Contient uniquement des dates de règles déclarées et un
  // réglage de longueur de cycle moyenne — aucune autre donnée de santé.
  menstrualCycle: 'tri_menstrual_cycle',
  // Calendrier de courses multi-saisons (Point 7) : liste d'échéances {name, date,
  // priority: 'A'|'B'|'C', sportType, distances/format} — voir lib/periodization.js
  // (computeMultiRacePeriodization) et components/RaceCalendar.js. Remplace
  // progressivement l'usage d'un unique `constraints.targetDate` quand l'athlète a
  // renseigné plusieurs échéances ; reste vide (comportement mono-objectif inchangé)
  // tant que l'athlète n'ajoute rien ici.
  raceCalendar: 'tri_race_calendar',
  // Ancien outil Transitions (components/TransitionTrainer.js) : checklist de course à plat
  // (ajouts personnels, éléments masqués, éléments cochés). Plus écrite depuis « Matériel de
  // course » mais toujours LUE : la première liste triathlon modifiée la reprend (lib/raceGear.js).
  transitionsChecklist: 'tri_transitions_checklist',
  // Outil « Matériel de course » (onglet Outils, components/RaceGear.js) : sélection (triathlon /
  // trail, course, format), éléments cochés, ajouts et masqués par course ou par format, sacs de
  // transition et d'allègement (lib/raceGear.js:normalizeGearState).
  raceGear: 'tri_race_gear',
  // Statut déclaré des séances passées (écran Aujourd'hui) : { [workoutId]: 'done'|'missed'|'skipped' }.
  sessionStatus: 'tri_session_status',
  // Semaines écoulées archivées à la bascule (séances clés + statut réel) : transmises au
  // coach pour faire progresser les séances clés dans la durée (lib/coachPrompts.js).
  weekHistory: 'tri_week_history',
  // Plan de saison complet importé (lib/seasonImport.js) : source des semaines N / N+1.
  seasonPlan: 'tri_season_plan',
  // Journal des modifications et retours (lib/coachDossier.js), exporté pour Claude.
  coachJournal: 'tri_coach_journal',
  // Aide : visite guidée déjà vue, astuces d'onglet déjà fermées (components/help/).
  tutorialSeen: 'tri_tutorial_seen',
  tipsSeen: 'tri_tips_seen',
  // Dernière position autorisée (arrondie à ~1 km) : widget météo du jour (Aujourd'hui).
  lastLocation: 'tri_last_location',
  // Nutrition de course : plans de ravitos trail (tri_trail_fuel_plans[idCourse]) et sacs de transition
  // triathlon (clés « tri:… »), un objet par course (components/TrailFuelPlanner.js, TriFuelBags.js).
  trailFuelPlans: 'tri_trail_fuel_plans',
  // Parcours tracés ou importés (outil Parcours > Tracer / Mes parcours, lib/routes/store.js) : tableau de
  // { id, name, sport, createdAt, points, coordinates simplifiées, distanceKm, ascentM, descentM, basemap… }.
  savedRoutes: 'tri_saved_routes',
};

export function loadFromStorage(key, fallback) {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

// Distingue "rien encore enregistré sous cette clé" de "une valeur (même fausse/vide)
// y est stockée" — loadFromStorage ne permet pas cette distinction puisqu'il renvoie
// le fallback dans les deux cas. Utilisé par ZoneCharts.js pour savoir si les bornes
// FC/Puissance/Allure actuellement affichées viennent d'une validation manuelle déjà
// faite par l'athlète (raw présent) ou d'un calcul de repli encore jamais validé
// (raw absent) — donc si le libellé de source ("Manuel" / "Estimé Strava" / "Générique")
// doit encore être affiché ou non.
export function hasStoredValue(key) {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(key) != null;
  } catch {
    return false;
  }
}

// Hook optionnel appelé après chaque écriture locale réussie — utilisé par
// lib/cloudSync.js pour déclencher une synchronisation cloud débounced, SANS que
// storage.js ait besoin d'importer cloudSync.js (ce qui créerait un import circulaire,
// puisque cloudSync.js a besoin de STORAGE_KEYS défini juste au-dessus). L'app
// fonctionne identiquement si ce hook n'est jamais enregistré (cloud non configuré).
let onSaveHook = null;
export function setStorageSaveHook(fn) {
  onSaveHook = typeof fn === 'function' ? fn : null;
}

export function saveToStorage(key, value) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    if (onSaveHook) onSaveHook(key, value);
  } catch {
    // quota exceeded — silently ignore, not critical
  }
}
