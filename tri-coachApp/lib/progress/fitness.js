// lib/progress/fitness.js — données des cartes « Forme » et « Charge de la semaine » (Progression).
// Module pur : la charge d'une sortie vient de computeActivityLoad (lib/analytics.js) ; ici on la
// cumule jour par jour, on lisse Fitness (42 j) et Fatigue (7 j) comme computeTrainingLoadSeries,
// mais la série va jusqu'à AUJOURD'HUI (jours sans sortie = charge 0), pas jusqu'à la dernière sortie.
import { computeActivityLoad, describeTsb } from '../analytics';

const DAY = 86400000;
const CTL_ALPHA = 1 - Math.exp(-1 / 42);
const ATL_ALPHA = 1 - Math.exp(-1 / 7);

const toMs = (key) => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
const toKey = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Date locale → 'YYYY-MM-DD'. */
export function localKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' → Date locale à minuit (pour l'affichage). */
export function keyToDate(key) {
  return new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
}

/** Lundi de la semaine (lundi → dimanche) qui contient ce jour. */
export function mondayKey(key) {
  const ms = toMs(key);
  return toKey(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY);
}

/**
 * Série quotidienne depuis la plus ancienne sortie (préchauffage) jusqu'à aujourd'hui.
 * days[i] = { i, key, load, ctl, atl, tsb, acts: [{ act, load, estimated }] }.
 * measuredCount = sorties dont la zone vient d'une FC ou d'une puissance réelles.
 */
export function buildLoadSeries(activities, profile, today = new Date()) {
  const byDay = new Map();
  let estimatedCount = 0;
  let totalCount = 0;
  for (const act of activities || []) {
    const key = String(act?.start_date_local || act?.start_date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    const { load, estimated } = computeActivityLoad(act, profile);
    totalCount += 1;
    if (estimated) estimatedCount += 1;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push({ act, load, estimated });
  }
  const keys = [...byDay.keys()].sort();
  const days = [];
  if (keys.length) {
    const lastMs = Math.max(toMs(keys[keys.length - 1]), toMs(localKey(today)));
    let ctl = 0;
    let atl = 0;
    for (let ms = toMs(keys[0]); ms <= lastMs; ms += DAY) {
      const key = toKey(ms);
      const acts = (byDay.get(key) || []).sort((a, b) => String(a.act.start_date_local).localeCompare(String(b.act.start_date_local)));
      const load = acts.reduce((s, a) => s + a.load, 0);
      ctl += (load - ctl) * CTL_ALPHA;
      atl += (load - atl) * ATL_ALPHA;
      days.push({ i: days.length, key, load, ctl, atl, tsb: ctl - atl, acts });
    }
  }
  return { days, estimatedCount, totalCount, measuredCount: totalCount - estimatedCount };
}

/** Jours de la série compris dans [start, end] (dates locales, bornes incluses). */
export function sliceDays(series, start, end) {
  const a = localKey(start);
  const b = localKey(end);
  return series.days.filter((d) => d.key >= a && d.key <= b);
}

/** Variation de la Fitness sur n jours avant ce jour (null si l'historique est trop court). */
export function ctlDelta(series, day, n = 7) {
  const before = series.days[day.i - n];
  return before ? day.ctl - before.ctl : null;
}

const FORM_SENTENCES = {
  'Fatigue marquée': 'Fatigue accumulée : la récupération compte cette semaine.',
  'Charge en cours': 'Charge en cours : tu construis ta forme, garde de vraies récupérations.',
  'Équilibré': 'Charge et récupération s’équilibrent : tu peux suivre le plan.',
  Frais: 'Tu es frais : bon moment pour une séance clé.',
  'Très frais / désentraînement possible': 'Très frais : idéal avant une course, mais une longue pause fait baisser la Fitness.',
};

/** Phrase de lecture selon la Forme (Fitness − Fatigue), mêmes seuils que describeTsb. */
export function formSentence(tsb) {
  return FORM_SENTENCES[describeTsb(tsb)?.label] || null;
}

/**
 * Charge par semaine (lundi → dimanche), de la semaine de la première sortie à la semaine en
 * cours. Fourchette (notre règle) = moyenne des 3 semaines précédentes ± 20 % ; null tant qu'il
 * n'y a pas 3 semaines d'historique ou si ces 3 semaines sont vides.
 * weeks[k] = { start, end, load, days: [7 charges, null = jour hors série], acts, avg, low, high, status }.
 */
export function weeklyLoads(series) {
  const weeks = [];
  for (const d of series.days) {
    const start = mondayKey(d.key);
    let w = weeks[weeks.length - 1];
    if (!w || w.start !== start) {
      w = { start, end: toKey(toMs(start) + 6 * DAY), load: 0, days: Array(7).fill(null), acts: [] };
      weeks.push(w);
    }
    w.days[(toMs(d.key) - toMs(start)) / DAY] = d.load;
    w.load += d.load;
    w.acts.push(...d.acts);
  }
  weeks.forEach((w, k) => {
    const avg = k >= 3 ? (weeks[k - 1].load + weeks[k - 2].load + weeks[k - 3].load) / 3 : 0;
    Object.assign(w, avg > 0
      ? { avg, low: avg * 0.8, high: avg * 1.2, status: w.load > avg * 1.2 ? 'above' : w.load < avg * 0.8 ? 'below' : 'in' }
      : { avg: null, low: null, high: null, status: null });
  });
  return weeks;
}
