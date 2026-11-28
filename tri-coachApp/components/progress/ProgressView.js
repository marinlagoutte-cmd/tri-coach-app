// components/progress/ProgressView.js — onglet « Progression » de la barre du bas (28/11/2026).
// Comme l'app Strava : une pile de cartes d'aperçu (un chiffre, un mini-graphe, une phrase) ;
// toucher une carte ouvre sa vue détaillée en plein écran. Une seule période, collée en haut,
// vaut pour toutes les cartes (1S · 1M · 3M · 6M · Année · 1A).
import { useEffect, useMemo, useState } from 'react';
import { PERIODS, Segmented, periodRange } from './kit';
import FitnessCard from './FitnessCard';
import WeeklyLoadCard from './WeeklyLoadCard';
import VolumeCard from './VolumeCard';
import JournalCard from './JournalCard';
import ZonesCard from './ZonesCard';
import FeelCard from './FeelCard';

export default function ProgressView({
  activities = [], profile, workouts, feedbackHistory = [], sportType, races = [], onPaceZonesChange, onSelectActivity,
}) {
  const [periodId, setPeriodId] = useState('3m');
  const period = useMemo(() => periodRange(periodId), [periodId]);

  // La barre de période colle juste sous l'en-tête de l'app (même mesure que StickyAnchors).
  const [headerH, setHeaderH] = useState(52);
  useEffect(() => {
    const header = document.querySelector('header.sticky');
    if (!header) return undefined;
    const measure = () => setHeaderH(Math.round(header.getBoundingClientRect().height));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  const cardProps = {
    activities, profile, workouts, feedbackHistory, sportType, races, onPaceZonesChange, onSelectActivity,
    period, periodId, onPeriodChange: setPeriodId,
  };

  return (
    <div className="space-y-3">
      <div className="sticky z-20 bg-ink-950 -mx-3 px-3 py-2 border-b border-ink-800" style={{ top: headerH - 1 }}>
        <Segmented ariaLabel="Période" value={periodId} onChange={setPeriodId} options={PERIODS.map((p) => ({ id: p.id, label: p.label }))} />
      </div>
      <FitnessCard {...cardProps} />
      <WeeklyLoadCard {...cardProps} />
      <VolumeCard {...cardProps} />
      <JournalCard {...cardProps} />
      <ZonesCard {...cardProps} />
      <FeelCard {...cardProps} />
    </div>
  );
}
