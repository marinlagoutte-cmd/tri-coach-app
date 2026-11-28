// components/progress/FitnessCard.js — carte « Forme » de Progression (équivalent Fitness de Strava).
// Aperçu : Fitness du jour, variation sur la période, mini-courbe, phrase d'après la Forme.
// Détail : Fitness, Fatigue et Forme sur le même graphe (chacune masquable), toucher n'importe où = choisir
// un jour (chiffres héros + sorties du jour), courses du plan en repères pointillés.
import { useCallback, useMemo, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement } from 'chart.js';
import {
  BRAND, PERIOD_MENU_OPTIONS, FilterMenu, PreviewCard, DetailSheet, ActivityRow, DeltaBadge, HowToRead, EmptyState,
  useActiveIndex, useChartTheme, baseChartOptions, cursorPlugin,
} from './kit';
import Stat from '../ui/Stat';
import { buildLoadSeries, sliceDays, ctlDelta, formSentence, keyToDate } from '../../lib/progress/fitness';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement);

const SHORT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const LONG = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const PERIOD_TEXT = { '1w': 'en 7 jours', '1m': 'en 30 jours', '3m': 'en 12 semaines', '6m': 'en 24 semaines', ytd: 'depuis janvier', '1y': 'en 1 an' };
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;

const MINI_OPTIONS = {
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  events: [],
  layout: { padding: 2 },
  plugins: { legend: { display: false }, tooltip: { enabled: false } },
  scales: { x: { display: false }, y: { display: false } },
};

// Repères verticaux pointillés des courses du plan (options.plugins.raceMarks = { marks: [{ index, label }], color }).
const raceMarksPlugin = {
  id: 'raceMarks',
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts?.marks?.length) return;
    const { ctx, chartArea, scales } = chart;
    ctx.save();
    ctx.strokeStyle = opts.color;
    ctx.fillStyle = opts.color;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.font = '600 11px Inter, sans-serif';
    ctx.textBaseline = 'top';
    opts.marks.forEach(({ index, label }) => {
      const x = scales.x.getPixelForValue(index);
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top);
      ctx.lineTo(x, chartArea.bottom);
      ctx.stroke();
      const w = ctx.measureText(label).width;
      ctx.fillText(label, Math.max(chartArea.left, Math.min(x + 4, chartArea.right - w)), chartArea.top + 2);
    });
    ctx.restore();
  },
};

/** Charge d'une sortie, à droite d'une ligne d'activité (« ≈ » = estimée faute de FC/puissance). */
export function LoadValue({ load, estimated }) {
  return (
    <span className="shrink-0 text-right">
      <span className="block font-technor font-bold text-xl leading-none text-ink-50 tabular-nums">{estimated ? '≈' : ''}{load}</span>
      <span className="block mt-1 text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">charge</span>
    </span>
  );
}

/** Notes de calcul communes (sorties estimées, FC max manquante), pour « Comment lire ce graphe ». */
export function LoadNotes({ series, profile }) {
  const n = series.estimatedCount;
  return (
    <>
      <p>
        {n === 0
          ? 'Toutes tes sorties ont une FC ou une puissance mesurée.'
          : `${n} sortie${n > 1 ? 's' : ''} sur ${series.totalCount} sans FC ni puissance exploitable : leur charge est estimée en zone 2 (signe ≈ dans les listes).`}
      </p>
      {!(Number(profile?.fcMax) > 0) && <p>Renseigne ta FC max dans le Profil : sans elle, la zone de FC d’une sortie ne peut pas être calculée.</p>}
    </>
  );
}

/** Message d'état vide : dit exactement ce qui manque. */
export function loadEmptyText(series, profile) {
  if (!series.totalCount) return 'Pas encore de sortie Strava synchronisée : la charge se calcule à partir de tes sorties.';
  if (series.measuredCount === 0) {
    return `Il faut au moins une sortie avec FC ou puissance pour calculer ta charge.${Number(profile?.fcMax) > 0 ? '' : ' Renseigne ta FC max dans le Profil.'}`;
  }
  return null;
}

function SeriesToggle({ label, color, on, onToggle }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      style={on ? undefined : { '--skew-bg': 'rgb(var(--ink-800))' }}
      className={`min-h-[44px] px-3.5 flex items-center gap-2 text-[12px] font-extrabold uppercase italic tracking-wide ${on ? 'bg-volt-500 text-white' : 'skew-utr-bg text-ink-300'}`}
    >
      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} aria-hidden="true" />
      {label}
    </button>
  );
}

export default function FitnessCard({ activities, profile, races = [], onSelectActivity, period, periodId, onPeriodChange }) {
  const [open, setOpen] = useState(false);
  // Les trois courbes ensemble par défaut (demande de Marin, 28/11/2026) ; chacune reste masquable.
  const [showFitness, setShowFitness] = useState(true);
  const [showFatigue, setShowFatigue] = useState(true);
  const [showForm, setShowForm] = useState(true);
  // Au moins une courbe reste affichée (le curseur s'appuie sur la première).
  const toggle = (on, set) => { if (!on || [showFitness, showFatigue, showForm].filter(Boolean).length > 1) set(!on); };
  const theme = useChartTheme();
  const series = useMemo(() => buildLoadSeries(activities, profile), [activities, profile]);
  const days = useMemo(() => sliceDays(series, period.start, period.end), [series, period]);
  const sel = useActiveIndex(days.length);
  const close = useCallback(() => setOpen(false), []);

  const emptyText = loadEmptyText(series, profile) || (days.length ? null : 'Aucune sortie synchronisée avant cette période.');
  const today = days[days.length - 1];
  const day = days[sel.active];
  const colors = {
    fitness: theme.dark ? BRAND.etelLight : BRAND.etel,
    fatigue: theme.dark ? BRAND.terrainLight : BRAND.terrain,
    form: theme.dark ? BRAND.foretLight : BRAND.foret,
  };
  const labels = days.map((d) => SHORT.format(keyToDate(d.key)));

  const toolbar = (
    <FilterMenu groups={[{ id: 'period', label: 'Période', value: periodId, options: PERIOD_MENU_OPTIONS, onChange: (id) => { sel.reset(); onPeriodChange(id); } }]} />
  );

  let detail = <EmptyState>{emptyText}</EmptyState>;
  if (!emptyText) {
    const pointRadius = (ctx) => (ctx.dataIndex === sel.active ? 4 : 0);
    const line = (label, key, color) => ({
      label, data: days.map((d) => Math.round(d[key] * 10) / 10), borderColor: color, backgroundColor: color,
      borderWidth: 2, tension: 0.3, pointRadius, pointHoverRadius: pointRadius,
    });
    const base = baseChartOptions(theme, { onActiveIndex: sel.select });
    const marks = races
      .map((r) => ({ index: days.findIndex((d) => d.key === r?.date), label: String(r?.name || 'Course').length > 14 ? `${String(r.name).slice(0, 13)}…` : String(r?.name || 'Course') }))
      .filter((m) => m.index >= 0);
    const delta7 = ctlDelta(series, day);
    detail = (
      <>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 min-h-[44px]">
            <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-400">
              {sel.isLatest ? 'Aujourd’hui' : LONG.format(keyToDate(day.key))}
            </p>
            {!sel.isLatest && (
              <button type="button" onClick={sel.reset} className="min-h-[44px] -mr-1 px-1 text-[13px] font-semibold text-volt-500">
                Revenir à aujourd’hui
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Stat value={Math.round(day.ctl)} label="Fitness" size="lg" />
            <Stat value={Math.round(day.atl)} label="Fatigue" size="lg" />
            <Stat value={signed(Math.round(day.tsb))} label="Forme" size="lg" />
          </div>
          <DeltaBadge value={delta7 == null ? null : Math.round(delta7)} unit=" pts" suffix="de Fitness en 7 jours" />
          {sel.isLatest && <p className="text-[13px] text-ink-300 leading-snug">{formSentence(day.tsb)}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SeriesToggle label="Fitness" color={colors.fitness} on={showFitness} onToggle={() => toggle(showFitness, setShowFitness)} />
          <SeriesToggle label="Fatigue" color={colors.fatigue} on={showFatigue} onToggle={() => toggle(showFatigue, setShowFatigue)} />
          <SeriesToggle label="Forme" color={colors.form} on={showForm} onToggle={() => toggle(showForm, setShowForm)} />
        </div>

        <div className="h-[220px]">
          <Line
            aria-label={`Courbes de Fitness, Fatigue et Forme du ${SHORT.format(keyToDate(days[0].key))} à aujourd’hui. Touche le graphe pour choisir un jour.`}
            style={{ touchAction: 'pan-y' }}
            data={{
              labels,
              datasets: [
                showFitness && line('Fitness', 'ctl', colors.fitness),
                showFatigue && line('Fatigue', 'atl', colors.fatigue),
                showForm && { ...line('Forme', 'tsb', colors.form), borderDash: [5, 4] },
              ].filter(Boolean),
            }}
            options={{ ...base, plugins: { ...base.plugins, cursor: { index: sel.active, color: theme.muted }, raceMarks: { marks, color: theme.muted } } }}
            plugins={[cursorPlugin, raceMarksPlugin]}
          />
        </div>

        <div>
          <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">
            Sorties {sel.isLatest ? 'du jour' : `du ${SHORT.format(keyToDate(day.key))}`}
          </p>
          {day.acts.length ? (
            <div className="divide-y divide-dashed divide-ink-800">
              {day.acts.map(({ act, load, estimated }, i) => (
                <ActivityRow key={act.id ?? i} act={act} onSelect={onSelectActivity} right={<LoadValue load={load} estimated={estimated} />} />
              ))}
            </div>
          ) : (
            <p className="py-2 text-[13px] text-ink-400">Pas de sortie ce jour-là.</p>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <PreviewCard
        title="Forme"
        hero={emptyText ? null : Math.round(today.ctl)}
        heroLabel="Fitness aujourd’hui"
        delta={emptyText ? null : <DeltaBadge value={Math.round(today.ctl - days[0].ctl)} unit=" pts" suffix={PERIOD_TEXT[periodId]} />}
        sentence={emptyText || formSentence(today.tsb)}
        onOpen={() => setOpen(true)}
      >
        {!emptyText && (
          <div className="space-y-1.5">
            <div className="h-20" aria-hidden="true">
              <Line
                data={{
                  labels,
                  datasets: [
                    { data: days.map((d) => d.ctl), borderColor: colors.fitness, borderWidth: 2, tension: 0.3, pointRadius: 0 },
                    { data: days.map((d) => d.atl), borderColor: colors.fatigue, borderWidth: 1.5, tension: 0.3, pointRadius: 0 },
                    { data: days.map((d) => d.tsb), borderColor: colors.form, borderWidth: 1.5, borderDash: [4, 3], tension: 0.3, pointRadius: 0 },
                  ],
                }}
                options={MINI_OPTIONS}
              />
            </div>
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ink-400 tabular-nums">
              <li className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: colors.fitness }} aria-hidden="true" />Fitness {Math.round(today.ctl)}</li>
              <li className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: colors.fatigue }} aria-hidden="true" />Fatigue {Math.round(today.atl)}</li>
              <li className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: colors.form }} aria-hidden="true" />Forme {signed(Math.round(today.tsb))}</li>
            </ul>
          </div>
        )}
      </PreviewCard>

      <DetailSheet open={open} title="Forme" onClose={close} toolbar={toolbar}>
        {detail}
        <HowToRead>
          <p><strong className="text-ink-50">Fitness</strong> : ta charge d’entraînement lissée sur 42 jours. Elle monte lentement quand tu t’entraînes régulièrement et baisse pendant une coupure.</p>
          <p><strong className="text-ink-50">Fatigue</strong> : la même charge lissée sur 7 jours. Elle réagit vite aux grosses journées comme au repos.</p>
          <p><strong className="text-ink-50">Forme</strong> = Fitness − Fatigue. Négative, tu encaisses de la charge ; positive, tu es frais.</p>
          <p>Charge d’une sortie = durée en minutes × facteur de la zone de ta FC moyenne (0,55 en Z1, 0,7 en Z2, 0,85 en Z3, 1 en Z4, 1,15 en Z5), ou de ta puissance moyenne pour le vélo (zones tirées de ta FTP).</p>
          <p>Les tendances comptent plus que les valeurs : compare-toi à une période où tu te sentais en forme.</p>
          {series.days.length > 0 && (
            <p>La série démarre à ta première sortie synchronisée ({SHORT.format(keyToDate(series.days[0].key))}) : les 6 semaines suivantes sous-estiment la Fitness.</p>
          )}
          <LoadNotes series={series} profile={profile} />
        </HowToRead>
      </DetailSheet>
    </>
  );
}
