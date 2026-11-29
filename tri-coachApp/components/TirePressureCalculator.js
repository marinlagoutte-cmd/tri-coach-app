import React, { useMemo, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../lib/storage';
import {
  computeTirePressure,
  SURFACE_OPTIONS,
  TIRE_TYPE_OPTIONS,
  WEATHER_OPTIONS,
  CARCASS_OPTIONS,
  LOAD_DISTRIBUTION_OPTIONS,
  PRIORITY_OPTIONS,
  HOOKLESS_MAX_BAR,
} from '../lib/tirePressure';
import { RIMS } from '../lib/tireCatalog';
import { tireById, rimById, tireModels, groupBy, inputsFromSetup, fitWarnings, AEROAD_SETUP } from '../lib/tirePicker';

const TIRE_MODELS = tireModels();
const RIM_GROUPS = groupBy(RIMS, (r) => r.brand);
const TIRE_GROUPS = groupBy(TIRE_MODELS, (m) => m.brand);
const modelOf = (tireId) => TIRE_MODELS.find((m) => m.widths.some((w) => w.id === tireId)) || null;

const DEFAULT_INPUTS = {
  systemWeightKg: 75,
  tireWidthMm: 28,
  surface: 'smooth',
  tireType: 'tubeless',
  weather: 'dry',
  rimInternalWidthMm: 21,
  carcass: 'standard',
  priority: 'balanced',
  loadDistribution: 'neutral',
  knownMaxBar: '',
  hookless: false,
  // Matériel choisi dans le catalogue (lib/tireCatalog.js) : remplit tout seul largeur réelle, type, carcasse, hookless et pression max.
  rimId: '',
  frontTireId: '',
  rearDifferent: false,
  rearTireId: '',
  rearTireWidthMm: null,
  rearKnownMaxBar: null,
};

/** Recalcule les entrées déduites du matériel (jante + pneu avant + pneu arrière éventuel) ; sans pneu choisi, rien n'est touché. */
function applySetup(prev, changes) {
  const next = { ...prev, ...changes };
  const rim = rimById(next.rimId);
  const front = tireById(next.frontTireId);
  const patch = {};
  if (rim) {
    if (rim.hookless !== null && rim.hookless !== undefined) patch.hookless = Boolean(rim.hookless);
    if (rim.internalMm) patch.rimInternalWidthMm = rim.internalMm;
  }
  if (front) {
    const f = inputsFromSetup(front, rim);
    Object.assign(patch, { tireWidthMm: f.tireWidthMm, tireType: f.tireType, carcass: f.carcass, knownMaxBar: f.maxBar ?? '' });
  }
  const rear = next.rearDifferent ? tireById(next.rearTireId) : null;
  if (rear) {
    const r = inputsFromSetup(rear, rim);
    Object.assign(patch, { rearTireWidthMm: r.tireWidthMm, rearKnownMaxBar: r.maxBar });
  } else {
    Object.assign(patch, { rearTireWidthMm: null, rearKnownMaxBar: null });
  }
  return { ...next, ...patch };
}

function Slider({ label, value, unit, min, max, step, onChange }) {
  return (
    <div>
      <label className="text-xs text-ink-400 block mb-1">
        {label} : <strong className="text-volt-400 font-mono">{value} {unit}</strong>
      </label>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-volt-500 cursor-pointer"
      />
    </div>
  );
}

function Select({ label, value, onChange, options, renderLabel }) {
  return (
    <div>
      <label className="text-xs text-ink-400 block mb-1">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-ink-950 border border-ink-800 rounded-xl p-2.5 text-xs text-ink-50"
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>{renderLabel(opt)}</option>
        ))}
      </select>
    </div>
  );
}

function ResultCard({ label, result, range }) {
  return (
    <div className="bg-ink-950 border border-ink-800 rounded-xl p-3 flex-1 min-w-0">
      <div className="text-[11px] text-ink-500 tracking-widest mb-1">{label}</div>
      <div className="text-2xl font-bold text-volt-400 font-mono leading-none">{result.bar.toFixed(2)}<span className="text-sm text-ink-400 font-normal"> bar</span></div>
      <div className="text-[11px] text-ink-400 mt-0.5">{result.psi} psi</div>
      <div className="text-[10px] text-ink-500 mt-2">
        {range.comfort.bar.toFixed(1)} – {range.performance.bar.toFixed(1)} bar
      </div>
    </div>
  );
}

export default function TirePressureCalculator() {
  const { t } = useI18n();
  const [inputs, setInputs] = useState(() => loadFromStorage(STORAGE_KEYS.tirePressureInputs, DEFAULT_INPUTS));
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const update = (patch) => {
    setInputs((prev) => {
      const next = { ...prev, ...patch };
      saveToStorage(STORAGE_KEYS.tirePressureInputs, next);
      return next;
    });
  };

  const setup = (changes) => {
    setInputs((prev) => {
      const next = applySetup(prev, changes);
      saveToStorage(STORAGE_KEYS.tirePressureInputs, next);
      return next;
    });
  };
  const rim = rimById(inputs.rimId);
  const frontTire = tireById(inputs.frontTireId);
  const rearTire = inputs.rearDifferent ? tireById(inputs.rearTireId) : null;
  const frontModel = modelOf(inputs.frontTireId);
  const rearModel = modelOf(inputs.rearTireId);
  const warnings = [
    ...fitWarnings({ tire: frontTire, rim, systemWeightKg: inputs.systemWeightKg }),
    ...(rearTire ? fitWarnings({ tire: rearTire, rim, systemWeightKg: inputs.systemWeightKg }).filter((w) => !w.startsWith('Poids système')).map((w) => `Arrière : ${w}`) : []),
  ];
  const pickModel = (key, field, currentId) => {
    const m = TIRE_MODELS.find((x) => x.key === key);
    if (!m) { setup({ [field]: '' }); return; }
    const nominal = tireById(currentId)?.nominalWidthMm ?? 28;
    const nearest = m.widths.reduce((best, w) => (Math.abs(w.nominalMm - nominal) < Math.abs(best.nominalMm - nominal) ? w : best), m.widths[0]);
    setup({ [field]: nearest.id });
  };

  const knownMaxBar = inputs.knownMaxBar === '' || inputs.knownMaxBar === null || inputs.knownMaxBar === undefined ? null : Number(inputs.knownMaxBar);

  const result = useMemo(() => computeTirePressure({
    systemWeightKg: inputs.systemWeightKg,
    tireWidthMm: inputs.tireWidthMm,
    surface: inputs.surface,
    tireType: inputs.tireType,
    weather: inputs.weather,
    carcass: inputs.carcass,
    priority: inputs.priority,
    loadDistribution: inputs.loadDistribution,
    hookless: inputs.hookless,
    knownMaxBar,
    rearTireWidthMm: inputs.rearTireWidthMm || null,
    rearKnownMaxBar: inputs.rearKnownMaxBar ?? null,
  }), [inputs, knownMaxBar]);

  // Cohérence largeur pneu / largeur interne de jante — purement informatif, n'influence
  // jamais le calcul (la largeur MESURÉE saisie ci-dessus reflète déjà l'effet de la jante).
  const rimMismatch = inputs.rimInternalWidthMm && (inputs.tireWidthMm - inputs.rimInternalWidthMm < 6 || inputs.tireWidthMm - inputs.rimInternalWidthMm > 22);

  return (
    <div className="bg-ink-900 border border-ink-800 rounded-2xl p-4 space-y-4 text-ink-100">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-semibold text-ink-100 block">{t('tirePressure.title')}</span>
        <span className="text-[10px] text-ink-500">{t('tirePressure.methodTag')}</span>
      </div>

      <div className="border border-ink-800 rounded-xl p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-ink-100">Mon matériel</span>
          <button type="button" onClick={() => setup({ ...AEROAD_SETUP, rearDifferent: true })} className="text-[11px] font-semibold text-volt-500 min-h-[32px]">
            Mon Aeroad
          </button>
        </div>
        <p className="text-[10px] text-ink-500 -mt-2">Choisis ta jante et ton pneu : la largeur réelle, le type, la carcasse, le hookless et la pression maximale se remplissent d'après les données des fabricants.</p>

        <div>
          <label className="text-xs text-ink-400 block mb-1">Jante / roue</label>
          <select value={inputs.rimId || ''} onChange={(e) => setup({ rimId: e.target.value })} className="w-full bg-ink-950 border border-ink-800 rounded-xl p-2.5 text-xs text-ink-50">
            <option value="">Autre / saisie manuelle</option>
            {RIM_GROUPS.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.items.map((r) => <option key={r.id} value={r.id}>{r.model} · {r.internalMm ? `${r.internalMm} mm int.` : 'largeur interne ?'}</option>)}
              </optgroup>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-[1fr_84px] gap-2">
          <div>
            <label className="text-xs text-ink-400 block mb-1">{inputs.rearDifferent ? 'Pneu avant' : 'Pneu'}</label>
            <select value={frontModel?.key || ''} onChange={(e) => pickModel(e.target.value, 'frontTireId', inputs.frontTireId)} className="w-full bg-ink-950 border border-ink-800 rounded-xl p-2.5 text-xs text-ink-50">
              <option value="">Autre / saisie manuelle</option>
              {TIRE_GROUPS.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.items.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-ink-400 block mb-1">Largeur</label>
            <select value={inputs.frontTireId || ''} disabled={!frontModel} onChange={(e) => setup({ frontTireId: e.target.value })} className="w-full bg-ink-950 border border-ink-800 rounded-xl p-2.5 text-xs text-ink-50 disabled:opacity-50">
              {!frontModel && <option value="">—</option>}
              {(frontModel?.widths || []).map((w) => <option key={w.id} value={w.id}>{w.nominalMm} mm</option>)}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-ink-300 min-h-[32px]">
          <input type="checkbox" checked={Boolean(inputs.rearDifferent)} onChange={(e) => setup({ rearDifferent: e.target.checked, rearTireId: e.target.checked ? (inputs.rearTireId || inputs.frontTireId) : '' })} className="accent-volt-500" />
          Pneu arrière différent de l'avant
        </label>
        {inputs.rearDifferent && (
          <div className="grid grid-cols-[1fr_84px] gap-2">
            <div>
              <label className="text-xs text-ink-400 block mb-1">Pneu arrière</label>
              <select value={rearModel?.key || ''} onChange={(e) => pickModel(e.target.value, 'rearTireId', inputs.rearTireId)} className="w-full bg-ink-950 border border-ink-800 rounded-xl p-2.5 text-xs text-ink-50">
                <option value="">Autre / saisie manuelle</option>
                {TIRE_GROUPS.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.items.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-ink-400 block mb-1">Largeur</label>
              <select value={inputs.rearTireId || ''} disabled={!rearModel} onChange={(e) => setup({ rearTireId: e.target.value })} className="w-full bg-ink-950 border border-ink-800 rounded-xl p-2.5 text-xs text-ink-50 disabled:opacity-50">
                {!rearModel && <option value="">—</option>}
                {(rearModel?.widths || []).map((w) => <option key={w.id} value={w.id}>{w.nominalMm} mm</option>)}
              </select>
            </div>
          </div>
        )}

        {(frontTire || rim) && (
          <div className="text-[11px] text-ink-400 leading-snug space-y-1">
            {frontTire && (
              <p>
                Largeur réelle estimée (±1 mm) : <strong className="text-ink-100">{inputs.tireWidthMm} mm</strong>
                {inputs.rearTireWidthMm ? <> à l'avant, <strong className="text-ink-100">{inputs.rearTireWidthMm} mm</strong> à l'arrière</> : null}
                {rim?.internalMm ? ` sur jante de ${rim.internalMm} mm` : ''} · pression max {knownMaxBar ? `${knownMaxBar} bar` : 'non publiée'}
                {inputs.rearKnownMaxBar && inputs.rearKnownMaxBar !== knownMaxBar ? ` (arrière ${inputs.rearKnownMaxBar} bar)` : ''}.
              </p>
            )}
            {(frontTire?.verified === false || rim?.verified === false) && (
              <p className="text-ink-500">Certaines données de ce matériel ne sont pas confirmées par le fabricant ; vérifie le flanc du pneu et la notice de la jante.</p>
            )}
          </div>
        )}
        {warnings.map((w) => (
          <p key={w} className="text-[11px] text-amber-400 bg-amber-950/30 border border-amber-800/60 rounded-xl p-2.5">{w}</p>
        ))}
      </div>

      <Slider
        label={t('tirePressure.systemWeight')} unit="kg" min={40} max={160} step={0.5}
        value={inputs.systemWeightKg} onChange={(v) => update({ systemWeightKg: v })}
      />
      <p className="text-[10px] text-ink-500 -mt-2">{t('tirePressure.systemWeightHint')}</p>

      <Slider
        label={t('tirePressure.tireWidth')} unit="mm" min={18} max={60} step={1}
        value={inputs.tireWidthMm} onChange={(v) => update({ tireWidthMm: v })}
      />
      <p className="text-[10px] text-ink-500 -mt-2">{t('tirePressure.tireWidthHint')}</p>

      <div className="grid grid-cols-3 gap-2">
        <Select
          label={t('tirePressure.surface')} value={inputs.surface} onChange={(v) => update({ surface: v })}
          options={SURFACE_OPTIONS} renderLabel={(o) => t(`tirePressure.surface_${o}`)}
        />
        <Select
          label={t('tirePressure.tireType')} value={inputs.tireType} onChange={(v) => update({ tireType: v })}
          options={TIRE_TYPE_OPTIONS} renderLabel={(o) => t(`tirePressure.tireType_${o}`)}
        />
        <Select
          label={t('tirePressure.weather')} value={inputs.weather} onChange={(v) => update({ weather: v })}
          options={WEATHER_OPTIONS} renderLabel={(o) => t(`tirePressure.weather_${o}`)}
        />
      </div>

      <div className="border border-ink-800 rounded-xl p-3 space-y-3">
        <button
          onClick={() => setAdvancedOpen((v) => !v)}
          className="w-full flex items-center justify-between text-left"
        >
          <span>
            <span className="text-sm font-bold text-ink-100">{t('tirePressure.advanced')}</span>
            <span className="text-[10px] text-ink-500 block">{t('tirePressure.advancedHint')}</span>
          </span>
          <span className="w-6 h-6 rounded-full bg-ink-800 text-ink-200 flex items-center justify-center text-sm shrink-0">
            {advancedOpen ? '−' : '+'}
          </span>
        </button>

        {advancedOpen && (
          <div className="space-y-3 pt-1">
            <Slider
              label={t('tirePressure.rimWidth')} unit="mm" min={13} max={35} step={1}
              value={inputs.rimInternalWidthMm} onChange={(v) => update({ rimInternalWidthMm: v })}
            />
            {rimMismatch && (
              <p className="text-[10px] text-amber-400">{t('tirePressure.rimMismatch')}</p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Select
                label={t('tirePressure.carcass')} value={inputs.carcass} onChange={(v) => update({ carcass: v })}
                options={CARCASS_OPTIONS} renderLabel={(o) => t(`tirePressure.carcass_${o}`)}
              />
              <Select
                label={t('tirePressure.priority')} value={inputs.priority} onChange={(v) => update({ priority: v })}
                options={PRIORITY_OPTIONS} renderLabel={(o) => t(`tirePressure.priority_${o}`)}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Select
                label={t('tirePressure.loadDistribution')} value={inputs.loadDistribution} onChange={(v) => update({ loadDistribution: v })}
                options={LOAD_DISTRIBUTION_OPTIONS} renderLabel={(o) => t(`tirePressure.loadDistribution_${o}`)}
              />
              <div>
                <label className="text-xs text-ink-400 block mb-1">{t('tirePressure.knownMax')}</label>
                <div className="relative">
                  <input
                    type="number" step="0.1" min="0" placeholder={t('tirePressure.optional')}
                    value={inputs.knownMaxBar}
                    onChange={(e) => update({ knownMaxBar: e.target.value })}
                    className="w-full bg-ink-950 border border-ink-800 rounded-xl p-2.5 pr-9 text-xs text-ink-50"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-ink-500">bar</span>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <div>
            <span className="text-sm font-bold text-ink-100 block">{t('tirePressure.hookless')}</span>
            <span className="text-[10px] text-ink-500">{t('tirePressure.hooklessHint')}</span>
          </div>
          <button
            onClick={() => update({ hookless: !inputs.hookless })}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${inputs.hookless ? 'bg-volt-500' : 'bg-ink-700'}`}
          >
            <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${inputs.hookless ? 'translate-x-5' : ''}`} />
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex gap-2">
          <ResultCard label={t('tirePressure.front')} result={result.front} range={result.range.front} />
          <ResultCard label={t('tirePressure.rear')} result={result.rear} range={result.range.rear} />
        </div>
        <p className="text-[10px] text-ink-500 text-center">{t('tirePressure.rangeHint')}</p>

        {result.warnings.includes('hookless') && (
          <p className="text-[11px] text-amber-400 bg-amber-950/30 border border-amber-800/60 rounded-xl p-2.5">
            {t('tirePressure.warnHookless', { max: HOOKLESS_MAX_BAR })}
          </p>
        )}
        {result.warnings.includes('knownMax') && (
          <p className="text-[11px] text-amber-400 bg-amber-950/30 border border-amber-800/60 rounded-xl p-2.5">
            {t('tirePressure.warnKnownMax')}
          </p>
        )}
        {result.warnings.includes('floor') && (
          <p className="text-[11px] text-amber-400 bg-amber-950/30 border border-amber-800/60 rounded-xl p-2.5">
            {t('tirePressure.warnFloor')}
          </p>
        )}
        {result.warnings.includes('ceiling') && (
          <p className="text-[11px] text-amber-400 bg-amber-950/30 border border-amber-800/60 rounded-xl p-2.5">
            {t('tirePressure.warnCeiling')}
          </p>
        )}
      </div>

      <p className="text-[10px] text-ink-500 leading-relaxed border-t border-ink-800 pt-3">{t('tirePressure.disclaimer')}</p>
    </div>
  );
}
