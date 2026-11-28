// lib/progress/feel.js — cartes « Ressenti » et « Métriques clés » de Progression (28/11/2026).
// Ressenti : difficulté et forme notées /10 à la validation des séances (feedbackHistory).
// Métriques clés : lignes de computeKeyMetrics + date de la mesure précédente, pour dire
// « depuis quand » la variation court (sinon on ne l'affiche pas).
import { computeKeyMetrics } from '../analytics';
import { isoDay } from './zones';

const round1 = (x) => Math.round(x * 10) / 10;

function mean(values) {
  const v = values.filter((x) => Number.isFinite(x));
  return v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null;
}

function entriesBetween(feedbackHistory, start, end) {
  const from = isoDay(start);
  const to = isoDay(end);
  return (feedbackHistory || [])
    .filter((f) => Number.isFinite(f?.timestamp))
    .map((f) => ({ ...f, date: isoDay(new Date(f.timestamp)) }))
    .filter((f) => f.date >= from && f.date <= to)
    .sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * Ressenti sur une période : un point par jour validé (moyenne des séances du jour),
 * moyenne de forme et de difficulté sur les séances, variation de forme vs la période précédente.
 * `period` = periodRange() du kit ({ start, end, previous: { start, end } }).
 */
export function feelSummary(feedbackHistory, period) {
  const entries = entriesBetween(feedbackHistory, period.start, period.end);
  const byDay = new Map();
  for (const e of entries) byDay.set(e.date, [...(byDay.get(e.date) || []), e]);
  const points = [...byDay].map(([date, list]) => ({
    date,
    capacity: mean(list.map((e) => e.capacity)),
    difficulty: mean(list.map((e) => e.difficulty)),
    entries: list,
  }));
  const capacityMean = mean(entries.map((e) => e.capacity));
  const prevMean = period.previous
    ? mean(entriesBetween(feedbackHistory, period.previous.start, period.previous.end).map((e) => e.capacity))
    : null;
  return {
    points,
    count: entries.length,
    capacityMean,
    difficultyMean: mean(entries.map((e) => e.difficulty)),
    delta: capacityMean != null && prevMean != null ? round1(capacityMean - prevMean) : null,
  };
}

// Libellé de computeKeyMetrics (lib/analytics.js) → métrique de healthHistory et champ du profil.
const METRIC_KEYS = [['FTP', 'ftp'], ['Allure seuil', 'vma'], ['VO2max', 'vma'], ['FC max', 'fcMax'], ['Poids', 'weight']];

/**
 * Métriques clés avec `since` = date de la mesure précédente. La variation n'est gardée que si
 * elle est datée ET que la valeur affichée (profil) est bien la dernière mesure de l'historique.
 */
export function keyMetricsWithSince(profile, healthHistory, sportType) {
  return computeKeyMetrics(profile || {}, healthHistory || [], sportType).map((row) => {
    const key = METRIC_KEYS.find(([prefix]) => row.label.startsWith(prefix))?.[1];
    const pts = (healthHistory || [])
      .filter((h) => h.metric === key)
      .sort((a, b) => new Date(a.date) - new Date(b.date));
    const latest = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    const dated = Boolean(
      key && row.delta && row.delta !== 'stable' && prev && Number.isFinite(new Date(prev.date).getTime())
      && Number(latest.value) === Number(profile?.[key]),
    );
    return { ...row, delta: dated ? row.delta : null, since: dated ? String(prev.date).slice(0, 10) : null };
  });
}
