// components/routes/RouteBuilder.js — écran « Tracer » (d'après l'outil Routes de Strava) : on touche la carte pour
// poser des points, le tracé suit les routes (ou une ligne droite par segment), avec distance, D+, D−, temps estimé,
// profil d'altitude, répartition des surfaces, enregistrement dans « Mes parcours » et export GPX.
// Calcul : un appel à /api/route-build par modification (anti-rebond 450 ms, appel précédent annulé).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Undo2, Trash2, Locate, Save, Download } from 'lucide-react';
import { FilterMenu, Segmented, Section } from '../progress/kit';
import { BASEMAPS, OVERLAYS } from '../../lib/mapTiles';
import { STORAGE_KEYS, loadFromStorage } from '../../lib/storage';
import { haversineKm } from '../../lib/geo';
import { SPORTS, sportById, timeParams, estimateDurationS } from '../../lib/routes/sports';
import { LOOPS, toApi, fromApi, requestPoints, applyLoop, makeRecord, recordToResult, routeToGpx, gpxFilename } from '../../lib/routes/model';
import { isInFrance } from '../../lib/routes/geometry';
import { MAX_POINTS } from '../../lib/routes/validate';
import { requestRoute, downloadFile } from '../../lib/routes/client';
import { saveRoute, newId, loadPrefs, savePrefs } from '../../lib/routes/store';
import RouteSummary from './RouteSummary';
import ElevationProfile from './ElevationProfile';
import Distribution from './Distribution';
import GarminSend from './GarminSend';

const RouteBuilderMap = dynamic(() => import('./RouteBuilderMap'), {
  ssr: false,
  loading: () => <p className="h-full grid place-items-center text-[13px] text-ink-400 animate-pulse">Chargement de la carte…</p>,
});

const MODES = [{ id: 'route', label: 'Suivre les routes' }, { id: 'straight', label: 'Ligne droite' }];
const DEBOUNCE_MS = 450;

// Le hub démonte l'éditeur quand on change d'onglet : on garde le travail en cours ici, le temps de la session.
let draft = null; // { ref: parcours ouvert (ou null), doc }

const EMPTY_DOC = { sport: 'road', loop: 'none', points: [], history: [], raw: null, loaded: null, name: '', currentId: null, createdAt: null, fit: null };

const signature = (sport, pts) => JSON.stringify([sport, toApi(pts)]);

function docFromRecord(rec) {
  const loop = rec.loop || 'none';
  const points = fromApi(rec.points, rec.straightSegments);
  return {
    ...EMPTY_DOC,
    sport: rec.sport,
    loop,
    points,
    // Géométrie enregistrée : affichée telle quelle, sans appel au routeur tant qu'on ne modifie rien.
    loaded: { sig: signature(rec.sport, requestPoints(points, loop)), loop, result: recordToResult(rec) },
    name: rec.name,
    currentId: rec.id,
    createdAt: rec.createdAt,
    fit: { key: Date.now(), coords: rec.coordinates },
  };
}

function startView(doc) {
  if (doc.points[0]) return { lat: doc.points[0].lat, lon: doc.points[0].lon, zoom: 13 };
  const last = loadFromStorage(STORAGE_KEYS.lastLocation, null);
  if (last?.lat && last?.lon) return { lat: last.lat, lon: last.lon, zoom: 12 };
  return { lat: 46.6, lon: 2.3, zoom: 6 };
}

const fmtDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

function IconButton({ label, Icon, onClick, disabled }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="w-11 h-11 flex items-center justify-center bg-ink-900 border border-ink-800 rounded-md text-ink-100 disabled:opacity-40">
      <Icon size={19} aria-hidden="true" />
    </button>
  );
}

export default function RouteBuilder({ initialRoute = null, onSaved }) {
  const reuse = draft && draft.ref === (initialRoute || null);
  const [doc, setDoc] = useState(() => {
    if (reuse) { // retour sur l'onglet : on recadre la carte sur les points déjà posés
      const pts = draft.doc.points;
      return { ...draft.doc, fit: pts.length ? { key: Date.now(), coords: pts.map((p) => [p.lon, p.lat]) } : null };
    }
    return initialRoute ? docFromRecord(initialRoute) : EMPTY_DOC;
  });
  const [prefs, setPrefs] = useState(() => {
    const p = loadPrefs();
    return !reuse && initialRoute?.basemap ? { ...p, basemap: initialRoute.basemap } : p;
  });
  const [mode, setMode] = useState('route');
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState({ loading: false, error: null });
  const [notice, setNotice] = useState('');
  const [saveMsg, setSaveMsg] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [center, setCenter] = useState(null);
  const [focus, setFocus] = useState(null);
  const initialView = useRef(null);
  if (!initialView.current) initialView.current = startView(doc);

  const docRef = useRef(doc);
  docRef.current = doc;
  const routeRef = useRef(initialRoute);
  routeRef.current = initialRoute;
  useEffect(() => () => { draft = { ref: routeRef.current || null, doc: docRef.current }; }, []);

  const basemap = prefs.basemap || 'osm';
  const overlay = prefs.overlay || null;
  const patch = useCallback((p) => setDoc((d) => ({ ...d, ...p })), []);
  useEffect(() => { savePrefs(prefs); }, [prefs]);

  // Plan IGN : proposé seulement quand la carte est sur la France.
  const inFrance = center ? isInFrance(center.lat, center.lon) : false;
  const basemapOptions = BASEMAPS.filter((b) => !b.france || inFrance);
  useEffect(() => {
    if (center && basemap === 'ign' && !inFrance) setPrefs((p) => ({ ...p, basemap: 'osm' }));
  }, [center, basemap, inFrance]);

  const flash = useCallback((msg) => {
    setNotice(msg);
    setTimeout(() => setNotice((n) => (n === msg ? '' : n)), 4000);
  }, []);

  // ── Édition des points (historique pour « Annuler ») ────────────────────────────────────────────────
  const edit = (fn) => setDoc((d) => {
    const pts = fn(d.points);
    return pts === d.points ? d : { ...d, points: pts, history: [...d.history.slice(-49), d.points] };
  });
  const addPoint = (lat, lon) => {
    const d = docRef.current;
    const max = d.loop === 'return' ? MAX_POINTS - 1 : MAX_POINTS;
    if (d.points.length >= max) { flash(`${max} points au maximum : regroupe ou supprime des points.`); return; }
    const last = d.points[d.points.length - 1];
    if (last && haversineKm(last, { lat, lon }) < 0.005) return; // double toucher : pas deux points confondus
    setSelected(null);
    edit((pts) => [...pts, { lat, lon, straight: pts.length > 0 && mode === 'straight' }]);
  };
  const movePoint = (i, lat, lon) => edit((pts) => pts.map((p, k) => (k === i ? { ...p, lat, lon } : p)));
  const removePoint = (i) => { setSelected(null); edit((pts) => pts.filter((_, k) => k !== i)); };
  const undo = () => { setSelected(null); setDoc((d) => (d.history.length ? { ...d, points: d.history[d.history.length - 1], history: d.history.slice(0, -1) } : d)); };
  const clearAll = () => { if (!docRef.current.points.length) return; setSelected(null); edit(() => []); };
  const locate = () => {
    if (!navigator.geolocation) { flash('Position indisponible sur cet appareil.'); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => setFocus({ lat: pos.coords.latitude, lon: pos.coords.longitude, zoom: 14, key: Date.now() }),
      () => flash('Position refusée ou indisponible : vérifie l\'autorisation de localisation.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  // ── Calcul du tracé ─────────────────────────────────────────────────────────────────────────────────
  const reqPoints = useMemo(() => requestPoints(doc.points, doc.loop), [doc.points, doc.loop]);
  const reqSig = useMemo(() => signature(doc.sport, reqPoints), [doc.sport, reqPoints]);
  const stale = reqPoints.length >= 2 && doc.raw?.sig !== reqSig && !(doc.loaded && doc.loaded.sig === reqSig && doc.loaded.loop === doc.loop);

  useEffect(() => {
    const idle = () => setStatus((s) => (s.loading || s.error ? { loading: false, error: null } : s));
    if (reqPoints.length < 2) { idle(); return undefined; }
    if (doc.raw?.sig === reqSig || (doc.loaded && doc.loaded.sig === reqSig && doc.loaded.loop === doc.loop)) { idle(); return undefined; }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setStatus({ loading: true, error: null });
      try {
        const result = await requestRoute({ sport: doc.sport, ...toApi(reqPoints) }, ctrl.signal);
        setDoc((d) => ({ ...d, raw: { sig: reqSig, result } }));
        setStatus({ loading: false, error: null });
      } catch (e) {
        if (e?.name === 'AbortError') return;
        setStatus({ loading: false, error: e?.message || 'Le calcul de l\'itinéraire a échoué.' });
      }
    }, DEBOUNCE_MS);
    return () => { clearTimeout(timer); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqSig, doc.loop]);

  // Résultat affiché : la géométrie enregistrée tant qu'elle correspond aux points, sinon le dernier calcul (grisé si périmé).
  const display = useMemo(() => {
    if (reqPoints.length < 2) return null;
    if (doc.loaded && doc.loaded.sig === reqSig && doc.loaded.loop === doc.loop) return doc.loaded.result;
    if (doc.raw) return applyLoop(doc.raw.result, doc.loop);
    return doc.loaded ? doc.loaded.result : null;
  }, [reqPoints.length, reqSig, doc.loaded, doc.raw, doc.loop]);
  const line = useMemo(() => (display ? { coordinates: display.coordinates, segments: display.segments } : null), [display]);
  useEffect(() => { setSaveMsg(null); }, [reqSig, doc.loop]);

  // ── Temps estimé : paramètres visibles, réglables, mémorisés sur l'appareil ───────────────────────────
  const params = timeParams(doc.sport, prefs.speeds);
  const durationS = display ? estimateDurationS({ sport: doc.sport, distanceKm: display.distanceKm, ascentM: display.ascentM }, params) : null;
  const changeParams = (p) => setPrefs((pr) => ({ ...pr, speeds: { ...pr.speeds, [doc.sport]: { ...pr.speeds?.[doc.sport], ...p } } }));
  const resetParams = () => setPrefs((pr) => { const speeds = { ...pr.speeds }; delete speeds[doc.sport]; return { ...pr, speeds }; });

  // ── Enregistrer / exporter ──────────────────────────────────────────────────────────────────────────
  const defaultName = `${sportById(doc.sport).label} du ${fmtDay.format(new Date())}`;
  const nameForSave = doc.name.trim() || defaultName;
  const canSave = Boolean(display) && !stale && !status.loading;
  const save = (asCopy) => {
    if (!canSave) return;
    const keep = !asCopy && doc.currentId;
    const rec = makeRecord({ id: keep ? doc.currentId : newId(), name: nameForSave, sport: doc.sport, points: doc.points, loop: doc.loop, result: display, basemap, createdAt: keep ? doc.createdAt : undefined });
    const res = saveRoute(rec);
    if (!res.ok) { setSaveMsg({ ok: false, text: 'Enregistrement impossible : l\'espace de stockage de l\'appareil est plein. Supprime des parcours ou exporte-les en GPX.' }); return; }
    patch({ currentId: rec.id, createdAt: rec.createdAt, name: rec.name });
    setSaveMsg({ ok: true, text: keep ? 'Parcours mis à jour dans « Mes parcours ».' : 'Parcours enregistré dans « Mes parcours ».' });
    onSaved?.(rec);
  };
  const gpx = () => routeToGpx({ name: nameForSave, coordinates: display.coordinates, demo: display.mock });

  const hint = doc.points.length === 0 ? 'Touche la carte pour placer le départ.' : doc.points.length === 1 ? 'Touche encore pour tracer vers un deuxième point.' : '';
  const sel = selected != null && selected < doc.points.length ? selected : null;
  const groups = [
    { id: 'sport', label: 'Sport', value: doc.sport, options: SPORTS.map((s) => ({ id: s.id, label: s.label })), onChange: (v) => patch({ sport: v }) },
    { id: 'loop', label: 'Retour', value: doc.loop, options: LOOPS, onChange: (v) => patch({ loop: v }), inSummary: doc.loop !== 'none' },
    { id: 'basemap', label: 'Fond de carte', value: basemap, options: basemapOptions.map((b) => ({ id: b.id, label: b.label })), onChange: (v) => setPrefs((p) => ({ ...p, basemap: v })) },
    { id: 'overlay', label: 'Couche', value: overlay || 'none', options: [{ id: 'none', label: 'Aucune couche' }, ...OVERLAYS.map((o) => ({ id: o.id, label: o.label }))], onChange: (v) => setPrefs((p) => ({ ...p, overlay: v === 'none' ? null : v })), inSummary: Boolean(overlay) },
  ];
  const gravelOrs = doc.sport === 'gravel' && display?.provider === 'ors';

  return (
    <div className="space-y-3">
      <FilterMenu groups={groups} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[270px]">
          <Segmented options={MODES} value={mode} onChange={setMode} ariaLabel="Prochain segment" />
        </div>
        <div className="ml-auto flex gap-2">
          <IconButton label="Annuler" Icon={Undo2} onClick={undo} disabled={!doc.history.length} />
          <IconButton label="Effacer" Icon={Trash2} onClick={clearAll} disabled={!doc.points.length} />
          <IconButton label="Ma position" Icon={Locate} onClick={locate} />
        </div>
      </div>

      <div className="border border-ink-800 rounded-md overflow-hidden">
        <div className="relative isolate h-[55vh] min-h-[320px] bg-ink-900">
          <RouteBuilderMap
            points={doc.points}
            selected={sel}
            onAdd={addPoint}
            onMove={movePoint}
            onRemove={removePoint}
            onSelect={(i) => setSelected((s) => (s === i ? null : i))}
            line={line}
            cursor={cursor}
            basemap={basemap}
            overlay={overlay}
            fit={doc.fit}
            focus={focus}
            onCenter={(lat, lon) => setCenter((c) => (c && Math.abs(c.lat - lat) < 1e-4 && Math.abs(c.lon - lon) < 1e-4 ? c : { lat, lon }))}
            initialView={initialView.current}
          />
          <div className="pointer-events-none absolute inset-x-0 top-2 z-[500] flex justify-center px-14">
            {sel != null ? (
              <button type="button" onClick={() => removePoint(sel)} className="pointer-events-auto min-h-[44px] px-3 flex items-center gap-2 bg-ink-900 border border-ink-700 rounded-md text-[13px] font-semibold text-ink-50">
                <Trash2 size={16} aria-hidden="true" />Supprimer le point {sel + 1}
              </button>
            ) : hint ? (
              <span className="rounded-md border border-ink-800 bg-ink-900/90 px-2.5 py-1.5 text-center text-[12px] text-ink-100">{hint}</span>
            ) : null}
          </div>
          {status.loading && <span role="status" className="absolute left-2 bottom-2 z-[500] rounded-md border border-ink-800 bg-ink-900/90 px-2.5 py-1.5 text-[12px] text-ink-100">Calcul de l&apos;itinéraire…</span>}
        </div>

        <RouteSummary sport={doc.sport} result={display} params={params} durationS={durationS} stale={stale || status.loading} onChangeParams={changeParams} onResetParams={resetParams} />

        {(display?.warnings?.length > 0 || gravelOrs) && (
          <div className="bg-ink-900 border-t border-dashed border-ink-800 px-3 py-2 space-y-1.5">
            {display.mock && <span className="skew-utr-bg inline-block px-2.5 py-0.5 text-[10px] font-extrabold uppercase italic tracking-wide text-white" style={{ '--skew-bg': '#6E3D25' }}>Démonstration</span>}
            {display.warnings.map((w) => <p key={w} className="text-[12px] leading-snug text-terrain dark:text-terrain-light">{w}</p>)}
            {gravelOrs && <p className="text-[12px] leading-snug text-ink-400">Gravel : OpenRouteService n&apos;a pas de profil gravel, le tracé peut suivre du bitume ou des chemins peu praticables.</p>}
          </div>
        )}
      </div>

      <div aria-live="polite">
        {status.error && <p role="alert" className="text-[13px] leading-snug text-terrain dark:text-terrain-light">{status.error}</p>}
        {notice && <p className="text-[13px] leading-snug text-ink-300">{notice}</p>}
      </div>

      {display && (
        <Section title="Profil d'altitude">
          <ElevationProfile coordinates={display.coordinates} demo={display.mock} onCursor={setCursor} />
          {(display.surfaces || display.slopes) && (
            <div className="space-y-4 border-t border-dashed border-ink-800 pt-3">
              <Distribution title="Surfaces" items={display.surfaces} />
              <Distribution title="Pentes" items={display.slopes} />
            </div>
          )}
        </Section>
      )}

      {display && (
        <Section title="Enregistrer et exporter">
          <label className="block">
            <span className="block text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 mb-1">Nom du parcours</span>
            <input
              value={doc.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder={defaultName}
              maxLength={80}
              className="w-full min-h-[44px] px-3 bg-ink-950 border border-ink-800 rounded-md text-[15px] text-ink-50"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => save(false)} disabled={!canSave} className="min-h-[44px] flex items-center justify-center gap-2 bg-volt-500 text-white text-[13px] font-extrabold uppercase italic tracking-wide disabled:opacity-40">
              <Save size={16} aria-hidden="true" />{doc.currentId ? 'Mettre à jour' : 'Enregistrer'}
            </button>
            <button type="button" onClick={() => downloadFile(gpxFilename(nameForSave), gpx())} disabled={!canSave} className="min-h-[44px] flex items-center justify-center gap-2 border border-ink-700 rounded-md text-[14px] font-semibold text-ink-100 disabled:opacity-40">
              <Download size={16} aria-hidden="true" />Fichier GPX
            </button>
          </div>
          {doc.currentId && (
            <button type="button" onClick={() => save(true)} disabled={!canSave} className="w-full min-h-[44px] text-[13px] font-semibold text-volt-500 disabled:opacity-40">Enregistrer une copie</button>
          )}
          <GarminSend getGpx={gpx} filename={gpxFilename(nameForSave)} disabled={!canSave} />
          {saveMsg && <p role="status" className={`text-[13px] leading-snug ${saveMsg.ok ? 'text-foret dark:text-foret-light' : 'text-terrain dark:text-terrain-light'}`}>{saveMsg.text}</p>}
        </Section>
      )}
    </div>
  );
}
