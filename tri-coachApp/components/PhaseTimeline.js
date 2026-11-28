// components/PhaseTimeline.js
//
// Phases de la saison (onglet Objectif, section « Phases ») : une frise compacte (un segment par phase,
// proportionnel à sa durée) puis une ligne par phase sur une ligne de temps verticale.
// Source : les phases du plan de saison importé (seasonPlan.weeks, regroupées par lib/seasonPhases.js) ;
// sans plan importé, les mésocycles de trainingPlan.cycles (leur consigne se déplie au toucher, la phase
// en cours est ouverte d'office).
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { groupSeasonPhases } from '../lib/seasonPhases';

const DAY = { day: 'numeric', month: 'short' };
const fmt = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', DAY);
const fmtRange = (a, b) => (a.slice(0, 4) === b.slice(0, 4) ? `${fmt(a)} – ${fmt(b)} ${b.slice(0, 4)}` : `${fmt(a)} ${a.slice(0, 4)} – ${fmt(b)} ${b.slice(0, 4)}`);
const spanDays = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;

// Fond du segment de frise et de la puce : en cours = Étel, terminé = forêt, à venir = filet neutre.
const SEGMENT = { 'En cours': 'bg-volt-500', Terminé: 'bg-foret', 'À venir': 'bg-ink-700' };
const DOT = { 'En cours': 'bg-volt-500 border-volt-500', Terminé: 'bg-foret border-foret', 'À venir': 'bg-ink-950 border-ink-600' };
const NAME = { 'En cours': 'text-ink-50', Terminé: 'text-ink-300', 'À venir': 'text-ink-100' };

function toPhases({ seasonWeeks, cycles, todayIso }) {
  const grouped = groupSeasonPhases(seasonWeeks, todayIso);
  if (grouped.length) {
    return grouped.map((p, i) => ({
      id: `${i}-${p.name}`,
      name: p.name,
      dates: fmtRange(p.startDate, p.endDate),
      weeks: p.weeksCount,
      codes: p.codeFrom && p.codeTo && p.codeFrom !== p.codeTo ? `${p.codeFrom} → ${p.codeTo}` : p.codeFrom,
      status: p.status,
      start: p.startDate,
      end: p.endDate,
      guidance: '',
    }));
  }
  return (cycles || []).map((c) => {
    // Statut recalculé EN DIRECT à partir des dates (les plans plus anciens, sans dates
    // enregistrées, gardent le statut d'origine).
    const dated = c.startDate && c.endDate;
    return {
      id: c.id,
      name: c.name,
      dates: c.dates,
      weeks: null,
      codes: '',
      status: dated ? (todayIso > c.endDate ? 'Terminé' : todayIso >= c.startDate ? 'En cours' : 'À venir') : c.status,
      start: c.startDate,
      end: c.endDate,
      guidance: c.guidance || '',
    };
  });
}

export default function PhaseTimeline({ seasonWeeks, cycles, todayIso }) {
  const phases = toPhases({ seasonWeeks, cycles, todayIso });
  const [openId, setOpenId] = useState(undefined); // undefined = pas encore touché → phase en cours ouverte
  if (!phases.length) return null;
  const open = openId === undefined ? phases.find((p) => p.status === 'En cours')?.id : openId;
  const timed = phases.every((p) => p.start && p.end);

  return (
    <div className="space-y-3">
      {timed && (
        <div className="flex gap-0.5" aria-hidden="true">
          {phases.map((p) => (
            <span key={p.id} className={`h-1.5 rounded-sm ${SEGMENT[p.status] || SEGMENT['À venir']}`} style={{ flexGrow: spanDays(p.start, p.end), flexBasis: 0 }} />
          ))}
        </div>
      )}
      <ol className="relative before:content-[''] before:absolute before:left-[6px] before:top-6 before:bottom-6 before:w-px before:bg-ink-700">
        {phases.map((p) => {
          const isOpen = open === p.id;
          const current = p.status === 'En cours';
          const head = (
            <>
              <span className={`relative z-10 shrink-0 w-3.5 h-3.5 rounded-full border-2 ${DOT[p.status] || DOT['À venir']}`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className={`block text-[13px] font-bold leading-snug ${NAME[p.status] || NAME['À venir']}`}>{p.name}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-ink-400 leading-snug tabular-nums">
                  {current && <span className="skew-utr-bg px-2 text-[10px] font-extrabold italic uppercase leading-[18px] text-white" style={{ '--skew-bg': '#2C73B3' }}>En cours</span>}
                  <span>{p.dates}</span>
                  {p.codes && <span>· {p.codes}</span>}
                </span>
              </span>
              {p.weeks != null && (
                <span className="shrink-0 text-right">
                  <span className="block font-technor text-xl font-bold text-ink-50 leading-none tabular-nums">{p.weeks}</span>
                  <span className="block mt-1 text-[10px] font-semibold uppercase italic tracking-wide text-ink-500 leading-none">sem.</span>
                </span>
              )}
            </>
          );
          return (
            <li key={p.id} className="border-b border-dashed border-ink-700 last:border-b-0">
              {p.guidance ? (
                <>
                  <button type="button" onClick={() => setOpenId(isOpen ? null : p.id)} aria-expanded={isOpen} className="w-full min-h-[56px] py-2 flex items-center gap-3 text-left">
                    {head}
                    <ChevronDown size={16} className={`shrink-0 text-ink-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                  {isOpen && <p className="pl-[26px] pb-3 text-[13px] text-ink-300 leading-snug">{p.guidance}</p>}
                </>
              ) : (
                <div className="min-h-[56px] py-2 flex items-center gap-3">{head}</div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
