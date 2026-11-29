# Routage du créateur de traces (Parcours > Tracer)

Le créateur de traces appelle **`/api/route-build`** (proxy serveur). Le navigateur n'a jamais de clé : elle reste dans les variables d'environnement de Vercel.

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `ORS_API_KEY` | Clé OpenRouteService (la même que pour les boucles `/api/plan-route`). Gratuite sur openrouteservice.org/dev. |
| `BROUTER_URL` | Optionnelle. Adresse d'une instance BRouter auto-hébergée, sans `/brouter` (ex. `http://mon-serveur:17777`). Si elle est définie, BRouter passe avant ORS ; si BRouter tombe en panne et que `ORS_API_KEY` existe, le calcul est repris par ORS (avertissement affiché). |
| `BROUTER_PROFILE_ROAD`, `_GRAVEL`, `_MTB`, `_RUN`, `_TRAIL` | Optionnelles. Remplacent le profil BRouter d'un sport (voir tableau). |
| `ROUTING_MOCK=1` | Force le **mode démonstration** : tracé interpolé, altitude synthétique, bandeau « Démonstration », altitude exclue des exports GPX. |

Sans aucune clé : en développement (`next dev`) le mode démonstration s'active tout seul ; en production, l'écran affiche « Aucun service de routage configuré » (aucun faux tracé). Ne jamais mettre une clé dans le code ni dans un fichier suivi par git : Vercel → Settings → Environment Variables, puis redéployer.

## Profils par sport

| Sport | OpenRouteService | BRouter (par défaut) |
|---|---|---|
| Vélo route | `cycling-road` | `fastbike` |
| Gravel | `cycling-regular` | `gravel` (alternative : `trekking`) |
| VTT | `cycling-mountain` | `mtb` |
| Course à pied | `foot-walking` | `hiking-beta` |
| Trail | `foot-hiking` | `hiking-mountain` |

Les noms BRouter sont ceux des profils livrés avec l'image Docker ; **à vérifier sur ton instance** (le dossier `profiles2` du conteneur) avant de compter dessus : si un nom manque, surcharge-le avec `BROUTER_PROFILE_<SPORT>`.

**Limite connue du gravel avec ORS** : ORS n'a pas de profil gravel. `cycling-regular` peut passer par du bitume ou par des chemins peu praticables. L'écran le signale sous la carte. Le profil `gravel` de BRouter règle surtout ce point.

## Limites et protections

- **Quota ORS gratuit : 2 000 requêtes par jour, 40 par minute**, 50 points de passage par requête. Un « tronçon » (suite de segments suivant les routes) = une requête ; chaque segment en ligne droite coupe le tronçon en deux.
- Le proxy valide l'entrée : 2 à 50 points, coordonnées finies, deux points consécutifs à plus d'1 m, distance à vol d'oiseau ≤ 600 km (vélo) ou 300 km (à pied), au plus 10 tronçons routés par appel. Les messages d'erreur sont en français.
- Cache mémoire de 5 minutes par tronçon (100 entrées) : le même tronçon n'est pas rappelé. Il vit dans l'instance serverless (non partagé, vidé à chaque démarrage à froid).
- 30 calculs par minute et par adresse (`lib/rateLimit.js`), sous la limite d'ORS.
- Un point à plus de 350 m d'une route ou d'un chemin connu fait échouer ORS : l'écran propose de déplacer le point ou de passer le segment en « ligne droite ». Les segments en ligne droite n'ont **pas d'altitude** : D+ et D− ne les comptent pas (avertissement affiché).
- Surfaces et pentes : fournies par ORS (`extra_info`) et, pour les surfaces, par BRouter (`WayTags`). Sans donnée du fournisseur, rien n'est affiché.
- Hors Vercel, l'API de BRouter n'a aucune authentification : ne l'expose qu'au serveur Vercel (pare-feu, ou reverse proxy qui exige un en-tête), sinon n'importe qui peut l'utiliser.

## Déployer BRouter (optionnel, ~5 €/mois)

BRouter est un serveur Java qui lit des tuiles de données OpenStreetMap (`.rd5`, carrés de 5° × 5°). Il ne tient pas dans une fonction Vercel : il lui faut un petit serveur (VPS d'entrée de gamme, 2 Go de RAM) et un peu de disque.

1. Choisir les tuiles dont on a besoin sur https://brouter.de/brouter/segments4/ : le nom donne le coin sud-ouest du carré de 5° (ex. `E10_N55.rd5` couvre Copenhague, `W5_N40.rd5` couvre Bordeaux). Compter de quelques dizaines à quelques centaines de Mo par tuile ; elles sont régénérées chaque semaine.
2. Sur le serveur, télécharger ces fichiers dans un dossier, par exemple `/srv/brouter/segments4/`.
3. Lancer l'image officielle (chemins et options à confirmer dans le README du dépôt abrensch/brouter, la commande ci-dessous vient de ma connaissance de l'image, pas d'un test) :

   ```
   docker run -d --name brouter --restart unless-stopped \
     -p 17777:17777 \
     -v /srv/brouter/segments4:/segments4 \
     ghcr.io/abrensch/brouter
   ```

4. Tester : `curl "http://SERVEUR:17777/brouter?lonlats=12.57,55.68|12.60,55.70&profile=trekking&alternativeidx=0&format=geojson"` doit renvoyer un GeoJSON.
5. Dans Vercel : `BROUTER_URL=http://SERVEUR:17777`, puis redéployer.

Les profils sont des fichiers `.brf` modifiables dans le dossier `profiles2` de l'image (monter son propre dossier pour les régler : éviter les routes à fort trafic, préférer le gravier, etc.).

Cette intégration BRouter n'a **pas été testée contre une instance réelle** (le format GeoJSON est lu de façon défensive et couvert par un test sur un exemple écrit à la main).

## Ce qui reste à faire pour un routage plus fin

- Ne recalculer que le tronçon modifié (aujourd'hui : un appel par tronçon routé, servi par le cache s'il n'a pas changé).
- Altitude sur les segments en ligne droite (service d'altitude IGN ou Open Topo Data).
- Table Supabase `routes` pour synchroniser les parcours (`supabase-schema-routes.sql`, non exécutée).
