import { describe, it, expect } from 'vitest';
import zlib from 'node:zlib';
import { douglasPeucker, simplifyLatLon, buildActivity } from '../lib/heatmap/simplify';
import { sportFromLabel, sportFromFit, normalizeSport } from '../lib/heatmap/sport';
import { parseGpxText, parseTcxText, decodeFit, parseActivityBytes, parseCsv, parseCsvDate, parseStravaCsv, entryKey } from '../lib/heatmap/parse';
import { listZip, gunzip } from '../lib/heatmap/zip';
import { importFiles, hashBytes } from '../lib/heatmap/import';

// ── Fixtures minuscules ─────────────────────────────────────────────────────────────────────────
// Une ligne vers l'est à 55,7° N : 0,001° de longitude ≈ 63 m.
const line = (n, lat = 55.7, lon0 = 12.5, dLon = 0.001) => Array.from({ length: n }, (_, i) => ({ lat, lon: lon0 + i * dLon }));

const gpx = (pts, { type = 'running', name = 'Sortie &amp; footing', t0 = '2026-05-01T06:30:00Z' } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
 <metadata><time>${t0}</time></metadata>
 <trk><name>${name}</name><type>${type}</type><trkseg>
${pts.map((p, i) => `  <trkpt lat="${p.lat}" lon="${p.lon}"><ele>10</ele><time>${new Date(Date.parse(t0) + i * 60000).toISOString()}</time></trkpt>`).join('\n')}
 </trkseg></trk></gpx>`;

const tcx = (pts, sport = 'Biking') => `<?xml version="1.0"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities>
<Activity Sport="${sport}"><Id>2026-06-02T17:00:00Z</Id><Lap StartTime="2026-06-02T17:00:00Z"><Track>
<Trackpoint><Time>2026-06-02T17:00:00Z</Time></Trackpoint>
${pts.map((p, i) => `<Trackpoint><Time>2026-06-02T17:0${i}:00Z</Time><Position><LatitudeDegrees>${p.lat}</LatitudeDegrees><LongitudeDegrees>${p.lon}</LongitudeDegrees></Position></Trackpoint>`).join('\n')}
</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;

// FIT minimal (little-endian) : définitions + messages de données, CRC non vérifié par le lecteur.
const SEMI = (deg) => Math.round((deg * 2 ** 31) / 180);
function fitFile(parts) {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(14);
  head[0] = 14; head[1] = 0x20; head.writeUInt16LE(2200, 2); head.writeUInt32LE(body.length, 4); head.write('.FIT', 8, 'ascii');
  return new Uint8Array(Buffer.concat([head, body, Buffer.alloc(2)]));
}
const def = (local, global, fields) => Buffer.from([0x40 | local, 0, 0, global & 255, global >> 8, fields.length, ...fields.flatMap((f) => [f.num, f.size, f.type])]);
function data(local, header, values) { // values : [[valeur, taille, signé]]
  const b = Buffer.alloc(1 + values.reduce((s, v) => s + v[1], 0));
  b[0] = header ?? local;
  let o = 1;
  for (const [v, size, signed] of values) {
    if (size === 1) b.writeUInt8(v, o); else if (size === 2) b.writeUInt16LE(v, o); else signed ? b.writeInt32LE(v, o) : b.writeUInt32LE(v >>> 0, o);
    o += size;
  }
  return b;
}
const FIT_T0 = (Date.parse('2026-05-01T06:30:00Z') - Date.UTC(1989, 11, 31)) / 1000;
function sampleFit({ sport = 1, type = 4, pts = line(6), compressed = false } = {}) {
  const recDef = [{ num: 253, size: 4, type: 0x86 }, { num: 0, size: 4, type: 0x85 }, { num: 1, size: 4, type: 0x85 }];
  const parts = [
    def(0, 0, [{ num: 0, size: 1, type: 0 }]), data(0, 0, [[type, 1]]),
    def(1, 20, recDef),
    ...pts.map((p, i) => data(1, 1, [[FIT_T0 + i, 4], [SEMI(p.lat), 4, true], [SEMI(p.lon), 4, true]])),
  ];
  if (compressed) { // champ sans horodatage + en-tête « horodatage compressé » (bit 7, type local 2, décalage 5 bits)
    parts.push(def(2, 20, recDef.slice(1)), data(2, 0x80 | (2 << 5) | 7, [[SEMI(55.7), 4, true], [SEMI(12.5 + 0.01), 4, true]]));
  }
  parts.push(
    def(3, 18, [{ num: 253, size: 4, type: 0x86 }, { num: 2, size: 4, type: 0x86 }, { num: 5, size: 1, type: 0 }, { num: 9, size: 4, type: 0x86 }]),
    data(3, 3, [[FIT_T0 + 60, 4], [FIT_T0, 4], [sport, 1], [123456, 4]]), // 1 234,56 m
  );
  return fitFile(parts);
}

// ZIP minimal : { name, data, deflate? }[] → Blob
function zipOf(entries) {
  const locals = []; const central = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name); const raw = Buffer.from(e.data);
    const body = e.deflate === false ? raw : zlib.deflateRawSync(raw);
    const method = e.deflate === false ? 0 : 8;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, body); central.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Blob([Buffer.concat([...locals, cd, eocd])]);
}

// ── Simplification ──────────────────────────────────────────────────────────────────────────────
describe('Douglas-Peucker', () => {
  it('une ligne droite se réduit à ses deux extrémités', () => {
    const xs = [0, 10, 20, 30, 40]; const ys = [0, 0.2, -0.1, 0.1, 0];
    expect(douglasPeucker(xs, ys, 1)).toEqual([0, 4]);
  });
  it('garde un coude au-delà de la tolérance, le supprime en deçà', () => {
    const xs = [0, 50, 100]; const ys = [0, 5, 0];
    expect(douglasPeucker(xs, ys, 2)).toEqual([0, 1, 2]);
    expect(douglasPeucker(xs, ys, 8)).toEqual([0, 2]);
  });
  it('simplifyLatLon travaille en mètres (0,0001° ≈ 11 m de latitude)', () => {
    const lat = [55.7, 55.7001, 55.7]; const lon = [12.5, 12.5, 12.5];
    expect(simplifyLatLon(lat, lon, 3)).toEqual([0, 1, 2]); // aller-retour de 11 m : la pointe reste
    expect(simplifyLatLon(lat, lon, 30)).toEqual([0, 2]);
  });
});

describe('buildActivity', () => {
  const src = (pts, extra = {}) => ({ id: 'a', sport: 'run', start: 1, lat: pts.map((p) => p.lat), lon: pts.map((p) => p.lon), ...extra });

  it('calcule les km, l\'emprise et stocke des microdegrés', () => {
    const { rec } = buildActivity(src(line(11)));
    expect(rec.km).toBeGreaterThan(0.6);
    expect(rec.km).toBeLessThan(0.7); // 10 × 63 m
    expect(rec.pts).toBeInstanceOf(Int32Array);
    expect(rec.pts[0]).toBe(55700000);
    expect(rec.bb[0]).toBe(55.7);
    expect(rec.cuts).toEqual([]);
  });

  it('garde la distance déclarée par le fichier quand elle existe', () => {
    expect(buildActivity(src(line(11), { km: 12.34 })).rec.km).toBe(12.34);
  });

  it('une ligne droite très échantillonnée se réduit à 2 points', () => {
    const dense = line(400, 55.7, 12.5, 0.00002); // un point tous les 1,3 m
    const { rec } = buildActivity(src(dense));
    expect(rec.pts.length / 2).toBeLessThan(10);
  });

  it('coupe le tracé à un saut de plus de 1 km (cuts) sans relier les deux morceaux', () => {
    const pts = [...line(8), ...line(8, 55.7, 12.6)]; // 6 km plus loin
    const { rec } = buildActivity(src(pts));
    expect(rec.cuts.length).toBe(1);
    expect(rec.cuts[0]).toBeGreaterThan(0);
    expect(rec.km).toBeLessThan(1.2); // les 6 km du saut ne comptent pas
  });

  it('ignore les points aberrants (0,0 et NaN)', () => {
    const pts = line(8); pts.splice(3, 0, { lat: 0, lon: 0 }, { lat: NaN, lon: 1 });
    const { rec } = buildActivity(src(pts));
    expect(rec.km).toBeLessThan(0.5);
    expect(rec.cuts).toEqual([]);
  });

  it('une sortie sans GPS ou sur place (salle, bruit GPS) est refusée', () => {
    expect(buildActivity(src([])).reason).toBe('no-gps');
    expect(buildActivity(src(line(1))).reason).toBe('no-gps');
    const noise = Array.from({ length: 200 }, (_, i) => ({ lat: 55.7 + (i % 3) * 0.00002, lon: 12.5 + (i % 2) * 0.00002 }));
    expect(buildActivity(src(noise)).reason).toBe('no-gps');
  });
});

// ── Sport ───────────────────────────────────────────────────────────────────────────────────────
describe('détection du sport', () => {
  it('libellés Strava / Garmin, dans plusieurs langues', () => {
    for (const l of ['Run', 'Course à pied', 'running', 'Trail Run', 'Laufen', 'trail_running', 'foot-hiking']) expect(sportFromLabel(l)).toBe('run');
    for (const l of ['Ride', 'Sortie à vélo', 'cycling', 'Virtual Ride', 'Gravel Ride', 'Mountain Bike Ride', 'cycling-road', 'VTT']) expect(sportFromLabel(l)).toBe('bike');
    for (const l of ['Swim', 'Natation', 'open_water_swimming', 'Schwimmen']) expect(sportFromLabel(l)).toBe('swim');
    for (const l of ['Hike', 'Walk', 'Randonnée', 'Alpine Ski', 'Weight Training']) expect(sportFromLabel(l)).toBe('other');
    expect(sportFromLabel('')).toBeNull();
    expect(sportFromLabel(undefined)).toBeNull();
  });
  it('enum sport du FIT', () => {
    expect(sportFromFit(1)).toBe('run');
    expect(sportFromFit(2)).toBe('bike');
    expect(sportFromFit(21)).toBe('bike');
    expect(sportFromFit(5)).toBe('swim');
    expect(sportFromFit(17)).toBe('other');
    expect(sportFromFit(18)).toBeNull();
    expect(sportFromFit(undefined)).toBeNull();
  });
  it('normalizeSport accepte ids et libellés', () => {
    expect(normalizeSport('run')).toBe('run');
    expect(normalizeSport('cycling-regular')).toBe('bike');
    expect(normalizeSport(null)).toBeNull();
  });
});

// ── GPX / TCX ───────────────────────────────────────────────────────────────────────────────────
describe('lecture GPX', () => {
  it('points, début, sport et nom (entités XML décodées)', () => {
    const r = parseGpxText(gpx(line(5)));
    expect(r.lat).toHaveLength(5);
    expect(r.lon[1]).toBeCloseTo(12.501, 6);
    expect(r.start).toBe(Date.parse('2026-05-01T06:30:00Z'));
    expect(r.sport).toBe('run');
    expect(r.name).toBe('Sortie & footing');
  });
  it('sans type : sport inconnu (null) ; points sans <time> : début pris dans les métadonnées', () => {
    const x = '<gpx><metadata><time>2026-01-02T03:04:05Z</time></metadata><trk><trkseg><trkpt lat="1" lon="2"/><trkpt lat="1.001" lon="2.001"></trkpt></trkseg></trk></gpx>';
    const r = parseGpxText(x);
    expect(r.sport).toBeNull();
    expect(r.lat).toHaveLength(2);
    expect(r.start).toBe(Date.parse('2026-01-02T03:04:05Z'));
  });
  it('un GPX sans trace (parcours <rtept>) est refusé', () => {
    expect(() => parseGpxText('<gpx><rte><rtept lat="1" lon="2"/></rte></gpx>')).toThrow(/Aucune trace/);
  });
});

describe('lecture TCX', () => {
  it('ignore les points sans position, lit sport et début', () => {
    const r = parseTcxText(tcx(line(4)));
    expect(r.lat).toHaveLength(4);
    expect(r.sport).toBe('bike');
    expect(r.start).toBe(Date.parse('2026-06-02T17:00:00Z'));
  });
  it('TCX de salle (aucune position) refusé', () => {
    expect(() => parseTcxText('<TrainingCenterDatabase><Activity Sport="Running"><Id>x</Id><Trackpoint><Time>t</Time></Trackpoint></Activity></TrainingCenterDatabase>')).toThrow();
  });
});

// ── FIT ─────────────────────────────────────────────────────────────────────────────────────────
describe('lecture FIT', () => {
  it('positions en degrés, début, sport et distance de la session', () => {
    const r = decodeFit(sampleFit());
    expect(r.lat).toHaveLength(6);
    expect(r.lat[0]).toBeCloseTo(55.7, 5);
    expect(r.lon[5]).toBeCloseTo(12.505, 5);
    expect(r.start).toBe(Date.parse('2026-05-01T06:30:00Z'));
    expect(r.sport).toBe('run');
    expect(r.sessionKm).toBeCloseTo(1.23456, 5);
  });
  it('sport vélo (2) et natation (5)', () => {
    expect(decodeFit(sampleFit({ sport: 2 })).sport).toBe('bike');
    expect(decodeFit(sampleFit({ sport: 5 })).sport).toBe('swim');
  });
  it('horodatage compressé : le message est lu, la position gardée', () => {
    expect(decodeFit(sampleFit({ compressed: true })).lat).toHaveLength(7);
  });
  it('un FIT qui n\'est pas une activité (parcours) est refusé', () => {
    expect(() => decodeFit(sampleFit({ type: 6 }))).toThrow(/pas une activité/);
  });
  it('position invalide (0x7FFFFFFF) ignorée', () => {
    const f = sampleFit({ pts: [{ lat: 55.7, lon: 12.5 }, { lat: 55.7, lon: 12.501 }] });
    expect(decodeFit(f).lat).toHaveLength(2);
  });
  it('octets quelconques : erreur claire', () => {
    expect(() => decodeFit(new Uint8Array(40))).toThrow(/FIT valide/);
  });
  it('parseActivityBytes reconnaît le format au contenu', () => {
    expect(parseActivityBytes(sampleFit()).format).toBe('fit');
    expect(parseActivityBytes(new TextEncoder().encode(gpx(line(3)))).format).toBe('gpx');
    expect(parseActivityBytes(new TextEncoder().encode(tcx(line(3)))).format).toBe('tcx');
    expect(() => parseActivityBytes(new TextEncoder().encode('bonjour'))).toThrow(/Format non reconnu/);
  });
});

// ── activities.csv (archive Strava) ─────────────────────────────────────────────────────────────
describe('activities.csv de Strava', () => {
  const en = [
    'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Filename',
    '111,"Sep 14, 2025, 6:32:10 AM",Morning Run,Run,"Easy, with a',
    'line break",1800,5.0,activities/111.gpx',
    '222,"Oct 1, 2025, 5:05:00 PM",Soirée,Ride,,3600,30.0,activities/222.fit.gz',
    '333,"Oct 2, 2025, 5:05:00 PM",Séance salle,Weight Training,,3600,0,',
  ].join('\n');
  const fr = [
    "ID de l'activité,Date de l'activité,Nom de l'activité,Type d'activité,Description de l'activité,Temps écoulé,Distance,Nom du fichier",
    '444,"14 sept. 2025, 06:32:10",Footing du matin,Course à pied,,1800,5.0,activities/444.tcx.gz',
    '555,"1 oct. 2025, 17:05:00",Sortie vélo,Sortie à vélo,,3600,30.0,activities/555.gpx',
    '666,"2 oct. 2025, 07:05:00",Piscine,Natation,,3600,1.5,activities/666.fit.gz',
  ].join('\r\n');

  it('CSV : guillemets, retours à la ligne dans un champ, séparateur ;', () => {
    const rows = parseCsv(en);
    expect(rows[1][4]).toBe('Easy, with a\nline break');
    expect(parseCsv('a;b;c\n1;"2;3";4')[1]).toEqual(['1', '2;3', '4']);
  });

  it('sport, nom et date par fichier (anglais), clé sans .gz', () => {
    const m = parseStravaCsv(en);
    expect(m.size).toBe(2); // l'activité sans fichier est ignorée
    expect(m.get('111.gpx')).toEqual({ sport: 'run', name: 'Morning Run', start: Date.UTC(2025, 8, 14, 6, 32, 10) });
    expect(m.get(entryKey('activities/222.fit.gz'))).toMatchObject({ sport: 'bike', name: 'Soirée', start: Date.UTC(2025, 9, 1, 17, 5, 0) });
  });

  it('compte en français : colonnes repérées par leur contenu, date illisible → null (la date du fichier prime)', () => {
    const m = parseStravaCsv(fr);
    expect(m.get('444.tcx')).toEqual({ sport: 'run', name: 'Footing du matin', start: null });
    expect(m.get('555.gpx').sport).toBe('bike');
    expect(m.get('666.fit').sport).toBe('swim');
  });

  it('dates : PM/AM et ISO', () => {
    expect(parseCsvDate('Dec 31, 2026, 12:00:00 AM')).toBe(Date.UTC(2026, 11, 31, 0, 0, 0));
    expect(parseCsvDate('Dec 31, 2026, 12:30:00 PM')).toBe(Date.UTC(2026, 11, 31, 12, 30, 0));
    expect(parseCsvDate('2026-05-01 06:30:00')).toBe(Date.UTC(2026, 4, 1, 6, 30, 0));
    expect(parseCsvDate('n\'importe quoi')).toBeNull();
  });

  it('CSV vide ou sans colonne de fichiers : table vide, sans erreur', () => {
    expect(parseStravaCsv('').size).toBe(0);
    expect(parseStravaCsv('a,b\n1,2').size).toBe(0);
  });
});

// ── ZIP et gzip ─────────────────────────────────────────────────────────────────────────────────
describe('ZIP et gzip', () => {
  it('liste et lit des entrées compressées (deflate) ou stockées, ignore les dossiers', async () => {
    const z = zipOf([{ name: 'activities/', data: '', deflate: false }, { name: 'activities/1.gpx', data: 'hello hello hello hello' }, { name: 'a.txt', data: 'stocké', deflate: false }]);
    const entries = await listZip(z);
    expect(entries.map((e) => e.name)).toEqual(['activities/1.gpx', 'a.txt']);
    expect(new TextDecoder().decode(await entries[0].read())).toBe('hello hello hello hello');
    expect(new TextDecoder().decode(await entries[1].read())).toBe('stocké');
  });
  it('gunzip', async () => {
    expect(new TextDecoder().decode(await gunzip(zlib.gzipSync('bonjour')))).toBe('bonjour');
  });
  it('fichier qui n\'est pas un ZIP : erreur claire', async () => {
    await expect(listZip(new Blob(['x'.repeat(100)]))).rejects.toThrow(/ZIP valide/);
  });
});

// ── Import complet (stockage simulé en mémoire) ─────────────────────────────────────────────────
function memoryStore() {
  const rows = [];
  return {
    rows,
    getAll: async () => rows,
    putMany: async (recs) => { rows.push(...recs); return { saved: recs.length, rejected: 0 }; },
  };
}
const file = (data, name) => new File([data], name);
const GOOD_FIT = sampleFit({ pts: line(12) });

describe('importFiles', () => {
  it('GPX, TCX, FIT et .gz ensemble ; sport et début viennent des fichiers', async () => {
    const store = memoryStore();
    const rep = await importFiles([
      file(gpx(line(12)), 'a.gpx'),
      file(tcx(line(12, 55.8)), 'b.tcx'),
      file(GOOD_FIT, 'c.fit'),
      file(zlib.gzipSync(gpx(line(12, 55.9), { type: 'cycling', t0: '2026-07-01T10:00:00Z' })), 'd.gpx.gz'),
    ], { store });
    expect(rep).toMatchObject({ total: 4, added: 4, duplicates: 0, indoor: 0, failed: [] });
    const bySport = Object.fromEntries(store.rows.map((r) => [r.sport, r]));
    expect(Object.keys(bySport).sort()).toEqual(['bike', 'run']);
    expect(store.rows.find((r) => r.name === 'Sortie & footing')).toBeTruthy();
  });

  it('doublons (même contenu, ou même sortie dans un autre format) ignorés', async () => {
    const store = memoryStore();
    const a = gpx(line(12));
    const rep = await importFiles([file(a, 'a.gpx'), file(a, 'copie.gpx'), file(zlib.gzipSync(a), 'a.gpx.gz')], { store });
    expect(rep.added).toBe(1);
    expect(rep.duplicates).toBe(2);
    const again = await importFiles([file(a, 'a.gpx')], { store });
    expect(again).toMatchObject({ added: 0, duplicates: 1 });
  });

  it('activités en salle (sans GPS) comptées à part ; fichiers illisibles listés sans bloquer le reste', async () => {
    const store = memoryStore();
    const rep = await importFiles([
      file('<TrainingCenterDatabase><Activity Sport="Running"><Id>x</Id></Activity></TrainingCenterDatabase>', 'salle.tcx'),
      file(gpx(line(2, 55.7, 12.5, 0.00001)), 'sur-place.gpx'),
      file('pas un fichier de sport', 'bizarre.gpx'),
      file(gpx(line(12)), 'ok.gpx'),
    ], { store });
    expect(rep.added).toBe(1);
    expect(rep.indoor).toBe(1);
    expect(rep.failed.map((f) => f.name).sort()).toEqual(['bizarre.gpx', 'salle.tcx']);
    expect(rep.failed[0].reason).toBeTruthy();
  });

  it('archive Strava : activities.csv donne le sport, le nom ; .gpx et .fit.gz lus', async () => {
    const csv = [
      'Activity ID,Activity Date,Activity Name,Activity Type,Filename',
      '1,"May 1, 2026, 6:30:00 AM",Sortie du lundi,Ride,activities/1.gpx',
      '2,"May 3, 2026, 6:30:00 AM",Footing,Run,activities/2.fit.gz',
    ].join('\n');
    const zip = zipOf([
      { name: 'activities.csv', data: csv },
      { name: 'activities/1.gpx', data: gpx(line(12), { type: 'running' }) }, // le CSV (vélo) prime sur le fichier
      { name: 'activities/2.fit.gz', data: zlib.gzipSync(Buffer.from(sampleFit({ pts: line(12, 55.8), sport: 2 }))), deflate: false },
      { name: 'media/photo.jpg', data: 'x' },
      { name: '__MACOSX/activities/._1.gpx', data: 'junk' },
    ]);
    const store = memoryStore();
    const rep = await importFiles([new File([zip], 'export_123.zip')], { store });
    expect(rep).toMatchObject({ total: 2, added: 2, failed: [] });
    const one = store.rows.find((r) => r.name === 'Sortie du lundi');
    expect(one.sport).toBe('bike');
    const two = store.rows.find((r) => r.name === 'Footing');
    expect(two.sport).toBe('run');
  });

  it('export Garmin : ZIP contenant un .fit, et ZIP imbriqué', async () => {
    const inner = zipOf([{ name: '123_ACTIVITY.fit', data: GOOD_FIT }]);
    const outer = zipOf([{ name: 'DI_CONNECT/Uploaded/Part1.zip', data: Buffer.from(await inner.arrayBuffer()), deflate: false }]);
    const store = memoryStore();
    expect((await importFiles([new File([inner], '123.zip')], { store })).added).toBe(1);
    const store2 = memoryStore();
    expect((await importFiles([new File([outer], 'export.zip')], { store: store2 })).added).toBe(1);
  });

  it('rapporte la progression', async () => {
    const calls = [];
    await importFiles([file(gpx(line(12)), 'a.gpx')], { store: memoryStore(), onProgress: (p) => calls.push(p.phase) });
    expect(calls[0]).toBe('scan');
    expect(calls[calls.length - 1]).toBe('done');
  });

  it('quota : les activités refusées sont comptées', async () => {
    const store = { getAll: async () => [], putMany: async (r) => ({ saved: 0, rejected: r.length }) };
    const rep = await importFiles([file(gpx(line(12)), 'a.gpx')], { store });
    expect(rep).toMatchObject({ added: 0, overQuota: 1 });
  });

  it('hashBytes : même contenu, même empreinte', () => {
    expect(hashBytes(new Uint8Array([1, 2, 3]))).toBe(hashBytes(new Uint8Array([1, 2, 3])));
    expect(hashBytes(new Uint8Array([1, 2, 3]))).not.toBe(hashBytes(new Uint8Array([1, 2, 4])));
  });
});
