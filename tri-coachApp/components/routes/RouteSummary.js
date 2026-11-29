// components/routes/RouteSummary.js — barre de résumé collée sous la carte : distance, D+, D−, temps estimé.
// Le temps vient des paramètres affichés juste dessous (vitesse ou allure, vitesse de montée) : aucune valeur cachée.
import { useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import Stat from '../ui/Stat';
import { sportById, formatDuration, formatPace, DEFAULT_TIME_PARAMS } from '../../lib/routes/sports';

const fr = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

// Champ numérique à brouillon local : on peut effacer et retaper ; la valeur n'est transmise que si elle est valide.
function NumberField({ id, label, value, min, max, step = 1, onCommit }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  return (
    <label htmlFor={id} className="flex-1 min-w-[96px] block">
      <span className="block text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 mb-1">{label}</span>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(n) && n >= min && n <= max) onCommit(n);
        }}
        onBlur={() => setDraft(String(value))}
        className="w-full min-h-[44px] px-3 bg-ink-950 border border-ink-800 rounded-md text-[15px] font-technor font-bold text-ink-50 tabular-nums"
      />
    </label>
  );
}

export default function RouteSummary({ sport, result, params, durationS, onChangeParams, onResetParams, stale }) {
  const [open, setOpen] = useState(false);
  const sp = sportById(sport);
  const isBike = sp?.kind === 'bike';
  const m = Math.floor((params.paceSecPerKm || 0) / 60);
  const s = Math.round((params.paceSecPerKm || 0) - m * 60);
  const hypothesis = isBike
    ? `${fr(params.speedKmh, params.speedKmh % 1 ? 1 : 0)} km/h de moyenne`
    : `${formatPace(params.paceSecPerKm)}/km${params.climbMPerH ? ` + montée à ${fr(params.climbMPerH)} m/h` : ''}`;
  const customised = JSON.stringify(params) !== JSON.stringify(DEFAULT_TIME_PARAMS[sport]);
  return (
    <div className="border-t border-ink-800 bg-ink-900 px-3 pt-3 pb-1.5">
      <div className={`grid grid-cols-4 gap-2 ${stale ? 'opacity-60' : ''}`} aria-busy={stale}>
        <Stat value={result ? fr(result.distanceKm, 1) : '—'} label="Distance km" />
        <Stat value={Number.isFinite(result?.ascentM) ? fr(result.ascentM) : '—'} label="D+ m" />
        <Stat value={Number.isFinite(result?.descentM) ? fr(result.descentM) : '—'} label="D− m" />
        <Stat value={formatDuration(durationS)} label="Temps" />
      </div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="mt-1 w-full min-h-[44px] flex items-center justify-between gap-2 text-left text-[12px] text-ink-300"
      >
        <span className="min-w-0 truncate">Temps estimé à {hypothesis}</span>
        <span className="shrink-0 flex items-center gap-1 font-semibold text-volt-500"><SlidersHorizontal size={15} aria-hidden="true" />{open ? 'Fermer' : 'Régler'}</span>
      </button>
      {open && (
        <div className="pb-2 space-y-2.5">
          <div className="flex flex-wrap gap-2.5">
            {isBike ? (
              <NumberField id="rb-speed" label="Vitesse moyenne (km/h)" value={params.speedKmh} min={5} max={60} step={0.5} onCommit={(v) => onChangeParams({ speedKmh: v })} />
            ) : (
              <>
                <NumberField id="rb-pace-min" label="Allure : min/km" value={m} min={2} max={20} onCommit={(v) => onChangeParams({ paceSecPerKm: v * 60 + s })} />
                <NumberField id="rb-pace-sec" label="et secondes" value={s} min={0} max={59} onCommit={(v) => onChangeParams({ paceSecPerKm: m * 60 + v })} />
                {params.climbMPerH ? <NumberField id="rb-climb" label="Montée (m de D+/h)" value={params.climbMPerH} min={200} max={2000} step={50} onCommit={(v) => onChangeParams({ climbMPerH: v })} /> : null}
              </>
            )}
          </div>
          <p className="text-[12px] text-ink-400 leading-snug">
            {isBike ? 'Vitesse moyenne montées comprises : le D+ ne s\'ajoute pas au temps.' : params.climbMPerH ? 'Temps = distance × allure + D+ ÷ vitesse de montée.' : 'Temps = distance × allure, sans correction du dénivelé.'}
          </p>
          {customised && <button type="button" onClick={onResetParams} className="min-h-[44px] text-[12px] font-semibold text-volt-500">Remettre les repères d&apos;origine</button>}
        </div>
      )}
    </div>
  );
}
