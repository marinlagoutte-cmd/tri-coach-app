// components/RaceCalendar.js
//
// Courses de la saison (onglet Objectif, section « Courses ») : plusieurs échéances avec
// priorités A/B/C, articulées par lib/periodization.js:computeMultiRacePeriodization (mésocycles
// réels par échéance : affûtage complet pour une priorité A, mini-affûtage + courte
// récupération pour une B/C, sans remettre à zéro la trajectoire de fond). Stocké dans
// STORAGE_KEYS.raceCalendar. Reste vide par défaut : l'athlète mono-objectif continue
// d'utiliser uniquement le wizard (`constraints.targetDate`), sans que rien ne change pour
// lui tant qu'il n'ajoute rien ici.
//
// PLAN DE SAISON IMPORTÉ (lib/seasonImport.js) : ses courses sont ajoutées ici à l'import
// (source 'season-plan') et leur fiche (`sheets`, = seasonPlan.races) s'ouvre sous chaque
// course : date et incertitude, lieu, format, parcours, repères 2026, objectif, allures,
// stratégie. Au premier niveau : une ligne par course (priorité, nom, date, jours restants) ;
// tout le reste est dans la fiche dépliable (une seule ouverte à la fois).
//
// `weeks` (= seasonPlan.weeks) relie chaque course A/B à sa semaine et à sa phase dans le plan ;
// `calendarWeeks` ({ lundi ISO: 'N' | 'N+1' }) dit lesquelles le Calendrier peut afficher,
// `onOpenWeek(clé)` l'ouvre. Sans plan importé, ce bloc « Dans le plan » n'apparaît pas.
import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../lib/storage';
import { computeMultiRacePeriodization } from '../lib/periodization';
import { raceWeekInPlan } from '../lib/seasonPhases';
import Disclosure from './ui/Disclosure';

// Fonds pleins sous lettre blanche : Étel d'action, forêt, terrain (DESIGN.md).
const PRIORITY_META = {
  A: { label: 'A — Objectif principal', bg: '#2C73B3' },
  B: { label: 'B — Préparation', bg: '#566331' },
  C: { label: 'C — Découverte / forme', bg: '#6E3D25' },
};

function newId() {
  return `race_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function fmtDate(d) {
  try { return new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return d; }
}

const SHEET_ROWS = [
  ['dateNote', 'Date'], ['place', 'Lieu'], ['format', 'Format'], ['course', 'Parcours'],
  ['ref2026', 'Repères 2026'], ['objective', 'Objectif'], ['paces', 'Allures'],
];

/** Lettre de priorité dans un parallélogramme incliné. */
function PriorityTag({ priority }) {
  const m = PRIORITY_META[priority];
  if (!m) return <span className="w-7 shrink-0" aria-hidden="true" />;
  return (
    <span role="img" aria-label={`Priorité ${m.label}`} className="skew-utr-bg shrink-0 w-7 h-6 inline-flex items-center justify-center text-[12px] font-extrabold italic text-white" style={{ '--skew-bg': m.bg }}>
      {priority}
    </span>
  );
}

/** Corps d'une course dépliée : priorité, fiche du plan de saison (si elle existe), suppression. */
function RaceDetails({ id, race, sheet, onRemove }) {
  const rows = [
    ...(PRIORITY_META[race.priority] ? [['Priorité', PRIORITY_META[race.priority].label]] : []),
    ...(sheet ? SHEET_ROWS.filter(([k]) => sheet[k]).map(([k, label]) => [label, sheet[k]]) : []),
  ];
  return (
    <div id={id} className="px-3 pb-3 space-y-3">
      {rows.length > 0 && (
        <dl className="divide-y divide-dashed divide-ink-700">
          {rows.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[84px_1fr] gap-3 py-2 first:pt-0">
              <dt className="text-[11px] font-bold uppercase italic tracking-wide text-ink-400 leading-snug pt-px">{label}</dt>
              <dd className="text-[13px] text-ink-100 leading-snug">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {sheet?.strategy?.length > 0 && (
        <div>
          <p className="text-[11px] font-bold uppercase italic tracking-wide text-ink-400 mb-1.5">Stratégie</p>
          <ul className="space-y-1.5">
            {sheet.strategy.map((x, i) => (
              <li key={i} className="text-[13px] text-ink-200 leading-snug pl-3.5 relative before:content-[''] before:absolute before:left-0 before:top-[7px] before:w-1.5 before:h-1.5 before:rounded-full before:bg-volt-500">{x}</li>
            ))}
          </ul>
        </div>
      )}
      {sheet?.source && <p className="text-[11px] text-ink-500 leading-snug">Sources : {sheet.source}</p>}
      <button type="button" onClick={onRemove} className="min-h-tap px-3 rounded-lg border border-ink-800 text-[12px] font-bold text-ink-400">
        Supprimer cette course
      </button>
    </div>
  );
}

export default function RaceCalendar({ sportType = 'triathlon', sheets = [], weeks = [], calendarWeeks = {}, onOpenWeek }) {
  const [races, setRaces] = useState([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', date: '', priority: 'B' });
  const [openId, setOpenId] = useState(null);

  // Relu aussi quand les fiches changent : un import de plan vient d'ajouter ses courses.
  useEffect(() => {
    setRaces(loadFromStorage(STORAGE_KEYS.raceCalendar, []));
  }, [sheets]);
  const sheetFor = (id) => (sheets || []).find((x) => x.id === id) || null;

  const persist = (next) => {
    setRaces(next);
    saveToStorage(STORAGE_KEYS.raceCalendar, next);
  };

  const addRace = () => {
    if (!form.name.trim() || !form.date) return;
    persist([...races, { id: newId(), name: form.name.trim(), date: form.date, priority: form.priority, sportType }]);
    setForm({ name: '', date: '', priority: 'B' });
    setAdding(false);
  };

  const removeRace = (id) => persist(races.filter((r) => r.id !== id));

  const { phases, races: upcoming } = computeMultiRacePeriodization(races);
  const past = races.filter((r) => new Date(r.date) < new Date());
  // Avec un plan de saison importé, les vraies phases sont dans la section « Phases » : ce calcul générique
  // (affûtage/récupération par échéance) les contredirait, on ne l'affiche donc que sans plan importé.
  const showPhases = phases.length > 0 && !weeks.length;
  // Courses A/B dont la semaine figure dans le plan de saison importé (rien sans plan).
  const inPlan = upcoming
    .filter((r) => r.priority === 'A' || r.priority === 'B')
    .map((r) => ({ race: r, week: raceWeekInPlan(weeks, r.date) }))
    .filter((x) => x.week);

  return (
    <div className="space-y-4">
      {upcoming.length > 0 ? (
        <ul className="bg-ink-900 border border-ink-800 rounded-2xl divide-y divide-ink-800 overflow-hidden">
          {upcoming.map((r) => {
            const isOpen = openId === r.id;
            const days = Math.max(0, r.daysAway ?? Math.round((new Date(r.date) - new Date()) / 86400000));
            return (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(isOpen ? null : r.id)}
                  aria-expanded={isOpen}
                  aria-controls={`race-${r.id}`}
                  className="w-full min-h-[56px] px-3 py-2 flex items-center gap-3 text-left"
                >
                  <PriorityTag priority={r.priority} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-bold text-ink-50 leading-snug">{r.name}</span>
                    <span className="block text-[12px] text-ink-400 leading-snug tabular-nums">{fmtDate(r.date)}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-technor text-xl font-bold text-ink-50 leading-none tabular-nums">{days}</span>
                    <span className="block mt-1 text-[10px] font-semibold uppercase italic tracking-wide text-ink-500 leading-none">jours</span>
                  </span>
                  <ChevronDown size={16} className={`shrink-0 text-ink-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                {isOpen && <RaceDetails id={`race-${r.id}`} race={r} sheet={sheetFor(r.id)} onRemove={() => removeRace(r.id)} />}
              </li>
            );
          })}
        </ul>
      ) : (
        !adding && <p className="text-[13px] text-ink-400">Aucune échéance à venir.</p>
      )}

      {inPlan.length > 0 && (
        <div>
          <h4 className="font-display text-[12px] text-ink-400 pb-1">Dans le plan</h4>
          <ul className="divide-y divide-dashed divide-ink-700">
            {inPlan.map(({ race, week }) => {
              const calKey = calendarWeeks[week.weekStart];
              return (
                <li key={race.id} className="flex items-center gap-3 min-h-[48px] py-1.5">
                  <PriorityTag priority={race.priority} />
                  <p className="min-w-0 flex-1 text-[12px] leading-snug">
                    <span className="block truncate font-semibold text-ink-100">{race.name}</span>
                    <span className="block truncate text-ink-400 tabular-nums">{[week.code, week.phase].filter(Boolean).join(' · ')}</span>
                  </p>
                  {calKey && onOpenWeek && (
                    <button type="button" onClick={() => onOpenWeek(calKey)} className="shrink-0 min-h-tap px-2 -mr-2 inline-flex items-center gap-1 text-[12px] font-bold text-volt-500">
                      Calendrier <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {adding ? (
        <div className="space-y-2.5">
          <p className="text-[11px] text-ink-500 leading-snug">
            Ajoute toutes tes échéances (course B de prépa, objectif A…) : la périodisation s'articule
            automatiquement autour — mini-affûtage + récupération courte pour une B/C, affûtage complet
            pour l'objectif A. Le coach IA en tient aussi compte dans les séances N/N+1.
          </p>
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Nom de la course (ex : Semi de Paris)"
            aria-label="Nom de la course"
            className="w-full bg-ink-900 border border-ink-800 rounded-xl p-2 text-xs text-ink-50 min-h-tap"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              aria-label="Date de la course"
              className="w-full bg-ink-900 border border-ink-800 rounded-xl p-2 text-xs text-ink-50 min-h-tap"
            />
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} aria-label="Priorité" className="w-full bg-ink-900 border border-ink-800 rounded-xl p-2 text-xs text-ink-50 min-h-tap">
              {Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={addRace} className="flex-1 bg-volt-500 text-white font-bold text-xs py-2 rounded-xl min-h-tap">Ajouter</button>
            <button type="button" onClick={() => setAdding(false)} className="bg-ink-900 border border-ink-800 text-ink-400 font-bold text-xs px-4 py-2 rounded-xl min-h-tap">Annuler</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="w-full border border-dashed border-ink-700 text-ink-300 font-bold text-xs py-2.5 rounded-xl min-h-tap">
          + Ajouter une échéance
        </button>
      )}

      {(showPhases || past.length > 0) && (
        <div className="-mt-1">
          {showPhases && (
            <Disclosure title={`Périodisation calculée (${phases.length} bloc${phases.length > 1 ? 's' : ''})`} className="border-t border-dashed border-ink-700">
              <ul className="space-y-2.5">
                {phases.map((p) => (
                  <li key={p.id}>
                    <p className="text-[13px] font-bold text-ink-100 leading-snug">{p.name}</p>
                    <p className="text-[12px] text-ink-400 leading-snug tabular-nums">{p.dates} · → {p.forRaceName} ({p.forRacePriority})</p>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
          {past.length > 0 && (
            <Disclosure title={`Courues (${past.length})`} className="border-t border-dashed border-ink-700">
              <ul className="divide-y divide-dashed divide-ink-700">
                {past.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 min-h-tap">
                    <span className="min-w-0 truncate text-[13px] text-ink-300">{r.name} — {fmtDate(r.date)}</span>
                    <button type="button" onClick={() => removeRace(r.id)} className="shrink-0 min-h-tap px-2 -mr-2 text-[12px] font-bold text-ink-400">Supprimer</button>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
        </div>
      )}
    </div>
  );
}
