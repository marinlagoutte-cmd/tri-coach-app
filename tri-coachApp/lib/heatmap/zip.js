// lib/heatmap/zip.js — lecture de ZIP et de .gz dans le navigateur, sans dépendance : DecompressionStream natif
// (gzip, deflate-raw). On lit l'annuaire central en fin de fichier puis chaque entrée à la demande (Blob.slice),
// donc une archive Strava de plusieurs centaines de Mo n'est jamais chargée en entier en mémoire.
// Gère le ZIP64 (gros fichiers) ; refuse les archives chiffrées.

async function pipe(bytes, format) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Ce navigateur ne sait pas décompresser les fichiers (DecompressionStream). Mets-le à jour ou décompresse l\'archive avant de la déposer.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export const isGzip = (b) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
export const isZip = (b) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);

export const gunzip = (bytes) => pipe(bytes, 'gzip');
export const inflateRaw = (bytes) => pipe(bytes, 'deflate-raw');

const u16 = (dv, o) => dv.getUint16(o, true);
const u32 = (dv, o) => dv.getUint32(o, true);
const u64 = (dv, o) => Number(dv.getBigUint64(o, true));
const bytesOf = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());

/**
 * Liste les entrées d'un ZIP (Blob ou File).
 * @returns {Promise<Array<{name:string, size:number, read:()=>Promise<Uint8Array>}>>} `read` renvoie le contenu décompressé.
 */
export async function listZip(blob) {
  const size = blob.size;
  if (size < 22) throw new Error("Ce fichier n'est pas une archive ZIP valide.");
  const tailLen = Math.min(size, 65557 + 22);
  const tail = await bytesOf(blob, size - tailLen, size);
  const tdv = new DataView(tail.buffer);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tdv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Ce fichier n'est pas une archive ZIP valide.");

  let total = u16(tdv, eocd + 10);
  let cdSize = u32(tdv, eocd + 12);
  let cdOffset = u32(tdv, eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    // ZIP64 : le localisateur précède l'EOCD et pointe vers l'EOCD64
    const loc = eocd - 20;
    if (loc < 0 || tdv.getUint32(loc, true) !== 0x07064b50) throw new Error('Archive ZIP64 illisible.');
    const eocd64Pos = u64(tdv, loc + 8);
    const e64 = new DataView((await bytesOf(blob, eocd64Pos, eocd64Pos + 56)).buffer);
    if (e64.getUint32(0, true) !== 0x06064b50) throw new Error('Archive ZIP64 illisible.');
    total = u64(e64, 32);
    cdSize = u64(e64, 40);
    cdOffset = u64(e64, 48);
  }

  const cd = await bytesOf(blob, cdOffset, cdOffset + cdSize);
  const dv = new DataView(cd.buffer);
  const utf8 = new TextDecoder('utf-8');
  const entries = [];
  let p = 0;
  for (let i = 0; i < total && p + 46 <= cd.length; i++) {
    if (u32(dv, p) !== 0x02014b50) break;
    const flags = u16(dv, p + 8);
    const method = u16(dv, p + 10);
    let csize = u32(dv, p + 20);
    let usize = u32(dv, p + 24);
    const nLen = u16(dv, p + 28);
    const xLen = u16(dv, p + 30);
    const cLen = u16(dv, p + 32);
    let lho = u32(dv, p + 42);
    const name = utf8.decode(cd.subarray(p + 46, p + 46 + nLen));
    // champ « extra » ZIP64 (id 1) : ne contient que les valeurs qui valent 0xFFFFFFFF dans l'en-tête
    for (let x = p + 46 + nLen, xe = x + xLen; x + 4 <= xe;) {
      const id = u16(dv, x);
      const len = u16(dv, x + 2);
      if (id === 1) {
        let q = x + 4;
        if (usize === 0xffffffff) { usize = u64(dv, q); q += 8; }
        if (csize === 0xffffffff) { csize = u64(dv, q); q += 8; }
        if (lho === 0xffffffff) { lho = u64(dv, q); }
      }
      x += 4 + len;
    }
    p += 46 + nLen + xLen + cLen;
    if (name.endsWith('/')) continue; // dossier
    entries.push({
      name,
      size: usize,
      read: async () => {
        if (flags & 1) throw new Error('Archive chiffrée : décompresse-la d\'abord.');
        const lh = new DataView((await bytesOf(blob, lho, lho + 30)).buffer);
        if (lh.getUint32(0, true) !== 0x04034b50) throw new Error('Entrée ZIP corrompue.');
        const start = lho + 30 + u16(lh, 26) + u16(lh, 28);
        const raw = await bytesOf(blob, start, start + csize);
        if (method === 0) return raw;
        if (method === 8) return inflateRaw(raw);
        throw new Error(`Méthode de compression ZIP non gérée (${method}).`);
      },
    });
  }
  return entries;
}
