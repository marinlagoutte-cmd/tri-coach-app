// pages/api/plan-route.js
//
// Générateur de boucles tous sports (vélo route, gravel, VTT, course, trail) : depuis un point de
// départ, un sport et une distance, renvoie des boucles candidates avec leurs mesures serveur
// (vent à vélo, part sur itinéraires balisés OSM). Le classement final se fait dans le navigateur,
// qui ajoute la « familiarité » (lieux déjà parcourus d'après les fichiers de l'athlète).
//
// CONFORMITÉ STRAVA (28/11/2026) : cette route n'utilise plus AUCUNE donnée Strava (segments,
// effort_count, activités, polylines, jeton) et n'envoie plus rien à une IA. Strava API Policy 2026
// (https://www.strava.com/legal/api_policy) : §5.3 interdit les données Strava, même dérivées, dans
// une application d'IA (l'ancien flux segments -> Gemini/Groq y tombait) ; §6.2 limite le cache des
// données Strava à 7 jours. Le serveur ne reçoit jamais les traces de l'athlète : la familiarité est
// calculée côté client (lib/heatmap/familiarity.js).
//
// ORCHESTRATION :
//   1. lib/routing.js         — boucles candidates (OpenRouteService : round_trip, ou points de passage
//                               au-delà de 100 km demandés à ORS)
//   2. lib/routePlanning.js   — vent (Open-Meteo, vélo seulement) et recouvrement des itinéraires OSM
//   3. lib/osmCycleRoutes.js  — itinéraires officiels OSM (route=bicycle/mtb/hiking, Overpass)
// Les candidats partent allégés (thinRoute) : pas de GPX côté serveur, le client le construit.
import { fetchLoopCandidates } from '../../lib/routing';
import { LOOP_SPORTS, scoreRouteWind, routeBoundingBox, coverageFraction, resampleRoute, thinRoute } from '../../lib/routePlanning';
import { fetchOsmRoutePoints } from '../../lib/osmCycleRoutes';
import { guardAiRoute } from '../../lib/aiGuard';

const CANDIDATE_COUNT = 4;
const OSM_THRESHOLD_KM = 0.05; // un point du tracé à moins de 50 m d'un itinéraire balisé compte comme balisé
const SAMPLE_STEP_KM = 0.1;
const MAX_RESPONSE_POINTS = 2500; // par candidat : reste sous la limite de réponse de 4,5 Mo des fonctions Vercel

const round1 = (n) => Math.round(n * 10) / 10;
const round5 = (n) => Math.round(n * 1e5) / 1e5;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée' });

  const { sport: sportId = 'road', startLat, startLon, distanceKm, avgSpeedKmh, departure } = req.body || {};
  const sport = LOOP_SPORTS[sportId];
  if (!sport) return res.status(400).json({ error: 'Sport inconnu.' });
  if (!Number.isFinite(startLat) || !Number.isFinite(startLon)) {
    return res.status(400).json({ error: 'Point de départ invalide.' });
  }
  if (!Number.isFinite(distanceKm) || distanceKm < sport.minKm || distanceKm > sport.maxKm) {
    return res.status(400).json({ error: `Distance invalide (entre ${sport.minKm} et ${sport.maxKm} km pour ce sport).` });
  }

  // Authentification + limite par compte (lib/aiGuard.js). Gardée pour protéger le quota ORS
  // partagé (2 000 requêtes/jour, 40/minute) : chaque génération en consomme jusqu'à 8. Le compteur
  // quotidien « IA » de ce garde s'incrémente aussi, bien que la route n'appelle plus d'IA.
  const { allowed, message: guardMessage, status: guardStatus } = await guardAiRoute(req, { id: 'plan-route', limit: 6, windowMs: 5 * 60_000 });
  if (!allowed) return res.status(guardStatus).json({ error: guardMessage });

  const start = { lat: startLat, lon: startLon };
  const avgSpeed = Number.isFinite(avgSpeedKmh) && avgSpeedKmh > 0 ? avgSpeedKmh : sport.defaultSpeedKmh;
  const parsedDeparture = departure ? new Date(departure) : new Date();
  const departureDate = Number.isNaN(parsedDeparture.getTime()) ? new Date() : parsedDeparture;

  try {
    // 1) Candidats géométriques (OpenRouteService) — voir lib/routing.js.
    const { candidates: rawCandidates, errorCodes, method } = await fetchLoopCandidates(start, distanceKm, CANDIDATE_COUNT, { sport: sport.id });
    const warnings = [];

    // 2) Itinéraires balisés OSM : UNE requête Overpass pour la bbox de tous les candidats (ils
    // partent du même point et se chevauchent largement). Jamais bloquant.
    const bbox = routeBoundingBox(rawCandidates.flatMap((c) => c.points), 0.02);
    let osmPoints = null;
    try {
      osmPoints = await fetchOsmRoutePoints(bbox, sport.osmRoutes);
    } catch (e) {
      console.warn('[plan-route] Itinéraires OSM indisponibles, poursuite sans:', e?.message || e);
      warnings.push('Itinéraires balisés OpenStreetMap indisponibles pour le moment : « % balisé » non calculé.');
    }

    // 3) Mesures par candidat : % balisé, et vent (vélo seulement — sans sens à pied).
    let windFailed = false;
    const candidates = await Promise.all(rawCandidates.map(async (c) => {
      const osmCoverage = osmPoints ? Math.round(coverageFraction(resampleRoute(c.points, SAMPLE_STEP_KM), osmPoints, OSM_THRESHOLD_KM) * 1000) / 1000 : null;
      let wind = null;
      if (sport.windRelevant) {
        try {
          const w = await scoreRouteWind(c.points, avgSpeed, departureDate);
          wind = {
            distTailKm: w.distTailKm,
            distHeadKm: w.distHeadKm,
            distCrossKm: w.distCrossKm,
            netScore: w.netScore,
            // Échantillons allégés pour les flèches de vent de la carte (components/RoutePlannerMap.js).
            samples: w.samples.filter((s) => s.impact).map((s) => ({
              lat: s.lat,
              lon: s.lon,
              distKm: round1(s.distKm),
              windSpeed: Number.isFinite(s.windSpeed) ? Math.round(s.windSpeed) : null,
              windDir: s.windDir ?? null,
              impactType: s.impact.type,
              eta: s.eta.toISOString(),
            })),
          };
        } catch (e) {
          windFailed = true;
          console.warn('[plan-route] Vent indisponible, candidat noté sans:', e?.message || e);
        }
      }
      return {
        points: thinRoute(c.points, MAX_RESPONSE_POINTS).map((p) => ({ lat: round5(p.lat), lon: round5(p.lon), ele: Number.isFinite(p.ele) ? round1(p.ele) : null })),
        distanceKm: round1(c.distanceKm),
        ascentM: c.ascentM,
        osmCoverage,
        wind,
      };
    }));

    if (windFailed) warnings.push('Données de vent indisponibles pour le moment : classement sans le vent.');
    const dropped = CANDIDATE_COUNT - rawCandidates.length;
    if (dropped > 0) {
      const quota = errorCodes.includes('QUOTA');
      warnings.push(quota
        ? `Limite de requêtes OpenRouteService atteinte pendant la génération : ${rawCandidates.length} parcours sur ${CANDIDATE_COUNT} seulement. Réessaie dans quelques minutes.`
        : `${dropped} candidat(s) écarté(s) (OpenRouteService n'a pas pu générer de boucle viable pour cette graine).`);
    }

    return res.status(200).json({
      sport: sport.id,
      method, // 'round_trip' ou 'waypoints' (au-delà du plafond ORS de 100 km, voir lib/routing.js)
      windRelevant: sport.windRelevant,
      osmAvailable: osmPoints !== null,
      candidates,
      warnings,
    });
  } catch (e) {
    console.error('[plan-route] error:', e?.code, e?.message || e);
    // DIAGNOSTIC PRÉCIS : clé absente/invalide, quota, aucune boucle viable demandent chacun une
    // action différente de l'athlète.
    let message;
    let status = 500;
    if (e?.code === 'NO_KEY') {
      message = e.message;
      status = 503;
    } else if (e?.code === 'AUTH') {
      message = "OpenRouteService a refusé la clé API (401/403) — vérifie qu'ORS_API_KEY est bien copiée sans espace dans Vercel → Settings → Environment Variables, et que le déploiement a bien pris effet après l'ajout.";
      status = 503;
    } else if (e?.code === 'QUOTA') {
      // Aucune nouvelle tentative automatique : réessayer ne ferait qu'aggraver le dépassement.
      const wait = e.retryAfterSec ? ` Réessaie dans environ ${Math.ceil(e.retryAfterSec / 60)} min.` : '';
      message = `Limite OpenRouteService atteinte (40 requêtes par minute, 2 000 par jour en offre gratuite).${wait} Si cela persiste, le quota du jour est épuisé : il repart demain.`;
      status = 429;
    } else if (/aucune boucle/i.test(e?.message || '')) {
      message = `${e.message} Essaie une distance différente ou un point de départ légèrement différent (zone rurale/isolée : OpenRouteService peut ne pas trouver de boucle viable).`;
      status = 502;
    } else {
      message = `La génération du parcours a échoué (${e?.message || 'erreur inconnue'}). Vérifie le point de départ et réessaie dans un instant.`;
    }
    return res.status(status).json({ error: message });
  }
}
