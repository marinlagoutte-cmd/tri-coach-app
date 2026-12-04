// pages/api/strava/description.js
//
// Description d'UNE activité Strava, lue à la demande quand l'athlète ouvre une séance d'escalier
// (components/ActivityDetail.js) : sa FC et sa puissance sont saisies à la main dans ce texte, que la
// liste d'activités Strava ne renvoie pas. Jamais stockée (pas de colonne, pas de cache) : un appel
// Strava par ouverture, comme le détail d'activité du webhook.
import { createClient } from '@supabase/supabase-js';
import { ensureValidStravaToken, fetchStravaActivity } from '../../../lib/strava';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée' });
  const { accessToken, activityId } = req.body || {};
  if (!accessToken || !activityId) return res.status(400).json({ error: 'accessToken et activityId requis' });
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return res.status(503).json({ error: 'Supabase non configuré.' });

  try {
    const authClient = createClient(supabaseUrl, anonKey);
    const { data: userData, error: userError } = await authClient.auth.getUser(accessToken);
    if (userError || !userData?.user?.id) return res.status(401).json({ error: 'Session invalide, reconnecte-toi puis réessaie.' });
    const userId = userData.user.id;

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });

    // Sécurité : l'activité doit appartenir à l'utilisateur qui la demande.
    const { data: activityRow } = await admin.from('strava_activities').select('user_id').eq('id', activityId).maybeSingle();
    if (!activityRow || activityRow.user_id !== userId) return res.status(404).json({ error: 'Activité introuvable.' });

    const { data: tokenRow } = await admin
      .from('strava_tokens')
      .select('access_token, refresh_token, expires_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (!tokenRow) return res.status(409).json({ error: 'Aucun compte Strava lié.' });

    const { accessToken: freshToken, refreshToken, expiresAt, refreshed } = await ensureValidStravaToken({
      accessToken: tokenRow.access_token,
      refreshToken: tokenRow.refresh_token,
      expiresAt: tokenRow.expires_at,
    });
    if (refreshed) {
      await admin.from('strava_tokens').update({
        access_token: freshToken, refresh_token: refreshToken, expires_at: expiresAt, updated_at: new Date().toISOString(),
      }).eq('user_id', userId);
    }

    const activity = await fetchStravaActivity(freshToken, activityId);
    return res.status(200).json({ description: typeof activity?.description === 'string' ? activity.description : '' });
  } catch (e) {
    console.error('[api/strava/description] error:', e?.message || e);
    return res.status(e?.status === 404 ? 404 : 500).json({ error: 'Impossible de charger la description de cette activité.' });
  }
}
