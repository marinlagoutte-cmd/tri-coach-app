// lib/routes/providers/mock.js — mode DÉMONSTRATION (ROUTING_MOCK=1, ou aucune clé en développement).
// Le tracé est interpolé entre les points avec une légère ondulation, l'altitude est une fonction synthétique
// de la position : RIEN n'est réel. Le résultat est marqué `mock: true` et l'interface l'affiche comme tel.
import { pathLengthKm, elevationStats } from '../geometry';
import { haversineKm } from '../../geo';

export const id = 'mock';
export const name = 'Démonstration';
export const isConfigured = () => true;

const STEP_KM = 0.1;

// Collines douces (pentes < 8 %), continues d'un tronçon à l'autre car dépendantes de la seule position.
export const syntheticElevation = (lon, lat) => Math.round((150 + 50 * Math.sin(lat * 120) + 35 * Math.cos(lon * 90 + 1)) * 10) / 10;

export async function routeRun({ points }) {
  const coordinates = [];
  const wayPoints = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [lon1, lat1] = points[i];
    const [lon2, lat2] = points[i + 1];
    const lenKm = haversineKm({ lat: lat1, lon: lon1 }, { lat: lat2, lon: lon2 });
    const n = Math.max(1, Math.ceil(lenKm / STEP_KM));
    const cosLat = Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
    // Vecteur perpendiculaire unitaire (en km) pour l'ondulation.
    const dx = (lon2 - lon1) * cosLat * 111.32;
    const dy = (lat2 - lat1) * 111.32;
    const norm = Math.hypot(dx, dy) || 1;
    const amp = Math.min(0.04 * lenKm, 0.15);
    wayPoints.push(Math.max(0, coordinates.length - 1));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const off = amp * Math.sin(Math.PI * t) * Math.sin(3 * Math.PI * t + i);
      const lon = lon1 + (lon2 - lon1) * t + ((-dy / norm) * off) / (111.32 * cosLat);
      const lat = lat1 + (lat2 - lat1) * t + ((dx / norm) * off) / 111.32;
      coordinates.push([lon, lat, syntheticElevation(lon, lat)]);
    }
  }
  wayPoints.push(coordinates.length - 1);
  return {
    coordinates,
    distanceKm: pathLengthKm(coordinates),
    durationS: null,
    ...elevationStats(coordinates),
    wayPoints,
    surfaces: [],
    slopes: [],
  };
}
