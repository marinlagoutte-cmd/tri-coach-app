// lib/routes/store.js — parcours enregistrés (localStorage via lib/storage.js, clé STORAGE_KEYS.savedRoutes).
// La clé est dans STORAGE_KEYS : elle suit donc le snapshot cloud de l'app (lib/cloudSync.js) comme les autres données.
// shortcut: ~10 à 30 Ko par parcours ; au-delà de quelques centaines de parcours, passer à la table `routes`
// (supabase-schema-routes.sql) plutôt que de gonfler le snapshot.
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../storage';
import { sportById } from './sports';

const KEY = STORAGE_KEYS.savedRoutes;
const PREFS_KEY = 'tri_route_prefs'; // réglages locaux de l'écran (vitesses, fond de carte) : volontairement hors cloud

const isValid = (r) => r && typeof r.id === 'string' && typeof r.name === 'string' && sportById(r.sport)
  && Array.isArray(r.coordinates) && r.coordinates.length >= 2 && Array.isArray(r.points);

export const newId = () => `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Parcours enregistrés, du plus récent au plus ancien ; les entrées corrompues sont ignorées. */
export function listRoutes() {
  const raw = loadFromStorage(KEY, []);
  return (Array.isArray(raw) ? raw : []).filter(isValid).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

// saveToStorage avale les erreurs de quota : on relit pour savoir si l'écriture a vraiment eu lieu.
function persist(list) {
  saveToStorage(KEY, list);
  const back = loadFromStorage(KEY, []);
  return Array.isArray(back) && back.length === list.length && back.every((r, i) => r.id === list[i].id);
}

/** Ajoute ou remplace (même id) un parcours. @returns {{ ok: boolean, routes: object[] }} */
export function saveRoute(record) {
  const all = listRoutes();
  const i = all.findIndex((r) => r.id === record.id);
  const next = i >= 0 ? all.map((r, k) => (k === i ? record : r)) : [record, ...all];
  return { ok: persist(next), routes: next };
}

export function renameRoute(id, name) {
  const clean = String(name || '').trim();
  if (!clean) return { ok: false, routes: listRoutes() };
  const next = listRoutes().map((r) => (r.id === id ? { ...r, name: clean, updatedAt: Date.now() } : r));
  return { ok: persist(next), routes: next };
}

export function duplicateRoute(id, now = Date.now()) {
  const all = listRoutes();
  const src = all.find((r) => r.id === id);
  if (!src) return { ok: false, routes: all };
  const next = [{ ...src, id: newId(), name: `${src.name} (copie)`, createdAt: now, updatedAt: now }, ...all];
  return { ok: persist(next), routes: next };
}

export function deleteRoute(id) {
  const next = listRoutes().filter((r) => r.id !== id);
  return { ok: persist(next), routes: next };
}

/** Réglages locaux : { speeds: { [sport]: { speedKmh | paceSecPerKm | climbMPerH } }, basemap, overlay }. */
export function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}

export function savePrefs(prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* quota ou navigation privée : réglage non conservé */ }
}
