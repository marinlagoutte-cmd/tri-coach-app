// components/progress/ZoneSettings.js — « Modifier mes zones » (28/11/2026). Éditeur des bornes
// FC / Puissance / Allure sorti de l'ancien components/ZoneCharts.js, séparé de l'analyse
// (comme Strava) : même logique, mêmes clés de stockage, même double-check IA.
// - Deux jeux FC et Puissance (course / vélo), Allure pour la course seulement.
// - Mode 'auto' (Réglages > Zones d'entraînement) : bornes estimées depuis Strava, non éditables.
// - Mode 'manual' : rien n'est enregistré ni renvoyé au parent avant « Valider » ; « Valider »
//   vérifie le chevauchement en local, puis la plausibilité par les deux IA (/api/validate-zones).
// - Les zones d'allure remontent au parent (onPaceZonesChange) : elles recalculent les séances.
import { useEffect, useMemo, useState } from 'react';
import { saveToStorage } from '../../lib/storage';
import { useZonesMode } from '../../lib/zonesMode';
import { useI18n } from '../../lib/i18n';
import { estimateZonesFromActivities, findZoneOverlaps } from '../../lib/zones';
import { aiFetch } from '../../lib/aiFetch';
import {
  ZONE_STORAGE, zoneSetKey, resolveZoneSets, readStoredZones, speedToPaceLabel, paceLabelToSpeed, zoneColor,
} from '../../lib/progress/zones';
import { Segmented, useChartTheme } from './kit';

const DISCIPLINES = [
  { id: 'run', label: 'Course à pied' },
  { id: 'bike', label: 'Vélo' },
];

const METRIC_TABS = [
  { id: 'hr', label: 'FC', unit: 'bpm', disciplines: ['run', 'bike'] },
  { id: 'power', label: 'Puissance', unit: 'W', disciplines: ['run', 'bike'] },
  { id: 'pace', label: 'Allure', unit: '/km', disciplines: ['run'] },
];

const SEED_NAME = { hr: 'FC max', power: 'FTP', pace: 'VMA' };

const formatAutoDate = (iso) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }).format(d)
    : null;
};

export default function ZoneSettings({ profile, activities, onPaceZonesChange, initialDiscipline = 'run', initialMetric = 'hr' }) {
  const [discipline, setDiscipline] = useState(initialDiscipline === 'bike' ? 'bike' : 'run');
  const [metricTab, setMetricTab] = useState(initialMetric);
  const { zonesMode } = useZonesMode();
  const { lang } = useI18n();
  const theme = useChartTheme();

  const autoRun = useMemo(() => estimateZonesFromActivities(activities, 'run'), [activities]);
  const autoBike = useMemo(() => estimateZonesFromActivities(activities, 'bike'), [activities]);

  // Jeux de zones « validés » (mode manuel) et leur source tant que l'athlète ne les a pas validés.
  const [manual, setManual] = useState(() => resolveZoneSets({ stored: readStoredZones(), profile, autoRun, autoBike }));
  const [draftZones, setDraftZones] = useState(null);
  const [editing, setEditing] = useState(false);
  const [checkingAi, setCheckingAi] = useState(false);
  const [validationResult, setValidationResult] = useState(null);

  // Profil et activités arrivent en asynchrone : on recalcule le germe quand ils changent.
  // Une valeur stockée non plausible (anciens bugs d'unités) est remplacée par le germe ; l'allure
  // non encore validée est enregistrée telle quelle (comportement historique).
  useEffect(() => {
    const stored = readStoredZones();
    const next = resolveZoneSets({ stored, profile, autoRun, autoBike });
    for (const k of Object.keys(ZONE_STORAGE)) {
      const replace = k === 'pace' ? next.sources.pace !== 'manual' : stored[k] && next.sources[k] !== 'manual';
      if (replace) saveToStorage(ZONE_STORAGE[k], next.zones[k]);
    }
    setManual(next);
  }, [profile?.fcMax, profile?.ftp, profile?.vma, autoRun, autoBike]);

  // Allure n'existe que pour la course : retour sur FC si on passe au vélo.
  useEffect(() => {
    const tab = METRIC_TABS.find((t) => t.id === metricTab);
    if (!tab?.disciplines.includes(discipline)) setMetricTab('hr');
  }, [discipline, metricTab]);

  const visibleTabs = METRIC_TABS.filter((t) => t.disciplines.includes(discipline));
  const activeTab = METRIC_TABS.find((t) => t.id === metricTab) || visibleTabs[0];
  const activeDiscipline = DISCIPLINES.find((d) => d.id === discipline);
  const key = zoneSetKey(activeTab.id, discipline);
  const auto = zonesMode === 'auto' ? resolveZoneSets({ profile, autoRun, autoBike, mode: 'auto' }) : null;
  const committedZones = auto ? auto.zones[key] : manual.zones[key];
  const activeZones = auto ? committedZones : (draftZones || committedZones);

  // Changement d'onglet : le brouillon non validé est abandonné, l'édition refermée.
  // (Ne dépend pas des zones elles-mêmes, sinon le message « enregistré » s'effacerait aussitôt.)
  useEffect(() => {
    setDraftZones(committedZones);
    setValidationResult(null);
    setEditing(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discipline, metricTab]);

  // Zones changées de l'extérieur (chargement, profil) : on resynchronise seulement le brouillon.
  useEffect(() => {
    setDraftZones(committedZones);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manual]);

  useEffect(() => {
    if (!validationResult) return undefined;
    const timer = setTimeout(() => setValidationResult(null), 5000);
    return () => clearTimeout(timer);
  }, [validationResult]);

  function updateDraft(zoneKey, field, rawValue) {
    const value = metricTab === 'pace' ? paceLabelToSpeed(rawValue) : Number(rawValue);
    if (!Number.isFinite(value)) {
      setValidationResult({
        type: 'error',
        message: `Valeur non reconnue pour ${field === 'max' ? 'la borne haute de ' : ''}${zoneKey} : "${rawValue}" (${metricTab === 'pace' ? 'format attendu m:ss, ex. 5:07' : 'nombre attendu'}).`,
      });
      return;
    }
    setDraftZones((prev) => (prev || activeZones).map((z) => (z.zone === zoneKey ? { ...z, [field]: value } : z)));
  }

  async function handleValidate() {
    const zonesToCommit = draftZones || activeZones;
    const overlapIssues = findZoneOverlaps(zonesToCommit);
    if (overlapIssues.length > 0) {
      setValidationResult({ type: 'error', message: `Zones non enregistrées, chevauchement détecté : ${overlapIssues.join(' ')}` });
      return;
    }
    // Borne haute toujours enregistrée : celle saisie, sinon le bas de la zone suivante, sinon illimitée.
    const finalizedZones = zonesToCommit.map((z, i) => {
      const next = zonesToCommit[i + 1];
      return { ...z, max: Number.isFinite(z.max) ? z.max : (next ? next.min : null) };
    });

    setCheckingAi(true);
    setValidationResult(null);
    let aiResult;
    try {
      const res = await aiFetch('/api/validate-zones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zones: finalizedZones, metric: metricTab, discipline, profile, language: lang }),
      });
      aiResult = await res.json();
    } catch {
      // Panne réseau : le contrôle de chevauchement local a réussi, on enregistre quand même.
      aiResult = { ok: true, overlapIssues: [], plausible: null };
    }
    setCheckingAi(false);

    if (!aiResult.ok && aiResult.overlapIssues?.length) {
      setValidationResult({ type: 'error', message: `Zones non enregistrées, chevauchement détecté : ${aiResult.overlapIssues.join(' ')}` });
      return;
    }
    if (aiResult.plausible === false) {
      setValidationResult({
        type: 'error',
        message: `Ces bornes semblent aberrantes d'après le double-check IA${aiResult.note ? ` : ${aiResult.note}` : ''}. Ajuste-les avant de valider à nouveau.`,
      });
      return;
    }

    setManual((prev) => ({
      zones: { ...prev.zones, [key]: finalizedZones },
      sources: { ...prev.sources, [key]: 'manual' },
    }));
    saveToStorage(ZONE_STORAGE[key], finalizedZones);
    if (metricTab === 'pace' && onPaceZonesChange) onPaceZonesChange(finalizedZones);
    setEditing(false);
    setValidationResult({
      type: 'success',
      message: metricTab === 'pace'
        ? "Zones d'allure enregistrées : tes séances déjà générées viennent d'être recalculées avec ces valeurs, et l'IA s'appuiera dessus pour les prochaines générations."
        : `Zones ${activeTab.label.toLowerCase()} (${activeDiscipline.label.toLowerCase()}) enregistrées et prises en compte pour les séances.`,
    });
  }

  function handleCancelEdit() {
    setDraftZones(committedZones);
    setValidationResult(null);
    setEditing(false);
  }

  const discLabel = activeDiscipline.label.toLowerCase();
  let note = null;
  if (auto) {
    const est = (discipline === 'bike' ? autoBike : autoRun).meta[metricTab === 'hr' ? 'hrEst' : metricTab === 'power' ? 'powerEst' : 'vmaEst'];
    if (auto.sources[key] === 'auto-fallback' || !est) {
      note = { warn: true, text: `Pas encore assez de séances ${discLabel} avec un effort continu de 18 à 70 minutes pour calculer les zones ${activeTab.label.toLowerCase()} automatiquement : zones ci-dessous basées sur ton profil (${SEED_NAME[metricTab]} déclarée) en attendant. Synchronise davantage de séances pour affiner.` };
    } else {
      const dateLabel = formatAutoDate(est.date);
      const dateSuffix = dateLabel ? `, le ${dateLabel}` : '';
      note = {
        warn: false,
        text: metricTab === 'pace'
          ? `VMA estimée à ${est.value} km/h d'après ta meilleure sortie course (${est.distanceKm} km en ${est.durationMin} min${dateSuffix}).`
          : `${metricTab === 'hr' ? 'FC de seuil' : 'FTP'} estimée à ${est.value} ${activeTab.unit} (95 % de ta meilleure moyenne sur un effort continu) d'après ta meilleure sortie ${discLabel} (${est.durationMin} min, ${metricTab === 'hr' ? `${est.averageHr} bpm` : `${est.averageWatts} W`} de moyenne${dateSuffix}).`,
      };
    }
  } else if (manual.sources[key] === 'strava') {
    note = { warn: false, text: `Valeurs de départ calculées depuis ta meilleure séance ${discLabel} Strava (protocole test ~20 min) : modifie-les si besoin, « Valider » enregistre ta propre valeur.` };
  } else if (manual.sources[key] === 'generic') {
    note = { warn: true, text: `Valeurs de départ génériques (pas encore de ${SEED_NAME[metricTab]} déclarée ni de séance ${discLabel} exploitable) : à ajuster, ou renseigne ton profil / synchronise des séances pour un calcul plus précis.` };
  }

  const canEdit = !auto && editing;
  const formatVal = (v) => (metricTab === 'pace' ? speedToPaceLabel(v) : v);
  const unit = activeTab.unit;
  const field = 'w-[68px] min-h-[44px] px-2 text-right font-technor text-[15px] tabular-nums rounded-sm';

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Segmented ariaLabel="Discipline" value={discipline} onChange={setDiscipline} options={DISCIPLINES} />
        <Segmented ariaLabel="Type de zones" value={activeTab.id} onChange={setMetricTab} options={visibleTabs} />
      </div>

      {note && (
        <p className={`rounded-md border px-3 py-2.5 text-[13px] leading-snug ${note.warn ? 'border-terrain/50 text-terrain dark:border-terrain-light/50 dark:text-terrain-light' : 'border-ink-800 text-ink-300'}`}>
          {note.text}
        </p>
      )}

      <div>
        <div className="flex items-center gap-2 pb-1 text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">
          <span className="flex-1">Zone</span>
          <span className="w-[68px] text-right">De</span>
          <span className="w-2" aria-hidden="true" />
          <span className="w-[68px] text-right">À</span>
          <span className="w-9" />
        </div>
        <ul className="divide-y divide-dashed divide-ink-800">
          {activeZones.map((z, i) => {
            const next = activeZones[i + 1];
            const high = Number.isFinite(z.max) ? z.max : (next ? next.min : null);
            return (
              // Clé avec onglet + édition : les champs sont non contrôlés (defaultValue relu au montage seulement).
              <li key={`${discipline}-${metricTab}-${z.zone}-${auto ? z.min : 'manual'}-${editing}`} className="flex items-center gap-2 min-h-[52px] py-1">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: zoneColor(i, theme.dark) }} aria-hidden="true" />
                <span className="flex-1 min-w-0">
                  <span className="font-technor text-[14px] text-ink-50 mr-1.5">{z.zone}</span>
                  <span className="text-[13px] text-ink-300">{z.label}</span>
                </span>
                {canEdit ? (
                  <input
                    type={metricTab === 'pace' ? 'text' : 'number'}
                    inputMode={metricTab === 'pace' ? 'text' : 'numeric'}
                    defaultValue={formatVal(z.min)}
                    onBlur={(e) => updateDraft(z.zone, 'min', e.target.value)}
                    aria-label={`${z.zone} borne basse`}
                    className={`${field} bg-ink-900 border border-ink-700 text-ink-50`}
                  />
                ) : (
                  <span className={`${field} flex items-center justify-end text-ink-50`}>{formatVal(z.min)}</span>
                )}
                <span className="w-2 text-center text-ink-500" aria-hidden="true">–</span>
                {high == null ? (
                  <span className={`${field} flex items-center justify-end text-ink-500`} aria-label={`${z.zone} borne haute : illimitée`}>∞</span>
                ) : canEdit ? (
                  <input
                    type={metricTab === 'pace' ? 'text' : 'number'}
                    inputMode={metricTab === 'pace' ? 'text' : 'numeric'}
                    defaultValue={formatVal(high)}
                    onBlur={(e) => updateDraft(z.zone, 'max', e.target.value)}
                    aria-label={`${z.zone} borne haute`}
                    className={`${field} bg-ink-900 border border-ink-700 text-ink-50`}
                  />
                ) : (
                  <span className={`${field} flex items-center justify-end text-ink-50`}>{formatVal(high)}</span>
                )}
                <span className="w-9 text-[12px] text-ink-400 shrink-0">{unit}</span>
              </li>
            );
          })}
        </ul>
      </div>

      {auto ? (
        <p className="text-[13px] text-ink-400 leading-snug">
          Bornes calculées automatiquement, non modifiables ici : passe en « Manuel » dans Réglages &gt; Zones d'entraînement pour les éditer toi-même.
        </p>
      ) : editing ? (
        <div className="space-y-2">
          <p className="text-[13px] text-ink-400 leading-snug">
            Modifie la borne basse et/ou la borne haute de chaque zone. Un chevauchement entre deux zones sera signalé avant l'enregistrement, avec vérification par les deux IA.
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={handleCancelEdit}
              disabled={checkingAi}
              className="skew-utr flex-1 min-h-[44px] border border-ink-700 disabled:opacity-50"
            >
              <span className="block text-[13px] font-extrabold uppercase italic tracking-wide text-ink-200">Annuler</span>
            </button>
            <button
              type="button"
              onClick={handleValidate}
              disabled={checkingAi}
              className="flex-[2] min-h-[44px] bg-volt-500 text-white text-[13px] font-extrabold uppercase italic tracking-wide disabled:opacity-60"
            >
              {checkingAi ? 'Vérification par les deux IA…' : 'Valider'}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="skew-utr w-full min-h-[44px] border border-volt-500"
        >
          <span className="block text-[13px] font-extrabold uppercase italic tracking-wide text-volt-500">Modifier les bornes</span>
        </button>
      )}

      {validationResult && (
        <div
          role={validationResult.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-md border pl-3 text-[13px] leading-snug ${
            validationResult.type === 'success'
              ? 'border-foret/50 text-foret dark:border-foret-light/50 dark:text-foret-light'
              : 'border-terrain/50 text-terrain dark:border-terrain-light/50 dark:text-terrain-light'
          }`}
        >
          <span className="flex-1 py-2.5">{validationResult.message}</span>
          <button type="button" onClick={() => setValidationResult(null)} aria-label="Fermer le message" className="w-11 h-11 shrink-0 flex items-center justify-center text-[20px] leading-none">
            ×
          </button>
        </div>
      )}
    </div>
  );
}
