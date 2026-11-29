// components/weather/PositionBanner.js — bandeau « À ma position » au-dessus de la carte : une
// phrase de synthèse utile, le graphique pluie + vent de l'horizon choisi (24 h ou 2 h) et la lecture
// de l'étape sélectionnée. La position est gérée par le parent (demandée une seule fois, mémorisée
// dans STORAGE_KEYS.lastLocation comme le widget TodayWeather).
import React, { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { fetchForecastPoints } from '../../lib/forecastFetch';
import { compassFr } from '../../lib/todayWeather';
import { indexAtTime, summarizeForecast, chartAriaLabel, rainClass, fmtNum, stepLabel } from '../../lib/forecast';
import ForecastChart from './ForecastChart';

const GEO_MESSAGE = {
  denied: 'Position refusée : autorise-la dans le navigateur, ou déplace la carte pour voir une autre zone.',
  error: 'Position indisponible sur cet appareil.',
};

export default function PositionBanner({ coords, geoStatus, onLocate, mode, now, cursorT, onCursor }) {
  const [state, setState] = useState({ status: 'idle', steps: [], error: '', mode });

  useEffect(() => {
    if (!coords) { setState({ status: 'idle', steps: [], error: '', mode }); return undefined; }
    const ctrl = new AbortController();
    // « Chargement » seulement si le réseau est réellement sollicité (le cache répond tout de suite).
    const slow = setTimeout(() => setState((s) => ({ ...s, status: 'loading', error: '' })), 250);
    fetchForecastPoints([coords], mode, { signal: ctrl.signal, now })
      .then(({ series }) => setState({ status: 'ok', steps: series[0] || [], error: '', mode }))
      .catch((e) => { if (e.name !== 'AbortError') setState({ status: 'error', steps: [], error: e.message || 'Prévision indisponible.', mode }); })
      .finally(() => clearTimeout(slow));
    return () => { ctrl.abort(); clearTimeout(slow); };
  }, [coords, mode, now]);

  const { status, error } = state;
  const steps = state.mode === mode ? state.steps : []; // pas de données d'un autre horizon pendant le chargement
  const summary = steps.length ? summarizeForecast(steps, mode, now) : null;
  const idx = indexAtTime(steps, cursorT);
  const cur = steps[idx];
  const cls = cur ? rainClass(cur.rate) : null;

  return (
    <section aria-labelledby="meteo-pos-title" className="bg-ink-900 border border-ink-800 rounded-md p-3.5">
      <div className="flex items-center justify-between gap-3">
        <h3 id="meteo-pos-title" className="text-[14px] text-ink-50 flex items-center gap-1.5">
          <MapPin size={15} className="text-volt-500 shrink-0" aria-hidden="true" />
          À ma position
        </h3>
        {coords && (
          <button type="button" onClick={onLocate} disabled={geoStatus === 'loading'} aria-label="Actualiser ma position" className="min-h-[44px] px-1 text-[12px] font-bold text-volt-500 disabled:opacity-50">
            {geoStatus === 'loading' ? 'Localisation…' : 'Actualiser'}
          </button>
        )}
      </div>

      {!coords && (
        <div className="pt-1 pb-0.5">
          <p className="text-[13px] text-ink-300">{GEO_MESSAGE[geoStatus] || 'Autorise ta position (une seule fois) pour voir la pluie et le vent chez toi, heure par heure.'}</p>
          <button type="button" onClick={onLocate} disabled={geoStatus === 'loading'} className="mt-2 w-full min-h-[44px] border border-volt-500 text-volt-500 text-[13px] font-extrabold uppercase italic tracking-wide rounded-sm disabled:opacity-50">
            {geoStatus === 'loading' ? 'Localisation…' : 'Utiliser ma position'}
          </button>
        </div>
      )}

      {coords && !steps.length && status !== 'error' && <p className="text-[13px] text-ink-400 animate-pulse py-6">Chargement de la prévision…</p>}

      {coords && status === 'error' && (
        <div role="alert" className="pt-1">
          <p className="text-[13px] text-rose-400">{error}</p>
        </div>
      )}

      {coords && summary && (
        <div className={status === 'loading' ? 'opacity-70' : ''}>
          <p className="text-[15px] leading-snug font-semibold text-ink-50" aria-live="polite">{summary.rain}</p>
          {summary.wind && <p className="text-[13px] text-ink-300 mt-0.5">{summary.wind}</p>}

          <div className="mt-2">
            <ForecastChart steps={steps} mode={mode} index={idx} onIndexChange={(i) => onCursor(steps[i]?.t ?? null)} ariaLabel={chartAriaLabel(summary, mode)} />
          </div>

          <div className="flex items-center justify-between gap-3 mt-1 text-[11px] text-ink-400">
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-sky-400" aria-hidden="true" />Pluie</span>
              <span className="flex items-center gap-1"><span className="inline-block w-4 h-[2px] bg-volt-500" aria-hidden="true" />Vent</span>
              <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2 border-dashed border-volt-500 opacity-70" aria-hidden="true" />Rafales</span>
            </span>
            <span className="font-mono">{summary.totalMm >= 0.1 ? `Cumul ${fmtNum(summary.totalMm)} mm` : 'Aucune pluie'}</span>
          </div>

          {cur && (
            <p className="mt-2 pt-2 border-t border-dashed border-ink-700 text-[12px] text-ink-300">
              <span className="font-mono font-bold text-ink-50">{stepLabel(cur.t, now)}</span>
              {' · '}
              {cls ? <>{cls.label.toLowerCase()} <span className="font-mono text-ink-50">{fmtNum(cur.rate)} mm/h</span></> : 'sec'}
              {cur.wind != null && (
                <>
                  {' · vent '}
                  {cur.dir != null ? `${compassFr(cur.dir)} ` : ''}
                  <span className="font-mono text-ink-50">{Math.round(cur.wind)} km/h</span>
                  {cur.gust != null && <>, rafales <span className="font-mono text-ink-50">{Math.round(cur.gust)}</span></>}
                </>
              )}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
