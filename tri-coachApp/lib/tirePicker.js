// lib/tirePicker.js — du catalogue (lib/tireCatalog.js) aux entrées du calculateur de pression.
// Choisir une jante et un pneu remplit tout seul : largeur RÉELLE estimée, type, carcasse, hookless et
// pression maximale applicable. Aucune valeur inventée : un champ absent du catalogue reste absent.
import { TIRES, RIMS, hooklessMaxBarForWidth, estimateMeasuredWidthMm } from './tireCatalog';

const finite = (v) => (Number.isFinite(v) ? v : null);

export const tireById = (id) => TIRES.find((t) => t.id === id) || null;
export const rimById = (id) => RIMS.find((r) => r.id === id) || null;

/** Modèles de pneus (une entrée par marque + modèle + variante), avec leurs largeurs nominales. */
export function tireModels() {
  const map = new Map();
  TIRES.forEach((t) => {
    const key = `${t.brand}|${t.model}|${t.variant || ''}`;
    if (!map.has(key)) map.set(key, { key, brand: t.brand, label: `${t.model}${t.variant ? ` · ${t.variant}` : ''}`, widths: [] });
    map.get(key).widths.push({ id: t.id, nominalMm: t.nominalWidthMm });
  });
  map.forEach((m) => m.widths.sort((a, b) => a.nominalMm - b.nominalMm));
  return [...map.values()];
}

/** Groupes marque → éléments, pour des listes déroulantes lisibles (<optgroup>). */
export function groupBy(items, keyFn) {
  const out = [];
  items.forEach((it) => {
    const k = keyFn(it);
    let g = out.find((x) => x.label === k);
    if (!g) { g = { label: k, items: [] }; out.push(g); }
    g.items.push(it);
  });
  return out;
}

/** Pression maximale applicable (bar) = la plus basse des limites connues ; null si aucune n'est publiée. */
export function effectiveMaxBar(tire, rim, measuredWidthMm) {
  if (!tire) return finite(rim?.maxBar);
  const limits = [];
  if (rim?.hookless) {
    limits.push(tire.maxBarHookless, hooklessMaxBarForWidth(Math.round(measuredWidthMm || tire.nominalWidthMm)));
  } else {
    limits.push(tire.maxBar);
  }
  limits.push(rim?.maxBar);
  const known = limits.filter(Number.isFinite);
  return known.length ? Math.min(...known) : null;
}

/** Entrées du calculateur déduites d'un pneu monté sur une jante. */
export function inputsFromSetup(tire, rim) {
  if (!tire) return null;
  const est = rim?.internalMm
    ? estimateMeasuredWidthMm(tire.nominalWidthMm, rim.internalMm, tire)
    : { widthMm: tire.measuredWidthMm?.widthMm ?? tire.nominalWidthMm, source: 'nominal' };
  return {
    tireWidthMm: Math.max(18, Math.min(60, Math.round(est.widthMm))),
    tireType: tire.type,
    carcass: tire.carcass || 'standard',
    maxBar: effectiveMaxBar(tire, rim, est.widthMm),
    widthSource: est.source,
    widthMm: est.widthMm,
  };
}

/** Mises en garde de compatibilité jante / pneu / poids (textes français affichables tels quels). */
export function fitWarnings({ tire, rim, systemWeightKg }) {
  const w = [];
  if (tire && rim?.hookless && tire.hooklessOk === false) w.push("Ce pneu n'est pas annoncé compatible avec une jante sans crochet (hookless).");
  if (tire && rim?.hookless && tire.hooklessOk === null) w.push("Compatibilité hookless de ce pneu non publiée : vérifie la notice avant de gonfler.");
  if (tire?.rimRangeMm && rim?.internalMm && (rim.internalMm < tire.rimRangeMm[0] || rim.internalMm > tire.rimRangeMm[1])) {
    w.push(`Jante de ${rim.internalMm} mm en interne : le fabricant du pneu prévoit ${tire.rimRangeMm[0]}–${tire.rimRangeMm[1]} mm.`);
  }
  if (tire && rim?.tireWidthRangeMm && (tire.nominalWidthMm < rim.tireWidthRangeMm[0] || tire.nominalWidthMm > rim.tireWidthRangeMm[1])) {
    w.push(`Le fabricant de la jante recommande des pneus de ${rim.tireWidthRangeMm[0]} à ${rim.tireWidthRangeMm[1]} mm ; celui-ci fait ${tire.nominalWidthMm} mm.`);
  }
  if (rim?.maxSystemKg && systemWeightKg > rim.maxSystemKg) {
    w.push(`Poids système (${systemWeightKg} kg) au-dessus de la limite de la roue (${rim.maxSystemKg} kg).`);
  }
  return w;
}

/** La configuration de Marin : Canyon Aeroad CF SLX, DT Swiss ARC 1600 (22 mm), GP5000 S TR 28 devant, Aero 111 26 derrière. */
export const AEROAD_SETUP = {
  rimId: 'dtswiss-arc-1600-dicut-55-canyon',
  frontTireId: 'continental-grand-prix-5000-s-tr-black-28',
  rearTireId: 'continental-aero-111-tubeless-ready-26',
};
