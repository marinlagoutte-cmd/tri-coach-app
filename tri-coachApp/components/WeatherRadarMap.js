// components/WeatherRadarMap.js — vue UNIQUE « Vent & pluie » : un seul horizon (24 h par pas d'1 h, ou
// 2 h par pas de 15 min), un seul curseur de temps, un seul calque combiné (nappe de pluie lissée +
// flèches de vent du même instant), une seule légende. Données : Open-Meteo (AROME HD / ICON-D2),
// voir lib/forecast.js (calculs) et lib/forecastFetch.js (réseau + cache). Au-dessus de la carte,
// le bandeau « À ma position » (components/weather/PositionBanner.js) ; en dessous, le panneau
// replié « Parcours GPX » (components/weather/GpxRoutePanel.js).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import { DARK_TILES, TILES_ATTRIBUTION, CARTO_KEY_CONFIGURED } from '../lib/mapTiles';
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../lib/storage';
import { MODES, DEFAULT_MODE, buildLattice, latticePoints, latticeKey, rasterizeRain, indexAtTime, stepLabel, trimPast } from '../lib/forecast';
import { fetchForecastPoints } from '../lib/forecastFetch';
import { Seg } from './FuelUi';
import PositionBanner from './weather/PositionBanner';
import GpxRoutePanel from './weather/GpxRoutePanel';
import Legend from './weather/Legend';

const FRANCE_VIEW = { center: [46.6, 2.3], zoom: 6 };
const RASTER_SIZE = 112; // pixels de la trame de pluie (agrandie et lissée par le canvas)
const CLOCK_MS = 60e3; // l'« instant présent » avance chaque minute (affichage seulement)
// La grille (jusqu'à ~100 points = ~100 appels au quota gratuit de 10 000/jour) n'est redemandée au réseau
// qu'après 30 min, ou quand la zone, l'horizon ou « Réessayer » le demandent : une page laissée ouverte reste dans le quota.
const GRID_TTL_MS = 30 * 60e3;
const MODE_OPTIONS = [{ id: '24h', label: '24 h' }, { id: '2h', label: '2 h' }];

function readView(map) {
  const b = map.getBounds();
  return { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
}

// Flèche de vent (même tracé que windArrowDivIcon) dessinée sur le canvas.
function drawArrow(ctx, x, y, towardsDeg, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((towardsDeg * Math.PI) / 180);
  ctx.scale(size / 24, size / 24);
  ctx.translate(-12, -12);
  ctx.beginPath();
  ctx.moveTo(12, 1.5);
  ctx.lineTo(19, 15);
  ctx.lineTo(12, 11);
  ctx.lineTo(5, 15);
  ctx.closePath();
  ctx.fillStyle = '#F5F1EA';
  ctx.strokeStyle = 'rgba(11,12,13,0.9)';
  ctx.lineWidth = 1.4;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export default function WeatherRadarMap() {
  const mapElRef = useRef(null);
  const canvasRef = useRef(null);
  const mapRef = useRef(null);
  const LRef = useRef(null);
  const drawNowRef = useRef(() => {});
  const rafRef = useRef(0);
  const rasterCacheRef = useRef({ grid: null, byTime: new Map() });
  const lastGridAtRef = useRef(0);
  const coordsRef = useRef(null);

  const [mapReady, setMapReady] = useState(false);
  const [mode, setMode] = useState(DEFAULT_MODE);
  const [cursorT, setCursorT] = useState(null); // instant choisi (null = premier pas) : commun à la carte et au bandeau
  const [playing, setPlaying] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const [gridTick, setGridTick] = useState(0); // +1 = redemander la grille au réseau (périodique ou « Réessayer »)
  const [view, setView] = useState(null);
  const [grid, setGrid] = useState(null); // { mode, lattice, series, models }
  const [gridLoading, setGridLoading] = useState(false);
  const [gridError, setGridError] = useState('');
  const [coords, setCoords] = useState(() => {
    const saved = loadFromStorage(STORAGE_KEYS.lastLocation, null);
    return saved?.lat && saved?.lon ? saved : null;
  });
  const [geoStatus, setGeoStatus] = useState('idle'); // idle | loading | denied | error
  coordsRef.current = coords;

  // Redessin regroupé sur la prochaine image ; il exécute toujours la version la plus récente du dessin.
  const scheduleDraw = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      drawNowRef.current();
    });
  }, []);

  const getMapContext = useCallback(() => (mapRef.current && LRef.current ? { L: LRef.current, map: mapRef.current } : null), []);

  // -------------------------------------------------------------------------------------------
  // Carte Leaflet (une seule fois, côté client) — aucune géolocalisation automatique ici : la
  // position n'est demandée que par le bouton du bandeau, puis mémorisée.
  // -------------------------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    let debounce = null;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !mapElRef.current || mapRef.current) return;
      LRef.current = L;
      const start = coordsRef.current ? { center: [coordsRef.current.lat, coordsRef.current.lon], zoom: 10 } : FRANCE_VIEW;
      const map = L.map(mapElRef.current, { ...start, zoomControl: true, attributionControl: true });
      L.tileLayer(DARK_TILES, { attribution: TILES_ATTRIBUTION, maxZoom: 19, subdomains: 'abcd' }).addTo(map);
      mapRef.current = map;
      // Pendant un geste : on redessine à chaque image ; à l'arrêt : on recalcule la grille (anti-rebond).
      map.on('move zoom', scheduleDraw);
      map.on('moveend', () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => { if (mapRef.current === map) setView(readView(map)); }, 350);
      });
      setView(readView(map));
      setMapReady(true);
    })();
    return () => {
      cancelled = true;
      clearTimeout(debounce);
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      setMapReady(false); // les calques qui dépendent de la carte (position, GPX) se recréent avec la suivante
      const map = mapRef.current;
      mapRef.current = null;
      if (map) {
        map.off();
        map.stop?.();
        map.remove();
      }
    };
  }, []);

  // Pastille « ma position » sur la carte.
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    if (!L || !map || !mapReady || !coords) return undefined;
    const marker = L.circleMarker([coords.lat, coords.lon], { radius: 7, color: '#FFFFFF', weight: 2, fillColor: '#307BBF', fillOpacity: 1, interactive: false }).addTo(map);
    return () => { try { map.removeLayer(marker); } catch { /* carte déjà détruite */ } };
  }, [coords, mapReady]);

  // -------------------------------------------------------------------------------------------
  // Position : demandée une seule fois (geste explicite), arrondie à ~1 km et mémorisée comme TodayWeather.
  // -------------------------------------------------------------------------------------------
  const locate = useCallback(() => {
    if (!navigator?.geolocation) { setGeoStatus('error'); return; }
    setGeoStatus('loading');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = { lat: Math.round(pos.coords.latitude * 100) / 100, lon: Math.round(pos.coords.longitude * 100) / 100 };
        saveToStorage(STORAGE_KEYS.lastLocation, c);
        setCoords(c);
        setGeoStatus('idle');
        const map = mapRef.current;
        if (map) map.setView([c.lat, c.lon], Math.max(map.getZoom(), 10));
      },
      () => setGeoStatus('denied'),
      { timeout: 10000, maximumAge: 3600000 }
    );
  }, []);

  // -------------------------------------------------------------------------------------------
  // Horloge : l'instant présent avance chaque minute tant que la page est visible ; si la grille a plus
  // de 30 min, on la redemande (une seule fois, au retour sur la page ou à la minute suivante).
  // -------------------------------------------------------------------------------------------
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      setClock(now);
      if (now - lastGridAtRef.current >= GRID_TTL_MS) setGridTick((t) => t + 1);
    };
    const id = setInterval(tick, CLOCK_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, []);

  // -------------------------------------------------------------------------------------------
  // Grille de prévision sur la zone visible
  // -------------------------------------------------------------------------------------------
  const lattice = useMemo(() => (view ? buildLattice(view, MODES[mode]) : null), [view, mode]);
  const lKey = lattice ? latticeKey(lattice, mode) : null;

  useEffect(() => {
    if (!lattice) return undefined;
    const ctrl = new AbortController();
    // Le message de chargement n'apparaît que si le réseau est vraiment sollicité (le cache répond aussitôt).
    const slow = setTimeout(() => setGridLoading(true), 250);
    setGridError('');
    const nowMs = Date.now();
    lastGridAtRef.current = nowMs;
    fetchForecastPoints(latticePoints(lattice), mode, { signal: ctrl.signal, now: nowMs, ttlMs: GRID_TTL_MS })
      .then(({ series, models }) => setGrid({ mode, lattice, series, models }))
      .catch((e) => { if (e.name !== 'AbortError') setGridError(e.message || 'Prévision indisponible pour cette zone.'); })
      .finally(() => { clearTimeout(slow); if (!ctrl.signal.aborted) setGridLoading(false); });
    return () => { ctrl.abort(); clearTimeout(slow); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lKey, gridTick]);

  // Ce qui est affiché : la grille de l'horizon courant, sans les étapes déjà passées.
  const shown = useMemo(() => {
    if (!grid || grid.mode !== mode) return null;
    const series = grid.series.map((s) => trimPast(s, clock));
    return series.some((s) => s.length) ? { grid, series } : null;
  }, [grid, mode, clock]);
  const axis = shown ? shown.series.find((s) => s.length) : null;
  const index = axis ? indexAtTime(axis, cursorT) : 0;

  // -------------------------------------------------------------------------------------------
  // Dessin : nappe de pluie lissée + flèches de vent, sur un canvas posé sur la carte
  // -------------------------------------------------------------------------------------------
  drawNowRef.current = () => {
    const map = mapRef.current;
    const canvas = canvasRef.current;
    if (!map || !canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const size = map.getSize();
    if (canvas.width !== Math.round(size.x * dpr) || canvas.height !== Math.round(size.y * dpr)) {
      canvas.width = Math.round(size.x * dpr);
      canvas.height = Math.round(size.y * dpr);
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    if (!shown) return;

    const lat = shown.grid.lattice;
    const { series } = shown;
    const nLon = lat.lons.length;
    const nLat = lat.lats.length;

    // Pluie : trame lissée de l'étape courante, posée sur l'emprise de la grille.
    const cache = rasterCacheRef.current;
    if (cache.grid !== shown.grid) { cache.grid = shown.grid; cache.byTime = new Map(); }
    const stepT = axis[index].t;
    let off = cache.byTime.get(stepT);
    if (!off) {
      const values = series.map((s) => s[index]?.rate ?? 0);
      const r = rasterizeRain({ values, lats: lat.lats, lons: lat.lons, width: RASTER_SIZE, height: RASTER_SIZE });
      off = r.any ? document.createElement('canvas') : 'none';
      if (r.any) {
        off.width = RASTER_SIZE;
        off.height = RASTER_SIZE;
        off.getContext('2d').putImageData(new ImageData(r.data, RASTER_SIZE, RASTER_SIZE), 0, 0);
      }
      cache.byTime.set(stepT, off);
    }
    if (off !== 'none') {
      const nw = map.latLngToContainerPoint([lat.lats[nLat - 1], lat.lons[0]]);
      const se = map.latLngToContainerPoint([lat.lats[0], lat.lons[nLon - 1]]);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(off, nw.x, nw.y, se.x - nw.x, se.y - nw.y);
    }

    // Vent : une flèche par nœud (un sur k si la carte est dense), chiffre en km/h si la place le permet.
    const a = map.latLngToContainerPoint([lat.lats[0], lat.lons[0]]);
    const b = map.latLngToContainerPoint([lat.lats[0], lat.lons[Math.min(1, nLon - 1)]]);
    const c = map.latLngToContainerPoint([lat.lats[Math.min(1, nLat - 1)], lat.lons[0]]);
    const spacing = Math.max(1, Math.min(Math.abs(b.x - a.x) || 1e9, Math.abs(c.y - a.y) || 1e9));
    const stride = Math.max(1, Math.ceil(34 / spacing));
    const labels = spacing * stride >= 46;
    ctx.font = '700 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (let i = 0; i < nLat; i += stride) {
      for (let j = 0; j < nLon; j += stride) {
        const step = series[i * nLon + j]?.[index];
        if (!step || step.wind == null || step.dir == null) continue;
        const p = map.latLngToContainerPoint([lat.lats[i], lat.lons[j]]);
        if (p.x < 14 || p.y < 14 || p.x > size.x - 14 || p.y > size.y - 14) continue; // pas de flèche sur le bord
        if (p.x < 58 && p.y < 100) continue; // ni sous les boutons de zoom
        const px = Math.min(34, Math.max(15, 13 + step.wind * 0.5));
        drawArrow(ctx, p.x, p.y, (step.dir + 180) % 360, px);
        if (labels) {
          const txt = String(Math.round(step.wind));
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(11,12,13,0.85)';
          ctx.strokeText(txt, p.x, p.y + px / 2 + 11);
          ctx.fillStyle = '#F5F1EA';
          ctx.fillText(txt, p.x, p.y + px / 2 + 11);
        }
      }
    }
  };
  useEffect(() => { scheduleDraw(); }, [shown, index, mapReady, scheduleDraw]);

  // -------------------------------------------------------------------------------------------
  // Lecture automatique du curseur (pas à pas, en boucle)
  // -------------------------------------------------------------------------------------------
  useEffect(() => {
    if (!playing || !axis || axis.length < 2) return undefined;
    const id = setInterval(() => {
      setCursorT((cur) => axis[(indexAtTime(axis, cur) + 1) % axis.length].t);
    }, MODES[mode].stepMin === 15 ? 600 : 800);
    return () => clearInterval(id);
  }, [playing, axis, mode]);

  const changeMode = (next) => {
    setMode(next);
    setCursorT(null);
    setPlaying(false);
  };
  const retry = () => { setGridError(''); setClock(Date.now()); };

  const modelLine = shown?.grid.models?.length ? shown.grid.models.map((m) => m.label).join(' + ') : '';
  const interpolated = mode === '2h' && shown?.grid.models?.some((m) => !m.id);

  return (
    <div className="space-y-3">
      <Seg options={MODE_OPTIONS} value={mode} onChange={changeMode} ariaLabel="Horizon de la prévision" />

      <PositionBanner coords={coords} geoStatus={geoStatus} onLocate={locate} mode={mode} now={clock} cursorT={cursorT} onCursor={setCursorT} />

      <section aria-label="Carte du vent et de la pluie" className="bg-ink-900 border border-ink-800 rounded-md overflow-hidden">
        <div className="relative" style={{ height: 'clamp(300px, 52vh, 460px)' }}>
          <div ref={mapElRef} className="absolute inset-0 z-0" />
          <canvas ref={canvasRef} className="absolute inset-0 z-[10] pointer-events-none" aria-hidden="true" />
          {!mapReady && <div className="absolute inset-0 flex items-center justify-center bg-ink-950 text-[13px] text-ink-500 animate-pulse">Chargement de la carte…</div>}
          {gridLoading && <div className="absolute left-2 top-2 z-[20] px-2 py-1 rounded bg-ink-950/85 text-[11px] text-ink-300 animate-pulse">Chargement de la prévision…</div>}
        </div>

        <div className="p-3.5 space-y-3">
          {/* Un seul curseur de temps pour le vent ET la pluie */}
          <div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                disabled={!axis}
                aria-label={playing ? 'Pause' : 'Lecture'}
                className="w-[44px] h-[44px] shrink-0 rounded bg-ink-800 text-ink-50 flex items-center justify-center disabled:opacity-40"
              >
                {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
              </button>
              <input
                type="range"
                min={0}
                max={Math.max(0, (axis?.length || 1) - 1)}
                step={1}
                value={index}
                onChange={(e) => { setPlaying(false); setCursorT(axis?.[Number(e.target.value)]?.t ?? null); }}
                aria-label={`Instant de la prévision (vent et pluie), pas de ${MODES[mode].stepMin === 15 ? '15 minutes' : '1 heure'}`}
                aria-valuetext={axis ? stepLabel(axis[index].t, clock) : undefined}
                disabled={!axis}
                className="flex-1 min-w-0 h-[44px]"
              />
            </div>
            <p className="text-center text-[13px] font-mono text-ink-100 mt-1" aria-live="polite">
              {axis ? stepLabel(axis[index].t, clock) : gridError ? '—' : 'Déplace la carte pour charger la zone'}
            </p>
          </div>

          {gridError && (
            <div role="alert" className="flex items-center justify-between gap-3 border border-rose-500/30 bg-rose-500/10 rounded px-3 py-2">
              <p className="text-[12px] text-rose-400">{gridError}</p>
              <button type="button" onClick={retry} className="min-h-[44px] px-2 shrink-0 text-[12px] font-extrabold uppercase italic text-rose-400">Réessayer</button>
            </div>
          )}

          <Legend />
        </div>
      </section>

      {!CARTO_KEY_CONFIGURED && (
        <p className="text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded p-2 leading-relaxed">
          Fond de carte affiché avec un filigrane "API KEY REQUIRED" : CARTO exige désormais une clé gratuite pour ses tuiles. Voir CARTO_SETUP.md pour la créer
          (2 min) et l'ajouter en variable d'environnement <code>NEXT_PUBLIC_CARTO_API_KEY</code>. Les données vent/pluie (Open-Meteo) ne sont pas concernées.
        </p>
      )}

      <p className="text-[11px] leading-snug text-ink-500 text-center px-2">
        {modelLine
          ? `Prévision ${mode === '2h' ? 'au pas de 15 min' : 'horaire'} : ${modelLine}, via Open-Meteo.${interpolated ? " Hors Europe centrale, les 15 min sont interpolées depuis l'horaire." : ''} La pluie est le cumul de la période qui précède l'heure affichée.`
          : 'Prévision pluie et vent : Open-Meteo (Météo-France AROME HD en France, DWD ICON-D2 en Europe centrale et du Nord).'}
      </p>

      <GpxRoutePanel getMapContext={getMapContext} mapReady={mapReady} cursorT={cursorT ?? axis?.[0]?.t ?? null} />
    </div>
  );
}
