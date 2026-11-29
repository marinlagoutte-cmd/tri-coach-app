// lib/heatmap/sun.js — lever et coucher du soleil (formule NOAA simplifiée, précision ≈ 1 à 2 min hors régions
// polaires), pour le filtre « Jour / Nuit » : on juge l'heure de départ de l'activité au lieu où elle commence.
const RAD = Math.PI / 180;
const DAY_MS = 86400000;

/**
 * Lever et coucher (ms UTC) du soleil pour le jour UTC `dayIndex` (= floor(ms / 86 400 000)) à (lat, lon).
 * @returns {{rise:number, set:number}|{polar:'day'|'night'}}
 */
export function sunTimes(dayIndex, lat, lon) {
  const dayStart = dayIndex * DAY_MS;
  const doy = Math.floor((dayStart - Date.UTC(new Date(dayStart).getUTCFullYear(), 0, 0)) / DAY_MS); // 1 = 1er janvier
  const g = ((2 * Math.PI) / 365) * (doy - 1); // angle de l'année à midi UTC
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  // 90,833° : rayon du soleil et réfraction atmosphérique
  const cosHa = Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(decl)) - Math.tan(lat * RAD) * Math.tan(decl);
  if (cosHa > 1) return { polar: 'night' };
  if (cosHa < -1) return { polar: 'day' };
  const ha = Math.acos(cosHa) / RAD; // degrés
  return {
    rise: dayStart + (720 - 4 * (lon + ha) - eqTime) * 60000,
    set: dayStart + (720 - 4 * (lon - ha) - eqTime) * 60000,
  };
}

/** Le soleil est-il levé à l'instant `ms` (epoch) au point (lat, lon) ? Les jours UTC voisins sont testés (fuseaux lointains). */
export function isDaylight(ms, lat, lon) {
  const day = Math.floor(ms / DAY_MS);
  for (let d = -1; d <= 1; d++) {
    const t = sunTimes(day + d, lat, lon);
    if (t.polar === 'day') return true;
    if (!t.polar && ms >= t.rise && ms <= t.set) return true;
  }
  return false;
}
