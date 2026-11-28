import { useId, useState } from 'react';
import { ChevronDown, Flame, Leaf } from 'lucide-react';
import InfoTip from './help/InfoTip';
import NoteList from './ui/NoteList';
import { formatNotes } from '../lib/notesFormat';

// En-tête de la semaine affichée (onglet Calendrier) : deux lignes compactes (code, titre, phase,
// volume) puis un accordéon fermé « Détails de la semaine » qui porte l'objectif et les notes.
// `load` = { kind, label, phase, code, focus, notes, hours, dplus } (voir seasonLoadFor dans pages/index.js).
export default function WeekHeader({ load }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (!load) return null;

  const easy = load.kind === 'decharge';
  const Icon = easy ? Leaf : Flame;
  const hasHours = load.hours != null && Number.isFinite(Number(load.hours));
  // Hors plan importé, il n'y a ni phase ni volume : on garde la mention de la décharge.
  const meta = [
    { text: load.phase || (easy ? 'Volume réduit, récupération' : '') },
    { text: hasHours ? `${String(Number(load.hours)).replace('.', ',')} h` : '', num: true },
    { text: Number(load.dplus) > 0 ? `${load.dplus} m D+` : '', num: true },
  ].filter((m) => m.text);
  const focus = formatNotes(load.focus);
  const notes = formatNotes(load.notes);
  const hasDetails = focus.length + notes.length > 0;

  return (
    <section aria-label="Nature de la semaine" className="bg-ink-900 border border-ink-800 rounded-2xl">
      <div className="px-3 pt-2.5 pb-2">
        <div className="flex items-center gap-2">
          {load.code && (
            <span
              className="skew-utr-bg shrink-0 px-2.5 py-1 text-[12px] leading-none font-extrabold italic uppercase text-white"
              style={{ '--skew-bg': easy ? '#3C441E' : '#2C73B3' }}
            >
              {load.code}
            </span>
          )}
          <h3 className="flex-1 min-w-0 text-[14px] leading-tight line-clamp-2">{load.label}</h3>
          <InfoTip id="cycle" />
        </div>
        {meta.length > 0 && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[12px] leading-snug text-ink-300">
            <Icon
              size={13}
              className={`shrink-0 ${easy ? 'text-foret dark:text-foret-light' : 'text-volt-500'}`}
              role="img"
              aria-label={easy ? 'Semaine de décharge' : 'Semaine de charge'}
            />
            <span className="min-w-0">
              {meta.map((m, i) => (
                <span key={i}>
                  {i > 0 && <span aria-hidden="true"> · </span>}
                  <span className={m.num ? 'font-technor font-bold tabular-nums text-ink-100' : ''}>{m.text}</span>
                </span>
              ))}
            </span>
          </p>
        )}
      </div>

      {hasDetails && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((o) => !o)}
            className="w-full min-h-[40px] px-3 flex items-center justify-between gap-2 border-t border-dashed border-ink-700 text-[12px] uppercase italic font-extrabold tracking-wide text-ink-200"
          >
            <span>Détails de la semaine</span>
            <ChevronDown size={16} aria-hidden="true" className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
          </button>
          {open && (
            <div id={panelId} className="px-3 pt-1 pb-3 space-y-3">
              <NoteList items={focus} bullets={false} tone="text-ink-50" />
              <NoteList items={notes} />
            </div>
          )}
        </>
      )}
    </section>
  );
}
