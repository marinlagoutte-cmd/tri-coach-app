// components/SessionFeedback.js
//
// Ressenti d'une séance : dureté /10, forme /10 et une note libre facultative. Partagé entre la fiche
// de la séance prévue (WorkoutDetail) et la fiche de l'activité Strava associée (ActivityDetail) :
// une fois l'association confirmée, le calendrier ouvre la fiche Strava, il faut donc pouvoir y
// donner — et corriger — son ressenti.
import React, { useEffect, useState } from 'react';
import { CircleCheck, Pencil } from 'lucide-react';
import { FEEDBACK_NOTE_MAX } from '../lib/feedback';

function RatingSlider({ label, value, onChange, hint }) {
  return (
    <div>
      <div className="flex justify-between items-center mb-1">
        <span className="text-[12px] font-medium text-ink-300">{label}</span>
        <span className="text-[13px] font-semibold text-volt-500 tabular-nums">{value}/10</span>
      </div>
      <input
        type="range"
        min="1"
        max="10"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-volt-500"
      />
      {hint && <p className="text-[10px] text-ink-500 mt-0.5">{hint}</p>}
    </div>
  );
}

export default function SessionFeedback({ workout, existingFeedback, pendingAdjustment, onSubmit, onLighten, onKeep, startLabel = 'Valider la séance' }) {
  const [showForm, setShowForm] = useState(false);
  const [difficulty, setDifficulty] = useState(5);
  const [capacity, setCapacity] = useState(5);
  const [note, setNote] = useState('');
  const [justValidated, setJustValidated] = useState(false);

  const isPending = pendingAdjustment?.workout?.id === workout.id;

  // Micro-pulse au tap : on ne rejoue l'animation qu'une fois, juste après la
  // validation, puis on la coupe pour ne pas boucler indéfiniment sur le badge.
  useEffect(() => {
    if (!justValidated) return undefined;
    const t = setTimeout(() => setJustValidated(false), 1400);
    return () => clearTimeout(t);
  }, [justValidated]);

  const openForm = () => {
    setDifficulty(existingFeedback?.difficulty ?? 5);
    setCapacity(existingFeedback?.capacity ?? 5);
    setNote(existingFeedback?.note || '');
    setShowForm(true);
  };

  if (isPending) {
    return (
      <div className="bg-amber-500/10 border border-amber-500/30 p-3 rounded-xl space-y-2">
        <p className="text-[11px] text-amber-300 leading-relaxed">⚠️ {pendingAdjustment.analysis.reason}</p>
        <p className="text-[11px] text-ink-300">Faut-il alléger la suite de la semaine ?</p>
        <div className="flex gap-2">
          <button onClick={onLighten} className="flex-1 bg-volt-500 hover:bg-volt-600 text-white font-bold px-3 py-2 rounded-xl text-[11px] min-h-tap">
            Alléger la semaine
          </button>
          <button onClick={onKeep} className="flex-1 bg-ink-800 hover:bg-ink-700 text-ink-50 font-bold px-3 py-2 rounded-xl text-[11px] min-h-tap">
            Garder comme ça
          </button>
        </div>
      </div>
    );
  }

  if (existingFeedback && !showForm) {
    return (
      <div
        className={`bg-emerald-950/40 border border-emerald-800 p-3 rounded-xl text-[11px] text-emerald-300 space-y-1.5 ${justValidated ? 'animate-pulseGlow' : ''}`}
      >
        <div className="flex justify-between items-center gap-2">
          <span>✅ Séance validée</span>
          <span className="font-mono">Dureté {existingFeedback.difficulty}/10 · Forme {existingFeedback.capacity}/10</span>
        </div>
        {existingFeedback.note && <p className="text-ink-300 leading-relaxed whitespace-pre-line">« {existingFeedback.note} »</p>}
        <button
          type="button"
          onClick={openForm}
          className="inline-flex items-center gap-1.5 min-h-tap text-[11px] font-semibold text-emerald-200"
        >
          <Pencil size={13} aria-hidden="true" /> Modifier mon ressenti
        </button>
      </div>
    );
  }

  if (!showForm) {
    return (
      <button
        onClick={openForm}
        className="w-full min-h-[46px] rounded-full bg-volt-500 text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2"
      >
        <CircleCheck size={17} aria-hidden="true" /> {startLabel}
      </button>
    );
  }

  return (
    <div className="bg-ink-950 border border-ink-800 p-3 rounded-xl space-y-3">
      <RatingSlider label="Dureté ressentie" value={difficulty} onChange={setDifficulty} hint="1 = très facile, 10 = extrêmement dur" />
      <RatingSlider label="Forme physique" value={capacity} onChange={setCapacity} hint="1 = mauvaise forme, 10 = en pleine forme" />
      <div>
        <label htmlFor={`fb-note-${workout.id}`} className="text-[12px] font-medium text-ink-300 block mb-1">Sensations (facultatif)</label>
        <textarea
          id={`fb-note-${workout.id}`}
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, FEEDBACK_NOTE_MAX))}
          rows={2}
          placeholder="Jambes lourdes, bon rythme, douleur à la cheville…"
          className="w-full bg-ink-900 border border-ink-800 rounded-xl p-2.5 text-xs text-ink-50 resize-none"
        />
      </div>
      <div className="flex gap-2">
        {existingFeedback && (
          <button
            type="button"
            onClick={() => setShowForm(false)}
            className="bg-ink-800 hover:bg-ink-700 text-ink-50 font-bold px-3 py-2 rounded-xl text-xs min-h-tap"
          >
            Annuler
          </button>
        )}
        <button
          onClick={() => { onSubmit(difficulty, capacity, note); setShowForm(false); setJustValidated(true); }}
          className="flex-1 bg-volt-500 hover:bg-volt-600 text-white font-bold px-3 py-2 rounded-xl text-xs min-h-tap"
        >
          {existingFeedback ? 'Mettre à jour mon ressenti' : 'Envoyer mon ressenti'}
        </button>
      </div>
    </div>
  );
}
