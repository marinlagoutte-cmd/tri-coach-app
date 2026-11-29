// lib/heatmap/import.js — import des fichiers que l'athlète dépose : GPX, TCX, FIT (éventuellement .gz), ZIP
// (archive Strava « Télécharger vos données » avec son activities.csv, exports Garmin Connect, ZIP imbriqués).
// Tout se passe dans le navigateur : rien n'est envoyé à un serveur et aucune donnée de l'API Strava n'est utilisée.
import { buildActivity } from './simplify';
import { parseActivityBytes, parseStravaCsv, entryKey } from './parse';
import { gunzip, isGzip, isZip, listZip } from './zip';
import * as defaultStore from './store';

/** Empreinte du contenu (64 bits, rapide, sans HTTPS requis) : sert d'identifiant et écarte les doublons. */
export function hashBytes(b) {
  let h1 = 0xdeadbeef ^ b.length;
  let h2 = 0x41c6ce57 ^ b.length;
  for (let i = 0; i < b.length; i++) {
    h1 = Math.imul(h1 ^ b[i], 2654435761);
    h2 = Math.imul(h2 ^ b[i], 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}-${b.length.toString(36)}`;
}

const EXT = /\.(gpx|tcx|fit)(\.gz)?$/i;
const JUNK = /(^|\/)(__MACOSX\/|\.|\._)/; // dossiers et fichiers cachés des archives macOS

// « Fichier » = File/Blob du navigateur, ou entrée de ZIP { name, size, read() }.
const bytesOf = async (f) => (typeof f.read === 'function' ? f.read() : new Uint8Array(await f.arrayBuffer()));
const asBlob = async (f) => (typeof f.slice === 'function' ? f : new Blob([await f.read()]));

/**
 * Déplie les fichiers déposés en entrées à traiter (les ZIP sont listés, leurs entrées lues plus tard une à une).
 * `strict` (contenu d'un ZIP) : seules les extensions .gpx/.tcx/.fit(.gz) et activities.csv comptent.
 * @returns {Promise<{activities: Array<{name:string, read:()=>Promise<Uint8Array>}>, csvs: Array<{name:string, read:()=>Promise<Uint8Array>}>, failed: Array<{name:string, reason:string}>}>}
 */
export async function expandInputs(files, { depth = 0, strict = false } = {}) {
  const out = { activities: [], csvs: [], failed: [] };
  for (const f of files) {
    const name = f.name || 'fichier';
    const lower = name.toLowerCase();
    if (JUNK.test(lower)) continue;
    try {
      if (/\.zip$/.test(lower)) {
        if (depth >= 2) throw new Error('Archives imbriquées sur trop de niveaux.');
        const entries = await listZip(await asBlob(f));
        const sub = await expandInputs(entries, { depth: depth + 1, strict: true });
        out.activities.push(...sub.activities);
        out.csvs.push(...sub.csvs);
        out.failed.push(...sub.failed);
      } else if (/(^|[\\/])activities\.csv$/.test(lower)) {
        out.csvs.push({ name, read: () => bytesOf(f) });
      } else if (EXT.test(lower) || (!strict && !/\.(csv|json|jpe?g|png|gif|mp4|mov|heic|txt|pdf|html?)$/.test(lower))) {
        // Hors ZIP, une extension inconnue est tentée (certains exports n'en ont pas) : le contenu décide.
        out.activities.push({ name, read: () => bytesOf(f) });
      }
    } catch (e) {
      out.failed.push({ name, reason: e.message || String(e) });
    }
  }
  return out;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * Importe des fichiers et les range dans le stockage local.
 * @param {File[]|Blob[]} files
 * @param {{onProgress?:(p:object)=>void, store?:object}} [opt]  `store` : { getAll, putMany } (injectable pour les tests)
 * @returns {Promise<{total:number, added:number, duplicates:number, indoor:number, overQuota:number, failed:Array<{name:string,reason:string}>}>}
 */
export async function importFiles(files, { onProgress, store = defaultStore } = {}) {
  const report = { total: 0, added: 0, duplicates: 0, indoor: 0, overQuota: 0, failed: [] };
  const emit = (phase, done) => onProgress?.({ phase, done, ...report });

  emit('scan', 0);
  const { activities, csvs, failed } = await expandInputs(Array.from(files));
  report.failed.push(...failed);
  report.total = activities.length;

  // Métadonnées (sport, nom, date) des archives Strava : toutes les activities.csv rencontrées.
  const meta = new Map();
  for (const c of csvs) {
    try { parseStravaCsv(new TextDecoder().decode(await c.read())).forEach((v, k) => meta.set(k, v)); } catch (e) {
      report.failed.push({ name: c.name, reason: `activities.csv illisible (${e.message})` });
    }
  }

  const existing = await store.getAll();
  const ids = new Set(existing.map((r) => r.id));
  const seen = new Set(existing.filter((r) => r.start != null).map((r) => `${r.start}|${Math.round(r.km * 10)}`));
  const batch = [];
  const flush = async () => {
    if (!batch.length) return;
    const { rejected } = await store.putMany(batch.splice(0));
    report.overQuota += rejected;
    report.added -= rejected;
  };

  let lastYield = Date.now();
  for (let i = 0; i < activities.length; i++) {
    const a = activities[i];
    try {
      let bytes = await a.read();
      if (isGzip(bytes)) bytes = await gunzip(bytes);
      if (isZip(bytes)) throw new Error('Archive ZIP imbriquée non reconnue ici.');
      const raw = parseActivityBytes(bytes);
      const m = meta.get(entryKey(a.name));
      const id = hashBytes(bytes);
      if (ids.has(id)) { report.duplicates += 1; continue; }
      const built = buildActivity({
        id,
        sport: m?.sport || raw.sport || 'other',
        start: raw.start ?? m?.start ?? null,
        name: m?.name || raw.name || '',
        km: raw.sessionKm,
        lat: raw.lat,
        lon: raw.lon,
      });
      if (!built.rec) { report.indoor += 1; continue; }
      const dk = built.rec.start != null ? `${built.rec.start}|${Math.round(built.rec.km * 10)}` : null;
      if (dk && seen.has(dk)) { report.duplicates += 1; continue; } // même sortie dans un autre format ou une autre archive
      ids.add(id);
      if (dk) seen.add(dk);
      batch.push(built.rec);
      report.added += 1;
      if (batch.length >= 40) await flush();
    } catch (e) {
      report.failed.push({ name: a.name, reason: e.message || String(e) });
    }
    if (Date.now() - lastYield > 40) { // rend la main à l'écran (barre de progression, défilement)
      emit('read', i + 1);
      await tick();
      lastYield = Date.now();
    }
  }
  await flush();
  emit('done', activities.length);
  return report;
}

/**
 * Fichiers d'un glisser-déposer, dossiers compris (WebKit : webkitGetAsEntry). À défaut, dataTransfer.files.
 * @param {DataTransfer} dt
 * @returns {Promise<File[]>}
 */
export async function filesFromDataTransfer(dt) {
  const items = Array.from(dt.items || []);
  const entries = items.map((it) => (typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null));
  if (!entries.length || entries.some((e) => !e)) return Array.from(dt.files || []);
  const out = [];
  const walk = async (entry) => {
    if (entry.isFile) {
      out.push(await new Promise((res, rej) => entry.file(res, rej)));
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) { // readEntries rend les éléments par paquets
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e);
      }
    }
  };
  for (const e of entries) await walk(e);
  return out;
}
