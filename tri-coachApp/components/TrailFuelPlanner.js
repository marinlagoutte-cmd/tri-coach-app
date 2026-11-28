// components/TrailFuelPlanner.js — plan de ravitos d'une course trail : tronçons (km, D+, durée), ce que
// propose chaque ravito, assistance, « à emporter en sortie » et sacs d'allègement. Calculs dans
// lib/trailFuel.js ; plan mémorisé par course (STORAGE_KEYS.trailFuelPlans).
import React, { useEffect, useMemo, useState } from 'react';
import Stat from './ui/Stat';
import SectionTitle from './ui/SectionTitle';
import { Seg, Num, Txt, Pick, Chip, Alert, BundleEditor, fmtInt, totalsLine } from './FuelUi';
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../lib/storage';
import { getCarbRangeForDuration, getFluidRange, getSodiumRange, classifyTier } from '../lib/nutritionData';
import {
  ASSIST_LABELS, FOOD_TAGS, buildTrailPlan, normalizePlan, syncFinish, addStop, removeStop, applyPassage,
  computeTrail, buildBags, bundleTotals, onSiteSupply, defaultSettings, fmtHM, fmtKm, fmtPace, weekdayOf, fmtClock, parseTime, newId,
} from '../lib/trailFuel';

const r1 = (n) => Math.round(n * 10) / 10;
const litres = (ml) => `${(ml / 1000).toFixed(1).replace('.', ',')} L`;
const BTN_OUTLINE = 'min-h-[44px] px-3 rounded border border-volt-500 text-[12px] font-extrabold uppercase italic text-volt-500';

export default function TrailFuelPlanner({ race, guide, onEstimate, onSummaryChange }) {
  const [plan, setPlan] = useState(null);
  const [dirty, setDirty] = useState(false);
  const edit = (updater) => { setDirty(true); setPlan(updater); };

  // Chargement (une fois par course : le parent remonte le composant avec key={race.id}).
  useEffect(() => {
    const all = loadFromStorage(STORAGE_KEYS.trailFuelPlans, {});
    const saved = normalizePlan(all?.[race.id]);
    setPlan(saved || buildTrailPlan({ race, guide }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mémorisé seulement après une modification : un plan jamais touché se reconstruit depuis le plan de saison.
  useEffect(() => {
    if (!plan || !dirty) return;
    const all = loadFromStorage(STORAGE_KEYS.trailFuelPlans, {});
    saveToStorage(STORAGE_KEYS.trailFuelPlans, { ...(all || {}), [plan.raceId]: plan });
  }, [plan, dirty]);

  // « Autre course » : l'arrivée suit le km / D+ saisis plus haut.
  useEffect(() => {
    if (!plan || !race.custom || !(Number(race.km) > 0)) return;
    if (plan.km !== Number(race.km) || plan.dplus !== Number(race.dplus) || plan.name !== race.name) {
      edit((p) => ({ ...syncFinish(p, race.km, race.dplus), name: race.name }));
    }
  }, [plan, race.custom, race.km, race.dplus, race.name]);

  if (!plan) return null;
  return <TrailFuelView plan={plan} setPlan={edit} race={race} guide={guide} onEstimate={onEstimate} onSummaryChange={onSummaryChange} />;
}

// Vue du plan (sans stockage) : exportée pour pouvoir la rendre telle quelle dans les tests.
export function TrailFuelView({ plan, setPlan, race, guide, onEstimate, onSummaryChange, initialOpen = null }) {
  const [open, setOpen] = useState(initialOpen);

  const computed = useMemo(() => computeTrail(plan), [plan]);
  const bags = useMemo(() => buildBags(plan, computed), [plan, computed]);

  const totalMin = computed?.totals.totalMin;
  useEffect(() => {
    if (onEstimate) onEstimate(Math.round(computed.totals.totalMin));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalMin]);

  useEffect(() => {
    if (!onSummaryChange) return;
    const t = computed.totals;
    onSummaryChange(
      `Plan de ravitos trail construit par l'athlète pour ${plan.name || 'sa course'} : ${fmtKm(t.distKm)} km, ${Math.round(t.dplus)} m de D+, ${t.nStops} ravito(s), durée estimée ${fmtHM(t.totalMin)}, cibles ${Math.round(plan.settings.carbsPerHour)} g de glucides/h, ${Math.round(plan.settings.fluidPerHour)} ml/h, ${Math.round(plan.settings.sodiumPerHour)} mg de sodium/h.`
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalMin, plan?.settings?.carbsPerHour, plan?.stops?.length]);

  const st = plan.settings;
  const wd = weekdayOf(plan.date);
  const patchStop = (id, patch) => setPlan((p) => ({ ...p, stops: p.stops.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const setSetting = (k, v) => setPlan((p) => ({ ...p, settings: { ...p.settings, [k]: v } }));
  const setOverride = (key, items) => setPlan((p) => {
    const overrides = { ...p.overrides };
    if (items == null) delete overrides[key];
    else overrides[key] = items;
    return { ...p, overrides };
  });
  const t = computed.totals;
  const nFoods = plan.stops.filter((s) => Object.keys(s.foods || {}).length || (s.custom || []).length).length;

  const addOne = () => {
    const next = addStop(plan);
    setPlan(next);
    setOpen(next.stops.find((s) => !plan.stops.some((o) => o.id === s.id))?.id || null);
  };
  const openCard = (cardId) => {
    setOpen(cardId);
    if (typeof window !== 'undefined') window.requestAnimationFrame(() => document.getElementById(`fuel-${cardId}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };
  const reset = () => {
    if (typeof window !== 'undefined' && !window.confirm('Effacer ce plan de ravitos et repartir des données de la course ?')) return;
    setPlan(buildTrailPlan({ race, guide }));
    setOpen(null);
  };
  const timingOptions = plan.passage ? [
    { id: 'target', label: plan.passage.targetLabel || 'Cible' },
    { id: 'safe', label: plan.passage.safeLabel || 'Prudent' },
    { id: 'model', label: 'Modèle' },
  ] : null;

  const dur = t.totalMin || 0;
  const carbRef = getCarbRangeForDuration(dur, { trail: true });
  const fluidRef = getFluidRange('mild');
  const sodiumRef = getSodiumRange(classifyTier(dur), 'mild');

  return (
    <section className="space-y-4" aria-label={`Ravitos de ${plan.name || 'la course'}`}>
      {/* Résumé */}
      <div className="bg-ink-900 border border-ink-800 rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-4 gap-2">
          <Stat value={fmtKm(t.distKm)} label="km" />
          <Stat value={fmtInt(t.dplus)} label="D+ m" />
          <Stat value={fmtHM(t.totalMin)} label="Temps" />
          <Stat value={fmtInt(t.carbs)} label="Glucides g" />
        </div>
        <p className="text-[13px] text-ink-300 leading-snug">
          {t.finishClock ? <>Arrivée estimée <strong className="text-ink-50">{t.finishClock.label}</strong> · </> : null}
          {t.nStops} ravito{t.nStops > 1 ? 's' : ''} · {fmtHM(t.stopMin)} d'arrêts
          {t.carbsOnSite > 0 ? ` · ${fmtInt(t.carbsOnSite)} g de glucides pris sur place` : ''}
        </p>
        {plan.prefill?.fromGuide && (
          <p className="text-[12px] text-ink-500 leading-snug">
            Ravitos, D+, sacs et barrières lus dans le guide de ton plan. La nourriture présente et l'assistance restent à saisir d'après le règlement.
          </p>
        )}
        {timingOptions && (
          <div>
            <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 mb-1.5">Durées des tronçons</p>
            <Seg ariaLabel="Source des durées" options={timingOptions} value={plan.timing} onChange={(id) => setPlan((p) => applyPassage(p, id === 'model' ? null : id))} />
            <p className="mt-1 text-[11px] text-ink-500 leading-snug">
              {plan.timing === 'model' ? 'Calculées par le modèle (allure à plat, vitesse de montée).' : plan.timing === 'custom' ? 'Durées modifiées à la main.' : 'Temps écoulés du plan de passage du guide, ravitos compris.'}
            </p>
          </div>
        )}
      </div>

      {/* Hypothèses */}
      <details className="bg-ink-900 border border-ink-800 rounded-2xl">
        <summary className="list-none [&::-webkit-details-marker]:hidden min-h-[44px] px-4 flex items-center justify-between cursor-pointer text-[13px] font-extrabold uppercase italic text-ink-50">
          Hypothèses du calcul
          <span className="flex items-center gap-2 text-[11px] font-semibold normal-case not-italic text-ink-500">
            {fmtPace(st.flatPace)}/km · {Math.round(st.carbsPerHour)} g/h
            <span aria-hidden="true">▼</span>
          </span>
        </summary>
        <div className="px-4 pb-4 space-y-4">
          <p className="text-[12px] text-ink-300 leading-snug">
            Durée d'un tronçon = km × allure à plat + D+ ÷ vitesse de montée − D- × décote (ou la durée saisie). Besoin = durée × cible horaire. À emporter en sortie = besoin du tronçon suivant − ce que tu prends sur place. Valeurs de départ génériques : cale-les sur tes sorties longues.
          </p>
          {plan.timing && plan.timing !== 'model' && (
            <p className="text-[12px] text-ink-500 leading-snug">Les durées viennent du plan de passage ou de tes saisies : allure, vitesse de montée et décote ne comptent qu'en mode Modèle.</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Txt label="Heure de départ" type="time" value={st.startTime} onChange={(v) => setSetting('startTime', v)} />
            <Pick label="Distances saisies" value={st.kmInput || 'cumul'} onChange={(v) => setSetting('kmInput', v)}>
              <option value="cumul">Km cumulés</option>
              <option value="seg">Depuis le précédent</option>
            </Pick>
            <Num label="Allure à plat" unit="min/km" value={st.flatPace} onChange={(v) => setSetting('flatPace', v)} hint={`= ${fmtPace(st.flatPace)} /km`} />
            <Num label="Vitesse de montée" unit="m/h" value={st.vam} onChange={(v) => setSetting('vam', v)} hint={st.vam > 0 ? `+${fmtKm(6000 / st.vam)} min par 100 m de D+` : ''} />
            <Num label="Décote en descente" unit="min/100 m" value={st.descentCredit} onChange={(v) => setSetting('descentCredit', v)} hint="Seulement si tu saisis le D-" />
            <Num label="Arrêt par ravito" unit="min" value={st.stopMin} onChange={(v) => setSetting('stopMin', v)} />
            <Num label="Arrêt base de vie" unit="min" value={st.baseStopMin} onChange={(v) => setSetting('baseStopMin', v)} />
          </div>
          <div className="rule-dotted" />
          <div className="grid grid-cols-2 gap-3">
            <Num label="Glucides" unit="g/h" value={st.carbsPerHour} onChange={(v) => setSetting('carbsPerHour', v)} hint={`Repère ${carbRef.min}-${carbRef.max} g/h`} />
            <Num label="Liquide" unit="ml/h" value={st.fluidPerHour} onChange={(v) => setSetting('fluidPerHour', v)} hint={`Repère ${fluidRef.min}-${fluidRef.max} ml/h`} />
            <Num label="Sodium" unit="mg/h" value={st.sodiumPerHour} onChange={(v) => setSetting('sodiumPerHour', v)} hint={`Repère ${sodiumRef.min}-${sodiumRef.max} mg/h`} />
          </div>
          {plan.prefill?.sources?.length > 0 && (
            <p className="text-[12px] text-ink-500 leading-snug">Cibles lues dans ton plan : {plan.prefill.sources.join(', ')} (milieu de la fourchette).</p>
          )}
          <div className="rule-dotted" />
          <div className="grid grid-cols-2 gap-3">
            <Num label="Alerte tronçon long" unit="min" value={st.longSegmentMin} onChange={(v) => setSetting('longSegmentMin', v)} hint="Sans ravito" />
            <Num label="Alerte liquide" unit="ml" value={st.maxCarryMl} onChange={(v) => setSetting('maxCarryMl', v)} hint="À emporter en sortie" />
          </div>
          <div className="rule-dotted" />
          <div className="grid grid-cols-2 gap-3">
            <Num label="Glucides par gel" unit="g" value={st.gelCarbs} onChange={(v) => setSetting('gelCarbs', v)} />
            <Num label="Marge dans les sacs" unit="%" value={st.reservePct} onChange={(v) => setSetting('reservePct', v)} />
            <Num label="Part en gels" unit="%" value={st.gelShare} onChange={(v) => setSetting('gelShare', v)} />
            <Num label="Part en barres" unit="%" value={st.solidShare} onChange={(v) => setSetting('solidShare', v)} hint="Le reste : boisson d'effort" />
          </div>
          <button type="button" onClick={() => setPlan((p) => ({ ...p, settings: { ...defaultSettings({ km: p.km, dplus: p.dplus }), startTime: p.settings.startTime, kmInput: p.settings.kmInput } }))} className="min-h-[44px] text-[12px] font-semibold text-ink-300 underline underline-offset-2">
            Rétablir les valeurs de départ du modèle
          </button>
        </div>
      </details>

      {/* Ravitos */}
      <div className="space-y-2">
        <SectionTitle>Ravitos</SectionTitle>
        <StationCard
          id="start" kind="start" plan={plan} computed={computed} bags={bags} wd={wd}
          open={open === 'start'} onToggle={() => setOpen(open === 'start' ? null : 'start')}
          setOverride={setOverride}
        />
        {plan.stops.map((stop, i) => (
          <StationCard
            key={stop.id} id={stop.id} kind={i === plan.stops.length - 1 ? 'finish' : 'stop'} index={i} stop={stop}
            plan={plan} computed={computed} bags={bags} wd={wd}
            open={open === stop.id} onToggle={() => setOpen(open === stop.id ? null : stop.id)}
            patchStop={patchStop} setOverride={setOverride}
            onRemove={() => { setPlan((p) => removeStop(p, stop.id)); setOpen(null); }}
            onManual={() => setPlan((p) => ({ ...p, timing: 'custom' }))}
          />
        ))}
        <button type="button" onClick={addOne} className="w-full min-h-[44px] rounded border border-dashed border-volt-500 text-[12px] font-extrabold uppercase italic text-volt-500">
          + Ajouter un ravito
        </button>
      </div>

      {/* Sacs à préparer */}
      <div className="space-y-2">
        <SectionTitle>Sacs à préparer</SectionTitle>
        <div className="bg-ink-900 border border-ink-800 rounded-2xl p-4 space-y-3">
          <ul className="space-y-2.5">
            {bags.packs.map((p) => (
              <li key={p.key}>
                <button type="button" onClick={() => openCard(p.id)} className="block w-full text-left min-h-[44px]">
                  <span className="block text-[13px] font-extrabold uppercase italic text-ink-50">
                    {p.id === 'start' ? 'Sac de départ' : p.stop.assist === 'crew' ? `Assistance · ${p.fromName}` : `Sac d'allègement · ${p.fromName}`}
                  </span>
                  <span className="block text-[12px] text-ink-500">km {fmtKm(p.fromKm)} → {fmtKm(p.untilKm)} ({p.untilName}){p.edited ? ' · modifié' : ''}</span>
                  <span className="block text-[13px] text-ink-200 tabular-nums">{totalsLine(p.items)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="rule-dotted" />
          <div className="grid grid-cols-4 gap-2">
            <Stat value={bags.prepTotals.gels} label="Gels" size="sm" />
            <Stat value={fmtInt(bags.prepTotals.carbs)} label="Glucides g" size="sm" />
            <Stat value={fmtInt(bags.prepTotals.fluid)} label="Boisson ml" size="sm" />
            <Stat value={fmtInt(bags.prepTotals.sodium)} label="Sodium mg" size="sm" />
          </div>
          {bags.prepTotals.items.length > 0 && (
            <p className="text-[12px] text-ink-300 leading-snug">
              {bags.prepTotals.items.map((it) => `${it.qty} × ${it.name}`).join(' · ')}
            </p>
          )}
          {nFoods === 0 && (
            <p className="text-[12px] text-ink-500 leading-snug">
              Aucune nourriture de ravito saisie : tout est compté à porter. Indique ce que propose chaque ravito pour alléger les sacs.
            </p>
          )}
        </div>
      </div>

      <button type="button" onClick={reset} className="min-h-[44px] text-[12px] font-semibold text-ink-300 underline underline-offset-2">
        Réinitialiser le plan de cette course
      </button>
    </section>
  );
}

// --- Carte d'un point (départ, ravito, arrivée) ---------------------------------------------

function StationCard({ id, kind, index, stop, plan, computed, bags, wd, open, onToggle, patchStop, setOverride, onRemove, onManual }) {
  const st = plan.settings;
  const start = kind === 'start';
  const finish = kind === 'finish';
  const seg = start ? null : computed.segments[index];
  const exit = bags.exits[start ? 0 : index + 1]; // poches à la sortie de ce point
  const pack = bags.packs.find((p) => p.id === (start ? 'start' : id));
  const prevKm = start || index === 0 ? 0 : Number(plan.stops[index - 1].km) || 0;
  const title = start ? 'Départ · km 0' : `${finish ? 'Arrivée' : `Ravito ${index + 1}`} · km ${fmtKm(seg.km)}`;
  const exitTotals = exit && !finish ? bundleTotals(exit.items) : null;
  const detailsId = `fuel-${id}`;
  const clockParts = seg ? seg.arriveClock.label.split(' ') : [];
  const dayName = clockParts.length > 1 ? clockParts[0] : '';
  const dayOptions = [0, 1, 2, 3].map((d) => ({ d, label: wd == null ? (d ? `J+${d}` : 'Jour J') : fmtClock(d * 1440, wd).label.split(' ')[0] }));

  return (
    <article className="bg-ink-900 border border-ink-800 rounded-2xl">
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={detailsId} className="block w-full text-left p-3.5 space-y-2.5">
        <span className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-extrabold uppercase italic tracking-wide text-ink-50">{title}</span>
          <span className="flex items-center gap-2 shrink-0">
            {stop && stop.assist !== 'none' && (
              <span className="skew-utr-bg inline-flex px-2.5 py-0.5 text-[11px] font-extrabold uppercase italic text-white" style={{ '--skew-bg': stop.assist === 'bag' ? '#566331' : '#2C73B3' }}>
                {stop.assist === 'bag' ? 'Sac' : 'Assistance'}
              </span>
            )}
            <span aria-hidden="true" className="text-ink-500 text-[12px]">{open ? '▲' : '▼'}</span>
          </span>
        </span>
        {start ? (
          <span className="block text-[13px] text-ink-300 leading-snug">
            <strong className="text-ink-50 font-semibold">{fmtClock(parseTime(st.startTime) ?? 0, wd).label}</strong>
            {computed.segments[0] ? ` · ${fmtKm(computed.segments[0].distKm)} km jusqu'à ${computed.segments[0].name || (computed.segments[0].finish ? "l'arrivée" : 'Ravito 1')}` : ''}
          </span>
        ) : (
          <span className="block text-[13px] text-ink-300 leading-snug">
            <strong className="text-ink-50 font-semibold">{stop.name || (finish ? 'Arrivée' : 'Sans nom')}</strong>
            {' · '}{fmtKm(seg.distKm)} km depuis {seg.fromName}
          </span>
        )}
        {!start && (
          <span className="grid grid-cols-3 gap-2">
            <Stat value={fmtHM(seg.moveMin)} label="Tronçon" />
            <Stat value={seg.arriveClock.time} label={dayName ? `${dayName} · arrivée` : 'Arrivée'} />
            <Stat value={`+${fmtInt(seg.dplus)}`} label="D+ m" />
          </span>
        )}
        {exitTotals && (
          <span className="block text-[13px] text-ink-200 tabular-nums">
            À emporter : <strong className="text-ink-50 font-semibold">{fmtInt(exit.carry.carbs)} g glucides</strong>
            {exitTotals.gels ? ` · ${exitTotals.gels} gel${exitTotals.gels > 1 ? 's' : ''}` : ''}
            {` · ${litres(exit.carry.fluid)}`}
          </span>
        )}
      </button>
      {seg && seg.alerts.length > 0 && (
        <div className="px-3.5 pb-3.5 -mt-1 space-y-1">
          {seg.alerts.map((a, i) => <Alert key={i} level={a.level}>{a.text}</Alert>)}
        </div>
      )}

      {open && (
        <div id={detailsId} className="px-3.5 pb-4 space-y-4">
          <div className="rule-dotted" />

          {!start && (
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Txt label="Nom" value={stop.name} onChange={(v) => patchStop(stop.id, { name: v })} placeholder={finish ? 'Arrivée' : 'Nom du ravito'} maxLength={60} />
              </div>
              <Num
                label={st.kmInput === 'seg' ? 'Km depuis le précédent' : 'Km cumulés'}
                value={st.kmInput === 'seg' ? r1(seg.distKm) : stop.km}
                onChange={(v) => patchStop(stop.id, { km: st.kmInput === 'seg' ? Math.round(((prevKm) + (v || 0)) * 100) / 100 : (v || 0) })}
                hint={st.kmInput === 'seg' ? `km ${fmtKm(seg.km)} au total` : `${fmtKm(seg.distKm)} km depuis ${seg.fromName}`}
              />
              <Num label="D+ du tronçon" unit="m" value={stop.dplus} onChange={(v) => patchStop(stop.id, { dplus: v || 0 })} />
              <Num label="D- du tronçon" unit="m" value={stop.dminus} onChange={(v) => patchStop(stop.id, { dminus: v })} hint="Facultatif" />
              <Num
                label="Durée du tronçon" unit="min" value={stop.manualMin} placeholder={String(Math.round(seg.modelMin))}
                onChange={(v) => { patchStop(stop.id, { manualMin: v && v > 0 ? v : null }); onManual?.(); }}
                hint={`Modèle : ${fmtHM(seg.modelMin)}`}
              />
            </div>
          )}

          {!start && (
            <div className="space-y-2">
              <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">Heure limite</p>
              <div className="grid grid-cols-2 gap-3">
                <Txt label="Barrière horaire" type="time" value={stop.cutoff?.time || ''} onChange={(v) => patchStop(stop.id, { cutoff: v ? { day: stop.cutoff?.day || 0, time: v } : null })} />
                <Pick label="Jour" value={String(stop.cutoff?.day || 0)} onChange={(v) => stop.cutoff && patchStop(stop.id, { cutoff: { ...stop.cutoff, day: Number(v) } })}>
                  {dayOptions.map((o) => <option key={o.d} value={o.d}>{o.label}</option>)}
                </Pick>
              </div>
              {seg.cutoffMargin != null && (
                <p className="text-[12px] text-ink-300">
                  {seg.cutoffMargin >= 0 ? `Marge estimée : ${fmtHM(seg.cutoffMargin)}` : `Retard estimé : ${fmtHM(-seg.cutoffMargin)}`} (il faut repartir avant l'heure).
                </p>
              )}
            </div>
          )}

          {!start && !finish && (
            <>
              <div className="rule-dotted" />
              <div className="space-y-2">
                <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">Assistance</p>
                <Seg ariaLabel="Assistance" options={[{ id: 'none', label: 'Aucune' }, { id: 'crew', label: 'Assistance' }, { id: 'bag', label: 'Sac' }]} value={stop.assist} onChange={(v) => patchStop(stop.id, { assist: v })} />
                <p className="text-[11px] text-ink-500">{ASSIST_LABELS[stop.assist]}</p>
                <div className="grid grid-cols-2 gap-3">
                  <Num label="Arrêt prévu" unit="min" value={stop.stopMin} placeholder={String(stop.assist === 'bag' ? st.baseStopMin : st.stopMin)} onChange={(v) => patchStop(stop.id, { stopMin: v })} hint={`Par défaut ${stop.assist === 'bag' ? st.baseStopMin : st.stopMin} min`} />
                </div>
                {stop.note && <p className="text-[12px] text-ink-500 leading-snug">Fiche du plan : {stop.note}</p>}
              </div>
              <div className="rule-dotted" />
              <FoodEditor stop={stop} patchStop={patchStop} />
            </>
          )}

          {!finish && exit && (
            <>
              <div className="rule-dotted" />
              <div className="space-y-2">
                <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">À emporter en sortie</p>
                <CarryBreakdown exit={exit} next={computed.segments[start ? 0 : index + 1]} />
                <BundleEditor items={exit.items} edited={exit.edited} onChange={(items) => setOverride(exit.key, items)} emptyText="Rien à emporter pour ce tronçon." />
              </div>
            </>
          )}

          {pack && (
            <>
              <div className="rule-dotted" />
              <div className="space-y-2">
                <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">
                  {start ? 'Sac de départ' : stop.assist === 'crew' ? 'Ce que ton assistance te remet' : "Sac d'allègement"}
                </p>
                <p className="text-[12px] text-ink-300 leading-snug">
                  Nutrition perso jusqu'à {pack.untilName} (km {fmtKm(pack.untilKm)}) : besoin de tous les tronçons, moins ce que les ravitos proposent, plus {st.reservePct}% de marge.
                </p>
                <BundleEditor items={pack.items} edited={pack.edited} onChange={(items) => setOverride(pack.key, items)} emptyText="Rien à prévoir dans ce sac." />
              </div>
            </>
          )}

          {!start && !finish && (
            <button type="button" onClick={onRemove} className="min-h-[44px] text-[12px] font-semibold text-ink-300 underline underline-offset-2">
              Supprimer ce ravito
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function CarryBreakdown({ exit, next }) {
  const row = (label, c, f, s) => (
    <div className="flex items-baseline justify-between gap-2 py-1 border-b border-dashed border-ink-700 last:border-b-0">
      <span className="text-[12px] text-ink-300">{label}</span>
      <span className="text-[13px] font-technor tabular-nums text-ink-50">{fmtInt(c)} g · {fmtInt(f)} ml · {fmtInt(s)} mg</span>
    </div>
  );
  return (
    <div>
      {row(`Besoin du tronçon suivant (${fmtHM(next.moveMin)})`, exit.need.carbs, exit.need.fluid, exit.need.sodium)}
      {row('Pris sur place au ravito', exit.onSite.carbs, exit.onSite.fluid, exit.onSite.sodium)}
      {row('À emporter', exit.carry.carbs, exit.carry.fluid, exit.carry.sodium)}
      <p className="mt-1 text-[11px] text-ink-500">g glucides · ml liquide · mg sodium. Liquide sur {fmtKm(exit.carry.fluidKm)} km jusqu'à la prochaine recharge d'eau.</p>
    </div>
  );
}

function FoodEditor({ stop, patchStop }) {
  const [label, setLabel] = useState('');
  const [carbs, setCarbs] = useState(null);
  const present = FOOD_TAGS.filter((t) => t.id in (stop.foods || {}));
  const supply = onSiteSupply(stop);
  const toggle = (tag) => {
    const foods = { ...stop.foods };
    if (tag.id in foods) delete foods[tag.id];
    else foods[tag.id] = tag.portions;
    patchStop(stop.id, { foods });
  };
  const setPortions = (tag, n) => patchStop(stop.id, { foods: { ...stop.foods, [tag.id]: Math.max(0, n) } });
  const addCustom = () => {
    if (!label.trim()) return;
    patchStop(stop.id, { custom: [...(stop.custom || []), { id: newId(), label: label.trim(), carbs: Number(carbs) || 0 }] });
    setLabel('');
    setCarbs(null);
  };
  return (
    <div className="space-y-2">
      <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">Nourriture et boisson présentes</p>
      <div className="flex flex-wrap gap-1.5">
        {FOOD_TAGS.map((tag) => <Chip key={tag.id} active={tag.id in (stop.foods || {})} onClick={() => toggle(tag)}>{tag.label}</Chip>)}
      </div>
      {present.length > 0 && (
        <ul>
          {present.map((tag) => {
            const n = stop.foods[tag.id];
            return (
              <li key={tag.id} className="flex items-center gap-1 min-h-[44px] border-b border-dashed border-ink-700 last:border-b-0">
                <span className="flex-1 min-w-0 text-[13px] text-ink-100 leading-snug">
                  {tag.label}
                  <span className="block text-[11px] text-ink-500">1 portion = {tag.unit}{tag.carbs ? `, ${tag.carbs} g glu` : ''}</span>
                </span>
                <button type="button" aria-label={`Une portion de moins de ${tag.label}`} onClick={() => setPortions(tag, n - 1)} className="w-10 min-h-[44px] text-[20px] text-ink-300">−</button>
                <span className="w-7 text-center font-technor text-[20px] tabular-nums text-ink-50">{n}</span>
                <button type="button" aria-label={`Une portion de plus de ${tag.label}`} onClick={() => setPortions(tag, n + 1)} className="w-10 min-h-[44px] text-[20px] text-ink-300">+</button>
              </li>
            );
          })}
        </ul>
      )}
      {(stop.custom || []).length > 0 && (
        <ul>
          {stop.custom.map((c) => (
            <li key={c.id} className="flex items-center gap-1 min-h-[44px] border-b border-dashed border-ink-700 last:border-b-0">
              <span className="flex-1 min-w-0 text-[13px] text-ink-100">{c.label}<span className="block text-[11px] text-ink-500">{c.carbs} g glu pris</span></span>
              <button type="button" aria-label={`Retirer ${c.label}`} onClick={() => patchStop(stop.id, { custom: stop.custom.filter((x) => x.id !== c.id) })} className="w-11 min-h-[44px] text-[14px] text-ink-300">✕</button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-[1fr_88px_auto] gap-1.5 items-end">
        <Txt label="Autre aliment" value={label} onChange={setLabel} placeholder="Ex. purée en gourde" maxLength={40} />
        <Num label="Glucides" unit="g" value={carbs} onChange={setCarbs} />
        <button type="button" onClick={addCustom} className={BTN_OUTLINE}>Ajouter</button>
      </div>
      <p className="text-[12px] text-ink-300 tabular-nums">
        Pris sur place : {fmtInt(supply.carbs)} g glucides · {fmtInt(supply.fluid)} ml · {fmtInt(supply.sodium)} mg sodium
      </p>
    </div>
  );
}
