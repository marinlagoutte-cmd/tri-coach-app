// components/progress/JournalCard.js — carte « Journal » de l'onglet Progression (équivalent du
// Training Log de Strava, 28/11/2026). Aperçu : la semaine en cours. Détail : une ligne par
// semaine dans l'ordre d'un calendrier (la plus ancienne en haut, la semaine en cours en bas, et la
// feuille s'ouvre dessus), une cellule de 44 px par jour, une pastille par sortie ; on touche la
// cellule entière pour lister les sorties du jour. Données : lib/progress/journal.js.
import { useEffect, useMemo, useRef, useState } from 'react';
import { PERIOD_MENU_OPTIONS, FilterMenu, PreviewCard, DetailSheet, ActivityRow, HowToRead, EmptyState, useChartTheme, sportColor } from './kit';
import { JOURNAL_SPORTS, JOURNAL_METRICS, buildJournal, metricValue, formatMetric, dotSize, sportGroup, weekSentence } from '../../lib/progress/journal';

const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DAY_LONG = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
// 7 jours de 44 px minimum + total : 7 × 44 + 56 + 7 × 2 = 378 px, tient dans les 387 px utiles à 411 px.
const ROW = 'grid grid-cols-[repeat(7,minmax(44px,1fr))_56px] gap-0.5';
const NUM = 'font-technor font-bold tabular-nums';
const sportLabel = (id) => JOURNAL_SPORTS.find((s) => s.id === id)?.label || id;
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

function Total({ value, metric, className = '' }) {
  const [num, unit] = formatMetric(value, metric).split(' ');
  return (
    <span className={`${NUM} text-ink-50 ${className}`}>
      {num}{unit && <span className="ml-0.5 text-[11px] text-ink-400">{unit}</span>}
    </span>
  );
}

function Dot({ act, metric, max, count, dark }) {
  const value = metricValue(act, metric);
  const size = dotSize(value, max, count);
  const color = sportColor(sportGroup(act), dark);
  // Rond vide = sortie sans valeur pour cette métrique (D+ d'une nage, distance d'un renfo).
  const style = value > 0 ? { width: size, height: size, background: color } : { width: size, height: size, border: `2px solid ${color}` };
  return <span className="rounded-full shrink-0" style={style} />;
}

function DayCell({ day, metric, max, dark, expanded, onToggle }) {
  const n = day.acts.length;
  const ring = day.isToday ? 'ring-2 ring-inset ring-volt-500' : '';
  const num = (
    <span className={`self-start pl-0.5 text-[12px] leading-none tabular-nums ${day.isToday ? 'text-volt-500 font-bold' : expanded ? 'text-ink-50 font-bold' : 'text-ink-500'}`}>
      {day.dayOfMonth}
    </span>
  );
  if (!n) {
    return <div className={`h-14 rounded-sm pt-1 flex flex-col bg-ink-900/50 ${ring} ${day.isFuture ? 'opacity-40' : ''}`}>{num}</div>;
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls={`journal-day-${day.key}`}
      aria-label={`${DAY_LONG.format(day.date)} : ${plural(n, 'sortie')}`}
      className={`h-14 rounded-sm px-0.5 pt-1 pb-0.5 flex flex-col ${expanded ? 'bg-ink-800' : 'bg-ink-900 active:bg-ink-800'} ${ring}`}
    >
      {num}
      <span className="flex-1 w-full overflow-hidden flex flex-wrap items-center justify-center content-center gap-0.5">
        {day.acts.map((a) => <Dot key={a.id} act={a} metric={metric} max={max} count={n} dark={dark} />)}
      </span>
    </button>
  );
}

export default function JournalCard({ activities = [], period, periodId, onPeriodChange, onSelectActivity }) {
  const theme = useChartTheme();
  const [open, setOpen] = useState(false);
  const [sport, setSport] = useState('all');
  const [metric, setMetric] = useState('time');
  const [openDay, setOpenDay] = useState(null);
  const monthRefs = useRef({});
  const currentRef = useRef(null);

  // Aperçu : la semaine en cours et la précédente, quelle que soit la période.
  const preview = useMemo(() => {
    const today = new Date();
    return buildJournal(activities, { start: today, end: today, today, minWeeks: 2 });
  }, [activities]);
  const journal = useMemo(
    () => (open && period ? buildJournal(activities, { start: period.start, end: period.end, today: new Date(), sport }) : null),
    [open, activities, period, sport],
  );
  const max = useMemo(
    () => (journal ? Math.max(0, ...journal.weeks.flatMap((w) => w.days.flatMap((d) => d.acts.map((a) => metricValue(a, metric))))) : 0),
    [journal, metric],
  );

  // Semaines dans l'ordre du calendrier : la semaine en cours est la dernière.
  const current = preview.weeks[preview.weeks.length - 1];
  const previous = preview.weeks[preview.weeks.length - 2];
  const hasData = activities.length > 0;
  const sentence = hasData ? weekSentence(current, previous) : 'Connecte Strava (Réglages) pour voir ton journal d\'entraînement ici.';

  const jumpTo = (monthKey) => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    monthRefs.current[monthKey]?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  };

  // À l'ouverture (et quand la période ou le sport change), on arrive sur la semaine en cours, en bas.
  useEffect(() => {
    if (!open || !journal) return;
    const id = requestAnimationFrame(() => currentRef.current?.scrollIntoView({ block: 'end' }));
    return () => cancelAnimationFrame(id);
  }, [open, journal]);

  const months = journal ? journal.weeks.filter((w) => w.monthStart) : [];
  const metricLabel = JOURNAL_METRICS.find((m) => m.id === metric).label.toLowerCase();

  return (
    <>
      <PreviewCard
        title="Journal"
        hero={hasData ? formatMetric(current.totals.time, 'time') : null}
        heroLabel="Temps cette semaine"
        delta={hasData && (
          <p className="text-right">
            <span className={`${NUM} text-[20px] leading-none text-ink-50`}>{current.totals.count}</span>
            <span className="block mt-1 text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">{current.totals.count > 1 ? 'séances' : 'séance'}</span>
          </p>
        )}
        sentence={sentence}
        ariaLabel={`Journal : ${sentence} Ouvrir le détail`}
        onOpen={() => setOpen(true)}
      >
        {hasData && (
          <div aria-hidden="true" className="space-y-1">
            <div className="grid grid-cols-7 gap-1">
              {DAY_LETTERS.map((l, i) => <span key={i} className="text-center text-[11px] font-extrabold uppercase italic text-ink-500">{l}</span>)}
            </div>
            {preview.weeks.map((w) => (
              <div key={w.key} className="grid grid-cols-7 gap-1">
                {w.days.map((d) => (
                  <span
                    key={d.key}
                    className={`h-8 rounded-sm p-0.5 flex flex-wrap items-center justify-center content-center gap-0.5 bg-ink-800/60 ${d.isToday ? 'ring-2 ring-inset ring-volt-500' : ''} ${d.isFuture ? 'opacity-40' : ''}`}
                  >
                    {d.acts.map((a) => <span key={a.id} className="w-2.5 h-2.5 rounded-full" style={{ background: sportColor(sportGroup(a), theme.dark) }} />)}
                  </span>
                ))}
              </div>
            ))}
          </div>
        )}
      </PreviewCard>

      <DetailSheet
        open={open}
        title="Journal"
        onClose={() => setOpen(false)}
        toolbar={journal && (
          // Un seul menu déroulant (période, sport, mesure, aller au mois) au lieu de rangées de boutons.
          <FilterMenu
            groups={[
              { id: 'period', label: 'Période', value: periodId, options: PERIOD_MENU_OPTIONS, onChange: onPeriodChange },
              { id: 'sport', label: 'Sport', value: journal.sport, options: [{ id: 'all', label: 'Tous les sports' }, ...journal.sports.map((id) => ({ id, label: sportLabel(id) }))], onChange: setSport },
              { id: 'metric', label: 'Taille des pastilles', value: metric, options: JOURNAL_METRICS, onChange: setMetric },
              { id: 'month', label: 'Aller au mois', value: null, options: months.map((w) => ({ id: w.monthKey, label: w.monthLabel })), onChange: jumpTo, closeOnSelect: true, inSummary: false },
            ]}
          />
        )}
      >
        {journal && !hasData && <EmptyState>Connecte Strava (Réglages) pour voir ton journal d&apos;entraînement ici.</EmptyState>}
        {journal && hasData && (
          <>
            <div className="space-y-1">
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-300">
                {journal.sports.filter((id) => journal.sport === 'all' || id === journal.sport).map((id) => (
                  <li key={id} className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: sportColor(id, theme.dark) }} aria-hidden="true" />
                    {sportLabel(id)}
                  </li>
                ))}
              </ul>
              <HowToRead title="Comment lire le journal">
                <p>
                  Une pastille = une sortie, de la couleur de son sport. Sa taille suit la mesure choisie ({metricLabel})
                  {metric === 'time' ? '.' : ` ; un rond vide = sortie sans ${metricLabel} (nage, renfo…).`}
                </p>
                <p>À droite, le total de la semaine. Touche un jour pour voir ses sorties, puis une sortie pour l&apos;ouvrir.</p>
              </HowToRead>
            </div>

            <div>
              {/* L'ombre pleine couvre la marge haute de la feuille : rien ne dépasse au-dessus de la ligne des jours. */}
              <div className={`sticky top-0 z-10 -mx-3 px-3 py-1.5 bg-ink-950 ${ROW}`} style={{ boxShadow: '0 -12px 0 0 rgb(var(--ink-950))' }}>
                {DAY_LETTERS.map((l, i) => <span key={i} className="text-center text-[11px] font-extrabold uppercase italic text-ink-500">{l}</span>)}
                <span className="text-right pr-0.5 text-[11px] font-extrabold uppercase italic text-ink-500">Total</span>
              </div>
              <div className="space-y-0.5">
                {journal.weeks.map((w) => {
                  const day = w.days.find((d) => d.key === openDay && d.acts.length);
                  return (
                    <div key={w.key} ref={w.isCurrent ? currentRef : undefined}>
                      {w.monthStart && (
                        <h3 ref={(el) => { monthRefs.current[w.monthKey] = el; }} className="scroll-mt-9 pt-3 pb-1 text-[12px] text-ink-300">
                          {w.monthLabel}
                        </h3>
                      )}
                      <div className={ROW}>
                        {w.days.map((d) => (
                          <DayCell
                            key={d.key}
                            day={d}
                            metric={metric}
                            max={max}
                            dark={theme.dark}
                            expanded={d.key === openDay}
                            onToggle={() => setOpenDay((k) => (k === d.key ? null : d.key))}
                          />
                        ))}
                        <div className="flex items-center justify-end pr-0.5">
                          {w.totals.count ? <Total value={w.totals[metric]} metric={metric} className="text-[14px]" /> : <span className="text-[13px] text-ink-500">—</span>}
                        </div>
                      </div>
                      {day && (
                        <div id={`journal-day-${day.key}`} className="mt-1 mb-2 bg-ink-900 border border-ink-800 rounded-md px-3 pt-2">
                          <p className="text-[11px] font-extrabold uppercase italic tracking-wide text-ink-400">{DAY_LONG.format(day.date)}</p>
                          <div className="divide-y divide-dashed divide-ink-800">
                            {day.acts.map((a) => (
                              <ActivityRow
                                key={a.id}
                                act={a}
                                onSelect={onSelectActivity}
                                right={<Total value={metricValue(a, metric)} metric={metric} className="text-[14px]" />}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </DetailSheet>
    </>
  );
}
