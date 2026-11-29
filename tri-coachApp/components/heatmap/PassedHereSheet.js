// components/heatmap/PassedHereSheet.js — feuille « Activités passées ici » : les traces proches du point touché
// (nom, date, distance). Un toucher sur une ligne surligne l'activité sur la carte.
import { X } from 'lucide-react';
import { sportLabel } from '../../lib/heatmap/sport';

const DATE_FMT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
// Pastille de discipline (DESIGN.md : natation = Étel, vélo = terrain, course = forêt), qui suit le thème en CSS.
const DOT = {
  swim: 'bg-etel dark:bg-volt-300',
  bike: 'bg-terrain dark:bg-terrain-light',
  run: 'bg-foret dark:bg-foret-light',
  other: 'bg-ink-400',
};
const MAX_ROWS = 40;

export const activityTitle = (t) => t.name || `${sportLabel(t.sport)}${t.start ? ` du ${DATE_FMT.format(t.start)}` : ''}`;

/**
 * @param {{hits:Array<{track:object}>, selectedId:string|null, onSelect:(track:object)=>void, onClose:()=>void}} props
 */
export default function PassedHereSheet({ hits, selectedId, onSelect, onClose }) {
  const shown = hits.slice(0, MAX_ROWS);
  return (
    <section aria-label="Activités passées ici" className="border-t border-dashed border-ink-700 pt-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[14px] text-ink-50">
          Activités passées ici
          <span className="ml-2 font-technor font-bold text-[14px] text-ink-300 tabular-nums">{hits.length}</span>
        </h3>
        <button type="button" onClick={onClose} aria-label="Fermer la liste" className="w-[44px] h-[44px] -mr-2 flex items-center justify-center text-ink-300">
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      {hits.length === 0 ? (
        <p className="text-[13px] text-ink-400 leading-snug pb-3">Aucune activité n&apos;est passée par là avec les filtres actuels.</p>
      ) : (
        <ul className="max-h-[40vh] overflow-y-auto divide-y divide-dashed divide-ink-800">
          {shown.map(({ track: t }) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onSelect(t)}
                aria-pressed={selectedId === t.id}
                className={`w-full min-h-[52px] flex items-center gap-2.5 text-left py-1.5 ${selectedId === t.id ? 'text-volt-500' : ''}`}
              >
                <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${DOT[t.sport] || DOT.other}`} aria-hidden="true" />
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-semibold text-ink-50 truncate">{activityTitle(t)}</span>
                  <span className="block text-[12px] text-ink-400">{t.start ? DATE_FMT.format(t.start) : 'Date inconnue'} · {sportLabel(t.sport)}</span>
                </span>
                <span className="shrink-0 font-technor font-bold text-[15px] text-ink-50 tabular-nums">{t.km.toFixed(1).replace('.', ',')} <span className="text-[12px] text-ink-300">km</span></span>
              </button>
            </li>
          ))}
          {hits.length > MAX_ROWS && <li className="py-2 text-[12px] text-ink-400">… et {hits.length - MAX_ROWS} autres, plus anciennes.</li>}
        </ul>
      )}
    </section>
  );
}
