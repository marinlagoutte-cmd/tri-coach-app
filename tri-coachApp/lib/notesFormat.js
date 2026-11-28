// lib/notesFormat.js — notes libres (semaine, séance) découpées en puces lisibles.
//
// Convention des notes à venir : une note = une phrase courte, ou « Titre : détail ».
// Les anciennes notes très longues (plusieurs phrases, « ; » en série) passent par les
// mêmes règles. Fonction pure : aucun mot n'est ajouté ni retiré, le texte est seulement
// réparti (un « ; » de fin de segment devient un point ou disparaît dans une sous-puce).
//
//   formatNotes(["Tests : CSS mardi ; test FTP samedi.", "Dimanche off."])
//   → [{ label: 'Tests', text: '', parts: ['CSS mardi', 'test FTP samedi'] },
//      { label: null, text: 'Dimanche off.', parts: [] }]

const LONG = 100; // au-delà, un détail contenant des « ; » est éclaté
const MERGE_MAX = 70; // deux courtes phrases d'une même note tiennent sur une puce sous ce total
const LABEL_MAX_CHARS = 60;
const LABEL_MAX_WORDS = 8;
const ABBREV = new Set(['ex', 'env', 'cf', 'vs', 'approx', 'dr', 'st', 'ste', 'fig', 'réf']);

const capitalize = (s) => s.charAt(0).toLocaleUpperCase('fr') + s.slice(1);
const bare = (s) => s.replace(/[\s;.]+$/, '');

function depthDelta(text) {
  let d = 0;
  for (const ch of text) {
    if (ch === '(' || ch === '«') d += 1;
    else if (ch === ')' || ch === '»') d -= 1;
  }
  return d;
}

/** Phrases d'un texte : coupe après . ! ? … suivi d'une majuscule ou d'un chiffre (hors parenthèses). */
export function splitSentences(text) {
  const re = /([.!?…]+["»”)]*)\s+(?=["«“(]?[A-ZÀ-ÖØ-Þ0-9])/g;
  const out = [];
  let start = 0;
  let m;
  while ((m = re.exec(text))) {
    const head = text.slice(start, m.index + m[1].length);
    const lastWord = (head.match(/(\S+)$/) || [])[1] || '';
    const word = lastWord.replace(/[.!?…"»”)]+$/, '').toLowerCase();
    const isAbbrev = m[1] === '.' && ABBREV.has(word);
    const isOrdinal = /^\d{1,2}\.$/.test(head.trim()); // « 1. Échauffement »
    if (isAbbrev || isOrdinal || depthDelta(head) > 0) continue;
    out.push(head.trim());
    start = m.index + m[0].length;
  }
  out.push(text.slice(start).trim());
  return out.filter(Boolean);
}

function isLabel(s) {
  const noParens = s.replace(/\([^)]*\)/g, '');
  return s.length >= 3
    && s.length <= LABEL_MAX_CHARS
    && noParens.trim().split(/\s+/).length <= LABEL_MAX_WORDS
    && /^[A-Za-zÀ-ÖØ-öø-ÿŒœ«"“]/.test(s)
    && !/[.!?;,]/.test(noParens);
}

/** « Titre : détail » → { label, text } ; sinon { label: null, text }. Seul le premier « : » compte. */
export function splitLabel(sentence) {
  let depth = 0;
  for (let i = 0; i < sentence.length; i += 1) {
    const ch = sentence[i];
    if (ch === '(' || ch === '«') depth += 1;
    else if (ch === ')' || ch === '»') depth -= 1;
    else if (ch === ':' && depth === 0 && /\s/.test(sentence[i + 1] || '')) {
      const label = sentence.slice(0, i).trim();
      const text = sentence.slice(i + 1).trim();
      return isLabel(label) && text ? { label, text } : { label: null, text: sentence };
    }
  }
  return { label: null, text: sentence };
}

/** Segments séparés par « ; » hors parenthèses (au moins 12 caractères chacun, sinon pas de découpe). */
function splitParts(text) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(' || ch === '«') depth += 1;
    else if (ch === ')' || ch === '»') depth -= 1;
    else if (ch === ';' && depth === 0) {
      parts.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  parts.push(text.slice(from).trim());
  return parts.length > 1 && parts.every((p) => p.length >= 12) ? parts : [];
}

function formatNote(note, { split, merge }) {
  const bullets = [];
  splitSentences(note).forEach((sentence) => {
    const { label, text } = splitLabel(sentence);
    const parts = split && text.length > LONG ? splitParts(text) : [];
    if (!parts.length) bullets.push({ label, text, parts: [] });
    else if (label) bullets.push({ label, text: '', parts: parts.map(bare) });
    else parts.forEach((p) => bullets.push({ label: null, text: `${capitalize(bare(p))}.`, parts: [] }));
  });
  if (!merge) return bullets;
  const merged = [];
  bullets.forEach((b) => {
    const prev = merged[merged.length - 1];
    const plain = (x) => !x.label && !x.parts.length;
    if (prev && plain(prev) && plain(b) && prev.text.length + b.text.length < MERGE_MAX) prev.text += ` ${b.text}`;
    else merged.push({ ...b });
  });
  return merged;
}

/**
 * Notes (chaîne ou tableau de chaînes) → puces { label, text, parts }.
 * Une ligne ou un élément du tableau = une note ; chaque note est découpée en phrases.
 * Options : split=false garde un détail long d'un seul tenant ; merge=false ne regroupe pas les phrases courtes.
 */
export function formatNotes(input, { split = true, merge = true } = {}) {
  const out = [];
  (Array.isArray(input) ? input : [input]).forEach((n) => {
    if (typeof n !== 'string') return;
    n.split(/\r?\n/).forEach((line) => {
      const note = line.trim().replace(/^([•*·▪]|[-–—]\s)\s*/, '').replace(/\s+/g, ' ').trim();
      if (note) out.push(...formatNote(note, { split, merge }));
    });
  });
  return out;
}
