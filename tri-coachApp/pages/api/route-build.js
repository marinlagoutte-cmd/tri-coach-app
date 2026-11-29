// pages/api/route-build.js — proxy serveur du créateur de traces : la clé ORS_API_KEY ne quitte jamais le serveur.
// Corps JSON : { sport: 'road'|'gravel'|'mtb'|'run'|'trail', points: [[lon, lat], …], straightSegments?: boolean[] }
// Réponse : voir lib/routes/providers/index.js. Erreurs : { error: message en français, code }.
// Quota ORS gratuit : 2 000 requêtes/jour, 40/minute ; un cache mémoire de 5 min évite de rappeler un tronçon inchangé.
import { validateRouteRequest } from '../../lib/routes/validate';
import { route, RouteError } from '../../lib/routes/providers';
import { HTTP_STATUS_FOR_CODE } from '../../lib/routes/providers/shared';
import { checkRateLimit } from '../../lib/rateLimit';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée.', code: 'METHOD' });

  // 30 calculs par minute et par adresse : sous la limite d'ORS (40/min pour toute la clé).
  const rl = checkRateLimit(req, { id: 'route-build', limit: 30, windowMs: 60_000 });
  if (!rl.allowed) return res.status(429).json({ error: `Trop de calculs d'itinéraire d'un coup. Réessaie dans ${rl.retryAfterSec} s.`, code: 'RATE_LIMIT' });

  const v = validateRouteRequest(req.body);
  if (!v.ok) return res.status(400).json({ error: v.error, code: 'INVALID' });

  try {
    return res.status(200).json(await route(v.value));
  } catch (e) {
    if (e instanceof RouteError) return res.status(e.status || HTTP_STATUS_FOR_CODE[e.code] || 502).json({ error: e.message, code: e.code });
    console.error('[route-build]', e?.message || e);
    return res.status(500).json({ error: 'Erreur inattendue pendant le calcul de l\'itinéraire.', code: 'UNKNOWN' });
  }
}
