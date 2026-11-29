// components/weather/GpxRoutePanel.js — « Parcours GPX » : importe un tracé, le dessine sur la carte
// et calcule l'impact du vent (dos / travers / face) et la pluie le long du parcours à l'heure de
// départ choisie. Logique reprise telle quelle de l'ancien WeatherRadarMap (computeRouteWind,
// tracé et flèches) ; le panneau est replié par défaut, le tracé reste affiché sur la carte.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { parseGPX, sampleRoute } from '../../lib/gpx';
import { fetchWindForPoints, classifyWindImpact, nearestHourIndex, impactColor, IMPACT_LABEL, windArrowDivIcon } from '../../lib/windMap';
import Disclosure from '../ui/Disclosure';

// Valeur d'un <input type="datetime-local"> en heure LOCALE (toISOString donnerait l'heure UTC).
function toLocalInput(ms) {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const FIELD = 'w-full bg-ink-950 border border-ink-800 rounded min-h-[44px] px-2 text-ink-50 font-mono';

export default function GpxRoutePanel({ getMapContext, mapReady, cursorT }) {
  const groupRef = useRef(null);
  const [route, setRoute] = useState(null); // { name, points, totalDistanceKm, elevationGain }
  const [routeWind, setRouteWind] = useState(null); // échantillons enrichis (vent, impact, pluie)
  const [routeSummary, setRouteSummary] = useState(null);
  const [avgSpeed, setAvgSpeed] = useState(28);
  const [departure, setDeparture] = useState(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    return toLocalInput(d.getTime());
  });
  const [gpxError, setGpxError] = useState('');
  const [gpxLoading, setGpxLoading] = useState(false);

  // Calque du tracé : créé quand la carte est prête, retiré au démontage.
  useEffect(() => {
    const ctx = mapReady ? getMapContext() : null;
    if (!ctx) return undefined;
    const group = ctx.L.layerGroup().addTo(ctx.map);
    groupRef.current = group;
    return () => {
      groupRef.current = null;
      try { group.clearLayers(); ctx.map.removeLayer(group); } catch { /* carte déjà détruite */ }
    };
  }, [mapReady, getMapContext]);

  // Échantillons du tracé + vent/impact/pluie à chaque point pour la vitesse et l'heure de départ réglées.
  const computeRouteWind = useCallback(async (parsed) => {
    // Environ 35 flèches sur tout le tracé, jamais moins d'une tous les 300 m.
    const stepKm = Math.max(0.3, parsed.totalDistanceKm / 35);
    const samples = sampleRoute(parsed.points, stepKm);
    const windResults = await fetchWindForPoints(samples.map((s) => ({ lat: s.lat, lon: s.lon })));
    const depDate = new Date(departure);

    let distTail = 0;
    let distHead = 0;
    let distCross = 0;
    let distRain = 0;
    let maxPrecip = 0;
    const RAIN_THRESHOLD_MM = 0.1;
    const enriched = samples.map((s, i) => {
      const hourly = windResults[i]?.hourly;
      const etaHours = s.distKm / Math.max(5, avgSpeed);
      const etaDate = new Date(depDate.getTime() + etaHours * 3600 * 1000);
      const hIdx = hourly?.time ? nearestHourIndex(hourly.time, etaDate) : 0;
      const windSpeed = hourly?.wind_speed_10m?.[hIdx];
      const windDir = hourly?.wind_direction_10m?.[hIdx];
      const precip = hourly?.precipitation?.[hIdx];
      const precipProbability = hourly?.precipitation_probability?.[hIdx];
      const impact = Number.isFinite(windSpeed) && Number.isFinite(windDir) ? classifyWindImpact(windDir, windSpeed, s.heading) : null;

      const next = samples[i + 1];
      const segKm = next ? next.distKm - s.distKm : 0;
      if (impact) {
        if (impact.type === 'tail') distTail += segKm;
        else if (impact.type === 'head') distHead += segKm;
        else distCross += segKm;
      }
      if (Number.isFinite(precip) && precip >= RAIN_THRESHOLD_MM) {
        distRain += segKm;
        maxPrecip = Math.max(maxPrecip, precip);
      }
      return { ...s, eta: etaDate, windSpeed, windDir, precip, precipProbability, impact };
    });

    setRouteWind(enriched);
    setRouteSummary({ distTail, distHead, distCross, distRain, maxPrecip, totalKm: parsed.totalDistanceKm });
  }, [avgSpeed, departure]);

  const handleGpxFile = useCallback(async (file) => {
    if (!file) return;
    setGpxError('');
    setGpxLoading(true);
    try {
      const parsed = parseGPX(await file.text());
      setRoute(parsed);
      await computeRouteWind(parsed);
      const ctx = getMapContext();
      if (ctx) ctx.map.fitBounds(ctx.L.latLngBounds(parsed.points.map((p) => [p.lat, p.lon])), { padding: [24, 24] });
    } catch (e) {
      setGpxError(e.message || 'Erreur lors de la lecture du fichier GPX.');
      setRoute(null);
      setRouteWind(null);
      setRouteSummary(null);
    } finally {
      setGpxLoading(false);
    }
  }, [computeRouteWind, getMapContext]);

  // Redessine le tracé + les flèches de vent du parcours.
  useEffect(() => {
    const ctx = getMapContext();
    const group = groupRef.current;
    if (!ctx || !group) return;
    const { L } = ctx;
    group.clearLayers();
    if (!route) return;

    L.polyline(route.points.map((p) => [p.lat, p.lon]), { color: '#307BBF', weight: 4, opacity: 0.9 }).addTo(group);

    if (routeWind?.length) {
      const start = routeWind[0];
      const end = routeWind[routeWind.length - 1];
      L.circleMarker([start.lat, start.lon], { radius: 6, color: '#34D399', fillColor: '#34D399', fillOpacity: 1 }).bindTooltip('Départ').addTo(group);
      L.circleMarker([end.lat, end.lon], { radius: 6, color: '#FF4D80', fillColor: '#FF4D80', fillOpacity: 1 }).bindTooltip('Arrivée').addTo(group);

      routeWind.forEach((s) => {
        if (!s.impact) return;
        const hasRain = Number.isFinite(s.precip) && s.precip >= 0.1;
        const icon = windArrowDivIcon(L, { angleTowards: (s.windDir + 180) % 360, color: impactColor(s.impact.type), size: 24, ring: true, rain: hasRain });
        const rainLine = hasRain ? `<br/>Pluie ${s.precip.toFixed(1)}mm/h${Number.isFinite(s.precipProbability) ? ` (${s.precipProbability}%)` : ''}` : '';
        L.marker([s.lat, s.lon], { icon })
          .bindTooltip(
            `${IMPACT_LABEL[s.impact.type]} · ${Math.round(s.windSpeed)} km/h · km ${s.distKm.toFixed(1)}<br/>ETA ${s.eta.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}${rainLine}`,
            { direction: 'top' }
          )
          .addTo(group);
      });
    }
  }, [route, routeWind, getMapContext, mapReady]);

  const recompute = async () => {
    setGpxLoading(true);
    try { await computeRouteWind(route); } finally { setGpxLoading(false); }
  };

  return (
    <div className="bg-ink-900 border border-ink-800 rounded-md px-3.5">
      <Disclosure title="Parcours GPX · vent sur ton parcours" bodyClassName="pb-3.5 space-y-3">
        <p className="text-[12px] text-ink-400">Importe un tracé : le vent (dos, travers, face) et la pluie sont calculés point par point à ton heure de départ (prévision horaire sur 24 h).</p>

        <div className="flex flex-wrap gap-2 items-end">
          <label className="flex-1 min-w-[160px]">
            <span className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 block mb-1">Fichier GPX</span>
            <input
              type="file"
              accept=".gpx"
              onChange={(e) => handleGpxFile(e.target.files?.[0])}
              className="text-[12px] text-ink-300 w-full file:mr-2 file:min-h-[44px] file:px-3 file:rounded file:border-0 file:bg-volt-500/20 file:text-volt-400 file:text-[12px] file:font-bold"
            />
          </label>
          <label className="w-24">
            <span className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 block mb-1">Km/h</span>
            <input type="number" min={5} max={60} value={avgSpeed} onChange={(e) => setAvgSpeed(Number(e.target.value) || 28)} className={FIELD} />
          </label>
          <label className="flex-1 min-w-[170px]">
            <span className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 block mb-1">Départ</span>
            <input type="datetime-local" value={departure} onChange={(e) => setDeparture(e.target.value)} className={FIELD} />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setDeparture(toLocalInput(cursorT ?? Date.now()))}
            className="min-h-[44px] px-3 text-[12px] font-bold text-volt-400 border border-volt-500/40 rounded-sm"
          >
            Partir à l'heure du curseur
          </button>
          {route && (
            <button type="button" onClick={recompute} className="min-h-[44px] px-3 text-[12px] font-bold text-volt-400 border border-volt-500/40 rounded-sm">
              Recalculer le vent
            </button>
          )}
        </div>

        {gpxLoading && <p className="text-[12px] text-ink-500 animate-pulse">Analyse du parcours et du vent…</p>}
        {gpxError && <p role="alert" className="text-[12px] text-rose-400 border border-rose-500/30 bg-rose-500/10 p-2 rounded">{gpxError}</p>}

        {route && routeSummary && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[12px] font-mono text-ink-400">
              <span className="text-ink-50 font-bold truncate max-w-[55%]">{route.name}</span>
              <span>{route.totalDistanceKm.toFixed(1)} km · D+ {route.elevationGain} m</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded py-1.5">
                <div className="text-[11px] text-emerald-400 font-bold">Vent de dos</div>
                <div className="text-[13px] font-mono text-ink-50">{routeSummary.distTail.toFixed(1)} km</div>
              </div>
              <div className="bg-amber-500/10 border border-amber-500/30 rounded py-1.5">
                <div className="text-[11px] text-amber-400 font-bold">Travers</div>
                <div className="text-[13px] font-mono text-ink-50">{routeSummary.distCross.toFixed(1)} km</div>
              </div>
              <div className="bg-rose-500/10 border border-rose-500/30 rounded py-1.5">
                <div className="text-[11px] text-rose-400 font-bold">Vent de face</div>
                <div className="text-[13px] font-mono text-ink-50">{routeSummary.distHead.toFixed(1)} km</div>
              </div>
            </div>
            {routeSummary.distRain > 0 ? (
              <div className="bg-sky-500/10 border border-sky-500/30 rounded py-1.5 text-center">
                <div className="text-[11px] text-sky-400 font-bold">Sous la pluie (&gt; 0,1 mm/h prévu)</div>
                <div className="text-[13px] font-mono text-ink-50">{routeSummary.distRain.toFixed(1)} km · jusqu'à {routeSummary.maxPrecip.toFixed(1)} mm/h</div>
              </div>
            ) : (
              <div className="bg-ink-950 border border-ink-800 rounded py-1.5 text-center text-[12px] text-ink-500">Aucune pluie prévue sur ce créneau de départ</div>
            )}
          </div>
        )}
      </Disclosure>
    </div>
  );
}
