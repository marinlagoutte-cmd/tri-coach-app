// components/TriFuelBags.js — nutrition des sacs de transition d'un triathlon (T1, vélo, T2, course à pied)
// d'après les g/h cibles et la durée de chaque partie. Le MATÉRIEL de chaque sac est dans « Matériel de
// course » : ici, seulement la nutrition. Calculs dans lib/trailFuel.js (computeTri) ; réglages et listes
// modifiées mémorisés par course et format (STORAGE_KEYS.trailFuelPlans, clés « tri:… »).
import React, { useEffect, useMemo, useState } from 'react';
import Stat from './ui/Stat';
import SectionTitle from './ui/SectionTitle';
import { Num, BundleEditor, fmtInt, totalsLine } from './FuelUi';
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../lib/storage';
import { getCarbRange, getFluidRange, getSodiumRange, classifyTier } from '../lib/nutritionData';
import { bundleTotals, computeTri, defaultTriSettings, fmtHM, fmtPace, triFormat } from '../lib/trailFuel';

export default function TriFuelBags({ storeKey, formatId, duathlon = false, onEstimate }) {
  const [plan, setPlan] = useState(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const all = loadFromStorage(STORAGE_KEYS.trailFuelPlans, {});
    const saved = all?.[storeKey];
    setPlan({ v: 1, formatId, overrides: {}, ...(saved || {}), settings: { ...defaultTriSettings(formatId), ...(saved?.settings || {}) } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mémorisé seulement après une modification (un plan jamais touché se recalcule).
  useEffect(() => {
    if (!plan || !dirty) return;
    const all = loadFromStorage(STORAGE_KEYS.trailFuelPlans, {});
    saveToStorage(STORAGE_KEYS.trailFuelPlans, { ...(all || {}), [storeKey]: plan });
  }, [plan, dirty, storeKey]);

  if (!plan) return null;
  return <TriFuelView plan={plan} setPlan={(u) => { setDirty(true); setPlan(u); }} formatId={formatId} duathlon={duathlon} onEstimate={onEstimate} />;
}

// Vue du plan (sans stockage) : exportée pour pouvoir la rendre telle quelle dans les tests.
export function TriFuelView({ plan, setPlan, formatId, duathlon = false, onEstimate }) {
  const f = triFormat(formatId);
  const computed = useMemo(() => computeTri(formatId, plan.settings, { duathlon }), [plan.settings, formatId, duathlon]);
  const totalMin = computed.phases.totalMin;
  useEffect(() => {
    if (onEstimate) onEstimate(Math.round(computed.phases.totalMin));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalMin]);

  const st = plan.settings;
  const setSetting = (k, v) => setPlan((p) => ({ ...p, settings: { ...p.settings, [k]: v } }));
  const setOverride = (key, items) => setPlan((p) => {
    const overrides = { ...p.overrides };
    if (items == null) delete overrides[key];
    else overrides[key] = items;
    return { ...p, overrides };
  });
  const { phases } = computed;
  const tier = classifyTier(phases.totalMin);
  const carbRef = getCarbRange(tier);
  const fluidRef = getFluidRange('mild');
  const sodiumRef = getSodiumRange(tier, 'mild');
  const bags = computed.bags.map((b) => ({ ...b, key: `bag:${b.id}`, edited: Boolean(plan.overrides[`bag:${b.id}`]), items: plan.overrides[`bag:${b.id}`] || b.items }));
  const all = bags.flatMap((b) => b.items);
  const sum = bundleTotals(all);

  // Formats courts : pas de sacs de nutrition à préparer (palier de l'effort, voir lib/nutritionData.js).
  if (f.id === 'xs' || f.id === 's') {
    return (
      <section aria-label="Nutrition des sacs de transition" className="space-y-2">
        <SectionTitle>Sacs de transition</SectionTitle>
        <div className="bg-ink-900 border border-ink-800 rounded-2xl p-4 space-y-1.5">
          <p className="text-[13px] text-ink-100 leading-snug">
            Format {f.label} : environ {fmtHM(phases.totalMin)} d'effort. Repère {carbRef.min}-{carbRef.max} g de glucides/h : un bidon et, au plus, un gel suffisent, sans sac de nutrition à préparer.
          </p>
          <p className="text-[12px] text-ink-500">Les sacs de nutrition se préparent à partir du format M.</p>
        </div>
      </section>
    );
  }

  const parts = [
    { id: 't1', need: computed.needs.bike, min: phases.bikeMin, what: 'vélo', with: 'Vélo' },
    { id: 'bike', need: computed.needs.bike, min: phases.bikeMin, what: 'vélo', with: 'T1' },
    { id: 't2', need: computed.needs.run, min: phases.runMin, what: 'course à pied', with: 'Course à pied' },
    { id: 'run', need: computed.needs.run, min: phases.runMin, what: 'course à pied', with: 'T2' },
  ];

  return (
    <section aria-label="Nutrition des sacs de transition" className="space-y-4">
      <div className="bg-ink-900 border border-ink-800 rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-4 gap-2">
          <Stat value={fmtHM(phases.swimMin)} label="Nage" />
          <Stat value={fmtHM(phases.bikeMin)} label="Vélo" />
          <Stat value={fmtHM(phases.runMin)} label="Course" />
          <Stat value={fmtHM(phases.totalMin)} label="Total" />
        </div>
        <p className="text-[12px] text-ink-300 leading-snug">
          Format {f.label} : {f.swimM} m · {f.bikeKm} km · {f.runKm} km. Aucune prise dans l'eau : la nutrition commence à T1. Temps et cibles ci-dessous sont des valeurs de départ à régler sur tes chronos.
        </p>
      </div>

      <details className="bg-ink-900 border border-ink-800 rounded-2xl">
        <summary className="list-none [&::-webkit-details-marker]:hidden min-h-[44px] px-4 flex items-center justify-between cursor-pointer text-[13px] font-extrabold uppercase italic text-ink-50">
          Hypothèses du calcul
          <span className="flex items-center gap-2 text-[11px] font-semibold normal-case not-italic text-ink-500">
            {Math.round(st.carbsBike)} g/h vélo
            <span aria-hidden="true">▼</span>
          </span>
        </summary>
        <div className="px-4 pb-4 space-y-4">
          <p className="text-[12px] text-ink-300 leading-snug">
            Besoin d'une partie = durée × cible horaire. Les glucides sont répartis en gels, barres et boisson d'effort ; les comprimés de sel complètent le sodium. Le vélo emporte du liquide, la course à pied moins.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Num label="Nage" unit="min/100 m" value={st.swimPace} onChange={(v) => setSetting('swimPace', v)} hint={`= ${fmtPace(st.swimPace)} /100 m`} />
            <Num label="Vélo" unit="km/h" value={st.bikeKmh} onChange={(v) => setSetting('bikeKmh', v)} />
            <Num label="Course à pied" unit="min/km" value={st.runPace} onChange={(v) => setSetting('runPace', v)} hint={`= ${fmtPace(st.runPace)} /km`} />
            <div className="grid grid-cols-2 gap-2">
              <Num label="T1" unit="min" value={st.t1} onChange={(v) => setSetting('t1', v)} />
              <Num label="T2" unit="min" value={st.t2} onChange={(v) => setSetting('t2', v)} />
            </div>
          </div>
          <div className="rule-dotted" />
          <div className="grid grid-cols-2 gap-3">
            <Num label="Glucides vélo" unit="g/h" value={st.carbsBike} onChange={(v) => setSetting('carbsBike', v)} hint={`Repère ${carbRef.min}-${carbRef.max} g/h`} />
            <Num label="Glucides course" unit="g/h" value={st.carbsRun} onChange={(v) => setSetting('carbsRun', v)} hint="Absorbés moins bien en courant" />
            <Num label="Liquide vélo" unit="ml/h" value={st.fluidBike} onChange={(v) => setSetting('fluidBike', v)} hint={`Repère ${fluidRef.min}-${fluidRef.max} ml/h`} />
            <Num label="Liquide course" unit="ml/h" value={st.fluidRun} onChange={(v) => setSetting('fluidRun', v)} />
            <Num label="Sodium" unit="mg/h" value={st.sodiumPerHour} onChange={(v) => setSetting('sodiumPerHour', v)} hint={`Repère ${sodiumRef.min}-${sodiumRef.max} mg/h`} />
          </div>
          <div className="rule-dotted" />
          <div className="grid grid-cols-2 gap-3">
            <Num label="Glucides par gel" unit="g" value={st.gelCarbs} onChange={(v) => setSetting('gelCarbs', v)} />
            <Num label="Marge dans les sacs" unit="%" value={st.reservePct} onChange={(v) => setSetting('reservePct', v)} />
            <Num label="Part en gels" unit="%" value={st.gelShare} onChange={(v) => setSetting('gelShare', v)} />
            <Num label="Part en barres" unit="%" value={st.solidShare} onChange={(v) => setSetting('solidShare', v)} hint="Le reste : boisson d'effort" />
          </div>
          <button type="button" onClick={() => setPlan((p) => ({ ...p, settings: defaultTriSettings(formatId) }))} className="min-h-[44px] text-[12px] font-semibold text-ink-300 underline underline-offset-2">
            Rétablir les valeurs de départ du format {f.label}
          </button>
        </div>
      </details>

      <div className="space-y-2">
        <SectionTitle>Sacs de transition</SectionTitle>
        {bags.map((b, i) => {
          const part = parts[i];
          return (
            <article key={b.id} className="bg-ink-900 border border-ink-800 rounded-2xl p-3.5 space-y-2.5">
              <div>
                <h4 className="text-[13px] font-extrabold uppercase italic tracking-wide text-ink-50">{b.title}</h4>
                <p className="text-[12px] text-ink-500">{b.hint}</p>
              </div>
              <p className="text-[12px] text-ink-300 tabular-nums">
                Besoin {part.what} ({fmtHM(part.min)}) : {fmtInt(part.need.carbs)} g glucides · {fmtInt(part.need.fluid)} ml · {fmtInt(part.need.sodium)} mg sodium, partagé avec « {part.with} »
              </p>
              <div className="rule-dotted" />
              <BundleEditor items={b.items} edited={b.edited} onChange={(items) => setOverride(b.key, items)} emptyText="Rien à prévoir dans ce sac." />
            </article>
          );
        })}
      </div>

      <div className="bg-ink-900 border border-ink-800 rounded-2xl p-4 space-y-2.5">
        <h4 className="text-[13px] font-extrabold uppercase italic tracking-wide text-ink-50">À préparer</h4>
        <div className="grid grid-cols-4 gap-2">
          <Stat value={sum.gels} label="Gels" size="sm" />
          <Stat value={fmtInt(sum.carbs)} label="Glucides g" size="sm" />
          <Stat value={fmtInt(sum.fluid)} label="Liquide ml" size="sm" />
          <Stat value={fmtInt(sum.sodium)} label="Sodium mg" size="sm" />
        </div>
        <p className="text-[12px] text-ink-500 leading-snug">{totalsLine(all)}. Le liquide des ravitos de la course à pied n'est pas compté.</p>
      </div>
    </section>
  );
}
