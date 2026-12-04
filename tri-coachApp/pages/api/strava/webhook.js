// pages/api/strava/webhook.js
//
// Reçoit les notifications "push" de Strava dès qu'une activité est créée/
// modifiée/supprimée par un athlète lié (voir STRAVA_SETUP.md pour la création
// de l'abonnement webhook, une opération à faire UNE FOIS via un appel API
// séparé — ce endpoint ne fait que réagir aux notifications déjà configurées).
//
// GET  : validation de l'abonnement (Strava échange un "challenge" au moment
//        de la création de l'abonnement, voir STRAVA_SETUP.md).
// POST : événement d'activité. Toujours répondu 200 rapidement (Strava
//        réessaie sinon) ; le traitement (fetch activité + IA) est idempotent
//        (upsert par id d'activité) pour tolérer d'éventuels doublons de retry.
import { waitUntil } from '@vercel/functions';
import { ensureValidStravaToken, fetchStravaActivity, fetchStravaActivityLaps, toActivityRow } from '../../../lib/strava';
import { withTrainerElevation } from '../../../lib/trainerElevation';
import { findAutoMatch, plannedSessionsOnDay } from '../../../lib/stravaMatch';
import { coAnalyzeStravaActivity } from '../../../lib/coGeneration';
import { createDeadline } from '../../../lib/aiConfig';
import { getAdminClient, loadAthleteContext } from '../../../lib/athleteContext';
import { syncEquipmentFromStrava } from '../../../lib/equipment';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const VERIFY_TOKEN = process.env.STRAVA_WEBHOOK_VERIFY_TOKEN;

async function handleActivityUpsert({ admin, athleteId, activityId, isUpdate }) {
  const { data: tokenRow } = await admin
    .from('strava_tokens')
    .select('user_id, access_token, refresh_token, expires_at')
    .eq('athlete_id', athleteId)
    .maybeSingle();
  if (!tokenRow) return; // athlète non lié (ou plus lié) à un compte Tri Coach : rien à faire

  // Idempotence : sur un simple retry Strava d'un événement déjà traité, on ne
  // relance PAS l'analyse IA (coûteuse en quota) — sauf si l'événement est une
  // vraie mise à jour Strava (aspect_type 'update'), traitée plus bas.
  if (!isUpdate) {
    const { data: existing } = await admin.from('strava_activities').select('id').eq('id', activityId).maybeSingle();
    if (existing) return;
  }

  const { accessToken, refreshToken, expiresAt, refreshed } = await ensureValidStravaToken({
    accessToken: tokenRow.access_token,
    refreshToken: tokenRow.refresh_token,
    expiresAt: tokenRow.expires_at,
  });
  if (refreshed) {
    await admin.from('strava_tokens').update({
      access_token: accessToken, refresh_token: refreshToken, expires_at: expiresAt, updated_at: new Date().toISOString(),
    }).eq('user_id', tokenRow.user_id);
  }

  const raw = await fetchStravaActivity(accessToken, activityId);
  // Tapis : Strava annonce 0 m de D+, on le déduit de l'altitude (voir lib/trainerElevation.js).
  const row = await withTrainerElevation(accessToken, raw, toActivityRow(raw, tokenRow.user_id));

  // Laps (tours) — best-effort : une activité sans découpage particulier (Strava en crée
  // toujours au moins un) ou un rare échec ne doit jamais faire échouer tout le traitement
  // de l'activité, l'analyse IA sait fonctionner sans (voir describeLaps, lib/lapsAnalysis.js).
  let laps = null;
  try {
    laps = await fetchStravaActivityLaps(accessToken, activityId);
  } catch (err) {
    console.error('[webhook] fetchStravaActivityLaps error:', { activityId, message: err?.message });
  }
  row.laps = Array.isArray(laps) && laps.length ? laps : null;

  const { profile, workouts, language, trainingPlan, zones } = await loadAthleteContext(admin, tokenRow.user_id);
  // Séances déjà associées-confirmées à UNE AUTRE activité de la semaine en cours — jamais
  // proposées de nouveau (voir doc de findAutoMatch, lib/stravaMatch.js). Ne regarde QUE
  // matched_week_key='N' : une association sur une autre semaine ne peut pas entrer en
  // conflit avec le matching de la semaine en cours.
  const { data: alreadyClaimedRows } = await admin
    .from('strava_activities')
    .select('matched_workout_id')
    .eq('user_id', tokenRow.user_id)
    .eq('matched_week_key', 'N')
    .eq('match_confirmed', true)
    .neq('id', activityId); // exclut cette activité elle-même (cas d'un événement 'update')
  const claimedWorkoutIds = new Set((alreadyClaimedRows || []).map((r) => r.matched_workout_id).filter(Boolean));

  const { weekKey, workoutId, confidence } = findAutoMatch(row, workouts, claimedWorkoutIds, { weekAnchor: trainingPlan?.weekAnchor });
  const matched = weekKey ? (workouts[weekKey] || []).find((w) => w.id === workoutId) || null : null;
  // CORRECTIF : seule une séance prévue LE MÊME JOUR sert de référence à l'analyse. Une
  // correspondance approximative (même discipline, autre jour) n'est qu'une piste : l'analyse
  // la mentionne au conditionnel au lieu de reprocher de ne pas avoir fait une séance qui
  // n'était pas au programme ce jour-là.
  const plannedWorkout = confidence === 'exact' ? matched : null;
  const movedCandidate = confidence === 'fuzzy' ? matched : null;
  const sameDayPlanned = plannedSessionsOnDay(row, workouts, trainingPlan?.weekAnchor);

  // Double-check Gemini + Groq (voir lib/coGeneration.js:coAnalyzeStravaActivity) — mêmes
  // règles de convergence que la génération de séances. Ne lève une exception QUE si les
  // DEUX IA échouent (voir runBothProviders) : on la rattrape ici pour écrire un statut
  // 'error' en base plutôt que de faire échouer tout le traitement de l'activité (le
  // matching, l'upsert et le sync matériel plus bas doivent quand même avoir lieu).
  let analysis = null;
  let analysisStatus = 'error';
  try {
    // Budget de 50 s : la fonction est limitée à 60 s (vercel.json) et le matching/l'upsert
    // doivent encore s'exécuter après l'analyse.
    const result = await coAnalyzeStravaActivity({ activity: row, plannedWorkout, movedCandidate, sameDayPlanned, zones, profile, language, laps: row.laps, deadline: createDeadline(50_000) });
    analysis = result.analysis;
    analysisStatus = result.status || 'ok';
  } catch (err) {
    console.error('[webhook] coAnalyzeStravaActivity error:', { code: err?.code, message: err?.message });
  }

  await admin.from('strava_activities').upsert(
    {
      ...row,
      matched_week_key: weekKey,
      matched_workout_id: workoutId,
      match_source: weekKey ? 'auto' : 'none',
      // Demande explicite de l'athlète (03/09) : plus AUCUNE association automatique, même
      // 'exact' (même jour réel que prévu + même discipline) — matched_workout_id/weekKey
      // restent posés comme SUGGESTION (affichée dans ActivityDetail.js), mais
      // match_confirmed reste toujours false tant que l'athlète ne l'a pas validée
      // lui-même à la main (menu déroulant → 'Confirmer', qui repasse match_source à
      // 'manual' via pages/api/strava/match.js). Remplace l'ancienne règle qui confirmait
      // seule une correspondance 'exact'.
      match_confirmed: false,
      ai_analysis: analysis,
      ai_analysis_status: analysisStatus,
    },
    { onConflict: 'id' }
  );

  // Rafraîchit le kilométrage matériel (vélos/chaussures) à chaque nouvelle activité — c'est
  // le total Strava par gear qui fait foi, pas une somme locale (voir lib/equipment.js).
  // Best-effort : ne doit jamais faire échouer le traitement de l'activité elle-même.
  await syncEquipmentFromStrava(admin, tokenRow.user_id, accessToken);
}

async function handleActivityDelete({ admin, activityId, athleteId }) {
  const { data: tokenRow } = await admin.from('strava_tokens').select('user_id').eq('athlete_id', athleteId).maybeSingle();
  if (!tokenRow) return;
  await admin.from('strava_activities').delete().eq('id', activityId).eq('user_id', tokenRow.user_id);
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && token && VERIFY_TOKEN && token === VERIFY_TOKEN) {
      return res.status(200).json({ 'hub.challenge': challenge });
    }
    return res.status(403).json({ error: 'Verification failed' });
  }

  if (req.method !== 'POST') return res.status(405).end();

  // Toujours 200 très vite : Strava considère un timeout/4xx/5xx comme un échec
  // et réessaie plus tard, ce qu'on préfère éviter une fois l'événement reçu.
  //
  // IMPORTANT (bug corrigé le 20/08) : sur Vercel, une fonction serverless
  // Node.js peut être gelée dès que la réponse HTTP est envoyée, MÊME si ce
  // handler (async) n'a pas fini de s'exécuter. Continuer du travail "en
  // arrière-plan" après res.json() sans le signaler à la plateforme = ce
  // travail peut ne jamais s'exécuter (c'était le cas ici : la requête
  // strava_tokens partait, puis tout s'arrêtait avant l'appel à l'API
  // Strava). `waitUntil` dit explicitement à Vercel de garder la fonction
  // vivante le temps que la promesse se termine, même après la réponse.
  res.status(200).json({ received: true });

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('[api/strava/webhook] Supabase non configuré côté serveur.');
    return;
  }

  const { object_type: objectType, aspect_type: aspectType, object_id: objectId, owner_id: ownerId } = req.body || {};
  if (objectType !== 'activity') return;

  const admin = getAdminClient();
  const work = (async () => {
    try {
      if (aspectType === 'delete') {
        await handleActivityDelete({ admin, activityId: objectId, athleteId: ownerId });
      } else if (aspectType === 'create' || aspectType === 'update') {
        await handleActivityUpsert({ admin, athleteId: ownerId, activityId: objectId, isUpdate: aspectType === 'update' });
      }
    } catch (e) {
      // La réponse 200 est déjà partie : on ne peut que logger côté serveur
      // (visible dans Vercel → Deployments → Functions → Logs) pour diagnostic.
      console.error('[api/strava/webhook] processing error:', { objectId, aspectType, message: e?.message || e });
    }
  })();

  waitUntil(work);
}
