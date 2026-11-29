// components/routes/PersonalHeatmap.js — carte de chaleur personnelle (28/11/2026), équivalent de la « Personal
// Heatmap » de Strava : toutes les traces de l'athlète superposées, plus il passe souvent quelque part, plus c'est
// lumineux. Les traces viennent UNIQUEMENT de fichiers que l'athlète dépose (GPX / TCX / FIT, archive Strava, exports
// Garmin) et restent dans son navigateur (IndexedDB) : aucune donnée de l'API Strava, rien d'envoyé à un serveur
// (Strava API Policy 2026 : pas de stockage ni d'agrégation de positions venues de l'API).
import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { BRAND, FilterMenu, useChartTheme } from '../progress/kit';
import Disclosure from '../ui/Disclosure';
import ImportPanel, { Report } from '../heatmap/ImportPanel';
import PassedHereSheet from '../heatmap/PassedHereSheet';
import * as store from '../../lib/heatmap/store';
import { applyFilters, SPORT_FILTERS, PERIOD_FILTERS, MOMENT_FILTERS } from '../../lib/heatmap/filters';
import { toTrack, hitTest, focusBounds, buildLut } from '../../lib/heatmap/grid';
import { countVisitedCells } from '../../lib/heatmap/familiarity';
import { BASEMAPS, OVERLAYS, basemapById } from '../../lib/mapTiles';

const HeatMap = dynamic(() => import('../heatmap/HeatMap'), {
  ssr: false,
  loading: () => <div className="h-[56vh] min-h-[320px]" aria-hidden="true" />,
});

const PREFS_KEY = 'tri_heatmap_prefs';
const DEFAULT_PREFS = { sport: 'all', period: 'all', moment: 'all', basemap: null, overlay: 'none', intensity: 50 };
const TOL_PX = 22; // rayon de toucher : 44 px de diamètre
const CREME = '#F5F1EA'; // DESIGN.md : crème, ton le plus clair de la palette sur fond sombre

const nf = (v) => Math.round(v).toLocaleString('fr-FR');
const MONTH = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' });

function periodText(first, last) {
  if (first == null) return '—';
  const a = MONTH.format(first);
  const b = MONTH.format(last);
  return a === b ? a : `${a} – ${b}`;
}

// La France métropolitaine, pour ne proposer le Plan IGN que si les traces y sont.
const inFrance = (b) => Boolean(b) && (b.south + b.north) / 2 > 41 && (b.south + b.north) / 2 < 51.5 && (b.west + b.east) / 2 > -5.5 && (b.west + b.east) / 2 < 9.8;

function loadPrefs() {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return DEFAULT_PREFS; }
}

// Chiffre en Technor au-dessus de son libellé (12 px) ; une valeur longue (période) reste en Inter.
function Figure({ value, label }) {
  return (
    <div>
      <p className={value.length > 9 ? 'text-[13px] font-semibold text-ink-50 leading-snug' : 'font-technor font-bold text-[20px] text-ink-50 leading-none tabular-nums'}>{value}</p>
      <p className="text-[12px] uppercase italic font-semibold tracking-wide text-ink-500 mt-1">{label}</p>
    </div>
  );
}

/** Écran avec données : chiffres, filtres, carte, feuille « passées ici », gestion des données. */
export function HeatView({ rows, fitKey, report, onCloseReport, loadError, onImported, onWiped }) {
  const theme = useChartTheme();
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [picked, setPicked] = useState(null); // { lat, lon, hits }
  const [selected, setSelected] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [wipeError, setWipeError] = useState(null);

  useEffect(() => { setPrefs(loadPrefs()); }, []);
  const setPref = (patch) => setPrefs((p) => {
    const next = { ...p, ...patch };
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* préférence non gardée : sans conséquence */ }
    return next;
  });

  const filtered = useMemo(() => applyFilters(rows, prefs), [rows, prefs.sport, prefs.period, prefs.moment]); // eslint-disable-line react-hooks/exhaustive-deps
  const tracks = useMemo(() => filtered.map(toTrack), [filtered]);
  const summary = useMemo(() => store.summarize(filtered), [filtered]);
  const cells = useMemo(() => countVisitedCells(filtered), [filtered]);
  const bounds = useMemo(() => focusBounds(rows), [rows]);
  useEffect(() => { setPicked(null); setSelected(null); }, [tracks]);

  // Palette lue dans la charte : bleu Étel → forêt clair → terrain clair → crème sur fond sombre ;
  // en thème clair, mêmes teintes mais foncées, jusqu'au ton du texte.
  const stops = theme.dark
    ? [BRAND.etel, BRAND.foretLight, BRAND.terrainLight, CREME]
    : [BRAND.etel, BRAND.foret, BRAND.terrain, theme.text];
  const stopsKey = stops.join('|');
  const lut = useMemo(() => buildLut(stops), [stopsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const gain = 0.25 * 16 ** (prefs.intensity / 100); // 0,25 à 4, au milieu : 1

  const basemaps = BASEMAPS.filter((b) => !b.france || inFrance(bounds));
  const baseId = basemaps.some((b) => b.id === prefs.basemap) ? prefs.basemap : (theme.dark ? 'dark' : 'osm');
  const basemap = basemapById(baseId);
  const overlay = OVERLAYS.find((o) => o.id === prefs.overlay) || null;

  const onTap = useCallback(({ lat, lon, ux, uy, z }) => {
    setPicked({ lat, lon, hits: hitTest(tracks, ux, uy, z, TOL_PX) });
    setSelected(null);
  }, [tracks]);

  const wipe = async () => {
    try { await store.clearAll(); setWipeError(null); } catch (e) { setWipeError(e.message || 'Suppression impossible.'); }
    setConfirmDelete(false);
    onWiped();
  };

  const accent = theme.text;
  return (
    <div className="space-y-3">
      {report && <Report r={report} onClose={onCloseReport} />}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 px-1">
        <Figure value={nf(summary.count)} label="Activités" />
        <Figure value={nf(summary.km)} label="Kilomètres" />
        <Figure value={nf(cells)} label="Lieux visités" />
        <Figure value={periodText(summary.first, summary.last)} label="Période" />
      </div>

      <FilterMenu
        groups={[
          { id: 'sport', label: 'Sport', value: prefs.sport, options: SPORT_FILTERS, onChange: (v) => setPref({ sport: v }) },
          { id: 'period', label: 'Période', value: prefs.period, options: PERIOD_FILTERS, onChange: (v) => setPref({ period: v }) },
          { id: 'moment', label: 'Moment', value: prefs.moment, options: MOMENT_FILTERS, onChange: (v) => setPref({ moment: v }) },
          { id: 'basemap', label: 'Fond de carte', value: baseId, inSummary: false, options: basemaps.map((b) => ({ id: b.id, label: b.label })), onChange: (v) => setPref({ basemap: v }) },
          { id: 'overlay', label: 'Couche publique', value: prefs.overlay, inSummary: false, options: [{ id: 'none', label: 'Aucune' }, ...OVERLAYS.map((o) => ({ id: o.id, label: o.label }))], onChange: (v) => setPref({ overlay: v }) },
        ]}
      />
      {filtered.length === 0 && <p className="text-[13px] text-ink-400 leading-snug px-1">Aucune activité avec ces filtres.</p>}

      <div className="relative isolate overflow-hidden border border-ink-800 rounded-md">
        <HeatMap
          className="h-[56vh] min-h-[320px] w-full"
          tracks={tracks}
          lut={lut}
          gain={gain}
          basemap={basemap}
          overlay={overlay}
          bounds={bounds}
          fitKey={fitKey}
          marker={picked}
          highlight={selected ? selected.rec : null}
          accent={accent}
          tolPx={TOL_PX}
          onTap={onTap}
        />
      </div>

      <div className="px-1 space-y-1">
        <div className="flex items-center gap-3 min-h-[44px]">
          <label htmlFor="heat-intensity" className="shrink-0 text-[12px] uppercase italic font-semibold tracking-wide text-ink-500">Intensité</label>
          <input
            id="heat-intensity"
            type="range"
            min="0"
            max="100"
            step="1"
            value={prefs.intensity}
            onChange={(e) => setPref({ intensity: Number(e.target.value) })}
            aria-valuetext={`× ${gain.toFixed(1).replace('.', ',')}`}
            className="flex-1 h-[44px] min-w-0"
          />
          <span className="shrink-0 w-10 text-right font-technor font-bold text-[14px] text-ink-50 tabular-nums">×{gain.toFixed(1).replace('.', ',')}</span>
        </div>
        <div className="flex items-center gap-2 text-[12px] text-ink-400">
          <span>Un passage</span>
          <span className="flex-1 h-1.5 rounded-sm" style={{ background: `linear-gradient(to right, ${stops.join(', ')})` }} aria-hidden="true" />
          <span>Très souvent</span>
        </div>
        {overlay && (
          <p className="text-[12px] text-ink-400 leading-snug pt-1">
            {overlay.label} (Waymarked Trails) : indicateur de fréquentation officielle, pas une carte de chaleur.
          </p>
        )}
      </div>

      {picked && (
        <PassedHereSheet
          hits={picked.hits}
          selectedId={selected?.id || null}
          onSelect={(t) => setSelected((s) => (s?.id === t.id ? null : t))}
          onClose={() => { setPicked(null); setSelected(null); }}
        />
      )}

      <div className="border-t border-dashed border-ink-700">
        <Disclosure title="Mes données">
          <div className="space-y-3">
            <p className="text-[13px] text-ink-300 leading-snug">
              {nf(rows.length)} activité{rows.length > 1 ? 's' : ''} gardée{rows.length > 1 ? 's' : ''} dans ce navigateur (maximum {nf(store.MAX_ACTIVITIES)}). Rien n&apos;est envoyé à un serveur.
            </p>
            <ImportPanel compact onDone={onImported} />
            {(wipeError || loadError) && <p role="alert" className="text-[13px] text-ink-200">{wipeError || loadError}</p>}
            {!confirmDelete ? (
              <button type="button" onClick={() => setConfirmDelete(true)} className="min-h-[44px] px-4 border border-ink-700 rounded-sm text-[13px] font-extrabold uppercase italic tracking-wide text-ink-200">
                Tout supprimer
              </button>
            ) : (
              <div role="alertdialog" aria-label="Confirmer la suppression" className="space-y-2">
                <p className="text-[13px] text-ink-100 leading-snug">
                  Supprimer les {nf(rows.length)} activités de ce navigateur ? Tes fichiers d&apos;origine ne sont pas touchés, mais il faudra les déposer à nouveau.
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setConfirmDelete(false)} className="flex-1 min-h-[44px] border border-ink-700 rounded-sm text-[13px] font-extrabold uppercase italic tracking-wide text-ink-200">Annuler</button>
                  <button type="button" onClick={wipe} className="flex-1 min-h-[44px] rounded-sm bg-terrain text-white text-[13px] font-extrabold uppercase italic tracking-wide">Supprimer</button>
                </div>
              </div>
            )}
          </div>
        </Disclosure>
      </div>
    </div>
  );
}

export default function PersonalHeatmap() {
  const [rows, setRows] = useState(null); // null = chargement
  const [loadError, setLoadError] = useState(null);
  const [fitKey, setFitKey] = useState(0);
  const [report, setReport] = useState(null); // dernier import : il survit au passage de l'écran vide à la carte

  const reload = useCallback(async () => {
    if (!store.storageAvailable()) { setLoadError('Ton navigateur bloque le stockage local (navigation privée ?) : la carte de chaleur ne peut pas garder tes traces.'); setRows([]); return; }
    try {
      setRows(await store.getAll());
      setLoadError(null);
      setFitKey((k) => k + 1);
    } catch (e) {
      setLoadError(e.message || 'Lecture du stockage impossible.');
      setRows([]);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const onImported = useCallback((r) => { setReport(r); reload(); }, [reload]);

  if (rows === null) return <p className="text-[13px] text-ink-400 py-8 text-center">Chargement de tes traces…</p>;
  if (rows.length === 0) {
    return (
      <div className="space-y-3">
        {loadError ? <p role="alert" className="text-[13px] text-ink-200 leading-snug">{loadError}</p> : <ImportPanel onDone={onImported} />}
        {report && <Report r={report} />}
      </div>
    );
  }
  return <HeatView rows={rows} fitKey={fitKey} report={report} onCloseReport={() => setReport(null)} loadError={loadError} onImported={onImported} onWiped={reload} />;
}
