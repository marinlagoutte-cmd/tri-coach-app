import { Check } from 'lucide-react';
import { sportMeta, SportDot } from './ui/sport';
import Stat from './ui/Stat';
import React, { useEffect, useRef } from 'react';
import { shortLabel, parseClubSessionDesc, parseDurationMinutes, classifyDiscipline } from '../lib/workouts';
import { groupActivitiesByDayThisWeek, formatKm, formatDurationFromSeconds, isoDateToDayName } from '../lib/stravaMatch';
import { stravaSportToDiscipline } from '../lib/stravaClient';

export { shortLabel };

// Chiffres d'une activité réalisée dans une pastille : l'escalier n'a pas de distance, son D+ la remplace.
const activityStats = (a) => (stravaSportToDiscipline(a.sport_type) === 'ESCALIER'
  ? `${formatDurationFromSeconds(a.moving_time_s)} · ${Math.round(a.total_elevation_m || 0)} m D+`
  : `${formatKm(a.distance_m)} · ${formatDurationFromSeconds(a.moving_time_s)}`);

// Pastille compacte pour une activité Strava RÉALISÉE ce jour-là (ligne sous les
// séances prévues). Volontairement minimaliste : distance/durée + indicateur de
// correspondance, le détail complet (carte, FC, puissance, analyse IA) est dans
// ActivityDetail.js, ouvert au clic.
function ActivityPill({ activity, onSelectActivity }) {
  const discipline = stravaSportToDiscipline(activity.sport_type);
  return (
    <button
      type="button"
      onClick={() => onSelectActivity?.(activity)}
      className="w-full text-left rounded-lg p-1.5 border transition-all active:scale-[0.98]"
      style={{ borderColor: 'rgba(252,76,2,0.4)', backgroundColor: 'rgba(252,76,2,0.08)' }}
    >
      <div className="flex items-center gap-1">
        <span className="text-[10px] font-black" style={{ color: '#FC4C02' }}>●</span>
        <span className={`text-[10px] font-bold px-1 py-0.5 rounded border shrink-0 uppercase font-mono leading-none ${badgeClass(discipline || '')}`}>
          {shortLabel(discipline || '')}
        </span>
        {activity.matched_workout_id && (
          <span className="text-emerald-400 font-bold text-[10px] ml-auto" title="Associée à la séance prévue">🔗</span>
        )}
      </div>
      <p className="text-[10px] font-mono text-ink-300 mt-1 truncate">
        {activityStats(activity)}
      </p>
    </button>
  );
}

export function badgeClass(type) {
  switch (shortLabel(type)) {
    case 'SWIM':
      return 'bg-cyan-950 text-cyan-400 border-cyan-800';
    case 'BIKE':
      return 'bg-amber-950 text-amber-400 border-amber-800';
    case 'RUN':
      return 'bg-emerald-950 text-emerald-400 border-emerald-800';
    case 'BRICK':
      return 'bg-purple-950 text-purple-400 border-purple-800';
    case 'STAIR':
      return 'bg-ink-900 text-ink-100 border-ink-700';
    default:
      return 'bg-ink-900 text-ink-400 border-ink-800';
  }
}

function SessionPill({ workout, compact, onSelectWorkout, isValidated, hideOwnBadge }) {
  const isRest = workout.type === 'REPOS';
  const isSwim = shortLabel(workout.type) === 'SWIM';
  const swimTotalMeters = isSwim ? parseClubSessionDesc(workout.desc)?.total : null;
  return (
    <button
      type="button"
      onClick={() => onSelectWorkout?.(workout)}
      className={`w-full text-left rounded-xl p-2 transition-all border ${
        isValidated
          ? 'border-emerald-500/40 bg-emerald-500/5 active:scale-[0.98]'
          : isRest
          ? 'border-transparent opacity-60'
          : 'border-ink-800 bg-ink-950 active:scale-[0.98]'
      }`}
    >
      {/* Carte compacte : discipline, titre, intensité sur une ligne, puis durée · créneau · volume.
          La structure complète de la séance n'est plus répétée ici : elle est dans la fiche (clic). */}
      <div className="flex justify-between items-center gap-1.5 mb-1">
        {!hideOwnBadge && (
          <span className={`inline-flex items-center gap-1.5 min-w-0 text-[11px] font-medium ${sportMeta(workout.type).text}`}>
            <SportDot type={workout.type} size={18} />
            <span className="truncate">{sportMeta(workout.type).name}</span>
          </span>
        )}
        <span className="flex items-center gap-1 shrink-0 ml-auto">
          {isValidated && <Check size={14} strokeWidth={2.8} className="text-emerald-500" aria-label="Séance validée" />}
          {workout.modified && <span className="w-1.5 h-1.5 rounded-full bg-volt-500" title="Séance modifiée" aria-hidden="true" />}
        </span>
      </div>
      <p className="text-[13px] font-semibold text-ink-50 leading-snug break-words hyphens-auto line-clamp-2">
        {workout.title}
      </p>
      {!isRest && workout.intensity && (
        <p className="text-[12px] font-semibold text-volt-500 mt-0.5 leading-snug tabular-nums truncate">{workout.intensity}</p>
      )}
      {!isRest && (
        <p className="text-[11px] text-ink-400 mt-0.5 truncate tabular-nums">
          <span className="font-bold text-ink-100">{workout.duration}</span>
          {/* Créneau (plan de saison importé : Matin / Midi / Soir…) */}
          {workout.slot && <span> · {workout.slot}</span>}
          {/* Total en mètres (natation) extrait du "desc" façon feuille de club (voir
              lib/workouts.js:parseClubSessionDesc) : un repère volume en un coup d'œil. */}
          {swimTotalMeters && <span className="text-cyan-500"> · {swimTotalMeters}</span>}
          {workout.dplus ? <span className="text-emerald-500"> · {workout.dplus} m D+</span> : null}
        </p>
      )}
    </button>
  );
}

// Couleur de trait utilisée par le connecteur SVG entre deux séances d'un
// même jour double ("brick") — reprend les teintes de discipline, afin que le dégradé du
// connecteur corresponde aux couleurs utilisées ailleurs pour natation / vélo / course.
function connectorColor(type) {
  switch (shortLabel(type)) {
    case 'SWIM':
      return '#22d3ee'; // cyan-400
    case 'BIKE':
      return '#fbbf24'; // amber-400
    case 'RUN':
      return '#34d399'; // emerald-400
    default:
      return '#a78bfa'; // violet-400 (enchaînement / autre)
  }
}

// Connecteur visuel entre deux séances d'un même jour double : un trait SVG
// vertical en dégradé discipline A → discipline B, avec la mention « double » discrète.
function BrickConnector({ sessions }) {
  const gradId = `brick-grad-${sessions.map((s) => s.id).join('-')}`;
  const colorA = connectorColor(sessions[0].type);
  const colorB = connectorColor(sessions[sessions.length - 1].type);
  return (
    <div className="flex items-center justify-center gap-1.5 shrink-0">
      <svg width="10" height="12" viewBox="0 0 10 16" preserveAspectRatio="none" className="shrink-0">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={colorA} />
            <stop offset="100%" stopColor={colorB} />
          </linearGradient>
        </defs>
        <line x1="5" y1="0" x2="5" y2="16" stroke={`url(#${gradId})`} strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="text-[10px] font-medium text-ink-500 whitespace-nowrap">double</span>
    </div>
  );
}

// Pastille FUSIONNÉE : une séance prévue dont l'association Strava a été
// CONFIRMÉE (voir ActivityDetail.js, bouton "Confirmer") — remplace la paire
// SessionPill + ActivityPill par une seule pastille "prévu → réalisé", pour ne
// pas doubler l'affichage d'une même séance dans le calendrier une fois que
// l'athlète a validé la correspondance.
//
// PLACEMENT (demande explicite de l'athlète) : affichée sous le jour RÉELLEMENT effectué
// (celui de l'activité Strava), jamais sous le jour initialement PLANIFIÉ — voir
// plannedDayIfDifferent, qui indique alors "prévue [jour]" pour ne pas perdre ce repère.
// Là où la séance était planifiée à l'origine, voir MovedSessionPill ci-dessous.
function MergedSessionPill({ workout, activity, compact, onSelectActivity, isValidated, hideOwnBadge, plannedDayIfDifferent }) {
  return (
    <button
      type="button"
      onClick={() => onSelectActivity?.(activity)}
      className="w-full text-left rounded-lg p-2 transition-all border border-emerald-600/70 bg-emerald-950/20 hover:border-emerald-500 active:scale-[0.98]"
    >
      <div className="flex justify-between items-center gap-1 mb-1">
        {!hideOwnBadge && (
          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 uppercase font-mono leading-none ${badgeClass(workout.type)}`}>
            {shortLabel(workout.type)}
          </span>
        )}
        <span className="flex items-center gap-1 shrink-0 ml-auto">
          <span className="font-bold text-[10px]" style={{ color: '#FC4C02' }} title="Fusionnée avec une activité Strava confirmée">🔗</span>
          {isValidated && (
            <span className="text-emerald-400 font-bold text-[10px]" title="Séance validée">✓</span>
          )}
        </span>
      </div>
      <p className={`text-xs font-bold text-ink-50 leading-snug break-words hyphens-auto ${compact ? 'line-clamp-2' : 'line-clamp-2'}`}>
        {workout.title}
      </p>
      <p className="text-[10px] font-mono text-emerald-400 mt-1 truncate">
        Réalisé · {activityStats(activity)}
      </p>
      {plannedDayIfDifferent && (
        <p className="text-[10px] text-ink-500 mt-0.5">Prévue {plannedDayIfDifferent}</p>
      )}
      {!compact && workout.intensity && (
        <p className="text-[10px] text-ink-500 mt-1 leading-snug break-words">Prévu : {workout.intensity}</p>
      )}
    </button>
  );
}

// Pastille de la séance à son jour PLANIFIÉ D'ORIGINE, quand elle a finalement été réalisée
// (et confirmée) un AUTRE jour — voir MergedSessionPill, qui affiche la vraie fusion là-bas.
// Évite d'afficher deux fois la même séance (une fois "prévue" ici, une fois "réalisée"
// là-bas) tout en gardant une trace visuelle claire de son déplacement dans la semaine.
function MovedSessionPill({ workout, compact, onSelectActivity, activity, realDayName, hideOwnBadge }) {
  return (
    <button
      type="button"
      onClick={() => onSelectActivity?.(activity)}
      className="w-full text-left rounded-lg p-2 border border-ink-800 opacity-60"
    >
      <div className="flex justify-between items-center gap-1 mb-1">
        {!hideOwnBadge && (
          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 uppercase font-mono leading-none ${badgeClass(workout.type)}`}>
            {shortLabel(workout.type)}
          </span>
        )}
        <span className="text-emerald-400 font-bold text-[10px] ml-auto" title="Réalisée un autre jour">↷</span>
      </div>
      <p className={`text-xs font-bold text-ink-200 leading-snug break-words hyphens-auto ${compact ? 'line-clamp-2' : 'line-clamp-2'}`}>
        {workout.title}
      </p>
      <p className="text-[10px] text-ink-500 mt-1">Faite {realDayName || 'un autre jour'}</p>
    </button>
  );
}

export default function CalendarView({
  weekKey = 'N',
  weekNumber = null,
  workouts = [],
  daysOfWeek = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
  onSelectWorkout,
  validatedIds = new Set(),
  sportFilter = 'ALL',
  activities = [],
  onSelectActivity,
  weekStartIso = null,
}) {
  const scrollRef = useRef(null);
  // Date de chaque jour (lundi = weekStartIso) et jour courant, pour les en-têtes.
  const todayIso = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const dayIso = (i) => {
    if (!weekStartIso) return null;
    const [y, m, d] = weekStartIso.split('-').map(Number);
    const dt = new Date(y, m - 1, d + i);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  };
  // Sur téléphone, seuls ~2 jours sont visibles : on amène directement la vue sur aujourd'hui.
  useEffect(() => {
    const el = scrollRef.current?.querySelector('[data-today="true"]');
    if (el && scrollRef.current) scrollRef.current.scrollTo({ left: Math.max(0, el.offsetLeft - 8), behavior: 'auto' });
  }, [weekStartIso, sportFilter]);
  const workoutList = Array.isArray(workouts) ? workouts : (workouts?.[weekKey] || []);
  // La ligne "activités réalisées" n'a de sens que sur la semaine en cours (voir
  // lib/stravaMatch.js : l'auto-matching part de l'hypothèse Semaine N = semaine
  // calendaire réelle en cours) — jamais affichée sur Semaine N+1 (future, donc
  // par définition sans activité réalisée).
  const activitiesByDay = weekKey === 'N' ? groupActivitiesByDayThisWeek(activities) : {};

  // Association CONFIRMÉE (voir ActivityDetail.js) par id de séance planifiée, calculée une
  // seule fois pour TOUTE la semaine (pas jour par jour) — une correspondance peut désormais
  // être 'fuzzy' (séance faite un autre jour que prévu, voir lib/stravaMatch.js), donc il faut
  // pouvoir la retrouver quel que soit le jour réel de l'activité par rapport au jour planifié
  // de la séance.
  const confirmedActivityByWorkoutId = {};
  if (weekKey === 'N') {
    (activities || []).forEach((a) => {
      if (a.matched_workout_id && a.match_confirmed) confirmedActivityByWorkoutId[a.matched_workout_id] = a;
    });
  }

  // Le filtrage par sport se fait ICI (au niveau de l'affichage jour par jour),
  // et non plus en amont sur la liste brute : sinon, un jour dont la séance ne
  // correspond pas au sport choisi se retrouve avec 0 séance et s'affiche comme
  // "Repos", ce qui laisse croire à tort que c'est un vrai jour de repos.
  const matchesFilter = (w) => sportFilter === 'ALL' || shortLabel(w.type) === sportFilter || w.type === 'REPOS';

  // Le compteur affiché doit correspondre aux séances d'entraînement réelles
  // du sport sélectionné, pas au nombre total d'entrées (qui inclut les jours
  // de repos et les autres disciplines).
  const realSessionCount = workoutList.filter((w) => w.type !== 'REPOS' && matchesFilter(w)).length;
  // Même règle que le questionnaire et le coach : un enchaînement (brick) compte pour 2.
  // Sans cette précision, « 14 séances » semblait contredire les 15 demandées alors que la
  // semaine en comptait bien 15 (retour de l'athlète).
  const bricks = sportFilter === 'ALL' ? workoutList.filter((w) => classifyDiscipline(w.type) === 'ENCHAÎNEMENT').length : 0;

  // Bilan de la semaine (toutes disciplines) : volume par discipline + séances validées.
  const summary = (() => {
    const out = { total: 0, SWIM: 0, BIKE: 0, RUN: 0, swimM: 0, done: 0, count: 0 };
    workoutList.forEach((w) => {
      if (w.type === 'REPOS') return;
      const min = parseDurationMinutes(w.duration) || 0;
      out.total += min;
      out.count += 1;
      if (validatedIds.has(w.id)) out.done += 1;
      const d = classifyDiscipline(w.type);
      if (d === 'NATATION') { out.SWIM += min; out.swimM += parseClubSessionDesc(w.desc)?.total ? Number(String(parseClubSessionDesc(w.desc).total).replace(/\D/g, '')) || 0 : 0; }
      else if (d === 'CYCLISME') out.BIKE += min;
      else if (d === 'C.A.P') out.RUN += min;
      else if (d === 'ENCHAÎNEMENT') { out.BIKE += Math.round(min * 0.75); out.RUN += Math.round(min * 0.25); }
    });
    return out;
  })();
  const fmtH = (min) => `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, '0')}`;

  return (
    <div className="bg-ink-900 border border-ink-800 rounded-2xl p-2.5 sm:p-3 space-y-2.5">
      <div className="flex justify-between items-baseline gap-2">
        <h3 className="text-[15px] font-bold text-ink-50">
          Semaine {weekNumber != null ? weekNumber : (weekKey === 'N' ? 'en cours' : 'suivante')}
          <span className="ml-1.5 text-[12px] font-normal not-italic normal-case text-ink-400 tabular-nums">
            · {realSessionCount} séances{bricks ? ` (${realSessionCount + bricks} comptées)` : ''}
          </span>
        </h3>
        {summary.count > 0 && (
          <span className="text-[12px] text-ink-400 shrink-0 tabular-nums" aria-label="Séances validées">{summary.done}/{summary.count} validées</span>
        )}
      </div>

      {summary.count > 0 && (
        <div className="grid grid-cols-4 gap-2" aria-label="Bilan de la semaine">
          <Stat size="sm" value={fmtH(summary.total)} label="Total" />
          <Stat size="sm" value={summary.swimM ? `${(summary.swimM / 1000).toFixed(1)} km` : fmtH(summary.SWIM)} label="Natation" />
          <Stat size="sm" value={fmtH(summary.BIKE)} label="Vélo" />
          <Stat size="sm" value={fmtH(summary.RUN)} label="Course" />
        </div>
      )}
      {summary.count > 0 && (
        <div className="h-1 rounded-full bg-ink-800 overflow-hidden" aria-hidden="true">
          <div className="h-full bg-volt-500 rounded-full" style={{ width: `${Math.round((summary.done / summary.count) * 100)}%` }} />
        </div>
      )}

      {/* Toujours en scroll horizontal : le conteneur app reste étroit (max-w-md)
          sur tous les écrans, une grille fixe à 7 colonnes y écraserait le texte.
          key={sportFilter} force React à remonter la grille à chaque changement
          de filtre, ce qui rejoue l'animation .animate-triSweep depuis le début. */}
      <div ref={scrollRef} key={sportFilter} className="grid grid-flow-col auto-cols-[44%] gap-2 overflow-x-auto pb-1.5 snap-x snap-mandatory scrollbar-none animate-triSweep rounded-lg">
        {daysOfWeek.map((dayName, dayIndex) => {
          const iso = dayIso(dayIndex);
          const isToday = iso === todayIso;
          const allDaySessions = workoutList.filter((w) => w.day?.toLowerCase() === dayName.toLowerCase());
          const sessions = allDaySessions.filter(matchesFilter);
          const hasSessions = sessions.length > 0 && !(sessions.length === 1 && sessions[0].type === 'REPOS');
          // Ce jour n'est pas un vrai jour de repos : il a une séance, mais d'une
          // autre discipline que celle actuellement filtrée.
          const hasOtherSportOnly = !hasSessions && allDaySessions.some((w) => w.type !== 'REPOS' && !matchesFilter(w));
          // Jour double ("brick") : au moins deux vraies séances (hors repos) le même jour.
          const trainingSessions = sessions.filter((w) => w.type !== 'REPOS');
          const isBrickDay = trainingSessions.length > 1;

          const dayActivities = activitiesByDay[dayName] || [];
          // Activités réalisées CE jour, sans association confirmée — pastille brute (comme
          // avant), quel que soit le jour où une éventuelle suggestion 'fuzzy' pointerait.
          const unmergedActivities = dayActivities.filter((a) => !(a.matched_workout_id && a.match_confirmed));
          // Activités réalisées CE jour, confirmées, dont la séance associée était planifiée
          // un AUTRE jour (correspondance 'fuzzy' validée) : la fusion s'affiche ICI (jour
          // réellement effectué — demande explicite de l'athlète), pas au jour planifié
          // d'origine (voir MovedSessionPill, affichée là-bas à la place).
          const crossDayMergedActivities = dayActivities
            .filter((a) => a.matched_workout_id && a.match_confirmed)
            .map((a) => ({ activity: a, workout: workoutList.find((w) => w.id === a.matched_workout_id) }))
            .filter(({ workout }) => workout && workout.day?.toLowerCase() !== dayName.toLowerCase());

          const renderSession = (w, compact) => {
            const matchedActivity = confirmedActivityByWorkoutId[w.id];
            if (!matchedActivity) {
              return <SessionPill key={w.id} workout={w} compact={compact} onSelectWorkout={onSelectWorkout} isValidated={validatedIds.has(w.id)} />;
            }
            const activityRealDay = isoDateToDayName(matchedActivity.start_date_local || matchedActivity.start_date);
            const doneSameDay = activityRealDay?.toLowerCase() === dayName.toLowerCase();
            return doneSameDay ? (
              <MergedSessionPill key={w.id} workout={w} activity={matchedActivity} compact={compact} onSelectActivity={onSelectActivity} isValidated={validatedIds.has(w.id)} />
            ) : (
              <MovedSessionPill key={w.id} workout={w} compact={compact} activity={matchedActivity} realDayName={activityRealDay} onSelectActivity={onSelectActivity} />
            );
          };

          return (
            <div
              key={dayName}
              data-today={isToday ? 'true' : undefined}
              className={`snap-start bg-ink-950 border rounded-xl p-2 flex flex-col gap-1.5 overflow-hidden ${
                isToday ? 'border-volt-500 ring-1 ring-volt-500/40' : hasSessions ? 'border-ink-800' : 'border-ink-900/60 opacity-50'
              }`}
            >
              <span className={`text-[11px] font-bold uppercase shrink-0 flex items-center gap-1.5 ${isToday ? 'text-volt-400' : 'text-ink-500'}`}>
                {dayName.slice(0, 3)}{iso ? ` ${Number(iso.slice(8, 10))}` : ''}
                {isToday && <span className="text-[10px] normal-case font-bold bg-volt-500 text-white px-1.5 py-0.5 rounded">Aujourd'hui</span>}
              </span>

              {hasSessions ? (
                isBrickDay ? (
                  <div className="flex flex-col gap-0">
                    {trainingSessions.map((w, idx) => (
                      <React.Fragment key={w.id}>
                        {renderSession(w, true)}
                        {idx < trainingSessions.length - 1 && <BrickConnector sessions={trainingSessions} />}
                      </React.Fragment>
                    ))}
                  </div>
                ) : (
                  sessions.map((w) => renderSession(w, sessions.length > 1))
                )
              ) : hasOtherSportOnly ? (
                <p className="text-[11px] italic text-ink-600 mt-1">Autre séance</p>
              ) : (
                <p className="text-[11px] flex items-center gap-1 text-emerald-500/70 mt-1">
                  <span aria-hidden="true">☾</span> Repos
                </p>
              )}

              {(unmergedActivities.length > 0 || crossDayMergedActivities.length > 0) && (
                <div className="flex flex-col gap-1 pt-1.5 mt-1 border-t border-dashed" style={{ borderColor: 'rgba(252,76,2,0.3)' }}>
                  {crossDayMergedActivities.map(({ activity, workout }) => (
                    <MergedSessionPill
                      key={activity.id}
                      workout={workout}
                      activity={activity}
                      onSelectActivity={onSelectActivity}
                      isValidated={validatedIds.has(workout.id)}
                      plannedDayIfDifferent={workout.day}
                    />
                  ))}
                  {unmergedActivities.map((a) => (
                    <ActivityPill key={a.id} activity={a} onSelectActivity={onSelectActivity} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-ink-500 text-center">
        ← Glisse pour voir toute la semaine →
      </p>
    </div>
  );
}
