// components/progress/FeelCard.js — deux cartes de Progression (28/11/2026) :
// « Ressenti » (forme et difficulté notées /10 à la validation des séances, sur la période) et
// « Métriques clés » (VMA, FTP, FC max, poids… de computeKeyMetrics, variation datée seulement).
import { useEffect, useMemo, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement } from 'chart.js';
import { STORAGE_KEYS, loadFromStorage } from '../../lib/storage';
import { feelSummary, keyMetricsWithSince } from '../../lib/progress/feel';
import {
  BRAND, PERIOD_MENU_OPTIONS, FilterMenu, Segmented, PreviewCard, DetailSheet, ActivityRow, HowToRead, EmptyState, DeltaBadge,
  useChartTheme, useActiveIndex, baseChartOptions, cursorPlugin, sportColor,
} from './kit';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement);

const PERIOD_PHRASE = { '1w': 'sur 7 jours', '1m': 'sur 1 mois', '3m': 'sur 3 mois', '6m': 'sur 6 mois', ytd: 'depuis le 1er janvier', '1y': 'sur 1 an' };
const CURVES = [{ id: 'capacity', label: 'Forme' }, { id: 'both', label: 'Forme + difficulté' }];
const SHORT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const LONG = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const fr = (x) => (x == null ? '–' : String(x).replace('.', ','));

function parseDay(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatSince(iso) {
  const d = parseDay(iso);
  const opts = { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) };
  return new Intl.DateTimeFormat('fr-FR', opts).format(d);
}

function FeelChart({ points, showDifficulty, active, onActive, theme, mini = false }) {
  const forme = theme.dark ? BRAND.etelLight : BRAND.etel;
  const diff = theme.dark ? BRAND.terrainLight : BRAND.terrain;
  const radius = (ctx) => (mini ? 0 : ctx.dataIndex === active ? 5 : 2.5);
  const line = (label, key, color, extra = {}) => ({
    label, data: points.map((p) => p[key]), borderColor: color, backgroundColor: color,
    borderWidth: 2.5, tension: 0.3, spanGaps: true, pointRadius: radius, ...extra,
  });
  const data = {
    labels: points.map((p) => SHORT.format(parseDay(p.date))),
    datasets: [
      line('Forme', 'capacity', forme),
      ...(showDifficulty ? [line('Difficulté', 'difficulty', diff, { borderDash: [6, 4] })] : []),
    ],
  };
  const base = baseChartOptions(theme, { onActiveIndex: onActive });
  const options = mini
    ? { ...base, events: [], layout: { padding: 4 }, scales: { x: { display: false }, y: { display: false, min: 0, max: 10 } } }
    : {
      ...base,
      plugins: { ...base.plugins, cursor: { index: active, color: theme.muted } },
      scales: { ...base.scales, y: { ...base.scales.y, min: 0, max: 10, ticks: { ...base.scales.y.ticks, stepSize: 2 } } },
    };
  return <Line data={data} options={options} plugins={mini ? [] : [cursorPlugin]} role="img" aria-label="Courbe de forme ressentie sur 10" />;
}

function Score({ value, label }) {
  return (
    <div>
      <p className="font-technor font-bold text-[28px] leading-none text-ink-50 tabular-nums">
        {fr(value)}<span className="text-[15px] ml-1 text-ink-300">/10</span>
      </p>
      <p className="mt-1 text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">{label}</p>
    </div>
  );
}

function ValidatedSession({ entry, workouts, activities, onSelectActivity }) {
  const workout = workouts.find((w) => w.id === entry.workoutId);
  const act = activities.find((a) => a.match_confirmed && a.matched_workout_id === entry.workoutId);
  const scores = (
    <span className="shrink-0 text-right text-[12px] text-ink-400 tabular-nums leading-snug">
      <span className="block">forme {fr(entry.capacity)}/10</span>
      <span className="block">difficulté {fr(entry.difficulty)}/10</span>
    </span>
  );
  if (act) return <ActivityRow act={act} onSelect={onSelectActivity} right={scores} />;
  return (
    <div className="min-h-[52px] flex items-center gap-2.5 py-1.5">
      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: sportColor(workout?.type) }} aria-hidden="true" />
      <span className="flex-1 min-w-0">
        <span className="block text-[14px] font-semibold text-ink-50 truncate">{workout?.title || 'Séance validée'}</span>
        <span className="block text-[12px] text-ink-400">{workout ? `${workout.day} · ${workout.duration}` : "Séance qui n'est plus dans le plan affiché"}</span>
      </span>
      {scores}
    </div>
  );
}

function MetricTiles({ rows, withDelta }) {
  return (
    <div className="grid grid-cols-2 gap-x-4">
      {rows.map((r) => {
        const [main, note] = r.label.split(' (');
        const [num, ...unit] = String(r.value).split(' ');
        return (
          <div key={r.label} className="border-t border-dashed border-ink-800 py-2.5">
            <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 leading-tight">{main}</p>
            {note && <p className="text-[12px] text-ink-400 leading-tight">{note.replace(/\)$/, '')}</p>}
            <p className="mt-1.5 font-technor font-bold text-[20px] leading-none text-ink-50 tabular-nums">
              {num}{unit.length > 0 && <span className="ml-1 text-[13px] text-ink-300">{unit.join(' ')}</span>}
            </p>
            {withDelta && r.delta && (
              <p className={`mt-1 text-[12px] font-semibold ${r.positive ? 'text-foret dark:text-foret-light' : 'text-ink-400'}`}>
                {r.delta} depuis le {formatSince(r.since)}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function FeelCard({
  activities = [], profile, workouts, feedbackHistory = [], sportType, period, periodId, onPeriodChange, onSelectActivity,
}) {
  const theme = useChartTheme();
  const [view, setView] = useState(null); // null | 'feel' | 'metrics'
  const [curves, setCurves] = useState('capacity');
  const [healthHistory, setHealthHistory] = useState([]);
  useEffect(() => { setHealthHistory(loadFromStorage(STORAGE_KEYS.healthHistory, [])); }, []);

  const feel = useMemo(() => feelSummary(feedbackHistory, period), [feedbackHistory, period]);
  const { active, select } = useActiveIndex(feel.points.length);
  useEffect(() => { select(null); }, [periodId, select]);
  const point = feel.points[active];
  const allWorkouts = useMemo(() => Object.values(workouts || {}).filter(Array.isArray).flat(), [workouts]);

  const metrics = useMemo(() => keyMetricsWithSince(profile, healthHistory, sportType), [profile, healthHistory, sportType]);
  const datedCount = metrics.filter((m) => m.delta).length;

  const phrase = PERIOD_PHRASE[periodId] || '';
  const n = feel.count;
  const trend = feel.delta == null ? '.' : feel.delta > 0 ? ', forme en hausse par rapport à la période précédente.'
    : feel.delta < 0 ? ', forme en baisse par rapport à la période précédente.' : ', forme stable par rapport à la période précédente.';
  const emptyFeel = `Aucune séance validée ${phrase}. Valide tes séances avec ton ressenti (difficulté et forme /10) pour voir ta courbe.`;

  return (
    <>
      <PreviewCard
        title="Ressenti"
        hero={n ? fr(feel.capacityMean) : null}
        heroUnit="/10"
        heroLabel="Forme ressentie moyenne"
        delta={<DeltaBadge value={feel.delta} suffix="vs période précédente" />}
        sentence={n ? `${n} séance${n > 1 ? 's' : ''} validée${n > 1 ? 's' : ''} ${phrase}${trend}` : null}
        onOpen={() => setView('feel')}
        ariaLabel="Ressenti : ouvrir le détail"
      >
        {feel.points.length > 1 && (
          <div className="h-14" aria-hidden="true">
            <FeelChart points={feel.points} theme={theme} mini />
          </div>
        )}
        {!n && <EmptyState>{emptyFeel}</EmptyState>}
      </PreviewCard>

      <DetailSheet
        open={view === 'feel'}
        title="Ressenti"
        onClose={() => setView(null)}
        toolbar={<FilterMenu groups={[{ id: 'period', label: 'Période', value: periodId, options: PERIOD_MENU_OPTIONS, onChange: onPeriodChange }]} />}
      >
        {point ? (
          <>
            <Segmented ariaLabel="Courbes affichées" options={CURVES} value={curves} onChange={setCurves} />
            <div>
              <p className="text-[13px] text-ink-300 first-letter:uppercase">{LONG.format(parseDay(point.date))}</p>
              <div className="mt-1.5 flex gap-8">
                <Score value={point.capacity} label="Forme" />
                <Score value={point.difficulty} label="Difficulté" />
              </div>
            </div>
            <div className="relative h-56">
              <FeelChart points={feel.points} showDifficulty={curves === 'both'} active={active} onActive={select} theme={theme} />
            </div>
            <div>
              <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">
                Séance{point.entries.length > 1 ? 's' : ''} validée{point.entries.length > 1 ? 's' : ''} ce jour-là
              </p>
              <div className="divide-y divide-ink-800">
                {point.entries.map((e) => (
                  <ValidatedSession key={`${e.workoutId}-${e.timestamp}`} entry={e} workouts={allWorkouts} activities={activities} onSelectActivity={onSelectActivity} />
                ))}
              </div>
            </div>
            <HowToRead>
              <p>Un point = un jour où tu as validé une séance, avec la moyenne de tes notes du jour sur 10. Forme : comment tu te sentais ; difficulté : la dureté ressentie de la séance.</p>
              <p>Touche le graphe n'importe où pour voir un jour et sa séance. Regarde la tendance plutôt que la note d'un jour.</p>
              <p>Moyenne {phrase} : forme {fr(feel.capacityMean)}/10, difficulté {fr(feel.difficultyMean)}/10, sur {n} séance{n > 1 ? 's' : ''}.</p>
            </HowToRead>
          </>
        ) : (
          <EmptyState>{emptyFeel}</EmptyState>
        )}
      </DetailSheet>

      <PreviewCard
        title="Métriques clés"
        sentence={metrics.length ? (datedCount ? `${datedCount} variation${datedCount > 1 ? 's' : ''} datée${datedCount > 1 ? 's' : ''} dans le détail.` : 'Valeurs de ton profil.') : null}
        onOpen={() => setView('metrics')}
        ariaLabel="Métriques clés : ouvrir le détail"
      >
        {metrics.length
          ? <MetricTiles rows={metrics.slice(0, 4)} />
          : <EmptyState>Renseigne ton profil (VMA, FTP, poids…) pour voir tes métriques clés.</EmptyState>}
      </PreviewCard>

      <DetailSheet open={view === 'metrics'} title="Métriques clés" onClose={() => setView(null)}>
        {metrics.length ? (
          <>
            <MetricTiles rows={metrics} withDelta />
            <HowToRead>
              <p>Valeurs de ton profil. Allure seuil et VO2max sont estimées depuis ta VMA.</p>
              <p>La variation compare tes deux dernières mesures enregistrées (Profil, Santé, Records) et donne la date de la précédente. Elle n'apparaît pas si cette mesure n'est pas datée ou si la valeur affichée n'est pas la dernière mesure.</p>
            </HowToRead>
          </>
        ) : (
          <EmptyState>Renseigne ton profil (VMA, FTP, poids…) pour voir tes métriques clés.</EmptyState>
        )}
      </DetailSheet>
    </>
  );
}
