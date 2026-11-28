// lib/trailFuel.js — nutrition de course par ravito (trail) et par sac (triathlon).
// Calculs purs, testés dans test/trailFuel.test.js. Rien n'est inventé sur une course précise :
// l'athlète saisit les ravitos (km, D+, nourriture présente, assistance) ; seules les données
// réellement présentes dans la fiche de course / le guide du plan servent de pré-remplissage.
//
// Formules (toutes affichées et réglables dans l'interface, voir TrailFuelPlanner) :
//   durée d'un tronçon = km × allure à plat + D+ ÷ vitesse de montée × 60 − D- ÷ 100 × décote descente
//                        (ou la durée saisie à la main) ;
//   besoin d'un tronçon = durée en h × cible horaire (glucides g/h, liquide ml/h, sodium mg/h) ;
//   à emporter en sortie d'un ravito = besoin du tronçon suivant − ce qu'on prend sur place.

import { classifyTier, getCarbRange, getCarbRangeForDuration, getFluidRange, getSodiumRange, PRODUCT_LIBRARY } from './nutritionData';
import { trailCategory, TRI_FORMATS } from './trailRaces';

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const roundTo = (v, step = 1) => Math.round(v / step) * step;
const pad = (n) => String(n).padStart(2, '0');
// Arrondi « au-dessus » avec une tolérance (3,1 gels → 3, 3,4 → 4) : on préfère un gel de trop à un gel de moins.
const up = (x) => (x > 0.2 ? Math.ceil(x - 0.2) : 0);
const sumBy = (items, f) => (items || []).reduce((s, i) => s + num(i.qty) * num(i[f]), 0);

// --- Libellés et catalogues -------------------------------------------------------------

export const ASSIST_LABELS = {
  none: 'Aucune assistance',
  crew: 'Assistance autorisée',
  bag: "Base de vie · sac d'allègement",
};

// Nourriture que peut proposer un ravito. Valeurs PAR PORTION : ordres de grandeur d'un ravito standard
// (soupe, pommes de terre et fruits secs reprennent PRODUCT_LIBRARY) ; le nombre de portions prises se règle
// par ravito. Ce que propose réellement un ravito se lit dans le règlement de la course, jamais ici.
export const FOOD_TAGS = [
  { id: 'eau', label: 'Eau', unit: 'gobelet 250 ml', carbs: 0, sodium: 0, fluid: 250, portions: 2 },
  { id: 'iso', label: 'Isotonique', unit: 'gobelet 250 ml', carbs: 15, sodium: 100, fluid: 250, portions: 1 },
  { id: 'cola', label: 'Cola', unit: 'gobelet 250 ml', carbs: 26, sodium: 0, fluid: 250, portions: 1 },
  { id: 'soupe', label: 'Soupe', unit: 'bol 200 ml', carbs: 3, sodium: 350, fluid: 200, portions: 1 },
  { id: 'pates', label: 'Pâtes / riz', unit: 'assiette', carbs: 40, sodium: 150, fluid: 0, portions: 1 },
  { id: 'pdt', label: 'Pommes de terre', unit: 'poignée', carbs: 15, sodium: 250, fluid: 0, portions: 1 },
  { id: 'fruits', label: 'Fruits', unit: 'quelques morceaux', carbs: 15, sodium: 0, fluid: 0, portions: 1 },
  { id: 'secs', label: 'Fruits secs', unit: 'poignée', carbs: 24, sodium: 1, fluid: 0, portions: 1 },
  { id: 'sale', label: 'Salé', unit: 'fromage, charcuterie, chips', carbs: 10, sodium: 300, fluid: 0, portions: 1 },
  { id: 'sucre', label: 'Sucré', unit: 'gâteau, pâte de fruit', carbs: 25, sodium: 20, fluid: 0, portions: 1 },
  { id: 'cafe', label: 'Café / thé', unit: 'gobelet 150 ml', carbs: 0, sodium: 0, fluid: 150, portions: 1 },
];

const lib = (id) => PRODUCT_LIBRARY.find((p) => p.id === id);
export const BIDON_EAU = { id: 'eau_bidon', category: 'Boisson', name: 'Eau (bidon 500 ml)', carbs: 0, sodium: 0, potassium: 0, caffeine: 0, fluid: 500 };
/** Produits ajoutables à la main dans une liste de sac (hors « aliment personnalisé »). */
export const BAG_PRODUCTS = [...PRODUCT_LIBRARY.filter((p) => !p.isCustom), BIDON_EAU];

// --- Heures et durées -------------------------------------------------------------------

const WD = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const WD_FR = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];

export function parseTime(str) {
  const m = /^(\d{1,2})\s*[:h]\s*(\d{2})$/.exec(String(str || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  return h < 24 && mm < 60 ? h * 60 + mm : null;
}

export function weekdayOf(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay() : null;
}

/** Durée lisible : « 3h12 », « 41h05 », « 45 min ». */
export function fmtHM(min) {
  const t = Math.max(0, Math.round(num(min)));
  const h = Math.floor(t / 60);
  return h > 0 ? `${h}h${pad(t % 60)}` : `${t} min`;
}

/** Heure d'horloge depuis minuit du jour de départ : { day, time:'04:10', label:'sam. 04:10' }. */
export function fmtClock(absMin, weekday) {
  const t = Math.round(num(absMin));
  const day = Math.floor(t / 1440);
  const inDay = ((t % 1440) + 1440) % 1440;
  const time = `${pad(Math.floor(inDay / 60))}:${pad(inDay % 60)}`;
  const name = weekday == null ? (day > 0 ? `J+${day}` : '') : WD[(weekday + day) % 7];
  return { day, time, label: name ? `${name} ${time}` : time };
}

/** Distance lisible en français : 17,5. */
export const fmtKm = (km) => String(Math.round(num(km) * 10) / 10).replace('.', ',');

export function fmtPace(minPerKm) {
  const v = num(minPerKm);
  if (v <= 0) return '—';
  const m = Math.floor(v);
  const s = Math.round((v - m) * 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${pad(s)}`;
}

// --- Réglages par défaut ----------------------------------------------------------------

// Point de départ du modèle de temps, par catégorie de distance (TRAIL_CATEGORIES) : allure à plat
// (min/km) et vitesse de montée (m de D+ par heure, TEMPS AJOUTÉ à l'allure à plat). Valeurs génériques,
// à caler sur tes sorties longues : l'interface le rappelle.
const TRAIL_MODEL = {
  court: { pace: 5.25, vam: 1000 },
  moyen: { pace: 5.5, vam: 900 },
  long: { pace: 6.25, vam: 600 },
  ultra: { pace: 7, vam: 450 },
  ultra160: { pace: 7.5, vam: 420 },
};

export function defaultSettings({ km = 0, dplus = 0, heat = 'mild' } = {}) {
  const m = TRAIL_MODEL[trailCategory(km)?.id] || TRAIL_MODEL.moyen;
  const dur = num(km) * m.pace + (num(dplus) / m.vam) * 60;
  const carb = getCarbRangeForDuration(dur, { trail: true });
  const fluid = getFluidRange(heat);
  const sodium = getSodiumRange(classifyTier(dur), heat);
  return {
    startTime: '06:00',
    flatPace: m.pace,
    vam: m.vam,
    descentCredit: 1.5, // minutes gagnées par 100 m de D- saisi
    stopMin: 5, // arrêt par ravito
    baseStopMin: 20, // arrêt à une base de vie
    // Plafonné à 90 g/h par défaut (bas du palier ultra) : au-delà, l'intestin doit être entraîné.
    carbsPerHour: Math.min(90, roundTo((carb.min + carb.max) / 2, 5)),
    fluidPerHour: roundTo((fluid.min + fluid.max) / 2, 25),
    sodiumPerHour: roundTo((sodium.min + sodium.max) / 2, 25),
    longSegmentMin: 180, // alerte « tronçon long sans ravito »
    maxCarryMl: 1500, // alerte « liquide à emporter »
    gelCarbs: lib('gel_std').carbs,
    gelShare: 50, // part des glucides en gels (%)
    solidShare: 25, // part en barres (%) ; le reste passe en boisson d'effort
    reservePct: 10, // marge de sécurité sur ce qu'on met dans les sacs
  };
}

/** Estimation rapide (réglages par défaut) pour afficher un conseil avant d'avoir construit le plan. */
export function estimateTrailDurationMin(km, dplus) {
  const s = defaultSettings({ km, dplus });
  return Math.round(num(km) * s.flatPace + (num(dplus) / s.vam) * 60);
}

// --- Lecture de la fiche et du guide du plan (rien d'inventé) --------------------------------

const clean = (s) => String(s ?? '').replace(/\*\*/g, '').trim();
const normTxt = (s) => clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const toNum = (s) => {
  const n = Number(clean(s).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
  return Number.isFinite(n) && clean(s) !== '' ? n : null;
};
const hm = (s) => {
  const m = /^(\d+):(\d{2})/.exec(clean(s));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const STOP_WORDS = ['format', 'trail', 'course', 'ultra', 'montagne'];
const raceTokens = (name) => normTxt(name).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !STOP_WORDS.includes(w));

/** Cible glucides lue dans la fiche de course (« Nutrition 60-75 g/h »), sinon null. */
export function carbTargetFromSheet(sheet) {
  const txt = [sheet?.paces, sheet?.objective, sheet?.course, ...(Array.isArray(sheet?.strategy) ? sheet.strategy : [])].join(' ');
  const m = /nutrition[^.\d]{0,15}(\d{2,3})\s*[-–]\s*(\d{2,3})\s*g\s*\/\s*h/i.exec(txt);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Heure de départ citée dans la fiche (« départ 5 h »), « HH:MM » ou null. */
export function startTimeFromSheet(sheet) {
  const m = /d[ée]part\s+(?:[àa]\s+)?(\d{1,2})\s*h\s*(\d{2})?\b/i.exec(`${sheet?.dateNote || ''} ${sheet?.course || ''}`);
  return m ? `${pad(Number(m[1]))}:${m[2] || '00'}` : null;
}

/** Cibles glucides / sodium / liquide du chapitre Nutrition du guide, pour cette course : { carbs:[a,b], ... }. */
export function guideTargets(guide, raceName) {
  const tokens = raceTokens(raceName);
  const out = {};
  for (const sec of guide?.sections || []) {
    if (!/nutrition/i.test(sec.title || '')) continue;
    let inRace = false;
    for (const b of sec.blocks || []) {
      if (b.t === 'h') inRace = tokens.some((t) => normTxt(b.text).includes(t));
      else if (inRace && b.t === 'table') {
        for (const row of b.rows || []) {
          const label = normTxt(row[0]);
          const txt = row.slice(1).map(clean).join(' ');
          let m;
          if (label.startsWith('glucides') && (m = /cible\s+(\d{2,3})\s*[-–]\s*(\d{2,3})\s*g\s*\/\s*h/i.exec(txt))) out.carbs = [Number(m[1]), Number(m[2])];
          else if (label.startsWith('sodium') && (m = /(\d{2,4})\s*[-–]\s*(\d{2,4})\s*mg\s*\/\s*h/i.exec(txt))) out.sodium = [Number(m[1]), Number(m[2])];
          else if (label.startsWith('liquide') && (m = /(\d{2,4})\s*[-–]\s*(\d{2,4})\s*ml\s*\/\s*h/i.exec(txt))) out.fluid = [Number(m[1]), Number(m[2])];
        }
      }
    }
  }
  return out;
}

/**
 * Ravitos de la course lus dans le tableau « points de passage » du guide (colonnes Point, km,
 * D+ cumulé, Ravito, Barrière, Cible / Prudent) quand la fiche de CETTE course en a un.
 * Renvoie { stops, passage } ou null. Ne remplit ni nourriture ni assistance hors « sac » : c'est à l'athlète.
 */
export function stopsFromGuide(guide, race) {
  const tokens = raceTokens(race?.name);
  const raceWd = weekdayOf(race?.date);
  for (const sec of guide?.sections || []) {
    if (!tokens.some((t) => normTxt(sec.title).includes(t))) continue;
    const tbl = (sec.blocks || []).find((b) => b.t === 'table' && Array.isArray(b.head) && b.head.some((h) => /^km$/i.test(clean(h))));
    if (!tbl) continue;
    const col = (re) => tbl.head.findIndex((h) => re.test(clean(h)));
    const iKm = col(/^km$/i);
    const iD = col(/^D\+/i);
    const iRav = col(/^Ravito/i);
    const iBar = col(/^Barri/i);
    const iTarget = col(/^Cible/i);
    const iSafe = col(/^Prudent/i);
    const stops = [];
    const target = [];
    const safe = [];
    let prevD = 0;
    for (const row of tbl.rows || []) {
      const label = clean(row[0]);
      const km = toNum(row[iKm]);
      if (/^D[ée]part/i.test(label) || km == null || km <= 0) continue;
      const cum = iD >= 0 ? toNum(row[iD]) : null;
      const dplus = cum != null ? Math.max(0, cum - prevD) : 0;
      if (cum != null) prevD = cum;
      const finish = /^Arriv[ée]e/i.test(label);
      const bag = /\bsac\b/i.test(label);
      const name = label.replace(/^R\d+\s+/, '').replace(/\s*\(.*\)\s*$/, '').trim();
      const note = [iRav >= 0 ? clean(row[iRav]) : '', bag ? "Base de vie avec sac d'allègement (guide)" : ''].filter((x) => x && x !== '—').join(' · ');
      let cutoff = null;
      const cb = iBar >= 0 ? /^(lun|mar|mer|jeu|ven|sam|dim)\.?\s+(\d{1,2}):(\d{2})/i.exec(clean(row[iBar])) : null;
      if (cb && raceWd != null) cutoff = { day: (WD_FR.indexOf(cb[1].toLowerCase()) - raceWd + 7) % 7, time: `${pad(Number(cb[2]))}:${cb[3]}` };
      stops.push(newStop({ name: finish ? 'Arrivée' : name, km, dplus, assist: bag ? 'bag' : 'none', cutoff, note: finish ? '' : note }));
      target.push(iTarget >= 0 ? hm(row[iTarget]) : null);
      safe.push(iSafe >= 0 ? hm(row[iSafe]) : null);
    }
    if (stops.length < 2) continue;
    const lab = (i) => (i >= 0 ? clean(tbl.head[i]).replace(/\s*\(.*\)\s*$/, '') : '');
    return { stops, passage: { targetLabel: lab(iTarget), safeLabel: lab(iSafe), target, safe } };
  }
  return null;
}

// --- Plan de course ----------------------------------------------------------------------

let seq = 0;
export const newId = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * Un ravito = la FIN d'un tronçon : km cumulés, D+/D- du tronçon qui y mène, assistance, nourriture
 * présente { [tag]: portions prises sur place }, autres aliments [{ id, label, carbs }], heure limite
 * { day, time }, arrêt prévu (min), durée du tronçon saisie à la main (min), « pas d'eau ici ».
 */
export function newStop(p = {}) {
  return {
    id: newId(), name: '', km: 0, dplus: 0, dminus: null, assist: 'none', foods: {}, custom: [],
    cutoff: null, stopMin: null, manualMin: null, noWater: false, note: '', ...p,
  };
}

/** Plan initial : départ → arrivée, ravitos du guide si la fiche en a, cibles lues dans la fiche / le guide. */
export function buildTrailPlan({ race, guide } = {}) {
  const km = num(race?.km);
  const dplus = num(race?.dplus);
  const settings = defaultSettings({ km, dplus });
  const sources = [];
  const gt = guideTargets(guide, race?.name);
  const sheetCarb = carbTargetFromSheet(race?.sheet);
  const carb = gt.carbs || sheetCarb;
  if (carb) {
    settings.carbsPerHour = roundTo((carb[0] + carb[1]) / 2, 5);
    sources.push(`glucides ${carb[0]}-${carb[1]} g/h`);
  }
  if (gt.sodium) { settings.sodiumPerHour = roundTo((gt.sodium[0] + gt.sodium[1]) / 2, 25); sources.push(`sodium ${gt.sodium[0]}-${gt.sodium[1]} mg/h`); }
  if (gt.fluid) { settings.fluidPerHour = roundTo((gt.fluid[0] + gt.fluid[1]) / 2, 25); sources.push(`liquide ${gt.fluid[0]}-${gt.fluid[1]} ml/h`); }
  const st = startTimeFromSheet(race?.sheet);
  if (st) settings.startTime = st;

  const g = stopsFromGuide(guide, race);
  const stops = g ? g.stops : [newStop({ name: 'Arrivée', km, dplus })];
  const plan = {
    v: 1, raceId: race?.id || 'custom', name: race?.name || '', km, dplus, date: race?.date || null,
    settings, stops, passage: g?.passage || null, overrides: {}, timing: 'model',
    prefill: { fromGuide: Boolean(g), sources },
  };
  // Le guide a un plan de passage (temps écoulés cible / prudent) : plus fiable que le modèle de départ.
  return plan.passage?.target?.some((v) => v != null) ? applyPassage(plan, 'target') : plan;
}

/** Plan relu du stockage : champs manquants complétés (réglages ajoutés depuis, ravitos anciens). */
export function normalizePlan(saved) {
  if (!saved || !Array.isArray(saved.stops) || saved.stops.length === 0) return null;
  return {
    ...saved,
    settings: { ...defaultSettings({ km: saved.km, dplus: saved.dplus }), ...(saved.settings || {}) },
    stops: saved.stops.map((s) => ({ ...newStop(), ...s })),
    overrides: saved.overrides || {},
  };
}

/** Course « autre » : l'arrivée suit le km / D+ saisis. */
export function syncFinish(plan, km, dplus) {
  const stops = plan.stops.map((s) => ({ ...s }));
  const last = stops[stops.length - 1];
  const before = stops.slice(0, -1);
  last.km = Math.max(num(km), before.length ? num(before[before.length - 1].km) : 0);
  last.dplus = Math.max(0, num(dplus) - before.reduce((t, s) => t + num(s.dplus), 0));
  return { ...plan, km: num(km), dplus: num(dplus), stops };
}

/** Insère un ravito au milieu du plus long tronçon (D+ / D- répartis au prorata des km, modifiables). */
export function addStop(plan) {
  const stops = plan.stops;
  let prevKm = 0;
  let best = { gap: -1, i: 0, from: 0 };
  stops.forEach((s, i) => {
    const gap = num(s.km) - prevKm;
    if (gap > best.gap) best = { gap, i, from: prevKm };
    prevKm = Math.max(prevKm, num(s.km));
  });
  const target = stops[best.i];
  const half = best.gap / 2;
  const share = best.gap > 0 ? 0.5 : 0;
  const mid = newStop({
    name: '', km: Math.round((best.from + half) * 10) / 10,
    dplus: Math.round(num(target.dplus) * share),
    dminus: target.dminus == null ? null : Math.round(num(target.dminus) * share),
  });
  const next = stops.slice();
  next[best.i] = { ...target, dplus: num(target.dplus) - mid.dplus, dminus: target.dminus == null ? null : num(target.dminus) - num(mid.dminus), manualMin: null };
  next.splice(best.i, 0, mid);
  return { ...plan, stops: next };
}

export function removeStop(plan, id) {
  const i = plan.stops.findIndex((s) => s.id === id);
  if (i < 0 || i === plan.stops.length - 1) return plan; // l'arrivée reste
  const gone = plan.stops[i];
  const next = plan.stops.filter((s) => s.id !== id);
  // Le tronçon suivant absorbe les D+ / D- du ravito retiré.
  next[i] = { ...next[i], dplus: num(next[i].dplus) + num(gone.dplus), dminus: next[i].dminus == null && gone.dminus == null ? null : num(next[i].dminus) + num(gone.dminus), manualMin: null };
  const overrides = { ...plan.overrides };
  delete overrides[`exit:${id}`];
  delete overrides[`bag:${id}`];
  return { ...plan, stops: next, overrides };
}

/** Applique le plan de passage du guide (« target » ou « safe ») comme durées de tronçon ; null = modèle. */
export function applyPassage(plan, which) {
  const arr = which ? plan.passage?.[which] : null;
  const st = plan.settings;
  let prevElapsed = 0;
  let prevStop = 0;
  const stops = plan.stops.map((s, i) => {
    const e = arr?.[i];
    let manualMin = null;
    if (e != null) manualMin = Math.max(1, Math.round(e - prevElapsed - prevStop));
    if (e != null) prevElapsed = e;
    prevStop = s.stopMin != null && s.stopMin !== '' ? num(s.stopMin) : (s.assist === 'bag' ? st.baseStopMin : st.stopMin);
    return { ...s, manualMin };
  });
  return { ...plan, stops, timing: which || 'model' };
}

// --- Calcul ------------------------------------------------------------------------------

/** Ce que le ravito fournit si on y prend les portions déclarées : { carbs, sodium, fluid }. */
export function onSiteSupply(stop) {
  let carbs = 0;
  let sodium = 0;
  let fluid = 0;
  for (const tag of FOOD_TAGS) {
    const portions = stop?.foods?.[tag.id];
    if (!portions) continue;
    carbs += portions * tag.carbs;
    sodium += portions * tag.sodium;
    fluid += portions * tag.fluid;
  }
  for (const c of stop?.custom || []) carbs += num(c.carbs);
  return { carbs, sodium, fluid };
}

const stopMinOf = (stop, st) => (stop.stopMin != null && stop.stopMin !== '' ? num(stop.stopMin) : (stop.assist === 'bag' ? st.baseStopMin : st.stopMin));

export function computeTrail(plan) {
  const st = plan.settings;
  const stops = plan.stops;
  const wd = weekdayOf(plan.date);
  const startMin = parseTime(st.startTime) ?? 0;
  const segs = [];
  let prevKm = 0;
  let elapsed = 0; // minutes écoulées au départ du point précédent (arrêt compris)
  stops.forEach((stop, i) => {
    const km = num(stop.km);
    const distKm = Math.max(0, km - prevKm);
    const dplus = num(stop.dplus);
    const dminus = num(stop.dminus);
    const model = distKm * num(st.flatPace) + (num(st.vam) > 0 ? (dplus / num(st.vam)) * 60 : 0) - (dminus / 100) * num(st.descentCredit);
    const manual = num(stop.manualMin) > 0;
    const moveMin = manual ? num(stop.manualMin) : Math.max(0, model);
    const arrive = elapsed + moveMin;
    const finish = i === stops.length - 1;
    const stopMin = finish ? 0 : stopMinOf(stop, st);
    const depart = arrive + stopMin;
    const hours = moveMin / 60;
    const seg = {
      index: i, id: stop.id, finish, name: stop.name, fromName: i === 0 ? 'Départ' : (stops[i - 1].name || `Ravito ${i}`),
      km, distKm, dplus, dminus, modelMin: Math.max(0, model), manual, moveMin, stopMin,
      arriveMin: arrive, departMin: depart,
      arriveClock: fmtClock(startMin + arrive, wd), departClock: fmtClock(startMin + depart, wd),
      need: { carbs: hours * num(st.carbsPerHour), fluid: hours * num(st.fluidPerHour), sodium: hours * num(st.sodiumPerHour) },
      alerts: [],
    };
    if (km < prevKm) seg.alerts.push({ level: 'warn', kind: 'order', text: `km inférieur à celui du ravito précédent (${fmtKm(prevKm)})` });
    if (stop.cutoff && parseTime(stop.cutoff.time) != null) {
      const cutAbs = num(stop.cutoff.day) * 1440 + parseTime(stop.cutoff.time);
      const margin = cutAbs - (startMin + (finish ? arrive : depart));
      seg.cutoffMargin = margin;
      if (margin < 0) seg.alerts.push({ level: 'danger', kind: 'cutoff', text: `Barrière dépassée de ${fmtHM(-margin)}` });
      else if (margin < 60) seg.alerts.push({ level: 'warn', kind: 'cutoff', text: `Marge de ${fmtHM(margin)} sur la barrière` });
    }
    if (moveMin > num(st.longSegmentMin) && num(st.longSegmentMin) > 0) {
      seg.alerts.push({ level: 'warn', kind: 'long', text: `Tronçon de ${fmtHM(moveMin)} sans ravito (seuil ${fmtHM(st.longSegmentMin)})` });
    }
    segs.push(seg);
    prevKm = Math.max(prevKm, km);
    elapsed = depart;
  });

  // Passe 2 : à emporter en sortie de chaque point (départ compris) pour le tronçon qui suit.
  const sortie = [];
  for (let i = 0; i < segs.length; i += 1) {
    const dep = i === 0 ? null : stops[i - 1];
    const on = dep ? onSiteSupply(dep) : { carbs: 0, sodium: 0, fluid: 0 };
    let fluidNeed = segs[i].need.fluid;
    let k = i;
    // Un ravito sans eau n'est pas une recharge : le liquide du tronçon suivant s'ajoute.
    while (k < segs.length - 1 && stops[k].noWater) { k += 1; fluidNeed += segs[k].need.fluid; }
    const reachKm = segs[k].km - (i === 0 ? 0 : segs[i - 1].km);
    const carry = {
      carbs: Math.max(0, segs[i].need.carbs - on.carbs),
      sodium: Math.max(0, segs[i].need.sodium - on.sodium),
      fluid: Math.max(0, fluidNeed - on.fluid),
      fluidKm: Math.max(0, reachKm),
    };
    sortie.push({ from: i === 0 ? 'start' : dep.id, segIndex: i, need: segs[i].need, onSite: on, carry });
    if (carry.fluid > num(st.maxCarryMl) && num(st.maxCarryMl) > 0) {
      segs[i].alerts.push({ level: 'warn', kind: 'water', text: `${(carry.fluid / 1000).toFixed(1).replace('.', ',')} L de liquide à emporter pour ${fmtKm(carry.fluidKm)} km (seuil ${(num(st.maxCarryMl) / 1000).toFixed(1).replace('.', ',')} L)` });
    }
  }

  const last = segs[segs.length - 1];
  const totals = {
    distKm: last ? last.km : 0,
    dplus: segs.reduce((t, s) => t + s.dplus, 0),
    dminus: segs.reduce((t, s) => t + s.dminus, 0),
    moveMin: segs.reduce((t, s) => t + s.moveMin, 0),
    stopMin: segs.reduce((t, s) => t + s.stopMin, 0),
    totalMin: last ? last.arriveMin : 0,
    carbs: segs.reduce((t, s) => t + s.need.carbs, 0),
    fluid: segs.reduce((t, s) => t + s.need.fluid, 0),
    sodium: segs.reduce((t, s) => t + s.need.sodium, 0),
    carbsOnSite: sortie.reduce((t, s) => t + Math.min(s.onSite.carbs, s.need.carbs), 0),
    nStops: Math.max(0, stops.length - 1),
    finishClock: last ? last.arriveClock : null,
  };
  return { segments: segs, sortie, totals };
}

// --- Sacs et poches ------------------------------------------------------------------------

/** Liste de produits couvrant des besoins glucides / sodium, selon la répartition réglée (gels, barres, boisson). */
export function bundleFromNeeds({ carbs = 0, sodium = 0, fluid = 0 } = {}, st, { water = false } = {}) {
  const k = 1 + num(st.reservePct) / 100;
  const C = num(carbs) * k;
  const S = num(sodium) * k;
  const gel = lib('gel_std');
  const bar = lib('barre');
  const drink = lib('boisson_iso');
  const salt = lib('comprime_sel');
  const gelShare = Math.min(1, num(st.gelShare) / 100);
  const solidShare = Math.min(1 - gelShare, num(st.solidShare) / 100);
  const drinkShare = Math.max(0, 1 - gelShare - solidShare);
  const gelCarbs = num(st.gelCarbs) || gel.carbs;
  const items = [];
  const push = (p, qty, carbsPerUnit) => {
    if (qty > 0) items.push({ id: p.id, name: p.name, category: p.category, qty, carbs: carbsPerUnit ?? p.carbs, sodium: p.sodium, fluid: p.fluid });
  };
  push(gel, up((C * gelShare) / gelCarbs), gelCarbs);
  push(bar, up((C * solidShare) / bar.carbs));
  push(drink, up((C * drinkShare) / drink.carbs));
  push(salt, up((S - sumBy(items, 'sodium')) / salt.sodium));
  if (water) push(BIDON_EAU, up((num(fluid) - sumBy(items, 'fluid')) / BIDON_EAU.fluid));
  return items;
}

export function bundleTotals(items) {
  return {
    carbs: sumBy(items, 'carbs'),
    sodium: sumBy(items, 'sodium'),
    fluid: sumBy(items, 'fluid'),
    gels: (items || []).filter((i) => i.category === 'Gel').reduce((t, i) => t + num(i.qty), 0),
    count: (items || []).reduce((t, i) => t + num(i.qty), 0),
  };
}

/**
 * Sacs et poches d'une course trail : « exit » = poches à la sortie de chaque point (besoin du tronçon
 * suivant), « packs » = ce qui voyage dans le sac de départ puis dans chaque sac d'allègement / assistance
 * (besoin de TOUS les tronçons jusqu'au prochain sac, moins ce que les ravitos intermédiaires fournissent).
 * `overrides` : listes modifiées à la main, clés « exit:<id|start> » et « bag:<id|start> ».
 */
export function buildBags(plan, computed) {
  const st = plan.settings;
  const { segments, sortie } = computed;
  const ov = plan.overrides || {};
  const exits = sortie.map((s) => {
    const key = `exit:${s.from}`;
    const auto = bundleFromNeeds(s.carry, st);
    return { key, from: s.from, segIndex: s.segIndex, need: s.need, onSite: s.onSite, carry: s.carry, items: ov[key] || auto, auto, edited: Boolean(ov[key]) };
  });
  const isBag = (stop) => stop.assist === 'bag' || stop.assist === 'crew';
  const points = [{ id: 'start', index: -1 }, ...plan.stops.map((s, i) => ({ id: s.id, index: i })).filter((p) => isBag(plan.stops[p.index]) && p.index < plan.stops.length - 1)];
  const packs = points.map((p, n) => {
    const nextIndex = n + 1 < points.length ? points[n + 1].index : plan.stops.length - 1;
    const first = p.index + 1;
    const own = { carbs: 0, sodium: 0 };
    for (let i = first; i <= nextIndex; i += 1) {
      own.carbs += sortie[i].carry.carbs;
      own.sodium += sortie[i].carry.sodium;
    }
    const key = `bag:${p.id}`;
    const auto = bundleFromNeeds(own, st);
    const stop = p.index >= 0 ? plan.stops[p.index] : null;
    return {
      key, id: p.id, stop, own,
      fromName: p.index < 0 ? 'Départ' : (stop.name || `Ravito ${p.index + 1}`),
      fromKm: p.index < 0 ? 0 : segments[p.index].km,
      untilName: nextIndex === plan.stops.length - 1 ? 'Arrivée' : (plan.stops[nextIndex].name || `Ravito ${nextIndex + 1}`),
      untilKm: segments[nextIndex].km,
      items: ov[key] || auto, auto, edited: Boolean(ov[key]),
    };
  });
  const all = packs.flatMap((p) => p.items);
  const grouped = {};
  for (const it of all) {
    grouped[it.id] = grouped[it.id] ? { ...grouped[it.id], qty: grouped[it.id].qty + num(it.qty) } : { ...it, qty: num(it.qty) };
  }
  return { exits, packs, prepTotals: { ...bundleTotals(all), items: Object.values(grouped) } };
}

// --- Triathlon : nutrition des sacs de transition ---------------------------------------------

// Valeurs de départ génériques par format (allure de nage en min/100 m, vitesse vélo km/h, allure de
// course min/km, T1 et T2 en minutes) : à régler sur tes propres chronos dans l'interface.
const TRI_BASE = {
  xs: { swimPace: 2.0, bikeKmh: 28, runPace: 5.0, t1: 2, t2: 1 },
  s: { swimPace: 1.9, bikeKmh: 30, runPace: 5.0, t1: 2, t2: 1 },
  m: { swimPace: 1.9, bikeKmh: 32, runPace: 5.25, t1: 2, t2: 1.5 },
  l: { swimPace: 1.9, bikeKmh: 31, runPace: 5.5, t1: 3, t2: 2 },
  xl: { swimPace: 2.0, bikeKmh: 30, runPace: 6.25, t1: 5, t2: 4 },
};

export const triFormat = (id) => TRI_FORMATS.find((f) => f.id === id) || TRI_FORMATS[2];

export function defaultTriSettings(formatId, heat = 'mild') {
  const f = triFormat(formatId);
  const b = TRI_BASE[f.id];
  const total = (f.swimM / 100) * b.swimPace + b.t1 + (f.bikeKm / b.bikeKmh) * 60 + b.t2 + f.runKm * b.runPace;
  const tier = classifyTier(total);
  const carb = getCarbRange(tier);
  const fluid = getFluidRange(heat);
  const sodium = getSodiumRange(tier, heat);
  // Plafonné à 80 g/h par défaut : au-delà, l'intestin doit être entraîné (à régler soi-même).
  const carbsBike = Math.min(80, roundTo((carb.min + carb.max) / 2, 5));
  return {
    ...b,
    carbsBike,
    carbsRun: roundTo(carbsBike * 0.6, 5), // l'intestin absorbe moins bien en courant
    fluidBike: roundTo((fluid.min + fluid.max) / 2, 25),
    fluidRun: roundTo(((fluid.min + fluid.max) / 2) * 0.65, 25),
    sodiumPerHour: roundTo((sodium.min + sodium.max) / 2, 25),
    gelCarbs: lib('gel_std').carbs,
    gelShare: 50,
    solidShare: 25,
    reservePct: 10,
  };
}

export function computeTri(formatId, st, { duathlon = false } = {}) {
  const f = triFormat(formatId);
  const swimMin = duathlon ? 0 : (f.swimM / 100) * num(st.swimPace);
  const bikeMin = num(st.bikeKmh) > 0 ? (f.bikeKm / num(st.bikeKmh)) * 60 : 0;
  const runMin = f.runKm * num(st.runPace);
  const totalMin = swimMin + num(st.t1) + bikeMin + num(st.t2) + runMin;
  const need = (min, c, fl) => ({ carbs: (min / 60) * num(c), fluid: (min / 60) * num(fl), sodium: (min / 60) * num(st.sodiumPerHour) });
  const bikeNeed = need(bikeMin, st.carbsBike, st.fluidBike);
  const runNeed = need(runMin, st.carbsRun, st.fluidRun);
  const bikeItems = bundleFromNeeds(bikeNeed, st, { water: true });
  const runItems = bundleFromNeeds(runNeed, st);
  const drink = (i) => i.category === 'Boisson';
  return {
    phases: { swimMin, bikeMin, runMin, totalMin },
    needs: { bike: bikeNeed, run: runNeed },
    bags: [
      { id: 't1', title: 'Sac T1', hint: 'Poches de la tenue vélo : gels, barres, sel', items: bikeItems.filter((i) => !drink(i)) },
      { id: 'bike', title: 'Vélo', hint: 'Bidons sur le cadre : boisson d\'effort et eau', items: bikeItems.filter(drink) },
      { id: 't2', title: 'Sac T2', hint: 'À prendre en sortie de T2 pour la course à pied', items: runItems.filter((i) => !drink(i)) },
      { id: 'run', title: 'Course à pied', hint: 'Flasque et ravitos du parcours', items: runItems.filter(drink) },
    ],
  };
}
