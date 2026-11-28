import React from 'react';
import { Check, CornerUpRight, Link2, Moon } from 'lucide-react';
import { sportMeta, SportDot } from './ui/sport';
import { shortLabel, parseClubSessionDesc, parseDurationMinutes, classifyDiscipline } from '../lib/workouts';
import { groupActivitiesByDayThisWeek, formatKm, formatDurationFromSeconds, isoDateToDayName } from '../lib/stravaMatch';
import { stravaSportToDiscipline } from '../lib/stravaClient';

export { shortLabel };

// Exception assumée de DESIGN.md : l'orange est réservé à ce qui vient de Strava.
const STRAVA_ORANGE = '#FC4C02';
const OK_TEXT = 'text-foret dark:text-foret-light';

// Mise en page de la semaine : une ligne par jour (étiquette du jour à gauche, séances en lignes
// compactes à droite) au lieu de sept colonnes à faire défiler. Une ligne de séance =
// pastille sport | titre (1-2 lignes) + détail | valeur (durée) à droite.

// Ligne de détail : éléments non vides séparés par « · » ; rien du tout s'il n'y en a aucun.
function detailOf(items) {
  const list = items.filter(Boolean);
  return list.length ? list.map((it, i) => <React.Fragment key={i}>{i > 0 && ' · '}{it}</React.Fragment>) : null;
}

function Row({ onClick, lead, title, marks, detail, value, valueClass = '', tone = '', style, dim = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={style}
      className={`w-full text-left flex items-center gap-1.5 pl-1 pr-1.5 py-[3px] rounded-sm transition-colors active:bg-ink-800 ${tone} ${dim ? 'opacity-60' : ''}`}
    >
      {lead}
      <span className="flex-1 min-w-0">
        <span className="flex items-start gap-1">
          <span className="flex-1 min-w-0 text-[13px] font-semibold text-ink-50 leading-[1.15] line-clamp-2 break-words">{title}</span>
          {marks}
        </span>
        {detail && <span className="block text-[11px] leading-[13px] text-ink-300 truncate">{detail}</span>}
      </span>
      {value ? <span className={`shrink-0 font-technor text-[13px] font-bold tabular-nums text-ink-50 ${valueClass}`}>{value}</span> : null}
    </button>
  );
}

// Activité Strava RÉALISÉE ce jour-là (ligne sous les séances prévues). Volontairement minimale :
// sport, distance, durée, lien si associée ; le détail complet (carte, FC, puissance, analyse IA)
// est dans ActivityDetail.js, ouvert au clic.
function ActivityPill({ activity, onSelectActivity }) {
  const discipline = stravaSportToDiscipline(activity.sport_type) || '';
  const name = discipline ? sportMeta(discipline).name : activity.sport_type;
  return (
    <Row
      onClick={() => onSelectActivity?.(activity)}
      style={{ backgroundColor: 'rgba(252,76,2,0.08)' }}
      lead={<SportDot type={discipline} size={20} title={name} />}
      title={<><span aria-hidden="true" style={{ color: STRAVA_ORANGE }}>● </span>{name}</>}
      marks={activity.matched_workout_id ? <Link2 size={13} className={`mt-px ${OK_TEXT}`} role="img" aria-label="Associée à la séance prévue" /> : null}
      value={`${formatKm(activity.distance_m)} · ${formatDurationFromSeconds(activity.moving_time_s)}`}
    />
  );
}

function SessionPill({ workout, onSelectWorkout, isValidated }) {
  const isRest = workout.type === 'REPOS';
  // Total en mètres (natation) extrait du "desc" façon feuille de club (voir
  // lib/workouts.js:parseClubSessionDesc) : un repère volume en un coup d'œil.
  const swimTotal = shortLabel(workout.type) === 'SWIM' ? parseClubSessionDesc(workout.desc)?.total : null;
  const marks = (
    <span className="flex items-center gap-1 shrink-0 pt-0.5">
      {workout.modified && <span className="w-1.5 h-1.5 rounded-full bg-volt-500" role="img" aria-label="Séance modifiée" title="Séance modifiée" />}
      {isValidated && <Check size={14} strokeWidth={2.8} className={OK_TEXT} role="img" aria-label="Séance validée" />}
    </span>
  );
  return (
    <Row
      onClick={() => onSelectWorkout?.(workout)}
      tone={isValidated ? 'bg-foret/10' : ''}
      dim={isRest}
      lead={<SportDot type={workout.type} size={20} title={sportMeta(workout.type).name} />}
      title={workout.title}
      marks={marks}
      detail={isRest ? null : detailOf([
        workout.slot,
        swimTotal && <span className="text-volt-500">{swimTotal}</span>,
        workout.dplus ? <span className={OK_TEXT}>{workout.dplus} m D+</span> : null,
        workout.intensity,
      ])}
      value={isRest ? null : workout.duration}
    />
  );
}

// Couleur de trait du connecteur entre deux séances d'un même jour : mêmes teintes que le
// liseré tri-spectrum (natation Étel, course forêt, vélo terrain).
function connectorColor(type) {
  switch (shortLabel(type)) {
    case 'SWIM': return '#307BBF';
    case 'BIKE': return '#8B4E2A';
    case 'RUN': return '#6B8C30';
    default: return 'rgb(var(--ink-500))'; // enchaînement / autre
  }
}

// Connecteur d'un jour double : trait en dégradé (discipline A → discipline B) derrière les
// pastilles, dans leur colonne. La mention « double » est posée sous la date du jour.
function BrickConnector({ sessions }) {
  const colorA = connectorColor(sessions[0].type);
  const colorB = connectorColor(sessions[sessions.length - 1].type);
  return (
    <span
      aria-hidden="true"
      className="absolute left-[13px] top-[17px] bottom-[17px] w-0.5 rounded-full"
      style={{ background: `linear-gradient(to bottom, ${colorA}, ${colorB})` }}
    />
  );
}

// Séance prévue dont l'association Strava a été CONFIRMÉE (voir ActivityDetail.js, bouton
// "Confirmer") : une seule ligne "prévu → réalisé" au lieu de la paire séance + activité.
//
// PLACEMENT (demande explicite de l'athlète) : sous le jour RÉELLEMENT effectué (celui de
// l'activité Strava), jamais sous le jour planifié — plannedDayIfDifferent indique alors
// "Prévue [jour]" pour ne pas perdre ce repère. Là où la séance était planifiée à l'origine,
// voir MovedSessionPill.
function MergedSessionPill({ workout, activity, onSelectActivity, isValidated, plannedDayIfDifferent }) {
  return (
    <Row
      onClick={() => onSelectActivity?.(activity)}
      tone="bg-foret/10"
      lead={<SportDot type={workout.type} size={20} title={sportMeta(workout.type).name} />}
      title={workout.title}
      marks={(
        <span className="flex items-center gap-1 shrink-0 pt-0.5">
          <Link2 size={13} style={{ color: STRAVA_ORANGE }} role="img" aria-label="Fusionnée avec une activité Strava confirmée" />
          {isValidated && <Check size={14} strokeWidth={2.8} className={OK_TEXT} role="img" aria-label="Séance validée" />}
        </span>
      )}
      detail={detailOf([
        <span className={OK_TEXT}>Réalisé · {formatKm(activity.distance_m)}</span>,
        plannedDayIfDifferent && `Prévue ${plannedDayIfDifferent}`,
        workout.intensity && `Prévu : ${workout.intensity}`,
      ])}
      value={formatDurationFromSeconds(activity.moving_time_s)}
      valueClass={OK_TEXT}
    />
  );
}

// Séance à son jour PLANIFIÉ D'ORIGINE, quand elle a finalement été réalisée (et confirmée) un
// AUTRE jour — voir MergedSessionPill, qui affiche la vraie fusion là-bas. Évite d'afficher deux
// fois la même séance tout en gardant une trace de son déplacement dans la semaine.
function MovedSessionPill({ workout, onSelectActivity, activity, realDayName }) {
  return (
    <Row
      onClick={() => onSelectActivity?.(activity)}
      dim
      lead={<SportDot type={workout.type} size={20} title={sportMeta(workout.type).name} />}
      title={workout.title}
      marks={<CornerUpRight size={14} className={`mt-px ${OK_TEXT}`} role="img" aria-label="Réalisée un autre jour" />}
      detail={`Faite ${realDayName || 'un autre jour'}`}
    />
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
  // Date de chaque jour (lundi = weekStartIso) et jour courant, pour les étiquettes.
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
  const figures = [
    { type: null, label: 'Total', value: fmtH(summary.total) },
    { type: 'NATATION', label: 'Natation', value: summary.swimM ? `${(summary.swimM / 1000).toFixed(1)} km` : fmtH(summary.SWIM) },
    { type: 'CYCLISME', label: 'Vélo', value: fmtH(summary.BIKE) },
    { type: 'C.A.P', label: 'Course', value: fmtH(summary.RUN) },
  ];

  return (
    <section
      aria-label={`Semaine ${weekNumber != null ? weekNumber : (weekKey === 'N' ? 'en cours' : 'suivante')}`}
      className="bg-ink-900 border border-ink-800 rounded-2xl px-2 py-2"
    >
      {/* Bilan : compteur et validations sur une ligne, volumes sur la suivante. */}
      <div className="px-1 space-y-1.5" aria-label="Bilan de la semaine">
        <div className="flex items-baseline justify-between gap-2 text-[12px] text-ink-300 tabular-nums">
          <span>{realSessionCount} séances{bricks ? ` · ${realSessionCount + bricks} comptées` : ''}</span>
          {summary.count > 0 && <span aria-label="Séances validées">{summary.done}/{summary.count} validées</span>}
        </div>
        {summary.count > 0 && (
          <>
            <div className="h-[3px] rounded-full bg-ink-800 overflow-hidden" aria-hidden="true">
              <div className="h-full bg-volt-500 rounded-full" style={{ width: `${Math.round((summary.done / summary.count) * 100)}%` }} />
            </div>
            <div className="flex items-center justify-between gap-2">
              {figures.map((f) => (
                <span key={f.label} className="inline-flex items-center gap-1" title={f.label}>
                  {f.type ? <SportDot type={f.type} size={16} /> : <span className="text-[10px] uppercase italic font-semibold tracking-wide text-ink-400">{f.label}</span>}
                  <span className="font-technor text-[15px] font-bold leading-none tabular-nums text-ink-50">{f.value}</span>
                  {f.type && <span className="sr-only">{f.label}</span>}
                </span>
              ))}
            </div>
          </>
        )}
      </div>

      {/* key={sportFilter} force React à remonter la liste à chaque changement de filtre,
          ce qui rejoue l'animation .animate-triSweep depuis le début. */}
      <div key={sportFilter} className="mt-2 rounded-lg animate-triSweep">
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
          // Activités réalisées CE jour, sans association confirmée — ligne brute (comme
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

          const renderSession = (w) => {
            const matchedActivity = confirmedActivityByWorkoutId[w.id];
            if (!matchedActivity) {
              return <SessionPill key={w.id} workout={w} onSelectWorkout={onSelectWorkout} isValidated={validatedIds.has(w.id)} />;
            }
            const activityRealDay = isoDateToDayName(matchedActivity.start_date_local || matchedActivity.start_date);
            const doneSameDay = activityRealDay?.toLowerCase() === dayName.toLowerCase();
            return doneSameDay ? (
              <MergedSessionPill key={w.id} workout={w} activity={matchedActivity} onSelectActivity={onSelectActivity} isValidated={validatedIds.has(w.id)} />
            ) : (
              <MovedSessionPill key={w.id} workout={w} activity={matchedActivity} realDayName={activityRealDay} onSelectActivity={onSelectActivity} />
            );
          };

          return (
            <div
              key={dayName}
              data-today={isToday ? 'true' : undefined}
              aria-current={isToday ? 'date' : undefined}
              className={`flex gap-1.5 px-1 py-1 ${dayIndex > 0 ? 'border-t border-dashed border-ink-700' : ''} ${isToday ? 'bg-volt-500/10' : ''}`}
            >
              <div className="w-9 shrink-0 flex flex-col items-center text-center leading-none pt-px">
                <span
                  className={`${isToday ? 'skew-utr-bg w-full py-1' : ''} flex flex-col items-center`}
                  style={isToday ? { '--skew-bg': '#2C73B3' } : undefined}
                >
                  <span className={`text-[10px] font-extrabold uppercase italic tracking-wide ${isToday ? 'text-white' : 'text-ink-400'}`}>{dayName.slice(0, 3)}</span>
                  {iso && <span className={`mt-0.5 font-technor text-[15px] font-bold tabular-nums ${isToday ? 'text-white' : 'text-ink-50'}`}>{Number(iso.slice(8, 10))}</span>}
                  {isToday && <span className="sr-only">Aujourd'hui</span>}
                </span>
                {isBrickDay && <span className="mt-1 text-[10px] font-medium italic text-ink-400">double</span>}
              </div>

              <div className="flex-1 min-w-0 space-y-0.5">
                {hasSessions ? (
                  <div className="relative">
                    {isBrickDay && <BrickConnector sessions={trainingSessions} />}
                    {(isBrickDay ? trainingSessions : sessions).map(renderSession)}
                  </div>
                ) : hasOtherSportOnly ? (
                  <p className="min-h-[30px] flex items-center pl-1 text-[11px] italic text-ink-500">Autre séance</p>
                ) : (
                  <p className={`min-h-[30px] flex items-center gap-1.5 pl-1 text-[11px] ${OK_TEXT}`}>
                    <Moon size={13} aria-hidden="true" /> Repos
                  </p>
                )}

                {(unmergedActivities.length > 0 || crossDayMergedActivities.length > 0) && (
                  <div className="space-y-0.5 pt-0.5 border-t border-dashed" style={{ borderColor: 'rgba(252,76,2,0.3)' }}>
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
            </div>
          );
        })}
      </div>
    </section>
  );
}
