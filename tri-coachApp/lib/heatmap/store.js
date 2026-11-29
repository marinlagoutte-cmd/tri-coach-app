// lib/heatmap/store.js — stockage local de la carte de chaleur personnelle (IndexedDB « tri_heatmap »).
// Tout reste dans le navigateur de l'athlète : rien n'est envoyé à un serveur. Les traces viennent de fichiers
// qu'il a lui-même fournis (GPX / TCX / FIT, archive Strava, exports Garmin), jamais de l'API Strava.
//
// Enregistrement d'une activité :
//   { id, sport: 'run'|'bike'|'swim'|'other', start: ms|null, name: string, km: number,
//     pts: Int32Array [lat1e6, lon1e6, …] (points simplifiés), cuts: number[] (index de point où un nouveau tronçon
//     commence : pause ou saut GPS), bb: [south, west, north, east] en degrés }

export const DB_NAME = 'tri_heatmap';
export const STORE = 'activities';
export const MAX_ACTIVITIES = 2000; // quota raisonnable : ≈ 12 Ko par activité, soit ≈ 25 Mo au plus

let dbPromise = null;
let cache = null; // toutes les activités en mémoire (invalidé à chaque écriture)

export function storageAvailable() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDB() {
  if (!storageAvailable()) return Promise.reject(new Error('Le stockage du navigateur (IndexedDB) est indisponible.'));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error || new Error('Ouverture du stockage impossible.')); };
      req.onblocked = () => { dbPromise = null; reject(new Error('Le stockage du navigateur est bloqué.')); };
    });
  }
  return dbPromise;
}

const done = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error('Écriture annulée.'));
});

const asPromise = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

/** Toutes les activités (mises en cache mémoire jusqu'à la prochaine écriture). */
export async function getAll() {
  if (cache) return cache;
  const db = await openDB();
  const rows = await asPromise(db.transaction(STORE, 'readonly').objectStore(STORE).getAll());
  cache = rows;
  return rows;
}

export async function count() {
  return (await getAll()).length;
}

/**
 * Enregistre des activités (celles dont l'id existe déjà sont remplacées). Respecte le quota :
 * renvoie { saved, rejected } où `rejected` = activités refusées faute de place.
 */
export async function putMany(records) {
  const db = await openDB();
  const have = new Set(await asPromise(db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys()));
  let room = MAX_ACTIVITIES - have.size;
  const keep = [];
  for (const r of records) {
    if (have.has(r.id)) keep.push(r);
    else if (room > 0) { keep.push(r); have.add(r.id); room -= 1; }
  }
  if (keep.length) {
    const tx = db.transaction(STORE, 'readwrite');
    const os = tx.objectStore(STORE);
    keep.forEach((r) => os.put(r));
    cache = null;
    await done(tx);
  }
  return { saved: keep.length, rejected: records.length - keep.length };
}

export async function remove(id) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(id);
  cache = null;
  await done(tx);
}

export async function clearAll() {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).clear();
  cache = null;
  await done(tx);
}

/** Résumé : nombre d'activités, kilomètres, période couverte, répartition par sport. */
export function summarize(rows) {
  const sports = { run: 0, bike: 0, swim: 0, other: 0 };
  let km = 0;
  let first = null;
  let last = null;
  for (const r of rows) {
    km += r.km || 0;
    sports[r.sport] = (sports[r.sport] || 0) + 1;
    if (r.start != null) {
      if (first == null || r.start < first) first = r.start;
      if (last == null || r.start > last) last = r.start;
    }
  }
  return { count: rows.length, km, first, last, sports };
}

export async function stats() {
  return summarize(await getAll());
}

/** Demande au navigateur de ne pas purger ces données quand l'espace manque (sans effet s'il refuse). */
export async function requestPersistence() {
  try { return Boolean(await navigator.storage?.persist?.()); } catch { return false; }
}
