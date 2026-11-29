// lib/heatmap/parse.js — lecture des fichiers d'activité que l'athlète dépose : GPX, TCX, FIT, et l'activities.csv
// de l'archive Strava. Fonctionne sans DOM (regex sur le texte, DataView sur les octets) : mêmes résultats dans le
// navigateur et dans les tests Node, et rapide sur de gros fichiers.
// Le lecteur FIT est écrit d'après le format binaire public du protocole FIT ; il ne lit que ce dont la carte a
// besoin (positions, horodatage, sport, distance) et n'utilise pas le SDK Garmin (licence propriétaire).
import { sportFromFit, sportFromLabel } from './sport';

const text = (bytes) => new TextDecoder('utf-8').decode(bytes);

const XML_ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
const unxml = (s) => String(s || '')
  .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1')
  .replace(/&(amp|lt|gt|quot|apos);/g, (m) => XML_ENT[m])
  .trim();

const isoMs = (s) => {
  if (!s) return null;
  const t = String(s).trim();
  const ms = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(t) ? t : `${t}Z`); // sans fuseau : UTC (norme GPX/TCX)
  return Number.isFinite(ms) ? ms : null;
};

/** GPX : points <trkpt> (les routes <rtept> sont des parcours prévus, pas des sorties : ignorées). */
export function parseGpxText(xml) {
  const lat = [];
  const lon = [];
  let start = null;
  const re = /<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const la = /\blat\s*=\s*["']([^"']+)["']/.exec(m[1]);
    const lo = /\blon\s*=\s*["']([^"']+)["']/.exec(m[1]);
    if (!la || !lo) continue;
    lat.push(parseFloat(la[1]));
    lon.push(parseFloat(lo[1]));
    if (start == null && m[2]) {
      const t = /<time>([^<]+)<\/time>/.exec(m[2]);
      if (t) start = isoMs(t[1]);
    }
  }
  if (!lat.length) throw new Error('Aucune trace GPS dans ce fichier GPX.');
  // En-tête de la trace (avant le premier <trkseg>) : nom et type d'activité.
  const trk = xml.indexOf('<trk>') >= 0 ? xml.indexOf('<trk>') : xml.search(/<trk\b/);
  const seg = xml.indexOf('<trkseg', Math.max(0, trk));
  const head = trk >= 0 ? xml.slice(trk, seg > trk ? seg : trk + 2000) : '';
  const type = /<type>([^<]*)<\/type>/.exec(head);
  const name = /<name>([\s\S]*?)<\/name>/.exec(head);
  if (start == null) {
    const meta = /<metadata>[\s\S]*?<time>([^<]+)<\/time>/.exec(xml);
    if (meta) start = isoMs(meta[1]);
  }
  return { format: 'gpx', lat, lon, start, sport: type ? sportFromLabel(unxml(type[1])) : null, name: name ? unxml(name[1]) : '' };
}

/** TCX : <Trackpoint> avec <Position>, sport dans l'attribut Sport de <Activity>. */
export function parseTcxText(xml) {
  const lat = [];
  const lon = [];
  let start = null;
  const re = /<Trackpoint>([\s\S]*?)<\/Trackpoint>/g;
  let m;
  while ((m = re.exec(xml))) {
    const la = /<LatitudeDegrees>([^<]+)<\/LatitudeDegrees>/.exec(m[1]);
    const lo = /<LongitudeDegrees>([^<]+)<\/LongitudeDegrees>/.exec(m[1]);
    if (!la || !lo) continue; // point sans position (salle, capteur coupé)
    lat.push(parseFloat(la[1]));
    lon.push(parseFloat(lo[1]));
    if (start == null) {
      const t = /<Time>([^<]+)<\/Time>/.exec(m[1]);
      if (t) start = isoMs(t[1]);
    }
  }
  if (!lat.length) throw new Error('Aucune trace GPS dans ce fichier TCX.');
  const act = /<Activity\b[^>]*\bSport\s*=\s*["']([^"']*)["'][^>]*>\s*<Id>([^<]*)<\/Id>/.exec(xml);
  const sportAttr = act ? act[1] : (/<Activity\b[^>]*\bSport\s*=\s*["']([^"']*)["']/.exec(xml) || [])[1];
  if (act) start = isoMs(act[2]) ?? start;
  return { format: 'tcx', lat, lon, start, sport: sportAttr ? sportFromLabel(sportAttr) : null, name: '' };
}

// ── FIT ─────────────────────────────────────────────────────────────────────────────────────────
const FIT_EPOCH_MS = Date.UTC(1989, 11, 31); // les dates FIT comptent les secondes depuis le 31/12/1989 UTC
const SEMI = 180 / 2 ** 31; // semicercles → degrés
const fitMs = (ts) => (ts >= 0x10000000 && ts !== 0xffffffff ? FIT_EPOCH_MS + ts * 1000 : null);

/**
 * Décode un fichier FIT (activité) : positions des messages « record », sport et distance des messages « session ».
 * Un FIT multisport (triathlon) prend le sport de sa plus longue session.
 */
export function decodeFit(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lat = [];
  const lon = [];
  const sessions = [];
  let firstTs = null;
  let fileType = null;
  let pos = 0;
  let found = false;

  while (pos + 12 <= bytes.length) {
    const hdr = bytes[pos];
    const sig = String.fromCharCode(bytes[pos + 8], bytes[pos + 9], bytes[pos + 10], bytes[pos + 11]);
    if ((hdr !== 12 && hdr !== 14) || sig !== '.FIT') break;
    found = true;
    const end = Math.min(pos + hdr + dv.getUint32(pos + 4, true), bytes.length);
    const defs = [];
    let p = pos + hdr;
    let lastTs = 0;
    while (p < end) {
      const h = bytes[p++];
      let local;
      let compOffset = -1;
      if (h & 0x80) {
        local = (h >> 5) & 3; // horodatage compressé
        compOffset = h & 0x1f;
      } else if (h & 0x40) { // définition de message
        local = h & 0x0f;
        p += 1; // réservé
        const le = bytes[p++] === 0;
        const global = dv.getUint16(p, le);
        p += 2;
        const nf = bytes[p++];
        const fields = [];
        let size = 0;
        for (let i = 0; i < nf; i++) { fields.push({ num: bytes[p], size: bytes[p + 1] }); size += bytes[p + 1]; p += 3; }
        let devSize = 0;
        if (h & 0x20) { const nd = bytes[p++]; for (let i = 0; i < nd; i++) { devSize += bytes[p + 1]; p += 3; } }
        defs[local] = { le, global, fields, size: size + devSize };
        continue;
      } else {
        local = h & 0x0f;
      }
      const def = defs[local];
      if (!def) throw new Error('Fichier FIT corrompu (message sans définition).');
      if (compOffset >= 0) {
        let ts = (lastTs & ~0x1f) + compOffset;
        if (compOffset < (lastTs & 0x1f)) ts += 32;
        lastTs = ts;
      }
      const g = def.global;
      if (g === 20 || g === 18 || g === 0) {
        let o = p;
        let ts = null;
        let la = null;
        let lo = null;
        let sport = null;
        let sub = null;
        let dist = null;
        let startT = null;
        let type = null;
        for (const f of def.fields) {
          if (f.num === 253 && f.size === 4) ts = dv.getUint32(o, def.le);
          else if (g === 20 && f.num === 0 && f.size === 4) la = dv.getInt32(o, def.le);
          else if (g === 20 && f.num === 1 && f.size === 4) lo = dv.getInt32(o, def.le);
          else if (g === 18 && f.num === 2 && f.size === 4) startT = dv.getUint32(o, def.le);
          else if (g === 18 && f.num === 5 && f.size === 1) sport = bytes[o];
          else if (g === 18 && f.num === 6 && f.size === 1) sub = bytes[o];
          else if (g === 18 && f.num === 9 && f.size === 4) dist = dv.getUint32(o, def.le) / 100;
          else if (g === 0 && f.num === 0 && f.size === 1) type = bytes[o];
          o += f.size;
        }
        if (ts != null && ts !== 0xffffffff) lastTs = ts;
        if (g === 20) {
          if (la != null && lo != null && la !== 0x7fffffff && lo !== 0x7fffffff) {
            lat.push(la * SEMI);
            lon.push(lo * SEMI);
            if (firstTs == null) firstTs = lastTs || ts;
          }
        } else if (g === 18) {
          sessions.push({ sport, sub, dist: dist === 0xffffffff / 100 ? 0 : dist || 0, start: startT ?? ts });
        } else if (type != null && type !== 0xff) {
          fileType = type;
        }
      }
      p += def.size;
    }
    pos = end + 2; // CRC de fin de fichier ; un FIT peut en enchaîner plusieurs
  }
  if (!found) throw new Error("Ce fichier n'est pas un FIT valide.");
  if (fileType != null && fileType !== 4) throw new Error("Ce fichier FIT n'est pas une activité (parcours, entraînement…).");
  if (!lat.length) throw new Error('Aucune trace GPS dans ce fichier FIT.');

  const main = sessions.reduce((best, s) => (!best || s.dist > best.dist ? s : best), null);
  const totalM = sessions.reduce((sum, s) => sum + s.dist, 0);
  const sport = main ? sportFromFit(main.sport) : null;
  return {
    format: 'fit',
    lat,
    lon,
    start: fitMs(main?.start) ?? fitMs(firstTs),
    sport: sport ?? (main ? 'other' : null),
    name: '',
    sessionKm: totalM > 0 ? totalM / 1000 : null,
  };
}

// ── Détection de format ─────────────────────────────────────────────────────────────────────────
/** Lit des octets (déjà décompressés) de GPX, TCX ou FIT d'après leur contenu. */
export function parseActivityBytes(bytes) {
  if (bytes.length > 12 && bytes[8] === 0x2e && bytes[9] === 0x46 && bytes[10] === 0x49 && bytes[11] === 0x54) return decodeFit(bytes);
  const head = text(bytes.subarray(0, Math.min(bytes.length, 4096)));
  if (/<gpx\b/i.test(head) || (/^\s*<\?xml/.test(head) && /<trk\b/.test(text(bytes)))) return parseGpxText(text(bytes));
  if (/<TrainingCenterDatabase\b/.test(head)) return parseTcxText(text(bytes));
  throw new Error('Format non reconnu (attendu : GPX, TCX ou FIT).');
}

// ── activities.csv de l'archive Strava ──────────────────────────────────────────────────────────
/** CSV minimal : champs entre guillemets (virgules et retours à la ligne possibles), séparateur , ou ; détecté. */
export function parseCsv(src) {
  const s = String(src).replace(/^﻿/, '');
  const firstLine = s.slice(0, s.search(/\r?\n/) >= 0 ? s.search(/\r?\n/) : s.length);
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** Date du CSV Strava (UTC) : « Sep 14, 2025, 6:32:10 AM » ou ISO. Les autres langues : null (la date du fichier prime). */
export function parseCsvDate(s) {
  const t = String(s || '').trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]/.test(t)) return isoMs(t.replace(' ', 'T'));
  const m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))? ?(AM|PM)?$/i.exec(t);
  if (!m || !(m[1].toLowerCase() in MONTHS)) return null;
  let h = Number(m[4]);
  if (m[7]) h = (h % 12) + (m[7].toUpperCase() === 'PM' ? 12 : 0);
  return Date.UTC(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]), h, Number(m[5]), Number(m[6] || 0));
}

/** Clé d'appariement d'un chemin d'entrée : nom de fichier en minuscules, sans « .gz ». */
export const entryKey = (path) => String(path || '').split(/[\\/]/).pop().toLowerCase().replace(/\.gz$/, '');

/**
 * Lit l'activities.csv d'une archive Strava (colonnes et langue du compte variables : on repère la colonne des
 * fichiers par ses valeurs « activities/… », les autres par leur titre, avec repli sur l'ordre standard).
 * @returns {Map<string, {sport:string|null, name:string, start:number|null}>} clé = entryKey(nom du fichier)
 */
export function parseStravaCsv(src) {
  const rows = parseCsv(src);
  const out = new Map();
  if (rows.length < 2) return out;
  const header = rows[0].map(norm);
  const body = rows.slice(1);
  let fileCol = -1;
  let best = 0;
  for (let c = 0; c < header.length; c++) {
    const n = body.slice(0, 200).filter((r) => /^activities[\\/]/i.test(r[c] || '')).length;
    if (n > best) { best = n; fileCol = c; }
  }
  if (fileCol < 0) return out;
  const find = (re, fallback) => {
    const i = header.findIndex((h, c) => c !== fileCol && re.test(h));
    return i >= 0 ? i : fallback;
  };
  const dateCol = find(/date|datum|fecha|data/, 1);
  const nameCol = find(/\bname\b|\bnom\b|nombre|\bnome\b|\bname\b|titre|titel/, 2);
  const typeCol = find(/\btype\b|\btyp\b|\btipo\b|\btipo\b/, 3);
  for (const r of body) {
    const f = r[fileCol];
    if (!f) continue;
    out.set(entryKey(f), {
      sport: sportFromLabel(r[typeCol]),
      name: (r[nameCol] || '').trim(),
      start: parseCsvDate(r[dateCol]),
    });
  }
  return out;
}
