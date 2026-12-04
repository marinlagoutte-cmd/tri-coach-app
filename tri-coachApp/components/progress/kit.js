// components/progress/kit.js — socle commun de l'onglet Progression (refonte du 28/11/2026,
// d'après l'app mobile Strava Premium) : couleurs des graphes lues dans les jetons du thème,
// sélecteur segmenté, curseur vertical pour chart.js, carte de section et explication repliable.
// Chaque écran de Progression (Forme, Volume, Journal, Zones, Ressenti) s'appuie dessus pour
// rester cohérent : un chiffre héros qui suit le doigt, un graphe, une phrase pour le lire.
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { stravaSportToDiscipline } from '../../lib/stravaClient';
import { formatStairSummary } from '../../lib/stair';
import { activityDay, PERIODS as PERIODS_LIST } from '../../lib/progress/period';

// Couleurs de marque (DESIGN.md). Les gris viennent toujours des variables --ink-* du thème.
export const BRAND = {
  etel: '#307BBF',
  etelLight: '#5B9BD3',
  foret: '#566331',
  foretLight: '#8DA55A',
  terrain: '#6E3D25',
  terrainLight: '#C9855F',
};

// Teinte de chaque discipline dans les graphes (natation = Étel, vélo = terrain, course = forêt).
export function sportColor(group, dark = true) {
  switch (group) {
    case 'NATATION': case 'SWIM': return dark ? BRAND.etelLight : BRAND.etel;
    case 'CYCLISME': case 'BIKE': return dark ? BRAND.terrainLight : BRAND.terrain;
    case 'C.A.P': case 'RUN': return dark ? BRAND.foretLight : BRAND.foret;
    case 'ESCALIER': case 'STAIR': return dark ? 'rgb(245 241 234)' : 'rgb(20 20 18)'; // encre (--ink-50), voir components/ui/sport.js
    default: return dark ? 'rgb(172 166 154)' : 'rgb(96 91 83)';
  }
}

function readVar(name) {
  if (typeof window === 'undefined') return null;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v ? `rgb(${v})` : null;
}

function readTheme() {
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  return {
    dark,
    text: readVar('--ink-50') || (dark ? 'rgb(245 241 234)' : 'rgb(20 20 18)'),
    muted: readVar('--ink-400') || (dark ? 'rgb(172 166 154)' : 'rgb(96 91 83)'),
    faint: readVar('--ink-500') || (dark ? 'rgb(148 143 132)' : 'rgb(106 101 92)'),
    grid: readVar('--ink-800') || (dark ? 'rgb(38 41 44)' : 'rgb(226 220 206)'),
    card: readVar('--ink-900') || (dark ? 'rgb(21 23 25)' : 'rgb(255 255 255)'),
    accent: dark ? BRAND.etelLight : BRAND.etel,
    // Police du texte de l'app (next/font : nom haché exposé par --font-body sur le conteneur .font-body de _app.js).
    font: `${(typeof window !== 'undefined' && getComputedStyle(document.querySelector('.font-body') || document.documentElement).getPropertyValue('--font-body').trim()) || 'Inter'}, ui-sans-serif, system-ui, sans-serif`,
  };
}

/** Couleurs des graphes, recalculées quand le thème clair/sombre change. */
export function useChartTheme() {
  const [theme, setTheme] = useState(() => readTheme());
  useEffect(() => {
    setTheme(readTheme());
    const obs = new MutationObserver(() => setTheme(readTheme()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return theme;
}

/** Options chart.js de base : axes discrets, pas de légende, interaction « index » au doigt. */
export function baseChartOptions(theme, { onActiveIndex } = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    locale: 'fr-FR', // « 1 000 » et non « 1,000 » sur les axes
    layout: { padding: { top: 6, right: 6, left: 0, bottom: 0 } },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      // Pas de bulle flottante : la valeur touchée s'affiche dans les chiffres héros au-dessus.
      tooltip: { enabled: false },
    },
    // Au doigt : toucher ou glisser choisit le point le plus proche. À la souris : seulement au clic
    // (le simple survol changeait la sélection, la page bougeait sous le pointeur et l'écran tressautait).
    events: ['click', 'touchstart', 'touchmove'],
    onHover: (evt, elements) => {
      const type = evt?.native?.type || evt?.type || '';
      if (onActiveIndex && elements?.length && type.startsWith('touch')) onActiveIndex(elements[0].index);
    },
    onClick: (_evt, elements) => {
      if (onActiveIndex && elements?.length) onActiveIndex(elements[0].index);
    },
    scales: {
      x: {
        grid: { display: false },
        border: { color: theme.grid },
        ticks: { color: theme.faint, font: { size: 11, family: theme.font }, maxRotation: 0, autoSkip: true, maxTicksLimit: 6 },
      },
      y: {
        grid: { color: theme.grid },
        border: { display: false },
        ticks: { color: theme.faint, font: { size: 11, family: theme.font }, maxTicksLimit: 4 },
      },
    },
  };
}

/**
 * Plugin chart.js : trait vertical à l'index actif (celui que le doigt survole ou le dernier
 * jour par défaut). Usage : plugins={[cursorPlugin]} et options.plugins.cursor = { index, color }.
 */
export const cursorPlugin = {
  id: 'cursor',
  afterDatasetsDraw(chart, _args, opts) {
    const idx = opts?.index;
    if (idx == null || idx < 0) return;
    const meta = chart.getDatasetMeta(0);
    const el = meta?.data?.[idx];
    if (!el) return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.strokeStyle = opts.color || 'rgba(127,127,127,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(el.x, chartArea.top);
    ctx.lineTo(el.x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};

/**
 * Sélecteur segmenté (période, métrique, sport) : étiquettes inclinées façon filtres du
 * calendrier, cibles de 40 px de haut, défilement horizontal si besoin.
 */
export function Segmented({ options, value, onChange, ariaLabel, size = 'md' }) {
  const h = size === 'sm' ? 'min-h-[44px] px-3 text-[11px]' : 'min-h-[44px] px-3.5 text-[12px]';
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-1.5">
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.id)}
            style={{ '--skew-bg': active ? '#2C73B3' : 'rgb(var(--ink-800))' }}
            className={`skew-utr-bg shrink-0 ${h} font-extrabold uppercase italic tracking-wide whitespace-nowrap transition-colors ${active ? 'text-white' : 'text-ink-300'}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Carte de section : titre en capitales italique, action à droite, contenu. Jamais imbriquée. */
export function Section({ title, right, children, id }) {
  return (
    <section id={id} className="bg-ink-900 border border-ink-800 rounded-md p-3.5 space-y-3">
      {(title || right) && (
        <div className="flex items-center justify-between gap-2">
          {title && <h3 className="text-[14px] text-ink-50 leading-tight">{title}</h3>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** « Comment lire ce graphe » : explication repliée par défaut, une phrase ou une courte liste. */
export function HowToRead({ title = 'Comment lire ce graphe', children }) {
  return (
    <details className="group border-t border-dashed border-ink-800 pt-1">
      <summary className="flex items-center justify-between gap-3 min-h-[40px] cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <span className="text-[12px] font-semibold text-ink-300">{title}</span>
        <ChevronDown size={16} className="shrink-0 text-ink-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="pb-1 text-[13px] text-ink-300 leading-relaxed space-y-1.5">{children}</div>
    </details>
  );
}

/** État vide commun (pas de données Strava, pas assez d'historique…). */
export function EmptyState({ children }) {
  return <p className="text-[13px] text-ink-400 text-center leading-snug py-8 px-2">{children}</p>;
}

// Périodes communes (1S · 1M · 3M · 6M · Année · 1A) : définies sans JSX dans lib/progress/period.js.
export { PERIODS, periodRange, activityDay } from '../../lib/progress/period';

/** Variation affichée à côté d'un chiffre héros : forêt si elle monte, neutre si elle baisse, jamais rouge. */
export function DeltaBadge({ value, unit = '', suffix = '' }) {
  if (value == null || !Number.isFinite(value)) return null;
  const up = value > 0;
  const zero = value === 0;
  const txt = `${up ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toLocaleString('fr-FR')}${unit}`;
  return (
    <span className={`text-[12px] font-semibold tabular-nums ${up ? 'text-foret dark:text-foret-light' : 'text-ink-400'}`}>
      {zero ? '=' : up ? '▲' : '▼'} {txt}{suffix ? ` ${suffix}` : ''}
    </span>
  );
}

/**
 * Carte d'aperçu (Progression) : la carte ENTIÈRE est un bouton qui ouvre la vue détaillée.
 * Contenu = titre, chiffre héros (Technor) + variation, mini-graphe, une phrase de lecture.
 * Aucun bouton à l'intérieur (pas d'interactif imbriqué).
 */
export function PreviewCard({ title, hero, heroUnit, heroLabel, delta, sentence, children, onOpen, ariaLabel }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={ariaLabel || `${title} : ouvrir le détail`}
      className="w-full text-left bg-ink-900 border border-ink-800 rounded-md p-3.5 space-y-2.5 active:scale-[0.99] transition-transform"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[14px] text-ink-50 leading-tight">{title}</h3>
        <ChevronDown size={18} className="-rotate-90 text-ink-400 shrink-0" aria-hidden="true" />
      </div>
      {hero != null && (
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-technor font-bold text-[28px] leading-none text-ink-50 tabular-nums">
              {hero}{heroUnit ? <span className="text-[15px] ml-1 text-ink-300">{heroUnit}</span> : null}
            </p>
            {heroLabel && <p className="mt-1 text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">{heroLabel}</p>}
          </div>
          {delta}
        </div>
      )}
      {children}
      {sentence && <p className="text-[13px] text-ink-300 leading-snug">{sentence}</p>}
    </button>
  );
}

/**
 * Vue détaillée en feuille plein écran qui monte du bas (même geste que la fiche de séance).
 * `toolbar` = contrôles collés sous le titre (période, sport, métrique).
 */
export function DetailSheet({ open, title, onClose, toolbar, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 animate-sheetBackdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-0 top-[max(env(safe-area-inset-top),12px)] mx-auto max-w-md bg-ink-950 border-t border-ink-800 rounded-t-[8px] flex flex-col animate-slideUp"
      >
        <div className="shrink-0 px-3 pt-2 pb-2 border-b border-dashed border-ink-800 space-y-2">
          <div className="mx-auto w-10 h-1 rounded-full bg-ink-700" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[17px] text-ink-50 leading-tight">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Fermer" className="w-11 h-11 -mr-2 flex items-center justify-center text-ink-300">
              <span aria-hidden="true" className="text-[22px] leading-none">×</span>
            </button>
          </div>
          {toolbar}
        </div>
        <div className="flex-1 overflow-y-auto px-3 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-4">{children}</div>
      </div>
    </div>
  );
}

const DAY_FMT = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
// Pastille de discipline en classes Tailwind (suit le thème clair/sombre sans écouteur JS).
const DOT_CLASS = {
  NATATION: 'bg-etel dark:bg-volt-300',
  CYCLISME: 'bg-terrain dark:bg-terrain-light',
  'C.A.P': 'bg-foret dark:bg-foret-light',
  ESCALIER: 'bg-ink-50',
};

/** Ligne d'activité Strava (listes « activités du jour / de la semaine ») : toute la ligne ouvre l'activité. */
export function ActivityRow({ act, right, onSelect }) {
  const day = activityDay(act);
  const km = act.distance_m ? (act.distance_m / 1000).toFixed(act.distance_m >= 10000 ? 0 : 1).replace('.', ',') : null;
  const min = Math.round((act.moving_time_s || 0) / 60);
  const dur = min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}` : `${min} min`;
  // Escalier : pas de distance, la ligne donne « Escalier · 47 min · 633 m D+ · ≈ 211 étages ».
  const detail = stravaSportToDiscipline(act.sport_type) === 'ESCALIER' ? formatStairSummary(act) : `${dur}${km ? ` · ${km} km` : ''}`;
  return (
    <button type="button" onClick={() => onSelect?.(act)} className="w-full min-h-[52px] flex items-center gap-2.5 text-left py-1.5">
      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${DOT_CLASS[stravaSportToDiscipline(act.sport_type)] || 'bg-ink-400'}`} aria-hidden="true" />
      <span className="flex-1 min-w-0">
        <span className="block text-[14px] font-semibold text-ink-50 truncate">{act.name || act.sport_type}</span>
        <span className="block text-[12px] text-ink-400 tabular-nums">{day ? DAY_FMT.format(day) : ''} · {detail}</span>
      </span>
      {right}
    </button>
  );
}

/**
 * Index sélectionné au doigt sur un graphe (par défaut : le dernier = aujourd'hui).
 * `select(i)` fige un point, `reset()` revient au dernier point.
 */
export function useActiveIndex(length) {
  const [idx, setIdx] = useState(null);
  const active = idx == null || idx >= length ? Math.max(0, length - 1) : idx;
  return { active, isLatest: idx == null || idx >= length - 1, select: setIdx, reset: () => setIdx(null) };
}

/** Options de période pour FilterMenu (libellés longs : « 3 derniers mois »…). */
export const PERIOD_MENU_OPTIONS = PERIODS_LIST.map((p) => ({ id: p.id, label: p.long }));

/**
 * Menu de filtres unique d'une vue détaillée : UN bouton qui résume les choix
 * (« 3 derniers mois · Tous les sports · Temps ») et déroule, juste dessous, une colonne de groupes
 * (Période, Sport, Mesure…) dont chaque option est une ligne de 44 px. Remplace les rangées de
 * boutons inclinés. groups = [{ id, label, value, options: [{ id, label }], onChange, closeOnSelect?,
 * inSummary? }] ; un groupe à une seule option n'est pas affiché ; `closeOnSelect` (ex. « Aller au mois »)
 * referme le menu après le choix ; `inSummary: false` l'exclut du résumé. Se ferme aussi en touchant
 * ailleurs ou avec Échap.
 */
export function FilterMenu({ groups }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey, true); };
  }, [open]);
  const shown = groups.filter((g) => g && g.options && g.options.length > 1);
  const summary = shown.filter((g) => g.inSummary !== false).map((g) => g.options.find((o) => o.id === g.value)?.label).filter(Boolean).join(' · ');
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
        className="w-full min-h-[44px] px-3 flex items-center justify-between gap-2 bg-ink-900 border border-ink-800 rounded-md text-left"
      >
        <span className="min-w-0 truncate text-[14px] font-semibold text-ink-50">{summary}</span>
        <ChevronDown size={18} className={`shrink-0 text-ink-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute z-30 inset-x-0 mt-1 bg-ink-900 border border-ink-800 rounded-md shadow-xl max-h-[62vh] overflow-y-auto">
          {shown.map((g) => (
            <div key={g.id} role="radiogroup" aria-label={g.label} className="py-1 border-b border-dashed border-ink-800 last:border-b-0">
              <p className="px-3 pt-2 pb-1 text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">{g.label}</p>
              {g.options.map((o) => {
                const on = o.id === g.value;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => { g.onChange(o.id); if (g.closeOnSelect) setOpen(false); }}
                    className={`w-full min-h-[44px] px-3 flex items-center justify-between gap-2 text-left text-[14px] ${on ? 'font-semibold text-volt-500' : 'text-ink-100'}`}
                  >
                    {o.label}
                    {on && <Check size={17} strokeWidth={2.6} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
