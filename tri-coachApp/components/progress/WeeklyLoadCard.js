// components/progress/WeeklyLoadCard.js — carte « Charge de la semaine » de Progression (équivalent du
// Relative Effort hebdomadaire de Strava), refaite le 28/11/2026 pour être lisible d'un coup d'œil :
// - une JAUGE : ta semaine (trait) posée sur une barre où la zone « semaine habituelle » est colorée ;
// - un graphe à UNE seule série de barres (une par semaine), la semaine choisie mise en avant.
// Plus de barres grises superposées ni de couleurs par statut à décoder.
import { useCallback, useMemo, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement } from 'chart.js';
import {
  BRAND, PERIOD_MENU_OPTIONS, FilterMenu, PreviewCard, DetailSheet, ActivityRow, HowToRead, EmptyState,
  useActiveIndex, useChartTheme, baseChartOptions,
} from './kit';
import { LoadValue, LoadNotes, loadEmptyText } from './FitnessCard';
import { buildLoadSeries, weeklyLoads, mondayKey, localKey, keyToDate } from '../../lib/progress/fitness';

ChartJS.register(CategoryScale, LinearScale, BarElement);

const SHORT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MIN_WEEKS = 8;

function weekSentence(w) {
  if (!w.status) return 'Il faut 3 semaines d’historique pour comparer ta semaine à tes semaines habituelles.';
  if (w.status === 'in') return 'Semaine habituelle : tu entretiens ou construis ta forme sans excès.';
  if (w.status === 'above') return 'Plus chargée que tes semaines habituelles : soigne la récupération.';
  // Semaine pas finie (des jours encore à venir) : la comparaison est provisoire.
  return w.days.includes(null)
    ? 'Plus calme que d’habitude pour l’instant : la semaine n’est pas finie.'
    : 'Plus calme que d’habitude : ce n’est pas un mal, la récupération fait aussi progresser.';
}

/**
 * Jauge : barre de 0 à un peu plus que le maximum ; zone « semaine habituelle » colorée en forêt ;
 * trait vertical = la semaine. Les deux valeurs sont écrites dessous, en clair.
 */
function WeekGauge({ week, theme }) {
  if (week.low == null) return null;
  const max = Math.max(week.load, week.high, 1) * 1.15;
  const pct = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  const band = theme.dark ? BRAND.foretLight : BRAND.foret;
  return (
    <div className="space-y-1.5" aria-hidden="true">
      <div className="relative h-4 rounded-sm bg-ink-800">
        <div className="absolute inset-y-0 rounded-sm opacity-60" style={{ left: pct(week.low), width: `calc(${pct(week.high)} - ${pct(week.low)})`, background: band }} />
        <div className="absolute -top-1.5 -bottom-1.5 w-[3px] rounded-sm bg-ink-50" style={{ left: `calc(${pct(week.load)} - 1.5px)` }} />
      </div>
      <div className="flex items-center justify-between gap-3 text-[12px] text-ink-400 tabular-nums">
        <span className="flex items-center gap-1.5"><span className="w-[3px] h-3 rounded-sm bg-ink-50" />Cette semaine : <strong className="text-ink-50">{week.load}</strong></span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm opacity-60" style={{ background: band }} />Habituel : {Math.round(week.low)} à {Math.round(week.high)}</span>
      </div>
    </div>
  );
}

export default function WeeklyLoadCard({ activities, profile, onSelectActivity, period, periodId, onPeriodChange }) {
  const [open, setOpen] = useState(false);
  const theme = useChartTheme();
  const series = useMemo(() => buildLoadSeries(activities, profile), [activities, profile]);
  const weeks = useMemo(() => weeklyLoads(series), [series]);
  const shown = useMemo(() => {
    const first = mondayKey(localKey(period.start));
    const inPeriod = weeks.filter((w) => w.start >= first).length;
    return weeks.slice(-Math.max(MIN_WEEKS, inPeriod));
  }, [weeks, period]);
  const sel = useActiveIndex(shown.length);
  const close = useCallback(() => setOpen(false), []);

  const emptyText = loadEmptyText(series, profile);
  const current = weeks[weeks.length - 1];
  const w = shown[sel.active];

  const toolbar = (
    <FilterMenu groups={[{ id: 'period', label: 'Période', value: periodId, options: PERIOD_MENU_OPTIONS, onChange: (id) => { sel.reset(); onPeriodChange(id); } }]} />
  );

  let detail = <EmptyState>{emptyText}</EmptyState>;
  if (!emptyText) {
    const base = baseChartOptions(theme, { onActiveIndex: sel.select });
    const accent = theme.accent;
    detail = (
      <>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 min-h-[44px]">
            <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-400">
              {sel.isLatest ? 'Semaine en cours' : `Semaine du ${SHORT.format(keyToDate(w.start))} au ${SHORT.format(keyToDate(w.end))}`}
            </p>
            {!sel.isLatest && (
              <button type="button" onClick={sel.reset} className="min-h-[44px] -mr-1 px-1 text-[13px] font-semibold text-volt-500">
                Revenir à cette semaine
              </button>
            )}
          </div>
          <p className="font-technor font-bold text-[28px] leading-none text-ink-50 tabular-nums">{w.load}<span className="ml-1.5 text-[13px] font-body font-semibold not-italic text-ink-400">de charge</span></p>
          <WeekGauge week={w} theme={theme} />
          <p className="text-[13px] text-ink-300 leading-snug">{weekSentence(w)}</p>
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">Charge de chaque semaine</p>
          <div className="h-[200px]">
            <Bar
              aria-label="Charge de chaque semaine. Touche une barre pour voir le détail de la semaine."
              style={{ touchAction: 'pan-y' }}
              data={{
                labels: shown.map((x) => SHORT.format(keyToDate(x.start))),
                datasets: [{
                  label: 'Charge',
                  data: shown.map((x) => x.load),
                  // Une seule couleur : la semaine choisie pleine, les autres atténuées.
                  backgroundColor: shown.map((_, i) => (i === sel.active ? accent : `${accent}59`)),
                  borderRadius: 2,
                  barPercentage: 0.7,
                  categoryPercentage: 0.9,
                }],
              }}
              options={{ ...base, scales: { ...base.scales, y: { ...base.scales.y, beginAtZero: true } } }}
            />
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">Charge par jour</p>
          <div className="grid grid-cols-7 gap-1 text-center">
            {w.days.map((v, i) => (
              <div key={DAY_NAMES[i]}>
                <p className="text-[11px] uppercase italic font-semibold text-ink-500" aria-hidden="true">{DAY_NAMES[i][0]}</p>
                <p className={`font-technor font-bold text-xl tabular-nums ${v ? 'text-ink-50' : 'text-ink-500'}`} aria-hidden="true">{v ?? '—'}</p>
                <span className="sr-only">{`${DAY_NAMES[i]} : ${v == null ? 'pas de donnée' : `charge ${v}`}`}</span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">Sorties de la semaine</p>
          {w.acts.length ? (
            <div className="divide-y divide-dashed divide-ink-800">
              {w.acts.map(({ act, load, estimated }, i) => (
                <ActivityRow key={act.id ?? i} act={act} onSelect={onSelectActivity} right={<LoadValue load={load} estimated={estimated} />} />
              ))}
            </div>
          ) : (
            <p className="py-2 text-[13px] text-ink-400">Pas de sortie cette semaine.</p>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <PreviewCard
        title="Charge de la semaine"
        hero={emptyText ? null : current.load}
        heroLabel="Lundi → aujourd’hui"
        sentence={emptyText || weekSentence(current)}
        onOpen={() => setOpen(true)}
      >
        {!emptyText && <WeekGauge week={current} theme={theme} />}
      </PreviewCard>

      <DetailSheet open={open} title="Charge de la semaine" onClose={close} toolbar={toolbar}>
        {detail}
        <HowToRead>
          <p><strong className="text-ink-50">Charge de la semaine</strong> = la somme de la charge de chaque sortie, du lundi au dimanche (durée × facteur de zone, détaillé dans la carte Forme).</p>
          <p><strong className="text-ink-50">Jauge</strong> : le trait blanc est ta semaine ; la zone verte, tes semaines habituelles = la moyenne de tes 3 semaines précédentes, plus ou moins 20 %. C’est notre règle : Strava fait la même comparaison sur 3 semaines, mais sa formule n’est pas publique.</p>
          <p><strong className="text-ink-50">Barres</strong> : la charge de chaque semaine de la période. Touche une barre pour voir cette semaine.</p>
          <p>Une semaine plus calme n’est pas un problème : récupération, affûtage avant une course ou vie bien remplie. La semaine en cours grimpe jusqu’au dimanche.</p>
          <LoadNotes series={series} profile={profile} />
        </HowToRead>
      </DetailSheet>
    </>
  );
}
