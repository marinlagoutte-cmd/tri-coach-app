// components/progress/VolumeCard.js — carte « Volume » de Progression (équivalent du graphe de
// synthèse « Progress » de Strava). Aperçu : temps total de la période, tous sports, mini-barres
// et une phrase. Détail : sport (seulement ceux pratiqués sur 52 semaines) × métrique, une barre
// par jour, par semaine (lundi → dimanche) ou par mois ; toucher une barre = ses totaux et ses sorties.
import { useCallback, useMemo, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import {
  Chart as ChartJS, CategoryScale, LinearScale, BarElement, LineElement, PointElement, LineController,
} from 'chart.js';
import {
  PERIOD_MENU_OPTIONS, FilterMenu, PreviewCard, DetailSheet, ActivityRow, DeltaBadge, HowToRead, EmptyState,
  useChartTheme, baseChartOptions, cursorPlugin, sportColor,
} from './kit';
import Stat from '../ui/Stat';
import {
  METRICS, buildVolume, practicedSports, metricsFor, rawValue, chartValue, formatMetric, metricText,
  deltaPercent, volumeSentence, rangeLabel, AXIS_UNIT,
} from '../../lib/progress/volume';

// LineController : le repère pointillé de la période d'avant est un jeu de données « line » dans le graphe en barres.
ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, LineController);

// Aperçu en Temps : c'est la seule unité qui s'additionne honnêtement entre natation, vélo et
// course (1 km nagé ≠ 1 km roulé) ; en distance, le total « tous sports » serait surtout du vélo.
const PREVIEW_METRIC = 'time';
const EMPTY_TEXT = 'Pas encore de sortie Strava synchronisée : le volume se calcule à partir de tes sorties.';
const AVG_TEXT = { '1w': "Moyenne par jour des 7 jours d'avant", ytd: "Moyenne par mois, même période l'an dernier", '1y': "Moyenne par mois des 12 mois d'avant" };
const NONE_TEXT = { day: 'Pas de séance ce jour-là.', week: 'Pas de séance cette semaine-là.', month: 'Pas de séance ce mois-là.' };

const MINI_OPTIONS = {
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  events: [],
  layout: { padding: 2 },
  plugins: { legend: { display: false }, tooltip: { enabled: false } },
  scales: { x: { display: false }, y: { display: false, beginAtZero: true } },
};

const withAlpha = (c, a) => (c.startsWith('#') ? `${c}${Math.round(a * 255).toString(16).padStart(2, '0')}` : c.replace(')', ` / ${a})`));
const statValue = (metric, t) => (metric === 'count' ? String(t.count) : metricText(metric, rawValue(t, metric)));
const actTotals = (a) => ({ distance_m: Number(a.distance_m) || 0, time_s: Number(a.moving_time_s) || 0, elevation_m: Number(a.total_elevation_m) || 0, count: 1 });

export default function VolumeCard({ activities, onSelectActivity, period, periodId, onPeriodChange }) {
  const [open, setOpen] = useState(false);
  const [sport, setSport] = useState('ALL');
  const [metric, setMetric] = useState(PREVIEW_METRIC);
  const [sel, setSel] = useState(null); // null = toute la période ; sinon index de la barre touchée
  const theme = useChartTheme();
  const close = useCallback(() => setOpen(false), []);

  const sports = useMemo(() => practicedSports(activities, period.end), [activities, period]);
  const sportId = sports.some((s) => s.id === sport) ? sport : 'ALL';
  const metrics = metricsFor(sportId);
  const metricId = metrics.some((m) => m.id === metric) ? metric : metrics[0].id;
  const overview = useMemo(() => buildVolume(activities, period, 'ALL'), [activities, period]);
  const vol = useMemo(() => (sportId === 'ALL' ? overview : buildVolume(activities, period, sportId)), [activities, period, sportId, overview]);
  const empty = !overview.coverage;
  const idx = sel != null && sel < vol.bars.length ? sel : null;
  const bar = idx == null ? null : vol.bars[idx];

  const color = (s) => (s === 'ALL' ? theme.accent : sportColor(s, theme.dark));
  const values = (v, m) => v.bars.map((b) => (b.known ? chartValue(m, rawValue(b, m)) : null));
  const from = (v) => (v.partial ? v.coverage : v.start);

  // ── Aperçu : tous sports, en temps ──────────────────────────────────────────────────────────
  const heroPreview = formatMetric(PREVIEW_METRIC, rawValue(overview.total, PREVIEW_METRIC));
  const preview = (
    <PreviewCard
      title="Volume"
      hero={empty ? null : heroPreview.num}
      heroUnit={heroPreview.unit}
      heroLabel={`Temps · tous sports · ${rangeLabel(from(overview), overview.end)}`}
      delta={<DeltaBadge value={deltaPercent(overview, PREVIEW_METRIC)} unit=" %" />}
      sentence={empty ? EMPTY_TEXT : volumeSentence(overview, PREVIEW_METRIC)}
      onOpen={() => { setSel(null); setOpen(true); }}
    >
      {!empty && (
        <div className="h-14" aria-hidden="true">
          <Bar
            data={{
              labels: overview.bars.map((b) => b.tick),
              datasets: [{ data: values(overview, PREVIEW_METRIC), backgroundColor: theme.accent, borderRadius: 1, categoryPercentage: 0.85, barPercentage: 0.9 }],
            }}
            options={MINI_OPTIONS}
          />
        </div>
      )}
    </PreviewCard>
  );

  // ── Détail ──────────────────────────────────────────────────────────────────────────────────
  // Un seul menu déroulant (période, sport, mesure) au lieu de trois rangées de boutons (demande de Marin).
  const toolbar = (
    <FilterMenu
      groups={[
        { id: 'period', label: 'Période', value: periodId, options: PERIOD_MENU_OPTIONS, onChange: (id) => { setSel(null); onPeriodChange(id); } },
        { id: 'sport', label: 'Sport', value: sportId, options: sports.map((o) => (o.id === 'ALL' ? { ...o, label: 'Tous les sports' } : o)), onChange: (id) => { setSel(null); setSport(id); } },
        { id: 'metric', label: 'Mesure', value: metricId, options: metrics, onChange: (id) => { setSel(null); setMetric(id); } },
      ]}
    />
  );

  let detail = <EmptyState>{EMPTY_TEXT}</EmptyState>;
  if (!empty) {
    const metricLabel = METRICS.find((m) => m.id === metricId).label;
    const shown = bar || vol.total;
    const hero = bar && !bar.known ? { num: '—', unit: '' } : formatMetric(metricId, rawValue(shown, metricId));
    const avgRaw = vol.previous ? rawValue(vol.previous.avg, metricId) : 0;
    const avgText = AVG_TEXT[vol.kind] || `Moyenne par semaine des ${vol.n} semaines d'avant`;
    const c = color(sportId);
    const base = baseChartOptions(theme, { onActiveIndex: setSel });
    const unit = AXIS_UNIT[metricId];
    const options = {
      ...base,
      plugins: { ...base.plugins, cursor: { index: idx ?? -1, color: theme.muted } },
      scales: {
        x: { ...base.scales.x, ticks: { ...base.scales.x.ticks, maxTicksLimit: vol.unit === 'day' ? 7 : 6 } },
        y: {
          ...base.scales.y,
          beginAtZero: true,
          ticks: { ...base.scales.y.ticks, precision: 0, callback: (v) => `${v.toLocaleString('fr-FR')}${unit ? ` ${unit}` : ''}` },
        },
      },
    };
    const onKeyDown = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const last = vol.bars.length - 1;
      setSel(idx == null ? last : Math.min(last, Math.max(0, idx + (e.key === 'ArrowRight' ? 1 : -1))));
    };

    detail = (
      <>
        <div className="space-y-2" aria-live="polite">
          <div className="flex items-center justify-between gap-2 min-h-[44px]">
            <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-400">
              {bar ? bar.title : `${metricLabel} · ${rangeLabel(from(vol), vol.end)}`}
            </p>
            {bar && (
              <button type="button" onClick={() => setSel(null)} className="shrink-0 min-h-[44px] -mr-1 px-1 text-[13px] font-semibold text-volt-500">
                Revenir à la période
              </button>
            )}
          </div>
          <div className="flex items-end justify-between gap-3">
            <p className="font-technor font-bold text-[28px] leading-none text-ink-50 tabular-nums">
              {hero.num}{hero.unit ? <span className="text-[15px] ml-1 text-ink-300">{hero.unit}</span> : null}
            </p>
            {!bar && <DeltaBadge value={deltaPercent(vol, metricId)} unit=" %" />}
          </div>
          {(!bar || bar.known) && (
            <div className="grid grid-cols-3 gap-2 pt-1">
              {metrics.filter((m) => m.id !== metricId).map((m) => <Stat key={m.id} value={statValue(m.id, shown)} label={m.label} />)}
            </div>
          )}
          {!bar && <p className="text-[13px] text-ink-300 leading-snug">{volumeSentence(vol, metricId)}</p>}
        </div>

        <div
          role="group"
          tabIndex={0}
          onKeyDown={onKeyDown}
          aria-label="Graphe en barres. Touche une barre, ou utilise les flèches gauche et droite, pour voir ses séances."
          className="h-[220px] rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-volt-500"
        >
          <Bar
            aria-hidden="true"
            style={{ touchAction: 'pan-y' }}
            data={{
              labels: vol.bars.map((b) => b.tick),
              datasets: [
                {
                  type: 'bar',
                  data: values(vol, metricId),
                  backgroundColor: vol.bars.map((_, i) => (idx == null || i === idx ? c : withAlpha(c, 0.35))),
                  borderRadius: 2,
                  categoryPercentage: 0.8,
                  barPercentage: 0.9,
                },
                avgRaw > 0 && {
                  type: 'line',
                  data: vol.bars.map(() => chartValue(metricId, avgRaw)),
                  borderColor: theme.muted,
                  borderWidth: 1,
                  borderDash: [4, 4],
                  pointRadius: 0,
                  pointHoverRadius: 0,
                },
              ].filter(Boolean),
            }}
            options={options}
            plugins={[cursorPlugin]}
          />
        </div>
        {avgRaw > 0 && (
          <p className="flex items-center gap-2 text-[12px] text-ink-400">
            <span className="w-5 border-t border-dashed border-ink-400 shrink-0" aria-hidden="true" />
            {avgText} : {metricText(metricId, avgRaw)}
          </p>
        )}

        {bar ? (
          <div>
            <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">
              {bar.known ? metricText('count', bar.count) : 'Sorties non chargées'}
            </p>
            {!bar.known && <p className="py-2 text-[13px] text-ink-400">Les sorties de cette période ne sont pas dans l’historique chargé.</p>}
            {bar.known && (bar.activities.length ? (
              <div className="divide-y divide-dashed divide-ink-800">
                {bar.activities.map((a, i) => (
                  <ActivityRow
                    key={a.id ?? i}
                    act={a}
                    onSelect={onSelectActivity}
                    right={metricId === 'elevation' ? (
                      <span className="shrink-0 font-technor font-bold text-base text-ink-50 tabular-nums">{metricText('elevation', actTotals(a).elevation_m)}</span>
                    ) : null}
                  />
                ))}
              </div>
            ) : (
              <p className="py-2 text-[13px] text-ink-400">{NONE_TEXT[vol.unit]}</p>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-ink-400">Touche une barre pour voir ses séances.</p>
        )}
      </>
    );
  }

  return (
    <>
      {preview}
      <DetailSheet open={open} title="Volume" onClose={close} toolbar={toolbar}>
        {detail}
        <HowToRead>
          <p><strong className="text-ink-50">Distance</strong> : les kilomètres enregistrés par Strava. <strong className="text-ink-50">Temps</strong> : le temps en mouvement, sans les pauses. <strong className="text-ink-50">D+</strong> : le dénivelé positif cumulé. <strong className="text-ink-50">Séances</strong> : le nombre de sorties.</p>
          <p>Une barre = un jour (1S), une semaine du lundi au dimanche (1M = 4 semaines, 3M = 12, 6M = 24, semaine en cours comprise) ou un mois (Année, 1A).</p>
          <p>La variation compare au même stade de la période d’avant (par exemple du lundi au samedi contre du lundi au samedi) : une semaine en cours n’est pas comparée à une semaine entière. Le pointillé donne la moyenne par barre de la période d’avant.</p>
          <p>Les données viennent de tes sorties Strava synchronisées dans Tri-Coach. « Escalier » : séances saisies à la main sur Strava, sans distance, leur D+ (étages × 3 m) compte dans le total. « Autre » regroupe ce qui n’est ni course, ni vélo, ni natation, ni escalier (renfo, yoga, ski…). Sans historique chargé assez ancien, la comparaison n’est pas affichée.</p>
        </HowToRead>
      </DetailSheet>
    </>
  );
}
