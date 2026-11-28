// components/RaceGear.js
//
// OUTIL « MATÉRIEL DE COURSE » (onglet Outils, ex-« Transitions ») : préparer son matériel et ses sacs.
//   - Triathlon : format XS à XL (présélectionné depuis les courses du plan), checklist adaptée au
//     format, sacs de transition (départ, T1, T2) pour M, L et XL, routines T1/T2, rappels du règlement.
//   - Trail : course du plan (ou « Autre course » avec km et D+), matériel présélectionné par
//     catégorie de distance, sac de course, et pour les ultras sacs d'allègement / bases de vie.
// Cochés, ajouts et éléments masqués sont mémorisés par course (STORAGE_KEYS.raceGear). L'ancienne
// liste « Transitions » est reprise par la première liste triathlon modifiée (lib/raceGear.js).
//
// Sources des rappels du règlement (réglementation FFTri, reprise par les règlements d'épreuves) : voir
// lib/raceChecklist.js. Les listes de matériel sont des LISTES TYPE, à confirmer sur le règlement
// officiel de la course, sauf celles que lib/raceGear.js reprend d'un règlement avec leur source.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Minus, Plus, X } from 'lucide-react';
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../lib/storage';
import { ROUTINES, RULES } from '../lib/raceChecklist';
import { TRI_FORMATS, trailRacesFromPlan, triRacesFromPlan } from '../lib/trailRaces';
import {
  TYPE_LIST_NOTE, TRI_BAGS_NOTE, TRI_BAG_FORMATS, trailGear, triGroups, triBags, formatSummary, clampBases,
  normalizeGearState, listFor, updateList, toggleChecked, removeItem, addItem, visibleGroups, progress,
  triScope, trailScope, bagKey,
} from '../lib/raceGear';

const CARD = 'bg-ink-900 border border-ink-800 rounded-2xl';
const FIELD = 'w-full min-h-[44px] bg-ink-950 border border-ink-800 rounded-xl px-3 text-base text-ink-50';
const SUB_BTN = 'min-h-[44px] px-2 text-[12px] font-bold text-ink-300';
const LINK = 'text-volt-500 underline underline-offset-2';

const todayIso = () => new Date().toLocaleDateString('sv-SE');
const nextRace = (races) => races.find((r) => String(r.date) >= todayIso()) || races[races.length - 1] || null;
const num = (v) => { const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return n > 0 ? n : null; };
const fmtNum = (n) => n.toLocaleString('fr-FR');
function shortDate(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
const raceOption = (r) => [r.name, shortDate(r.date)].filter(Boolean).join(' · ');

// Étiquette inclinée (même geste que les filtres de sport) ; actif = bleu plein.
function Chip({ active, onClick, children, className = '' }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      style={{ '--skew-bg': active ? '#2C73B3' : 'rgb(var(--ink-800))' }}
      className={`skew-utr-bg min-h-[44px] px-4 text-[12px] font-extrabold uppercase italic tracking-wide whitespace-nowrap transition-colors ${active ? 'text-white' : 'text-ink-300'} ${className}`}
    >
      {children}
    </button>
  );
}

function Disclosure({ title, meta = null, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left">
        <span className="font-display text-[13px] text-ink-50">{title}</span>
        <span className="flex items-center gap-1.5 text-ink-400">
          {meta != null && <span className="font-mono text-[12px] tabular-nums">{meta}</span>}
          <ChevronRight size={16} className={`transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
        </span>
      </button>
      {open && <div className="pb-2">{children}</div>}
    </div>
  );
}

// Liste à cocher : groupes (éléments type moins les masqués) puis « Mes ajouts », progression, ajout libre.
// `onChange(fn)` reçoit une fonction liste -> liste (voir updateList).
function GearList({ groups, list, onChange }) {
  const [text, setText] = useState('');
  const shown = visibleGroups(groups, list);
  const all = shown.flatMap((g) => g.items);
  const { done, total } = progress(groups, list);
  const add = () => {
    const v = text.trim();
    if (!v || all.includes(v)) return;
    onChange((l) => addItem(l, v, all));
    setText('');
  };
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[12px] text-ink-400 tabular-nums">{done} / {total} prêts</span>
        <span className="flex">
          <button type="button" onClick={() => onChange((l) => ({ ...l, checked: [] }))} className={SUB_BTN}>Tout décocher</button>
          {list.hidden.length > 0 && <button type="button" onClick={() => onChange((l) => ({ ...l, hidden: [] }))} className={SUB_BTN}>Restaurer</button>}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-ink-950 overflow-hidden" aria-hidden="true">
        <div className="h-full bg-foret transition-all" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
      </div>
      {shown.map((g) => (
        <section key={g.id} aria-label={g.label || undefined} className="pt-2">
          {g.label && <p className="font-display text-[11px] tracking-wide text-ink-300">{g.label}</p>}
          {g.note && <p className="text-[12px] leading-snug text-ink-400 pt-0.5">{g.note}</p>}
          <ul className="divide-y divide-ink-800">
            {g.items.map((item) => {
              const on = list.checked.includes(item);
              return (
                <li key={`${g.id}-${item}`} className="flex items-center gap-1">
                  <label className="flex-1 min-w-0 flex items-center gap-2.5 min-h-[44px] cursor-pointer">
                    <input type="checkbox" checked={on} onChange={() => onChange((l) => toggleChecked(l, item))} className="w-[18px] h-[18px] shrink-0" />
                    <span className={`text-[13px] leading-snug ${on ? 'text-ink-500 line-through' : 'text-ink-100'}`}>{item}</span>
                  </label>
                  <button type="button" onClick={() => onChange((l) => removeItem(l, item))} className="min-h-[44px] min-w-[44px] flex items-center justify-center text-ink-400" aria-label={`Retirer ${item}`}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="flex gap-2 pt-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
          placeholder="Ajouter un élément…"
          aria-label="Ajouter un élément"
          className={`${FIELD} flex-1 min-w-0`}
        />
        <button type="button" onClick={add} className="min-h-[44px] px-4 bg-volt-500 text-white text-sm font-bold shrink-0">Ajouter</button>
      </div>
    </div>
  );
}

function TriPanel({ state, commit, races, sportType, legacyRaw }) {
  const defaultRace = useMemo(() => nextRace(races), [races]);
  const pickedId = state.tri.raceId === null ? defaultRace?.id : state.tri.raceId;
  const race = races.find((r) => r.id === pickedId) || null;
  const fmt = TRI_FORMATS.find((f) => f.id === (state.tri.formatId || race?.formatId)) || TRI_FORMATS[1];
  const sport = race?.sport || (sportType === 'duathlon' ? 'duathlon' : 'triathlon');
  const scope = triScope(race?.id || '', fmt.id);

  const groups = useMemo(() => triGroups(fmt.id, sport), [fmt.id, sport]);
  const bags = useMemo(() => triBags(fmt.id, sport), [fmt.id, sport]);
  const edit = (key) => (fn) => commit((s) => updateList(s, key, fn, legacyRaw));
  const setTri = (patch) => commit((s) => ({ ...s, tri: { raceId: race?.id || '', formatId: fmt.id, ...patch } }));
  const onRace = (id) => setTri({ raceId: id, formatId: races.find((r) => r.id === id)?.formatId || fmt.id });

  const [openRoutines, setOpenRoutines] = useState(false);
  const [openRules, setOpenRules] = useState(false);
  const t1Label = sport === 'duathlon' ? 'course → vélo' : 'natation → vélo';

  return (
    <>
      <div className={`${CARD} p-3.5 space-y-3`}>
        {races.length > 0 && (
          <label className="block space-y-1.5">
            <span className="font-display text-[12px] text-ink-300">Ma course</span>
            <select value={race?.id || ''} onChange={(e) => onRace(e.target.value)} className={FIELD}>
              {races.map((r) => <option key={r.id} value={r.id}>{raceOption(r)}</option>)}
              <option value="">Autre course</option>
            </select>
          </label>
        )}
        <div className="space-y-1.5">
          <span className="font-display text-[12px] text-ink-300">Format</span>
          <div className="flex gap-2 overflow-x-auto no-scrollbar py-0.5" role="group" aria-label="Format de la course">
            {TRI_FORMATS.map((f) => <Chip key={f.id} active={f.id === fmt.id} onClick={() => setTri({ formatId: f.id })}>{f.label}</Chip>)}
          </div>
          <p className="text-[12px] text-ink-400">
            {formatSummary(fmt, sport)}
            {race && !race.formatId && ' · format non indiqué dans la fiche de la course : choisis-le ci-dessus'}
          </p>
        </div>
      </div>

      <div className={`${CARD} p-3.5`}>
        <h3 className="text-[14px] text-ink-50 pb-1">Checklist de course</h3>
        <GearList groups={groups} list={listFor(state, scope, legacyRaw)} onChange={edit(scope)} />
      </div>

      <div className={`${CARD} p-3.5`}>
        <h3 className="text-[14px] text-ink-50">Sacs de transition</h3>
        {bags.length > 0 ? (
          <>
            <p className="text-[12px] leading-snug text-ink-400 pt-1">{TRI_BAGS_NOTE}</p>
            <div className="mt-1 divide-y divide-dashed divide-ink-700">
              {bags.map((b) => {
                const key = bagKey(scope, b.id);
                const list = listFor(state, key);
                const { done, total } = progress([{ id: b.id, label: '', items: b.items }], list);
                return (
                  <Disclosure key={b.id} title={`${b.label} (${b.hint})`} meta={`${done}/${total}`}>
                    <GearList groups={[{ id: b.id, label: '', items: b.items }]} list={list} onChange={edit(key)} />
                  </Disclosure>
                );
              })}
            </div>
          </>
        ) : (
          <p className="text-[12px] leading-snug text-ink-400 pt-1">
            Les sacs de transition concernent surtout les formats {TRI_BAG_FORMATS.map((f) => f.toUpperCase()).join(', ')} : à confirmer selon l'organisation. Sur ce format, le matériel se prépare à côté du vélo.
          </p>
        )}
      </div>

      <div className={`${CARD} px-3.5`}>
        <button type="button" aria-expanded={openRoutines} onClick={() => setOpenRoutines((o) => !o)} className="w-full min-h-[44px] flex items-center justify-between">
          <span className="font-display text-[13px] text-ink-50">Routines T1 et T2</span>
          <ChevronRight size={16} className={`text-ink-400 transition-transform ${openRoutines ? 'rotate-90' : ''}`} aria-hidden="true" />
        </button>
        {openRoutines && (
          <div className="pb-3.5 space-y-3">
            {Object.entries(ROUTINES).map(([k, steps]) => (
              <div key={k}>
                <p className="text-xs font-bold text-ink-300 mb-1">{k} — {k === 'T1' ? t1Label : 'vélo → course'}</p>
                <ol className="space-y-0.5 list-decimal list-inside">
                  {steps.filter((st) => !(sport === 'duathlon' && /Bonnet|Combinaison/.test(st))).map((st) => (
                    <li key={st} className="text-sm text-ink-300 leading-snug">{st}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={`${CARD} px-3.5`}>
        <button type="button" aria-expanded={openRules} onClick={() => setOpenRules((o) => !o)} className="w-full min-h-[44px] flex items-center justify-between">
          <span className="font-display text-[13px] text-ink-50">Rappels du règlement</span>
          <ChevronRight size={16} className={`text-ink-400 transition-transform ${openRules ? 'rotate-90' : ''}`} aria-hidden="true" />
        </button>
        {openRules && (
          <div className="pb-3.5 space-y-2">
            <ul className="space-y-1.5 list-disc list-inside">
              {RULES.filter((r) => sport === 'triathlon' || !/natation|néoprène/i.test(r)).map((r) => (
                <li key={r} className="text-sm text-ink-300 leading-snug">{r}</li>
              ))}
            </ul>
            <p className="text-[11px] text-ink-400 leading-snug">D'après la réglementation FFTri reprise par les règlements d'épreuves. Vérifie toujours le règlement de ta course : seuils et obligations peuvent varier.</p>
          </div>
        )}
      </div>
    </>
  );
}

function TrailPanel({ state, commit, races }) {
  const defaultRace = useMemo(() => nextRace(races), [races]);
  const pickedId = state.trail.raceId === null ? defaultRace?.id : state.trail.raceId;
  const race = races.find((r) => r.id === pickedId) || null;
  const km = race?.km ?? num(state.trail.km);
  const dplus = race?.dplus ?? num(state.trail.dplus);
  const manual = !race || race.km == null;
  const gear = useMemo(() => trailGear({ km, name: race?.name || '' }), [km, race?.name]);
  const scope = trailScope(race?.id || '');

  const edit = (key) => (fn) => commit((s) => updateList(s, key, fn));
  const setTrail = (patch) => commit((s) => ({ ...s, trail: { ...s.trail, raceId: race?.id || '', ...patch } }));
  const baseCount = gear?.bases ? clampBases(state.meta[scope]?.bases ?? gear.bases.defaultCount) : 0;
  const setBases = (n) => commit((s) => ({ ...s, meta: { ...s.meta, [scope]: { ...s.meta[scope], bases: clampBases(n) } } }));

  const groups = useMemo(() => (gear ? gear.groups.map((g) => ({ ...g, note: groupNote(g, gear) })) : []), [gear]);

  return (
    <>
      <div className={`${CARD} p-3.5 space-y-3`}>
        <label className="block space-y-1.5">
          <span className="font-display text-[12px] text-ink-300">Ma course</span>
          <select value={race?.id || ''} onChange={(e) => setTrail({ raceId: e.target.value })} className={FIELD}>
            {races.map((r) => <option key={r.id} value={r.id}>{raceOption(r)}</option>)}
            <option value="">Autre course</option>
          </select>
        </label>
        {manual ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1.5">
              <span className="font-display text-[12px] text-ink-300">Distance (km)</span>
              <input type="text" inputMode="decimal" value={state.trail.km} onChange={(e) => setTrail({ km: e.target.value })} placeholder="ex. 42" className={FIELD} />
            </label>
            <label className="block space-y-1.5">
              <span className="font-display text-[12px] text-ink-300">Dénivelé D+ (m)</span>
              <input type="text" inputMode="numeric" value={state.trail.dplus} onChange={(e) => setTrail({ dplus: e.target.value })} placeholder="ex. 2500" className={FIELD} />
            </label>
          </div>
        ) : (
          <p className="text-[13px] text-ink-200">
            <span className="font-mono">{fmtNum(km)} km</span>
            {dplus != null && <span className="font-mono"> · {fmtNum(dplus)} m D+</span>}
          </p>
        )}
        {gear
          ? <p className="text-[12px] text-ink-400">{gear.category.label}. Le matériel se présélectionne selon cette catégorie.</p>
          : <p className="text-[12px] text-ink-400">Saisis la distance : le matériel type se présélectionne selon la catégorie (court, moyen, long, ultra).</p>}
      </div>

      {gear && (
        <div className={`${CARD} p-3.5`}>
          <h3 className="text-[14px] text-ink-50 pb-1">Matériel de course</h3>
          <GearList groups={groups} list={listFor(state, scope)} onChange={edit(scope)} />
        </div>
      )}

      {gear?.bases && (
        <div className={`${CARD} p-3.5`}>
          <h3 className="text-[14px] text-ink-50">Sacs d'allègement / bases de vie</h3>
          <p className="text-[12px] leading-snug text-ink-400 pt-1">{gear.bases.note}</p>
          <div className="flex items-center justify-between gap-2 pt-2">
            <span className="text-[13px] text-ink-200">Nombre de bases de vie</span>
            <span className="flex items-center">
              <button type="button" onClick={() => setBases(baseCount - 1)} disabled={baseCount <= 1} aria-label="Une base de vie en moins" className="min-h-[44px] min-w-[44px] flex items-center justify-center text-ink-200 disabled:opacity-40"><Minus size={16} aria-hidden="true" /></button>
              <span className="font-mono text-[15px] text-ink-50 w-6 text-center tabular-nums" aria-live="polite">{baseCount}</span>
              <button type="button" onClick={() => setBases(baseCount + 1)} disabled={baseCount >= 6} aria-label="Une base de vie en plus" className="min-h-[44px] min-w-[44px] flex items-center justify-center text-ink-200 disabled:opacity-40"><Plus size={16} aria-hidden="true" /></button>
            </span>
          </div>
          <div className="mt-1 divide-y divide-dashed divide-ink-700">
            {Array.from({ length: baseCount }, (_, i) => {
              const key = bagKey(scope, `base${i + 1}`);
              const list = listFor(state, key);
              const baseGroups = [{ id: `base${i + 1}`, label: '', items: gear.bases.items }];
              const { done, total } = progress(baseGroups, list);
              return (
                <Disclosure key={key} title={`Base de vie n° ${i + 1}`} meta={`${done}/${total}`}>
                  <GearList groups={baseGroups} list={list} onChange={edit(key)} />
                </Disclosure>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

// Mention sous le titre d'un groupe : source du règlement ou « liste type, à confirmer ».
function groupNote(g, gear) {
  if (g.id === 'pack') return null;
  if (g.basis === 'official') {
    const { year, source } = gear.official;
    if (g.id === 'advised') return `Conseils de la fiche de ton plan pour cette course, à reconfirmer pour ${year + 1}.`;
    return (
      <>
        D'après le règlement {year} (liste reprise de la fiche de ton plan), à reconfirmer pour {year + 1}.{' '}
        <a href={source} target="_blank" rel="noopener noreferrer" className={LINK}>Source officielle</a>
      </>
    );
  }
  if (g.id === 'advised') return 'Conseils génériques, non exigés par le règlement.';
  return (
    <>
      {TYPE_LIST_NOTE}
      {gear.verify && (
        <> {gear.verify.note} <a href={gear.verify.url} target="_blank" rel="noopener noreferrer" className={LINK}>Document de l'organisation</a></>
      )}
    </>
  );
}

export default function RaceGear({ seasonRaces, sportType = 'triathlon' }) {
  const [state, setState] = useState(() => normalizeGearState(loadFromStorage(STORAGE_KEYS.raceGear, null)));
  const [legacyRaw] = useState(() => loadFromStorage(STORAGE_KEYS.transitionsChecklist, null));
  const dirty = useRef(false);
  // On n'écrit qu'après une action de l'athlète (pas à l'ouverture de l'outil).
  const commit = (fn) => { dirty.current = true; setState(fn); };
  useEffect(() => { if (dirty.current) saveToStorage(STORAGE_KEYS.raceGear, state); }, [state]);

  const triRaces = useMemo(() => triRacesFromPlan(seasonRaces), [seasonRaces]);
  const trailRaces = useMemo(() => trailRacesFromPlan(seasonRaces), [seasonRaces]);
  const mode = state.mode || (sportType === 'running' ? 'trail' : 'tri');

  return (
    <div className="space-y-3">
      <div className="flex gap-2" role="group" aria-label="Discipline">
        <Chip active={mode === 'tri'} onClick={() => commit((s) => ({ ...s, mode: 'tri' }))} className="flex-1">Triathlon</Chip>
        <Chip active={mode === 'trail'} onClick={() => commit((s) => ({ ...s, mode: 'trail' }))} className="flex-1">Trail</Chip>
      </div>
      {mode === 'tri'
        ? <TriPanel state={state} commit={commit} races={triRaces} sportType={sportType} legacyRaw={legacyRaw} />
        : <TrailPanel state={state} commit={commit} races={trailRaces} />}
    </div>
  );
}
