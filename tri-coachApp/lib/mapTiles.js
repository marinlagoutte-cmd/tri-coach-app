// lib/mapTiles.js
// Fond de carte partagé (Leaflet, tuiles sombres CARTO) — utilisé par
// components/RoutePlannerMap.js, components/ActivityDetail.js et
// components/WeatherRadarMap.js.
//
// CARTO exige désormais une clé API (gratuite jusqu'à 5M requêtes/mois) pour
// ses tuiles raster basemaps.cartocdn.com — sans clé, chaque tuile est servie
// avec un filigrane "API KEY REQUIRED" par-dessus la carte. Voir CARTO_SETUP.md
// pour créer la clé gratuite (2 minutes, aucune carte bancaire requise).
//
// NEXT_PUBLIC_ obligatoire : cette clé part dans le bundle client (Leaflet
// charge les tuiles depuis le navigateur), donc pas de variable "secrète"
// possible ici — c'est le fonctionnement normal/attendu de ce type de clé
// (limitée par quota et par domaine référent côté CARTO, pas par secret).
const CARTO_API_KEY = process.env.NEXT_PUBLIC_CARTO_API_KEY || '';

export const CARTO_KEY_CONFIGURED = Boolean(CARTO_API_KEY);

const BASE_DARK_TILES = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';

export const DARK_TILES = CARTO_KEY_CONFIGURED
  ? `${BASE_DARK_TILES}?key=${CARTO_API_KEY}`
  : BASE_DARK_TILES;

export const TILES_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

// ── Fonds de carte au choix pour le créateur de traces et la carte de chaleur (28/11/2026) ──────────
// Tous fonctionnent partout dans le monde (le Danemark compris), sauf « Plan IGN » (France).
// Politique d'usage : OSM et OpenTopoMap demandent un usage modéré (pas de moissonnage) ; le Plan IGN
// de la Géoplateforme est libre et sans clé ; le SCAN 25 IGN est à accès restreint (non inclus).
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export const BASEMAPS = [
  { id: 'osm', label: 'Plan', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: OSM_ATTR, maxZoom: 19 },
  {
    id: 'topo', label: 'Relief', url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', subdomains: 'abc', maxZoom: 17,
    attribution: `${OSM_ATTR}, <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
  },
  {
    id: 'cyclo', label: 'Vélo', url: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png', subdomains: 'abc', maxZoom: 20,
    attribution: `${OSM_ATTR}, <a href="https://www.cyclosm.org">CyclOSM</a>`,
  },
  {
    id: 'ign', label: 'IGN (France)', maxZoom: 19, france: true,
    url: 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    attribution: '&copy; <a href="https://www.ign.fr">IGN</a> Géoplateforme',
  },
  { id: 'dark', label: 'Sombre', url: DARK_TILES, subdomains: 'abcd', attribution: TILES_ATTRIBUTION, maxZoom: 20 },
];

// Couches publiques à superposer (itinéraires balisés) : indicateur de fréquentation, pas une heatmap.
export const OVERLAYS = [
  { id: 'hiking', label: 'Sentiers balisés', url: 'https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png', attribution: '&copy; <a href="https://waymarkedtrails.org">Waymarked Trails</a>', maxZoom: 18 },
  { id: 'cycling', label: 'Itinéraires vélo', url: 'https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png', attribution: '&copy; <a href="https://waymarkedtrails.org">Waymarked Trails</a>', maxZoom: 18 },
];

export function basemapById(id) {
  return BASEMAPS.find((b) => b.id === id) || BASEMAPS[0];
}
