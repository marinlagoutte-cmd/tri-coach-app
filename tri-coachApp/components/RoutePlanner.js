import React, { useState, useCallback, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { Download, Pencil } from 'lucide-react';
import { geocodeCity, reverseGeocode } from '../lib/weather';
import { aiFetch } from '../lib/aiFetch';
import { buildGPX } from '../lib/gpx';
import { BASEMAPS } from '../lib/mapTiles';
import {
  LOOP_SPORTS, LOOP_SPORT_LIST, WAYPOINT_LOOP_THRESHOLD_KM, ORS_ROUND_TRIP_MAX_KM,
  needsWaypointLoop, routeBoundingBox, scoreLoopCandidates, describeCandidate, estimateDurationMin,
} from '../lib/routePlanning';
import { FilterMenu } from './progress/kit';
import Stat from './ui/Stat';

// Carte Leaflet (départ par clic + tracé) — client-only, comme WeatherRadarMap (accès direct à `window`).
const RoutePlannerMap = dynamic(() => import('./RoutePlannerMap'), {
  ssr: false,
  loading: () => <p className="text-[12px] text-ink-500 animate-pulse text-center py-8">Chargement de la carte…</p>,
});

const LABEL = 'text-[11px] uppercase italic font-semibold tracking-wide text-ink-500';
const FIELD = 'w-full min-h-[44px] bg-ink-950 border border-ink-700 rounded-md px-3 text-base text-ink-50 placeholder:text-ink-600';
const FAMILIARITY_CELL_DEG = 0.002; // valeur par défaut de lib/heatmap/familiarity.js (cellule ≈ 220 m)

// Approximation de la France métropolitaine (le Plan IGN n'y couvre que la France) : une boîte
// englobante, volontairement large ; hors de la boîte (Danemark…), le fond IGN n'est pas proposé.
const inFrance = (p) => Boolean(p) && p.lat >= 41.2 && p.lat <= 51.3 && p.lon >= -5.6 && p.lon <= 9.8;

const fmtKm = (v) => Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const fmtPct = (v) => (Number.isFinite(v) ? `${Math.round(v * 100)} %` : '—');
function fmtDuration(min) {
  if (!Number.isFinite(min)) return '—';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}
// Valeur d'un <input type="datetime-local"> à l'heure LOCALE (toISOString donnerait l'heure UTC).
function localDatetimeValue(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`;
}

/**
 * Familiarité = part du tracé sur des lieux où l'athlète est déjà passé, d'après ses propres
 * fichiers importés dans la carte de chaleur (IndexedDB du navigateur, lib/heatmap/familiarity.js).
 * Calculée ICI, dans le navigateur : le serveur ne reçoit jamais ces traces. Renvoie une fonction
 * `samples -> 0..1`, ou `null` si rien n'est importé / si le module est indisponible.
 */
async function loadFamiliarityScorer(candidates) {
  try {
    const { getVisitedCells, familiarityFraction } = await import('../lib/heatmap/familiarity');
    const [south, west, north, east] = routeBoundingBox(candidates.flatMap((c) => c.points), 0.01);
    const visited = await getVisitedCells({ bounds: { south, west, north, east }, sports: null, cellDeg: FAMILIARITY_CELL_DEG });
    if (!visited?.size) return null;
    return (samples) => familiarityFraction(samples, visited, FAMILIARITY_CELL_DEG);
  } catch {
    return null;
  }
}

/** Une boucle candidate : toute la carte sélectionne le parcours ; actions sous la carte choisie. */
function CandidateCard({ c, rank, selected, onSelect, recommended, windRelevant, sport, speedKmh, onGpx, onEdit }) {
  const durationMin = estimateDurationMin({ sport, distanceKm: c.distanceKm, ascentM: c.ascentM, speedKmh });
  const explanation = selected ? describeCandidate(c, { windRelevant }) : '';
  return (
    <article className={`bg-ink-900 border rounded-md ${selected ? 'border-volt-500' : 'border-ink-800'}`}>
      <button type="button" aria-pressed={selected} onClick={onSelect} className="w-full min-h-[44px] p-3.5 text-left">
        <div className="flex items-center justify-between gap-2">
          <span className={LABEL}>Parcours {rank}</span>
          {recommended && (
            <span className="skew-utr-bg px-2.5 py-0.5 text-[10px] font-extrabold uppercase italic tracking-wide text-white" style={{ '--skew-bg': '#2C73B3' }}>Recommandé</span>
          )}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-x-3 gap-y-3">
          <Stat size="sm" value={`${fmtKm(c.distanceKm)} km`} label="Distance" />
          <Stat size="sm" value={c.ascentM != null ? `+${c.ascentM.toLocaleString('fr-FR')} m` : '—'} label="Dénivelé" />
          <Stat size="sm" value={durationMin != null ? `≈ ${fmtDuration(durationMin)}` : '—'} label="Durée" />
          <Stat size="sm" value={fmtPct(c.familiarity)} label="Déjà parcouru" />
          <Stat size="sm" value={fmtPct(c.osmCoverage)} label="Balisé" />
        </div>
        {windRelevant && c.wind && (
          <p className="mt-3 text-[12px] text-ink-300">
            Vent&nbsp;:{' '}
            <span className="font-semibold text-foret dark:text-foret-light">dos {fmtKm(c.wind.distTailKm)}&nbsp;km</span>
            {' · '}
            <span className="font-semibold text-terrain dark:text-terrain-light">face {fmtKm(c.wind.distHeadKm)}&nbsp;km</span>
            {' · '}travers {fmtKm(c.wind.distCrossKm)}&nbsp;km
          </p>
        )}
      </button>
      {selected && (
        <div className="px-3.5 pb-3.5 space-y-3">
          {explanation && <p className="text-[13px] text-ink-300 leading-snug">{explanation}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={onGpx} className="flex-1 min-h-[44px] flex items-center justify-center gap-2 bg-volt-500 text-white text-[13px] font-extrabold uppercase italic tracking-wide">
              <Download size={16} aria-hidden="true" />GPX
            </button>
            {onEdit && (
              <button type="button" onClick={onEdit} className="flex-[2] min-h-[44px] flex items-center justify-center gap-2 border border-volt-500 rounded-[2px] text-volt-500 text-[13px] font-extrabold uppercase italic tracking-wide">
                <Pencil size={16} aria-hidden="true" />Ouvrir dans l&apos;éditeur
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * Générateur de boucles tous sports (vélo route, gravel, VTT, course à pied, trail) : depuis un
 * point de départ, un sport et une distance, propose des boucles classées. À vélo, le vent est un
 * critère ; la popularité vient des itinéraires balisés OSM et de la « familiarité » (lieux déjà
 * parcourus d'après les fichiers de l'athlète, calculée ici dans le navigateur).
 * Aucune donnée Strava ni IA (Strava API Policy §5.3, §6.2) : voir pages/api/plan-route.js.
 *
 * @param {object} props
 * @param {(coordinates: Array<{lat:number, lon:number, ele:number|null}>, sport: 'road'|'gravel'|'mtb'|'run'|'trail') => void} [props.onEdit]
 *   Optionnelle : si fournie, affiche « Ouvrir dans l'éditeur » sous le parcours choisi.
 */
export default function RoutePlanner({ onEdit }) {
  // --- Sport et fond de carte ---
  const [sport, setSport] = useState('road');
  const [basemap, setBasemap] = useState('osm');
  const cfg = LOOP_SPORTS[sport];

  // --- Point de départ ---
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [start, setStart] = useState(null); // { lat, lon, name }
  const [geoError, setGeoError] = useState('');
  const searchDebounceRef = useRef(null);

  // --- Paramètres ---
  const [distanceKm, setDistanceKm] = useState(cfg.defaultKm);
  const [avgSpeedKmh, setAvgSpeedKmh] = useState(cfg.defaultSpeedKmh);
  const [departure, setDeparture] = useState(() => localDatetimeValue(new Date()));

  // --- Génération ---
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    if (!query.trim() || query.length < 2) {
      setSuggestions([]);
      return undefined;
    }
    searchDebounceRef.current = setTimeout(async () => {
      setSearchLoading(true);
      try {
        setSuggestions(await geocodeCity(query));
      } catch {
        setSuggestions([]);
      } finally {
        setSearchLoading(false);
      }
    }, 350);
    return () => clearTimeout(searchDebounceRef.current);
  }, [query]);

  const useMyLocation = useCallback(() => {
    setGeoError('');
    if (!navigator.geolocation) {
      setGeoError('Géolocalisation non disponible sur cet appareil.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setStart({ lat: pos.coords.latitude, lon: pos.coords.longitude, name: 'Ma position' });
        setQuery('Ma position');
        setSuggestions([]);
      },
      () => setGeoError("Impossible d'accéder à ta position — vérifie les autorisations de localisation."),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }, []);

  const pickSuggestion = useCallback((s) => {
    const name = `${s.name}${s.admin1 ? `, ${s.admin1}` : ''}`;
    setStart({ lat: s.latitude, lon: s.longitude, name });
    setQuery(name);
    setSuggestions([]);
  }, []);

  // Clic (ou glisser-déposer du marqueur) sur la carte : géocodage inverse pour un nom lisible ;
  // en cas d'échec (best-effort), les coordonnées brutes restent utilisables.
  const handleMapSetStart = useCallback(async (lat, lon) => {
    setStart({ lat, lon, name: `${lat.toFixed(3)}, ${lon.toFixed(3)}` });
    setQuery('');
    setSuggestions([]);
    try {
      const place = await reverseGeocode(lat, lon);
      if (place?.name) {
        const name = `${place.name}${place.admin1 && place.admin1 !== place.name ? `, ${place.admin1}` : ''}`;
        setStart({ lat, lon, name });
        setQuery(name);
      }
    } catch {
      // Best-effort.
    }
  }, []);

  // Changer de sport remet distance et vitesse à ses valeurs par défaut et efface les résultats
  // (ils ne valent que pour le sport demandé).
  const changeSport = useCallback((id) => {
    const next = LOOP_SPORTS[id];
    if (!next) return;
    setSport(id);
    setDistanceKm(next.defaultKm);
    setAvgSpeedKmh(next.defaultSpeedKmh);
    setResult(null);
    setError('');
  }, []);

  const handleGenerate = useCallback(async () => {
    if (!start) {
      setError('Choisis un point de départ (recherche une ville ou utilise ta position).');
      return;
    }
    // Filet de sécurité : champ encore vide ou hors bornes (onBlur pas déclenché avant ce clic).
    const km = Number(distanceKm);
    const safeDistanceKm = distanceKm === '' || Number.isNaN(km) ? cfg.defaultKm : Math.min(cfg.maxKm, Math.max(cfg.minKm, km));
    const speed = Number(avgSpeedKmh);
    const safeSpeedKmh = avgSpeedKmh === '' || Number.isNaN(speed) ? cfg.defaultSpeedKmh : Math.min(cfg.speedRange[1], Math.max(cfg.speedRange[0], speed));
    const departureDate = new Date(departure);
    setLoading(true);
    setError('');
    setResult(null);
    try {
      // aiFetch joint le jeton de session (en-tête Authorization) exigé par le garde de la route.
      const res = await aiFetch('/api/plan-route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sport,
          startLat: start.lat,
          startLon: start.lon,
          distanceKm: safeDistanceKm,
          avgSpeedKmh: safeSpeedKmh,
          departure: Number.isNaN(departureDate.getTime()) ? undefined : departureDate.toISOString(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Échec de la génération du parcours (le serveur a mis trop de temps à répondre).');
      // Familiarité (navigateur) + classement : le serveur renvoie les candidats, le client les note.
      const familiarityOf = await loadFamiliarityScorer(data.candidates);
      const ranked = scoreLoopCandidates(data.candidates, { windRelevant: data.windRelevant, familiarityOf });
      setResult({ ...data, ranked, familiarityAvailable: Boolean(familiarityOf), speedKmh: safeSpeedKmh, targetKm: safeDistanceKm });
      setSelectedIndex(0);
    } catch (e) {
      setError(e.message || 'Échec de la génération du parcours.');
    } finally {
      setLoading(false);
    }
  }, [start, sport, cfg, distanceKm, avgSpeedKmh, departure]);

  const ranked = result?.ranked || [];
  const current = ranked[selectedIndex] || null;

  const downloadGpx = useCallback((c) => {
    const gpx = buildGPX(c.points, `Boucle ${cfg.label} ${Math.round(c.distanceKm)} km`);
    const url = URL.createObjectURL(new Blob([gpx], { type: 'application/gpx+xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `boucle-${sport}-${Math.round(c.distanceKm)}km.gpx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [cfg.label, sport]);

  const basemapOptions = BASEMAPS.filter((b) => !b.france || inFrance(start)).map((b) => ({ id: b.id, label: b.label }));
  // Le fond IGN disparaît si le départ sort de France : retour au plan standard.
  const activeBasemap = basemapOptions.some((b) => b.id === basemap) ? basemap : 'osm';
  const overRoundTripCap = needsWaypointLoop(Number(distanceKm));

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className={LABEL}>Sport et fond de carte</p>
        <FilterMenu
          groups={[
            { id: 'sport', label: 'Sport', value: sport, options: LOOP_SPORT_LIST.map((s) => ({ id: s.id, label: s.label })), onChange: changeSport, closeOnSelect: true },
            { id: 'basemap', label: 'Fond de carte', value: activeBasemap, options: basemapOptions, onChange: setBasemap, closeOnSelect: true },
          ]}
        />
      </div>

      {/* `isolate` : les calques de Leaflet (z-index jusqu'à 1000) restent sous le menu déroulant. */}
      <div className="relative isolate rounded-md overflow-hidden border border-ink-800" style={{ height: '320px' }}>
        <RoutePlannerMap
          start={start}
          onSetStart={handleMapSetStart}
          routePoints={current?.points}
          windSamples={result?.windRelevant ? current?.wind?.samples : null}
          basemap={activeBasemap}
        />
      </div>
      <p className="text-[12px] text-ink-500">Touche la carte pour placer le point de départ, ou utilise la recherche ci-dessous.</p>

      {/* --- Formulaire --- */}
      <div className="bg-ink-900 border border-ink-800 rounded-md p-3.5 space-y-3">
        <div className="space-y-1.5 relative">
          <label htmlFor="loop-start" className={LABEL}>Point de départ</label>
          <div className="flex gap-2">
            <input
              id="loop-start"
              type="text"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setStart(null); }}
              placeholder="Rechercher une ville…"
              className={`flex-1 min-w-0 ${FIELD}`}
            />
            <button
              type="button"
              onClick={useMyLocation}
              className="shrink-0 min-h-[44px] px-3 border border-ink-700 rounded-md text-ink-100 text-[12px] font-extrabold uppercase italic tracking-wide"
            >
              Ma position
            </button>
          </div>
          {searchLoading && <p className="text-[12px] text-ink-500">Recherche…</p>}
          {suggestions.length > 0 && (
            <div className="absolute z-20 top-full left-0 right-0 mt-1 bg-ink-900 border border-ink-800 rounded-md overflow-hidden shadow-xl">
              {suggestions.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => pickSuggestion(s)}
                  className="w-full min-h-[44px] text-left px-3 text-[13px] text-ink-100 border-b border-dashed border-ink-800 last:border-0"
                >
                  {s.name}{s.admin1 ? `, ${s.admin1}` : ''} <span className="text-ink-500">({s.country})</span>
                </button>
              ))}
            </div>
          )}
          {geoError && <p className="text-[12px] text-terrain dark:text-terrain-light">{geoError}</p>}
          {start && !suggestions.length && (
            <p className="text-[12px] text-foret dark:text-foret-light">✓ {start.name} ({start.lat.toFixed(3)}, {start.lon.toFixed(3)})</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="loop-distance" className={LABEL}>Distance (km)</label>
            <input
              id="loop-distance"
              type="number"
              inputMode="decimal"
              min={cfg.minKm}
              max={cfg.maxKm}
              value={distanceKm}
              onChange={(e) => {
                // Valeur vide TRANSITOIRE autorisée pendant la frappe (sinon Number('') = 0 colle un « 0 »
                // devant le chiffre suivant) ; recadrée dans les bornes à la sortie du champ (onBlur).
                const raw = e.target.value;
                if (raw === '') { setDistanceKm(''); return; }
                const n = Number(raw);
                if (!Number.isNaN(n)) setDistanceKm(n);
              }}
              onBlur={() => {
                const n = Number(distanceKm);
                setDistanceKm(distanceKm === '' || Number.isNaN(n) ? cfg.defaultKm : Math.min(cfg.maxKm, Math.max(cfg.minKm, n)));
              }}
              className={FIELD}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="loop-speed" className={LABEL}>Vitesse moy. (km/h)</label>
            <input
              id="loop-speed"
              type="number"
              inputMode="decimal"
              min={cfg.speedRange[0]}
              max={cfg.speedRange[1]}
              value={avgSpeedKmh}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw === '') { setAvgSpeedKmh(''); return; }
                const n = Number(raw);
                if (!Number.isNaN(n)) setAvgSpeedKmh(n);
              }}
              onBlur={() => {
                const n = Number(avgSpeedKmh);
                setAvgSpeedKmh(avgSpeedKmh === '' || Number.isNaN(n) ? cfg.defaultSpeedKmh : Math.min(cfg.speedRange[1], Math.max(cfg.speedRange[0], n)));
              }}
              className={FIELD}
            />
          </div>
        </div>
        {overRoundTripCap && (
          <p className="text-[12px] text-ink-400 leading-snug">
            Au-delà de {Math.floor(WAYPOINT_LOOP_THRESHOLD_KM)}&nbsp;km, OpenRouteService ne trace plus de boucle automatique (limite de {ORS_ROUND_TRIP_MAX_KM}&nbsp;km côté service) : le parcours est construit par points de passage autour du départ.
          </p>
        )}

        {cfg.windRelevant && (
          <div className="space-y-1.5">
            <label htmlFor="loop-departure" className={LABEL}>Départ prévu (pour le vent)</label>
            <input id="loop-departure" type="datetime-local" value={departure} onChange={(e) => setDeparture(e.target.value)} className={FIELD} />
          </div>
        )}

        <button
          type="button"
          onClick={handleGenerate}
          disabled={loading || !start}
          className="w-full min-h-[44px] bg-volt-500 text-white text-[13px] font-extrabold uppercase italic tracking-wide disabled:opacity-40"
        >
          {loading ? 'Génération en cours…' : 'Générer les boucles'}
        </button>
        {error && <p role="alert" className="text-[13px] text-terrain dark:text-terrain-light leading-snug">{error}</p>}
      </div>

      {/* --- Résultat : les boucles, la première est la mieux classée --- */}
      {result && ranked.length > 0 && (
        <section className="space-y-3" aria-label="Boucles proposées">
          {result.method === 'waypoints' && (
            <p className="text-[13px] text-ink-300 leading-snug border border-dashed border-ink-700 rounded-md p-3">
              Distance au-delà de la limite d&apos;OpenRouteService pour une boucle automatique ({ORS_ROUND_TRIP_MAX_KM}&nbsp;km demandés au service) : ces parcours sont construits par points de passage autour du départ. Leur forme est moins régulière, et la distance peut s&apos;écarter un peu de la cible.
            </p>
          )}
          {ranked.map((c, i) => (
            <CandidateCard
              key={i}
              c={c}
              rank={i + 1}
              selected={i === selectedIndex}
              recommended={i === 0}
              onSelect={() => setSelectedIndex(i)}
              windRelevant={result.windRelevant}
              sport={result.sport}
              speedKmh={result.speedKmh}
              onGpx={() => downloadGpx(c)}
              onEdit={onEdit ? () => onEdit(c.points, result.sport) : null}
            />
          ))}
          {!result.familiarityAvailable && (
            <p className="text-[12px] text-ink-500 leading-snug">« Déjà parcouru » apparaît dès que tu as importé tes traces dans l&apos;onglet Chaleur : il mesure la part du tracé qui passe là où tu es déjà passé.</p>
          )}
          {result.warnings?.map((w, i) => (
            <p key={i} className="text-[12px] text-terrain dark:text-terrain-light leading-snug">{w}</p>
          ))}
        </section>
      )}
    </div>
  );
}
