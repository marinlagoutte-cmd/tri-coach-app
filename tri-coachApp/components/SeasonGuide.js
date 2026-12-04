// components/SeasonGuide.js
//
// GUIDE DE SAISON (plan importé, voir lib/seasonImport.js:parseGuide) : le document de saison remis
// à l'athlète — l'essentiel, la logique, le calendrier, les repères (zones, allures, tapis, tests),
// l'organisation de la semaine, le volume semaine par semaine, la bibliothèque de séances types, la
// fiche de l'Échappée Belle, la nutrition, le matériel — consultable dans l'app, hors ligne, avec une
// recherche plein texte (« tapis », « barrière », « sodium »…).
//
// Le guide est une liste de sections composées de blocs typés :
//   h / h3 (titres), p, note, callout, list, links, table (avec ou sans en-tête ; fiche
//   « clé / valeur » quand la 1re colonne est en gras), card (séance type de la
//   bibliothèque), bars (volume hebdomadaire), weeks (semaines du plan : dates, nature,
//   volume, D+, objectif, et leurs notes si présentes ; la semaine en cours est mise en avant).
// Mise en forme dans le texte : **gras**, liens http(s) cliquables, retours à la ligne.
//
// Lecture mobile : accordéon (titre + une ligne de résumé quand la section s'ouvre sur un paragraphe),
// pas de carte dans une carte (le guide est posé sur la page, ses tableaux et fiches sont les seules boîtes).
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X, Footprints, Lightbulb } from 'lucide-react';

// Texte courant justifié, avec césure française (le conteneur porte lang="fr") : lecture en colonne régulière.
const JUSTIFY = { textAlign: 'justify', hyphens: 'auto', WebkitHyphens: 'auto' };

// Une couleur par section (bleu d'action, forêt, terrain), reprise par le numéro, le trait de gauche,
// les puces et les titres de la section : on repère où l'on est sans lire. Classes complètes pour Tailwind.
const ACCENTS = [
  { num: 'text-volt-500', bar: 'border-volt-500/60', dot: "before:bg-volt-500", head: 'bg-volt-500', callout: 'border-volt-500/40 bg-volt-500/10' },
  { num: 'text-foret dark:text-foret-light', bar: 'border-foret-light/70', dot: "before:bg-foret-light", head: 'bg-foret-light', callout: 'border-foret-light/50 bg-foret-light/10' },
  { num: 'text-terrain dark:text-terrain-light', bar: 'border-terrain-light/70', dot: "before:bg-terrain-light", head: 'bg-terrain-light', callout: 'border-terrain-light/50 bg-terrain-light/10' },
];
const WARN_TONE = 'border-terrain-light/60 bg-terrain-light/10';
const TIP_TONE = 'border-foret-light/60 bg-foret-light/10';
const isWarn = (t) => /^(⚠|attention|danger|interdit|ne (jamais|pas)|stop)/i.test(plain(t)) || /\b(à ne jamais|jamais de)\b/i.test(plain(t));
const isTip = (t) => /^(💡|astuce|conseil|repère)/i.test(plain(t));

/** Espace AVANT un bloc selon ce qui le précède : respiration large devant un titre, serrée dans un même propos. */
function gapBefore(prev, cur) {
  if (!prev) return 0;
  if (cur.t === 'h') return 32;
  if (cur.t === 'h3') return 22;
  if (isHeading(prev)) return 10;
  if (['table', 'card', 'bars', 'weeks', 'callout'].includes(cur.t) || ['table', 'card', 'bars', 'weeks', 'callout'].includes(prev.t)) return 18;
  if (cur.t === 'list' || cur.t === 'links') return 10;
  if (cur.t === 'note') return 12;
  return 14;
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const isHeading = (b) => b.t === 'h' || b.t === 'h3';

/** Texte brut d'un texte riche : sans ** ni liens, sur une ligne (résumé d'un accordéon fermé). */
const plain = (s) => String(s || '').replace(/\*\*/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();

function blockText(b) {
  switch (b.t) {
    case 'list':
    case 'links':
      return (b.items || []).join(' ');
    case 'table':
      return [...(b.head || []), ...(b.rows || []).flat()].join(' ');
    case 'card':
      return [b.code, b.title, b.meta, b.objective, ...(b.lines || []), b.treadmill, b.notes].filter(Boolean).join(' ');
    case 'bars':
      return (b.items || []).map((i) => i.title || i.label).join(' ');
    case 'weeks':
      return (b.items || []).map(weekText).join(' ');
    default:
      return b.text || '';
  }
}

const weekText = (i) => [i.code, i.dates, i.type, i.phase, i.focus, ...(i.notes || [])].join(' ');

/**
 * Blocs d'une section qui contiennent la recherche, chacun précédé de son titre (h / h3) ;
 * si c'est le titre qui correspond, les blocs qui le suivent sont gardés jusqu'au titre suivant.
 */
function matchBlocks(blocks, q) {
  const out = [];
  let heading = null;
  let headingHit = false;
  let emitted = null;
  let hits = 0;
  blocks.forEach((b) => {
    if (isHeading(b)) {
      heading = b;
      headingHit = norm(b.text).includes(q);
      return;
    }
    if (headingHit || norm(blockText(b)).includes(q)) {
      if (heading && emitted !== heading) { out.push(heading); emitted = heading; }
      out.push(b);
      hits += 1;
    }
  });
  return { blocks: out, hits };
}

/** **gras**, liens http(s) et retours à la ligne. */
function Rich({ text }) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)]+)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (!p) return null;
        if (p.startsWith('**') && p.endsWith('**')) return <strong key={i} className="font-semibold text-ink-50">{p.slice(2, -2)}</strong>;
        if (/^https?:\/\//.test(p)) {
          return <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="text-volt-500 underline underline-offset-2 break-all">{p.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)}{p.length > 56 ? '…' : ''}</a>;
        }
        return p.split('\n').map((line, j, arr) => (
          <React.Fragment key={`${i}-${j}`}>{line}{j < arr.length - 1 && <br />}</React.Fragment>
        ));
      })}
    </>
  );
}

function GuideTable({ head, rows }) {
  const isKeyValue = !head && rows.length > 0 && rows.every((r) => r.length === 2 && /^\*\*.+\*\*$/.test(r[0] || ''));
  if (isKeyValue) {
    return (
      <dl className="rounded-xl border border-ink-800 bg-ink-900 divide-y divide-ink-800 overflow-hidden">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[84px_1fr] gap-2.5 px-3 py-2.5">
            <dt className="text-[11px] font-semibold text-ink-400 leading-snug">{r[0].slice(2, -2)}</dt>
            <dd className="text-[12.5px] text-ink-100 leading-snug min-w-0"><Rich text={r[1]} /></dd>
          </div>
        ))}
      </dl>
    );
  }
  // Tableau large : défile horizontalement dans son cadre, la 1re colonne reste visible.
  const cols = Math.max(head?.length || 0, ...rows.map((r) => r.length));
  const sticky = cols >= 4;
  const cell = (j, bg) => `px-2.5 py-2 align-top ${j === 0 ? `min-w-[84px] font-medium ${sticky ? `sticky left-0 z-[1] ${bg}` : ''}` : 'min-w-[96px] max-w-[260px]'}`;
  return (
    <div role="region" tabIndex={0} aria-label="Tableau (défile horizontalement)" className="overflow-x-auto overscroll-x-contain rounded-xl border border-ink-800 bg-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-volt-500">
      <table className="min-w-full border-separate border-spacing-0 text-left text-[12px] leading-snug">
        {head && (
          <thead>
            <tr>
              {head.map((h, i) => <th key={i} scope="col" className={`${cell(i, 'bg-ink-950')} ${i === 0 && sticky ? '' : 'bg-ink-950'} font-semibold text-ink-300 whitespace-nowrap border-b border-ink-800`}>{h}</th>)}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`${cell(j, 'bg-ink-900')} text-ink-100 ${i < rows.length - 1 ? 'border-b border-ink-800' : ''}`}><Rich text={c} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SessionCard({ b, forceOpen }) {
  return (
    <details className="rounded-xl border border-ink-800 bg-ink-900 group" open={forceOpen || undefined}>
      <summary className="list-none cursor-pointer select-none px-3 py-2.5 flex items-start gap-2 min-h-tap">
        <span className="text-[11px] font-bold text-volt-500 border border-volt-500/40 rounded-md px-1.5 py-px tabular-nums shrink-0 mt-px">{b.code}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[13px] font-semibold text-ink-50 leading-snug">{String(b.title || '').replace(/^\S+\s·\s/, '')}</span>
          {b.meta && <span className="block text-[11px] text-ink-400 tabular-nums">{b.meta}</span>}
        </span>
        <ChevronDown size={16} className="text-ink-500 shrink-0 mt-0.5 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="px-3 pb-3 space-y-2.5">
        {b.objective && <p style={JUSTIFY} className="text-[13px] text-ink-300 leading-[1.55]"><span className="font-semibold text-ink-100">Objectif : </span>{b.objective}</p>}
        <ul className="space-y-1.5">
          {(b.lines || []).map((l, i) => (
            <li key={i} style={JUSTIFY} className="text-[13px] text-ink-100 leading-[1.55] pl-3.5 relative before:content-[''] before:absolute before:left-0 before:top-[7px] before:w-[5px] before:h-[5px] before:rounded-full before:bg-ink-500">{l}</li>
          ))}
        </ul>
        {b.treadmill && (
          <p style={JUSTIFY} className="text-[13px] text-ink-200 leading-[1.55]">
            <span className="font-semibold text-foret dark:text-foret-light inline-flex items-center gap-1 mr-1"><Footprints size={13} aria-hidden="true" />Tapis :</span>{b.treadmill}
          </p>
        )}
        {b.notes && (
          <p style={JUSTIFY} className="text-[13px] text-ink-300 leading-[1.55] flex gap-1.5"><Lightbulb size={13} className="shrink-0 mt-0.5 text-ink-400" aria-hidden="true" /><span>{b.notes}</span></p>
        )}
      </div>
    </details>
  );
}

// Charge = bleu d'action, décharge / récupération = forêt, course = terrain, transition = neutre (voir DESIGN.md).
const BAR_TONE = { charge: 'bg-volt-500', easy: 'bg-foret-light', decharge: 'bg-foret-light', race: 'bg-terrain-light', raceB: 'bg-terrain-light', transition: 'bg-ink-500' };

function VolumeBars({ b, todayIso }) {
  const items = b.items || [];
  const max = Math.max(1, ...items.map((i) => Number(i.value) || 0));
  const currentIdx = todayIso ? items.findIndex((it, i) => it.start && it.start <= todayIso && (!items[i + 1]?.start || items[i + 1].start > todayIso)) : -1;
  return (
    <figure className="space-y-2">
      <div className="overflow-x-auto overscroll-x-contain">
        <div className="flex items-end gap-[2px] h-32 px-0.5" role="img" aria-label={`Volume hebdomadaire prévu, de ${items[0]?.label} à ${items[items.length - 1]?.label}, maximum ${max} ${b.unit || 'h'}`}>
          {items.map((it, i) => (
            <div key={it.label} className="flex-1 flex flex-col items-center justify-end h-full" title={it.title || `${it.label} · ${it.value} ${b.unit || 'h'}`}>
              <div
                className={`w-full rounded-t-[3px] ${BAR_TONE[it.kind] || 'bg-ink-500'} ${i === currentIdx ? 'ring-2 ring-ink-50 ring-offset-1 ring-offset-ink-950' : ''}`}
                style={{ height: `${Math.max(2, (Number(it.value) / max) * 100)}%` }}
              />
            </div>
          ))}
        </div>
        <div className="flex gap-[2px] px-0.5 mt-1">
          {items.map((it, i) => (
            <span key={it.label} className={`flex-1 min-w-0 flex ${i === 0 ? 'justify-start' : i === items.length - 1 ? 'justify-end' : 'justify-center'} whitespace-nowrap text-[10px] tabular-nums ${i === currentIdx ? 'text-ink-50 font-bold' : 'text-ink-500'}`}>
              {i % 4 === 0 || i === currentIdx ? it.label : ''}
            </span>
          ))}
        </div>
      </div>
      {b.legend && (
        <figcaption className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-400">
          {b.legend.map(([k, label]) => (
            <span key={k} className="inline-flex items-center gap-1.5"><span className={`w-2.5 h-2.5 rounded-sm ${BAR_TONE[k] || 'bg-ink-500'}`} />{label}</span>
          ))}
          {currentIdx >= 0 && <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm ring-2 ring-ink-50" />Semaine en cours</span>}
        </figcaption>
      )}
    </figure>
  );
}

/** Une semaine : repère, nature, dates, volume, D+, objectif ; ses notes se déplient au toucher. */
function WeekRow({ w, current, open, onToggle }) {
  const notes = w.notes || [];
  const head = (
    <>
      <span className={`text-[12px] font-bold tabular-nums ${current ? 'text-volt-500' : 'text-ink-50'}`}>{w.code}</span>
      <span className="min-w-0 text-[12.5px] text-ink-100 leading-snug">{w.type}<span className="text-ink-400"> · {w.dates}</span></span>
      <span className="flex items-center gap-1 text-[12px] font-semibold text-ink-100 tabular-nums">
        <span>{w.volume}{w.dplus ? <span className="font-normal text-foret dark:text-foret-light"> · {w.dplus} m</span> : null}</span>
        {notes.length > 0 && <ChevronDown size={14} className={`text-ink-500 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />}
      </span>
      {w.focus && <span className="col-start-2 col-span-2 text-[12px] text-ink-300 leading-snug">{w.focus}</span>}
    </>
  );
  const grid = 'w-full text-left grid grid-cols-[2.25rem_1fr_auto] gap-x-2 gap-y-0.5 items-baseline px-3 py-2.5';
  return (
    <li className={current ? 'bg-volt-500/10' : ''} aria-current={current ? 'date' : undefined}>
      {notes.length > 0 ? (
        <button type="button" onClick={onToggle} aria-expanded={open} className={`${grid} min-h-tap`}>{head}</button>
      ) : (
        <div className={grid}>{head}</div>
      )}
      {open && notes.length > 0 && (
        <ul className="space-y-1.5 pl-[3.25rem] pr-3 pb-3">
          {notes.map((n, i) => (
            <li key={i} className="text-[12px] text-ink-200 leading-snug pl-3 relative before:content-[''] before:absolute before:left-0 before:top-[6px] before:w-[5px] before:h-[5px] before:rounded-full before:bg-ink-500"><Rich text={n} /></li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Semaines du plan, une ligne chacune ; la semaine en cours est mise en avant et ouverte. */
function WeekRows({ b, todayIso, q }) {
  const all = b.items || [];
  const items = q ? all.filter((w) => norm(weekText(w)).includes(q)) : all;
  const currentCode = todayIso ? all.find((w) => w.start <= todayIso && todayIso <= w.end)?.code : null;
  const [open, setOpen] = useState(() => new Set(currentCode ? [currentCode] : []));
  const toggle = (code) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(code)) next.delete(code); else next.add(code);
    return next;
  });
  return (
    <div className="space-y-2">
      {all.some((w) => (w.notes || []).length > 0) && <p className="text-[11px] text-ink-400">Touche une semaine pour lire ses notes.</p>}
      <ol className="rounded-xl border border-ink-800 bg-ink-900 divide-y divide-ink-800 overflow-hidden">
        {items.map((w) => (
          <WeekRow key={w.code} w={w} current={w.code === currentCode} open={Boolean(q) || open.has(w.code)} onToggle={() => toggle(w.code)} />
        ))}
      </ol>
    </div>
  );
}

function Block({ b, searching, q, todayIso, accent }) {
  switch (b.t) {
    case 'h':
      return (
        <h4 className="font-display flex items-center gap-2 pt-4 border-t border-ink-800 text-[15px] leading-tight text-ink-50 first:pt-0 first:border-t-0">
          <span aria-hidden="true" className={`w-1.5 h-4 rounded-sm shrink-0 ${accent.head}`} />{b.text}
        </h4>
      );
    case 'h3':
      return <h5 className={`font-display text-[13px] uppercase tracking-wide leading-tight ${accent.num}`}>{b.text}</h5>;
    case 'note':
      return <p style={JUSTIFY} className="text-[12.5px] text-ink-400 leading-[1.6] italic"><Rich text={b.text} /></p>;
    case 'callout': {
      const tone = isWarn(b.text) ? WARN_TONE : isTip(b.text) ? TIP_TONE : accent.callout;
      return <p style={JUSTIFY} className={`text-[14px] text-ink-100 leading-[1.65] border-l-4 border-y border-r rounded-md px-3.5 py-3 ${tone}`}><Rich text={b.text} /></p>;
    }
    case 'list':
      return (
        <ul className="space-y-3">
          {(b.items || []).map((it, i) => {
            const check = /^☐/.test(it);
            return (
              <li key={i} style={JUSTIFY} className={`text-[14px] text-ink-200 leading-[1.6] ${check ? '' : `pl-5 relative before:content-[''] before:absolute before:left-0 before:top-[9px] before:w-[7px] before:h-[7px] before:rounded-sm ${accent.dot}`}`}><Rich text={it} /></li>
            );
          })}
        </ul>
      );
    case 'links':
      return (
        <ul className="space-y-1.5">
          {(b.items || []).map((it, i) => {
            const m = String(it).match(/^(.*?)\s+—\s+(https?:\/\/\S+)$/);
            return (
              <li key={i} className="text-[12.5px] leading-snug">
                {m ? <a href={m[2]} target="_blank" rel="noopener noreferrer" className="text-ink-200 underline decoration-ink-600 underline-offset-2 hover:text-volt-500">{m[1]}</a> : <Rich text={it} />}
              </li>
            );
          })}
        </ul>
      );
    case 'table':
      return <GuideTable head={b.head} rows={b.rows || []} />;
    case 'card':
      return <SessionCard b={b} forceOpen={searching} />;
    case 'bars':
      return <VolumeBars b={b} todayIso={todayIso} />;
    case 'weeks':
      return <WeekRows b={b} todayIso={todayIso} q={searching ? q : ''} />;
    default:
      return <p style={JUSTIFY} className="text-[14px] text-ink-200 leading-[1.65]"><Rich text={b.text} /></p>;
  }
}

export default function SeasonGuide({ guide, focusSectionId = null, todayIso = null }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const rootRef = useRef(null);
  const uid = useId();

  // Ouverture ciblée (ex. bouton « Guide saison » des actions rapides, fiche d'une course).
  useEffect(() => {
    if (!focusSectionId) return;
    setOpen((prev) => new Set(prev).add(focusSectionId));
    const t = setTimeout(() => {
      const el = typeof document !== 'undefined' ? document.getElementById(`guide-${focusSectionId}`) : null;
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    return () => clearTimeout(t);
  }, [focusSectionId]);

  const jumpTo = (id) => {
    setOpen((prev) => new Set(prev).add(id));
    setTimeout(() => document.getElementById(`guide-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  // Semaine en cours d'après le bloc « semaines » du guide (carte en tête : le plus utile au quotidien).
  const weeksSection = guide?.sections?.find((sec) => sec.blocks.some((b) => b.t === 'weeks'));
  const currentWeek = todayIso ? weeksSection?.blocks.find((b) => b.t === 'weeks')?.items?.find((w) => w.start <= todayIso && todayIso <= w.end) : null;

  const q = norm(query.trim());
  const filtered = useMemo(() => {
    if (!guide?.sections) return [];
    if (q.length < 2) return guide.sections.map((s) => ({ ...s, hits: null }));
    return guide.sections
      .map((s) => {
        if (norm(s.title).includes(q)) return { ...s, hits: s.blocks.filter((b) => !isHeading(b)).length };
        const m = matchBlocks(s.blocks, q);
        return { ...s, blocks: m.blocks, hits: m.hits };
      })
      .filter((s) => s.hits > 0);
  }, [guide, q]);

  if (!guide?.sections?.length) return null;
  const searching = q.length >= 2;
  const totalHits = searching ? filtered.reduce((n, s) => n + s.hits, 0) : 0;

  const toggle = (id) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <section ref={rootRef} id="season-guide" lang="fr" className="space-y-4 scroll-mt-4" aria-label="Guide de la saison">
      <header>
        <div className="flex items-baseline gap-x-2 flex-wrap">
          <h2 className="text-xl leading-tight text-ink-50">{guide.title}</h2>
          {guide.version && <span className="text-[11px] text-ink-400 tabular-nums">{guide.version}</span>}
        </div>
        {guide.intro && <p style={JUSTIFY} className="text-[13px] text-ink-300 leading-[1.6] mt-2">{guide.intro}</p>}
      </header>

      <label className="flex items-center gap-2 rounded-xl border border-ink-800 bg-ink-900 px-3 min-h-[44px] focus-within:border-volt-500/60">
        <Search size={16} className="text-ink-500 shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Chercher : tapis, sodium, barrière, R2…"
          className="flex-1 bg-transparent text-[14px] text-ink-50 placeholder:text-ink-500 outline-none min-w-0"
          aria-label="Chercher dans le guide"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="Effacer la recherche" className="text-ink-500 hover:text-ink-200 min-h-tap min-w-[32px] flex items-center justify-center">
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </label>
      {!searching && currentWeek && (
        <div className="rounded-md border-l-4 border-volt-500 bg-volt-500/10 px-3.5 py-3 space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-volt-500">Cette semaine · {currentWeek.code}</p>
          <p className="text-[14px] font-semibold text-ink-50 leading-snug">{currentWeek.type}<span className="font-normal text-ink-400"> · {currentWeek.dates}</span></p>
          <p className="text-[13px] text-ink-200 tabular-nums">{currentWeek.volume}{currentWeek.dplus ? ` · ${currentWeek.dplus} m D+` : ''}</p>
          {currentWeek.focus && <p style={JUSTIFY} className="text-[13px] text-ink-300 leading-[1.55]">{currentWeek.focus}</p>}
          {(currentWeek.notes || []).length > 0 && weeksSection && (
            <button type="button" onClick={() => jumpTo(weeksSection.id)} className="text-[12.5px] font-semibold text-volt-500 min-h-[36px] pt-1">
              Lire les notes de la semaine →
            </button>
          )}
        </div>
      )}

      {searching && (
        <p role="status" className="text-[12px] text-ink-400">
          {totalHits ? `${totalHits} passage${totalHits > 1 ? 's' : ''} dans ${filtered.length} section${filtered.length > 1 ? 's' : ''}` : 'Aucun résultat.'}
        </p>
      )}

      <div className="divide-y divide-dashed divide-ink-700 border-y border-dashed border-ink-700">
        {filtered.map((s, idx) => {
          const accent = ACCENTS[idx % ACCENTS.length];
          const isOpen = searching || open.has(s.id);
          const lead = s.blocks[0]?.t === 'p' ? plain(s.blocks[0].text) : '';
          return (
            <div key={s.id} id={`guide-${s.id}`} className="scroll-mt-4">
              <div role="heading" aria-level={3}>
                <button
                  type="button"
                  onClick={() => toggle(s.id)}
                  aria-expanded={isOpen}
                  aria-controls={`${uid}-${s.id}`}
                  className="w-full flex items-start gap-2 py-3 text-left min-h-tap"
                >
                  <span className={`font-technor tabular-nums text-[13px] font-bold leading-tight pt-0.5 w-6 shrink-0 ${accent.num}`}>{String(idx + 1).padStart(2, '0')}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-display text-[15px] leading-tight text-ink-50">{s.title}</span>
                    {!isOpen && lead && <span className="block mt-1 text-[12px] leading-snug text-ink-400 line-clamp-1 normal-case not-italic font-normal">{lead}</span>}
                  </span>
                  {searching && <span className="text-[11px] text-volt-500 tabular-nums mt-0.5">{s.hits}</span>}
                  <ChevronDown size={18} className={`text-ink-500 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
              </div>
              {isOpen && (
                <div id={`${uid}-${s.id}`} className={`ml-3 pl-4 pt-1 pb-6 border-l-2 ${accent.bar}`}>
                  {s.blocks.map((b, i) => (
                    <div key={i} style={{ marginTop: gapBefore(s.blocks[i - 1], b) }}>
                      <Block b={b} searching={searching} q={q} todayIso={todayIso} accent={accent} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
