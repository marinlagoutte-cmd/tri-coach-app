// components/ui/QuickActions.js — menu « Outils » ouvert par le bouton central (icône clé) : une grille
// de tuiles, une par outil. Fond assombri, fermeture par le fond, la croix du bouton central ou Échap.
import { useEffect, useRef } from 'react';
import { Utensils, Map, Gauge, Wrench, Timer, BookOpen, CloudSun, Backpack } from 'lucide-react';

// Une icône par tuile. « transitions » est l'id du sous-onglet Matériel de course (conservé pour
// ne pas casser l'ancien lien) ; « equipment » est le suivi d'usure (Mes équipements).
export const QUICK_ACTIONS = [
  { id: 'guide', label: 'Guide saison', Icon: BookOpen }, // visible si un plan importé contient un guide
  { id: 'paces', label: 'Allures & chronos', Icon: Timer },
  { id: 'transitions', label: 'Matériel de course', Icon: Backpack },
  { id: 'weather', label: 'Météo', Icon: CloudSun },
  { id: 'nutrition', label: 'Nutrition', Icon: Utensils },
  { id: 'route', label: 'Parcours', Icon: Map },
  { id: 'tirePressure', label: 'Pression pneus', Icon: Gauge },
  { id: 'equipment', label: 'Mes équipements', Icon: Wrench },
];

export default function QuickActions({ open, onClose, onAction, hiddenIds = [] }) {
  const firstRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    firstRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const tools = QUICK_ACTIONS.filter((a) => !hiddenIds.includes(a.id));
  return (
    <div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-[2px] animate-sheetBackdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-tools-title"
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+84px)] mx-auto max-w-md px-3 animate-slideUp"
      >
        <div className="bg-ink-900 border border-ink-800 rounded-3xl p-3 space-y-2.5 shadow-2xl">
          <h2 id="quick-tools-title" className="text-[14px] text-ink-50 px-1 pb-1.5 border-b border-dashed border-ink-700">Outils</h2>
          <div className="grid grid-cols-3 gap-2">
            {tools.map((a, i) => (
              <button
                key={a.id}
                ref={i === 0 ? firstRef : null}
                type="button"
                onClick={() => onAction(a.id)}
                className="min-h-[72px] rounded-2xl bg-ink-950 border border-ink-800 flex flex-col items-center justify-center gap-1.5 text-ink-200"
              >
                <a.Icon size={20} strokeWidth={1.9} aria-hidden="true" />
                <span className="text-[11px] font-medium leading-tight text-center px-1">{a.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
