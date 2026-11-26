// components/ui/sport.js — icône, nom et teinte de chaque discipline (icônes au trait lucide).
import { Waves, Bike, Footprints, Repeat, Dumbbell, Moon } from 'lucide-react';
import { shortLabel } from '../../lib/workouts';

const META = {
  SWIM: { Icon: Waves, name: 'Natation', dot: 'bg-etel', tint: 'bg-etel/10 border-etel/30', text: 'text-volt-600 dark:text-volt-300' },
  BIKE: { Icon: Bike, name: 'Vélo', dot: 'bg-terrain', tint: 'bg-terrain/10 border-terrain/30', text: 'text-terrain dark:text-terrain-light' },
  RUN: { Icon: Footprints, name: 'Course à pied', dot: 'bg-foret', tint: 'bg-foret/10 border-foret/30', text: 'text-foret dark:text-foret-light' },
  BRICK: { Icon: Repeat, name: 'Enchaînement', dot: 'bg-tri-spectrum', tint: 'bg-ink-900 border-ink-800', text: 'text-ink-200' },
  REPOS: { Icon: Moon, name: 'Repos', dot: 'bg-ink-500', tint: 'bg-ink-900 border-ink-800', text: 'text-ink-400' },
  OTHER: { Icon: Dumbbell, name: 'Renforcement', dot: 'bg-ink-300', tint: 'bg-ink-900 border-ink-800', text: 'text-ink-300' },
};

export function sportMeta(type) {
  const key = shortLabel(type);
  if (/ppg|gainage|renfo/i.test(String(type || ''))) return META.OTHER;
  return META[key] || META.OTHER;
}

/** Pastille ronde colorée avec l'icône du sport. */
export function SportDot({ type, size = 28, title }) {
  const m = sportMeta(type);
  const I = m.Icon;
  return (
    <span className={`inline-flex items-center justify-center rounded-sm text-white shrink-0 ${m.dot}`} style={{ width: size, height: size }} aria-hidden={title ? undefined : 'true'} title={title}>
      <I size={Math.round(size * 0.55)} strokeWidth={2.2} />
    </span>
  );
}
