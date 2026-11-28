import React, { useEffect, useMemo, useState } from 'react';
import NutritionPlanner from './NutritionPlanner';
import TrailFuelPlanner from './TrailFuelPlanner';
import TriFuelBags from './TriFuelBags';
import { Seg, Num, Txt, Pick, Alert } from './FuelUi';
import { deriveRaceProfile, buildStaticAdvice, raceToConstraints, TIER_LABELS } from '../lib/nutritionData';
import { trailRacesFromPlan, triRacesFromPlan, TRI_FORMATS } from '../lib/trailRaces';
import { estimateTrailDurationMin, defaultTriSettings, computeTri, triFormat } from '../lib/trailFuel';
import { STORAGE_KEYS, loadFromStorage } from '../lib/storage';
import { useI18n } from '../lib/i18n';
import { aiFetch } from '../lib/aiFetch';

function AdviceBlock({ title, text, loading, verified }) {
  const { t } = useI18n();
  return (
    <div className="bg-ink-900 border border-ink-800 rounded-2xl p-4 space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] text-ink-50">{title}</h3>
        {verified && <span className="text-[11px] font-bold shrink-0" style={{ color: 'rgb(var(--c-good))' }}>✓ {t('nutrition.verified')}</span>}
      </div>
      <p className={`text-[13px] text-ink-200 leading-relaxed whitespace-pre-line ${loading ? 'opacity-50' : ''}`}>{text}</p>
    </div>
  );
}

const fmtDate = (d) => {
  const dt = new Date(`${d}T12:00:00Z`);
  return Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const r1 = (n) => Math.round(n * 10) / 10;

export default function NutritionPanel({ profile, trainingPlan, sportType, constraints, seasonRaces, seasonGuide }) {
  const { t, lang } = useI18n();

  // --- Choix de la discipline et de la course ------------------------------------------------
  const trailRaces = useMemo(() => trailRacesFromPlan(seasonRaces), [seasonRaces]);
  const triRaces = useMemo(() => triRacesFromPlan(seasonRaces), [seasonRaces]);
  const today = new Date().toISOString().slice(0, 10);

  const [discipline, setDiscipline] = useState(sportType === 'running' ? 'trail' : 'triathlon');
  const [trailId, setTrailId] = useState(null); // null = prochaine course de trail du plan
  const [custom, setCustom] = useState(() => {
    const p = loadFromStorage(STORAGE_KEYS.trailFuelPlans, {})?.custom;
    return { name: p?.name && p.name !== 'Autre course' ? p.name : '', km: p?.km || '', dplus: p?.dplus || '' };
  });
  const [triRaceId, setTriRaceId] = useState(null); // null = prochain triathlon du plan
  const [triFormatId, setTriFormatId] = useState(null);

  const trailSel = trailId ?? (trailRaces.find((r) => r.date >= today)?.id || trailRaces[0]?.id || 'custom');
  const trailRace = useMemo(() => {
    if (trailSel === 'custom') return { id: 'custom', custom: true, name: custom.name.trim() || 'Autre course', km: Number(custom.km) || 0, dplus: Number(custom.dplus) || 0 };
    const r = trailRaces.find((x) => x.id === trailSel);
    return r ? { ...r, km: r.km || 0, dplus: r.dplus || 0 } : null;
  }, [trailSel, trailRaces, custom]);

  const triRaceSel = triRaceId ?? (triRaces.find((r) => r.sport === 'triathlon' && r.date >= today)?.id || triRaces.find((r) => r.date >= today)?.id || triRaces[0]?.id || 'other');
  const triRace = triRaces.find((r) => r.id === triRaceSel) || null;
  const triFormatSel = triFormatId ?? triRace?.formatId ?? 'm';
  const triFmt = triFormat(triFormatSel);
  const duathlon = triRace?.sport === 'duathlon' && triRace.formatId === triFormatSel;

  // Durée estimée remontée par le planificateur (prime sur l'estimation de départ pour le conseil).
  const [est, setEst] = useState({});
  const estKey = discipline === 'trail' ? `trail:${trailRace?.id}` : `tri:${triRaceSel}:${triFormatSel}`;
  const onEstimate = (min) => setEst((e) => (e.key === estKey && e.min === min ? e : { key: estKey, min }));
  const estimate = est.key === estKey ? est.min : null;

  // Course explicite pour le conseil (deriveRaceProfile) : distance, D+, durée estimée.
  const race = useMemo(() => {
    if (discipline === 'trail') {
      if (!trailRace?.km) return null;
      return {
        sport: 'trail', label: trailRace.name, distanceKm: trailRace.km, elevationM: trailRace.dplus,
        durationMin: estimate || estimateTrailDurationMin(trailRace.km, trailRace.dplus),
      };
    }
    const sport = duathlon ? 'duathlon' : 'triathlon';
    const distances = duathlon
      ? { run: triFmt.runKm, bike: triFmt.bikeKm, run2: r1(triFmt.runKm / 2) }
      : { swim: triFmt.swimM / 1000, bike: triFmt.bikeKm, run: triFmt.runKm };
    return {
      sport, label: `${duathlon ? 'Duathlon' : 'Triathlon'} ${triFmt.label}`, formatLabel: triFmt.label, distances,
      distanceKm: Object.values(distances).reduce((a, b) => a + b, 0),
      durationMin: estimate || computeTri(triFormatSel, defaultTriSettings(triFormatSel), { duathlon }).phases.totalMin,
    };
  }, [discipline, trailRace, estimate, duathlon, triFmt, triFormatSel]);

  const raceProfile = useMemo(
    () => deriveRaceProfile({ constraints, trainingPlan, sportType, race }),
    [constraints, trainingPlan, sportType, race]
  );
  const staticAdvice = useMemo(() => buildStaticAdvice(raceProfile), [raceProfile]);
  const raceKey = `${discipline}:${discipline === 'trail' ? trailRace?.id : `${triRaceSel}:${triFormatSel}`}`;

  const [training, setTraining] = useState(staticAdvice.trainingAdvice);
  const [raceAdvice, setRaceAdvice] = useState(staticAdvice.raceAdvice);
  const [verified, setVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [genericSummary, setGenericSummary] = useState('');
  const [trailSummary, setTrailSummary] = useState('');
  const planSummary = [discipline === 'trail' ? trailSummary : '', genericSummary].filter(Boolean).join(' ');

  const [question, setQuestion] = useState('');
  const [qaHistory, setQaHistory] = useState([]);
  const [asking, setAsking] = useState(false);

  // Les deux paragraphes s'affichent instantanément avec un texte déterministe (toujours
  // disponible, jamais d'écran d'attente) puis sont discrètement remplacés par une version
  // personnalisée par l'IA une fois générée — voir lib/nutritionData.js pour le texte par défaut.
  // La course choisie ici (distance, format) est transmise sous forme de contraintes équivalentes,
  // pour que /api/nutrition conseille sur elle et non sur l'objectif du plan.
  const aiConstraints = useMemo(() => raceToConstraints(race, constraints), [race, constraints]);
  const loadAiAdvice = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await aiFetch('/api/nutrition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile, trainingPlan, sportType: raceProfile.sportType, constraints: aiConstraints, language: lang }),
      });
      const data = await res.json();
      if (data.error) {
        setError(data.error);
      } else {
        setTraining(data.trainingAdvice);
        setRaceAdvice(data.raceAdvice);
        setVerified(data.verified);
      }
    } catch (e) {
      // Silencieux : le texte statique déjà affiché reste une réponse valable.
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setTraining(staticAdvice.trainingAdvice);
    setRaceAdvice(staticAdvice.raceAdvice);
    setVerified(false);
    loadAiAdvice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceProfile.tier, raceProfile.sportType, raceKey]);

  const askQuestion = async (e) => {
    e?.preventDefault();
    if (!question.trim() || asking) return;
    const q = question;
    setQuestion('');
    setAsking(true);
    setQaHistory((prev) => [...prev, { role: 'user', text: q }]);
    try {
      const res = await aiFetch('/api/nutrition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile, trainingPlan, constraints: aiConstraints, question: q, planSummary, language: lang }),
      });
      const data = await res.json();
      setQaHistory((prev) => [...prev, { role: 'coach', text: data.error || data.answer, verified: data.verified }]);
    } catch (e) {
      setQaHistory((prev) => [...prev, { role: 'coach', text: lang === 'en' ? 'Error while answering.' : lang === 'es' ? 'Error al responder.' : "Erreur lors de la réponse." }]);
    } finally {
      setAsking(false);
    }
  };

  const chooseTriRace = (id) => {
    setTriRaceId(id);
    const r = triRaces.find((x) => x.id === id);
    if (r?.formatId) setTriFormatId(r.formatId);
  };
  const chooseTriFormat = (fid) => {
    setTriFormatId(fid);
    if (triRace && triRace.formatId !== fid) setTriRaceId('other');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm text-ink-50">{t('nutrition.title')}</h2>
          <p className="text-[11px] text-ink-500 mt-0.5 truncate">{TIER_LABELS[raceProfile.tier]} · {raceProfile.label}</p>
        </div>
        <button
          onClick={loadAiAdvice}
          disabled={loading}
          className="text-xs font-bold text-volt-500 border border-volt-500/40 px-3 min-h-[44px] rounded disabled:opacity-50 shrink-0"
        >
          {t('nutrition.regenerate')}
        </button>
      </div>

      {/* Discipline et course */}
      <div className="space-y-3">
        <Seg
          ariaLabel="Type de course"
          options={[{ id: 'triathlon', label: 'Triathlon' }, { id: 'trail', label: 'Trail' }]}
          value={discipline}
          onChange={setDiscipline}
        />
        {discipline === 'trail' ? (
          <div className="space-y-3">
            <Pick label="Course" value={trailSel} onChange={setTrailId}>
              {trailRaces.map((r) => <option key={r.id} value={r.id}>{r.name}{r.km ? ` · ${r.km} km` : ''}</option>)}
              <option value="custom">Autre course…</option>
            </Pick>
            {trailSel === 'custom' ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <Txt label="Nom (facultatif)" value={custom.name} onChange={(v) => setCustom((c) => ({ ...c, name: v }))} placeholder="Ex. Trail des crêtes" maxLength={60} />
                </div>
                <Num label="Distance" unit="km" value={custom.km === '' ? null : custom.km} onChange={(v) => setCustom((c) => ({ ...c, km: v ?? '' }))} />
                <Num label="Dénivelé positif" unit="m D+" value={custom.dplus === '' ? null : custom.dplus} onChange={(v) => setCustom((c) => ({ ...c, dplus: v ?? '' }))} />
              </div>
            ) : trailRace && (
              <p className="text-[13px] text-ink-300 leading-snug">
                {trailRace.km ? `${trailRace.km} km` : 'Distance non lue'}{trailRace.dplus ? ` · ${trailRace.dplus.toLocaleString('fr-FR')} m D+` : ''}
                {trailRace.date ? ` · ${fmtDate(trailRace.date)}` : ''}{trailRace.place ? ` · ${trailRace.place}` : ''}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <Pick label="Ma course" value={triRaceSel} onChange={chooseTriRace}>
              {triRaces.map((r) => <option key={r.id} value={r.id}>{r.name}{r.formatId ? ` · ${r.formatId.toUpperCase()}` : ''}</option>)}
              <option value="other">Autre course</option>
            </Pick>
            <div>
              <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 mb-1.5">Format</p>
              <Seg ariaLabel="Format du triathlon" options={TRI_FORMATS.map((f) => ({ id: f.id, label: f.label }))} value={triFormatSel} onChange={chooseTriFormat} />
              <p className="mt-1.5 text-[13px] text-ink-300">{triFmt.swimM} m · {triFmt.bikeKm} km · {triFmt.runKm} km</p>
            </div>
          </div>
        )}
      </div>

      {error && <Alert level="danger">{error}</Alert>}

      <AdviceBlock title={t('nutrition.training')} text={training} loading={loading} verified={verified} />
      <AdviceBlock title={t('nutrition.race')} text={raceAdvice} loading={loading} verified={verified} />

      {discipline === 'trail' ? (
        trailRace?.km ? (
          <TrailFuelPlanner key={trailRace.id} race={trailRace} guide={seasonGuide} onEstimate={onEstimate} onSummaryChange={setTrailSummary} />
        ) : (
          <p className="text-[13px] text-ink-300 leading-snug">
            {trailSel === 'custom' ? 'Saisis la distance de la course pour préparer tes ravitos.' : "La distance de cette course n'est pas lisible dans la fiche du plan : choisis « Autre course » et saisis-la."}
          </p>
        )
      ) : (
        <TriFuelBags
          key={`${triRaceSel}:${triFormatSel}`}
          storeKey={`tri:${triRaceSel}:${triFormatSel}`}
          formatId={triFormatSel}
          duathlon={duathlon}
          onEstimate={onEstimate}
        />
      )}

      <details>
        <summary className="list-none [&::-webkit-details-marker]:hidden min-h-[44px] flex items-center justify-between cursor-pointer text-[13px] font-extrabold uppercase italic text-ink-50 border-b border-dashed border-ink-700">
          Planificateur libre
          <span className="flex items-center gap-2 text-[11px] font-semibold normal-case not-italic text-ink-500">par km ou par heure <span aria-hidden="true">▼</span></span>
        </summary>
        <div className="pt-3">
          <NutritionPlanner
            profile={profile}
            sportType={sportType}
            constraints={constraints}
            trainingPlan={trainingPlan}
            race={race}
            onSummaryChange={setGenericSummary}
          />
        </div>
      </details>

      <div className="bg-ink-900 border border-ink-800 rounded-2xl p-4 space-y-3">
        <h3 className="text-[13px] text-ink-50">{t('nutrition.question')}</h3>
        <p className="text-[11px] text-ink-500">{t('nutrition.questionExample')}</p>

        {qaHistory.length > 0 && (
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {qaHistory.map((m, i) => (
              <div key={i} className={`text-xs p-2.5 rounded-xl ${m.role === 'user' ? 'bg-volt-500/10 border border-volt-500/20 text-ink-50' : 'bg-ink-950 border border-ink-800 text-ink-200'}`}>
                {m.role === 'coach' && m.verified && <span className="block text-[11px] font-bold mb-1" style={{ color: 'rgb(var(--c-good))' }}>✓ {t('nutrition.verified')}</span>}
                <p className="whitespace-pre-line leading-relaxed">{m.text}</p>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={askQuestion} className="flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t('nutrition.questionPlaceholder')}
            className="flex-1 min-w-0 bg-ink-950 border border-ink-800 rounded px-3 min-h-[44px] text-xs text-ink-50 placeholder-ink-500 focus:border-volt-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={asking}
            className="bg-volt-500 disabled:opacity-50 text-white px-4 min-h-[44px] text-xs font-bold"
          >
            {t('common.send')}
          </button>
        </form>
      </div>

      <p className="text-[11px] text-ink-600 text-center">
        {t('nutrition.disclaimer')}
      </p>
    </div>
  );
}
