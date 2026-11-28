// components/progress/ZonesCard.js — carte « Zones » de Progression (28/11/2026), d'après
// Strava Training Zones : part du temps passé dans chaque zone sur la période, tous sports en
// aperçu ; détail par sport et par type (FC, puissance vélo, allure course), toucher une zone
// liste les sorties qui y ont le plus compté. Réglage des bornes à part (ZoneSettings).
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useZonesMode } from '../../lib/zonesMode';
import { estimateZonesFromActivities } from '../../lib/zones';
import {
  METRICS, computeZoneTime, zoneOptions, resolveZoneSets, readStoredZones, zoneSetKey, zoneColor, zoneRangeLabel, formatHM,
} from '../../lib/progress/zones';
import { PERIOD_MENU_OPTIONS, FilterMenu, PreviewCard, DetailSheet, ActivityRow, HowToRead, EmptyState, useChartTheme } from './kit';
import ZoneSettings from './ZoneSettings';

const PERIOD_PHRASE = { '1w': 'sur 7 jours', '1m': 'sur 1 mois', '3m': 'sur 3 mois', '6m': 'sur 6 mois', ytd: 'depuis le 1er janvier', '1y': 'sur 1 an' };
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const pctOf = (s, total) => (total > 0 ? Math.round((s / total) * 100) : null);
const durationLabel = (s) => (s >= 3600 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 60)} min`);

function ZoneStack({ zones, total, dark }) {
  return (
    <div>
      <div className="flex h-3 gap-px rounded-sm overflow-hidden bg-ink-800" aria-hidden="true">
        {zones.map((z, i) => (z.seconds > 0
          ? <span key={z.zone} style={{ width: `${(z.seconds / total) * 100}%`, background: zoneColor(i, dark) }} />
          : null))}
      </div>
      <div className="mt-2 grid grid-cols-5 gap-1">
        {zones.map((z, i) => (
          <span key={z.zone} className="flex items-center gap-1 text-[12px] text-ink-300 tabular-nums whitespace-nowrap">
            <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: zoneColor(i, dark) }} aria-hidden="true" />
            <span className="font-technor text-ink-50">{z.zone}</span>
            {`${z.pct} %`}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function ZonesCard({ activities = [], profile, period, periodId, onPeriodChange, onPaceZonesChange, onSelectActivity }) {
  const theme = useChartTheme();
  const { zonesMode } = useZonesMode();
  const [view, setView] = useState(null); // null | 'detail' | 'settings'
  const [group, setGroup] = useState('all');
  const [metric, setMetric] = useState('hr');
  const [openZone, setOpenZone] = useState(null);
  const [stored, setStored] = useState({});
  const [storedVersion, setStoredVersion] = useState(0);
  useEffect(() => { setStored(readStoredZones()); }, [storedVersion]);

  const autoRun = useMemo(() => estimateZonesFromActivities(activities, 'run'), [activities]);
  const autoBike = useMemo(() => estimateZonesFromActivities(activities, 'bike'), [activities]);
  const sets = useMemo(
    () => resolveZoneSets({ stored, profile, autoRun, autoBike, mode: zonesMode }).zones,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stored, profile?.fcMax, profile?.ftp, profile?.vma, autoRun, autoBike, zonesMode],
  );

  // Mode auto : la VMA détectée recalcule les séances (repris de l'ancien ZoneCharts, toujours monté ici).
  useEffect(() => {
    if (zonesMode !== 'auto' || !autoRun.paceZones || !onPaceZonesChange) return;
    onPaceZonesChange(autoRun.paceZones);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zonesMode, autoRun.paceZones]);

  const overview = useMemo(
    () => computeZoneTime(activities, { metric: 'hr', group: 'all', sets, start: period.start, end: period.end }),
    [activities, sets, period],
  );
  const options = useMemo(() => zoneOptions(activities, period), [activities, period]);
  const groupOpt = options.find((o) => o.id === group) || options[0];
  const activeMetric = groupOpt?.metrics.includes(metric) ? metric : (groupOpt?.metrics[0] || 'hr');
  const detail = useMemo(
    () => (groupOpt ? computeZoneTime(activities, { metric: activeMetric, group: groupOpt.id, sets, start: period.start, end: period.end }) : null),
    [activities, activeMetric, groupOpt, sets, period],
  );

  const phrase = PERIOD_PHRASE[periodId] || '';
  const endurance = pctOf(overview.enduranceSeconds, overview.totalSeconds);
  const emptyText = activities.length
    ? `Il faut au moins une sortie course, vélo ou natation avec fréquence cardiaque ${phrase}.`
    : 'Connecte Strava dans Réglages pour voir le temps passé dans chaque zone.';
  const groupZones = groupOpt && groupOpt.id !== 'all' ? sets[zoneSetKey(activeMetric, groupOpt.id)] : null;
  const metricName = METRICS[activeMetric].label;
  const avgName = { hr: 'FC moyenne', power: 'puissance moyenne', pace: 'allure moyenne' }[activeMetric];

  const pick = (fn) => (id) => { fn(id); setOpenZone(null); };

  return (
    <>
      <PreviewCard
        title="Zones"
        hero={endurance}
        heroUnit="%"
        heroLabel="Du temps en endurance (Z1 + Z2)"
        sentence={endurance != null ? `${endurance} % de ton temps en endurance ${phrase}, sur ${durationLabel(overview.totalSeconds)} de sorties avec FC.` : null}
        onOpen={() => setView('detail')}
        ariaLabel="Zones : ouvrir le détail"
      >
        {endurance != null
          ? <ZoneStack zones={overview.zones} total={overview.totalSeconds} dark={theme.dark} />
          : <EmptyState>{emptyText}</EmptyState>}
      </PreviewCard>

      <DetailSheet
        open={view === 'detail'}
        title="Zones"
        onClose={() => setView(null)}
        toolbar={(
          // Un seul menu déroulant (période, sport, type de zones), comme Volume et Journal.
          <FilterMenu
            groups={[
              { id: 'period', label: 'Période', value: periodId, options: PERIOD_MENU_OPTIONS, onChange: onPeriodChange },
              groupOpt && { id: 'sport', label: 'Sport', value: groupOpt.id, options: options.map((o) => (o.id === 'all' ? { ...o, label: 'Tous les sports' } : o)), onChange: pick(setGroup) },
              groupOpt && { id: 'type', label: 'Type de zones', value: activeMetric, options: groupOpt.metrics.map((m) => ({ id: m, label: METRICS[m].label })), onChange: pick(setMetric) },
            ]}
          />
        )}
      >
        {detail ? (
          <>

            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="font-technor font-bold text-[28px] leading-none text-ink-50 tabular-nums">
                  {pctOf(detail.enduranceSeconds, detail.totalSeconds)}<span className="text-[15px] ml-1 text-ink-300">%</span>
                </p>
                <p className="mt-1 text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">En endurance (Z1 + Z2)</p>
              </div>
              <div className="text-right">
                <p className="font-technor font-bold text-[20px] leading-none text-ink-50 tabular-nums">{formatHM(detail.totalSeconds)}</p>
                <p className="mt-1 text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">Temps compté</p>
              </div>
            </div>

            <ul className="divide-y divide-dashed divide-ink-800 border-y border-dashed border-ink-800">
              {detail.zones.map((z, i) => {
                const open = openZone === z.zone;
                const range = groupZones ? zoneRangeLabel(groupZones, i, activeMetric) : '';
                return (
                  <li key={z.zone}>
                    <button
                      type="button"
                      aria-expanded={open}
                      disabled={!z.seconds}
                      onClick={() => setOpenZone(open ? null : z.zone)}
                      className="w-full min-h-[60px] py-2 text-left disabled:cursor-default"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="min-w-0 flex flex-wrap items-baseline gap-x-1.5">
                          <span className="font-technor text-[15px] text-ink-50">{z.zone}</span>
                          <span className="text-[14px] font-semibold text-ink-50">{z.label}</span>
                          {range && <span className="text-[12px] text-ink-400 tabular-nums whitespace-nowrap">{range}</span>}
                        </span>
                        <span className="shrink-0 flex items-baseline gap-2 tabular-nums">
                          <span className="font-technor font-bold text-[17px] text-ink-50">{`${z.pct} %`}</span>
                          <span className="font-technor text-[13px] text-ink-400">{formatHM(z.seconds)}</span>
                          <ChevronDown
                            size={16}
                            aria-hidden="true"
                            className={`self-center text-ink-400 transition-transform ${open ? 'rotate-180' : ''} ${z.seconds ? '' : 'invisible'}`}
                          />
                        </span>
                      </span>
                      <span className="mt-1.5 block h-2 rounded-sm bg-ink-800 overflow-hidden" aria-hidden="true">
                        <span className="block h-full" style={{ width: `${detail.totalSeconds ? (z.seconds / detail.totalSeconds) * 100 : 0}%`, background: zoneColor(i, theme.dark) }} />
                      </span>
                    </button>
                    {open && (
                      <div className="pb-2">
                        <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">Sorties qui y ont le plus compté</p>
                        <div className="divide-y divide-ink-800">
                          {detail.contributions[z.zone].slice(0, 5).map((c) => (
                            <ActivityRow
                              key={c.act.id}
                              act={c.act}
                              onSelect={onSelectActivity}
                              right={(
                                <span className="shrink-0 text-right">
                                  <span className="block font-technor text-[14px] text-ink-50 tabular-nums">{formatHM(c.seconds)}</span>
                                  <span className="block text-[12px] text-ink-400">{c.measured ? 'mesuré' : 'moyenne'}</span>
                                </span>
                              )}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            <HowToRead>
              <p>Chaque barre = la part de ton temps {phrase} passée dans la zone, d'après tes bornes {metricName}. Touche une zone pour voir les sorties qui y ont le plus compté.</p>
              <p>
                {detail.measured ? plural(detail.measured, 'sortie') : 'Aucune sortie'} mesurée{detail.measured > 1 ? 's' : ''} seconde par seconde (flux chargé),{' '}
                {plural(detail.estimated, 'sortie')} estimée{detail.estimated > 1 ? 's' : ''} : toute la sortie est rangée dans la zone de sa {avgName}.
                Un fractionné dont la moyenne tombe en Z3 compte alors entièrement en Z3. Ouvre une sortie pour charger son flux : elle sera mesurée au prochain chargement.
              </p>
              <p>
                {zonesMode === 'auto' ? 'Bornes calculées automatiquement depuis tes sorties Strava.' : 'Bornes de « Modifier mes zones ».'}
                {groupOpt.id === 'swim' ? ' Natation : bornes FC de la course.' : ''}
                {groupOpt.id === 'all' ? ' Tous : course, vélo et natation ; le vélo a ses bornes FC, la course et la natation celles de la course.' : ''}
              </p>
            </HowToRead>
          </>
        ) : (
          <EmptyState>{activities.length ? `Aucune sortie course, vélo ou natation avec FC, puissance ou allure ${phrase}.` : emptyText}</EmptyState>
        )}

        <button
          type="button"
          onClick={() => setView('settings')}
          className="w-full min-h-[44px] bg-volt-500 text-white text-[13px] font-extrabold uppercase italic tracking-wide"
        >
          Modifier mes zones
        </button>
      </DetailSheet>

      <DetailSheet
        open={view === 'settings'}
        title="Modifier mes zones"
        onClose={() => { setView('detail'); setStoredVersion((v) => v + 1); }}
      >
        <ZoneSettings
          profile={profile || {}}
          activities={activities}
          onPaceZonesChange={onPaceZonesChange}
          initialDiscipline={groupOpt?.id === 'bike' ? 'bike' : 'run'}
          initialMetric={activeMetric}
        />
      </DetailSheet>
    </>
  );
}
