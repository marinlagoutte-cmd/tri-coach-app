import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { listRoutes, saveRoute, renameRoute, duplicateRoute, deleteRoute, newId, loadPrefs, savePrefs } from '../../lib/routes/store';
import { makeRecord, fromApi, routeToGpx, gpxToRecord, gpxFilename, recordToResult } from '../../lib/routes/model';
import { pathLengthKm } from '../../lib/routes/geometry';

// Pas de jsdom dans le projet : mini-DOMParser (balises trkpt / rtept / ele / name) pour que parseGPX tourne sous Node.
class MiniDOMParser {
  parseFromString(text) {
    const el = (attrs, inner) => ({
      getAttribute: (n) => new RegExp(`${n}="([^"]*)"`).exec(attrs || '')?.[1] ?? null,
      getElementsByTagName: (t) => find(inner, t),
      get textContent() { return inner.replace(/<[^>]+>/g, ''); },
    });
    const find = (src, tag) => [...src.matchAll(new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g'))].map((m) => el(m[1], m[2] || ''));
    return { getElementsByTagName: (t) => (t === 'parsererror' ? (text.includes('<gpx') ? [] : [{}]) : find(text, t)) };
  }
}

function fakeLocalStorage({ failWrites = false } = {}) {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { if (failWrites) throw new Error('QuotaExceededError'); data.set(k, v); },
    removeItem: (k) => data.delete(k),
  };
}

const coords = Array.from({ length: 60 }, (_, i) => [2 + i * 0.001, 48 + Math.sin(i / 8) * 0.002, 100 + Math.round(20 * Math.sin(i / 6))]);
const result = { coordinates: coords, distanceKm: pathLengthKm(coords), ascentM: 40, descentM: 35, segments: [{ from: 0, to: 59, straight: false }], warnings: [] };
const mk = (over = {}) => makeRecord({ id: newId(), name: 'Sortie test', sport: 'gravel', points: fromApi([[2, 48], [2.059, 48.0]]), loop: 'none', result, basemap: 'osm', ...over });

beforeEach(() => {
  globalThis.window = { DOMParser: MiniDOMParser };
  globalThis.localStorage = fakeLocalStorage();
});
afterEach(() => { delete globalThis.window; delete globalThis.localStorage; });

describe('store des parcours', () => {
  it('enregistre, relit (plus récent d\'abord), remplace par id', () => {
    const a = mk({ now: 1000 });
    const b = mk({ now: 2000, name: 'Deuxième' });
    expect(saveRoute(a).ok).toBe(true);
    expect(saveRoute(b).ok).toBe(true);
    expect(listRoutes().map((r) => r.name)).toEqual(['Deuxième', 'Sortie test']);
    saveRoute({ ...a, name: 'Modifié' });
    expect(listRoutes()).toHaveLength(2);
    expect(listRoutes().find((r) => r.id === a.id).name).toBe('Modifié');
  });
  it('renomme (nom vide refusé), duplique, supprime', () => {
    const a = mk();
    saveRoute(a);
    expect(renameRoute(a.id, '   ').ok).toBe(false);
    expect(renameRoute(a.id, 'Nouveau nom').routes[0].name).toBe('Nouveau nom');
    const dup = duplicateRoute(a.id, 5000);
    expect(dup.routes).toHaveLength(2);
    expect(dup.routes[0].name).toBe('Nouveau nom (copie)');
    expect(dup.routes[0].id).not.toBe(a.id);
    expect(dup.routes[0].coordinates).toEqual(a.coordinates);
    expect(deleteRoute(a.id).routes).toHaveLength(1);
    expect(listRoutes()).toHaveLength(1);
    expect(duplicateRoute('inconnu').ok).toBe(false);
  });
  it('ignore les entrées corrompues du stockage', () => {
    localStorage.setItem('tri_saved_routes', JSON.stringify([{ id: 'x' }, null, mk()]));
    expect(listRoutes()).toHaveLength(1);
    localStorage.setItem('tri_saved_routes', '{pas du json');
    expect(listRoutes()).toEqual([]);
  });
  it('signale un stockage plein au lieu de faire semblant d\'avoir enregistré', () => {
    globalThis.localStorage = fakeLocalStorage({ failWrites: true });
    expect(saveRoute(mk()).ok).toBe(false);
  });
  it('réglages locaux', () => {
    expect(loadPrefs()).toEqual({});
    savePrefs({ speeds: { road: { speedKmh: 28 } } });
    expect(loadPrefs().speeds.road.speedKmh).toBe(28);
  });
  it('le parcours enregistré est compact et rouvrable sans recalcul', () => {
    const r = mk();
    expect(r.coordinates.length).toBeLessThan(coords.length + 1);
    const back = recordToResult(r);
    expect(back.distanceKm).toBe(r.distanceKm);
    expect(back.segments).toEqual(r.segments);
    expect(back.coordinates[0].length).toBe(3);
  });
});

describe('GPX : export puis import', () => {
  it('aller-retour : nom, nombre de points, distance, altitude', () => {
    const rec = mk({ name: 'Boucle du dimanche & co' });
    const gpx = routeToGpx(rec);
    expect(gpx).toContain('<ele>');
    expect(gpx).toContain('<name>Boucle du dimanche  co</name>'); // buildGPX retire < & >
    const back = gpxToRecord(gpx, { id: 'imp', sport: 'trail', now: 42 });
    expect(back.name).toBe('Boucle du dimanche  co');
    expect(back.sport).toBe('trail');
    expect(back.id).toBe('imp');
    expect(back.coordinates.length).toBeLessThanOrEqual(rec.coordinates.length); // la trace importée est re-simplifiée
    expect(back.coordinates.length).toBeGreaterThan(10);
    expect(back.distanceKm).toBeCloseTo(rec.distanceKm, 1);
    expect(back.coordinates[0]).toEqual(rec.coordinates[0]);
    expect(back.ascentM).toBeGreaterThan(0);
    expect(back.points.length).toBeGreaterThanOrEqual(2);
    expect(back.points.length).toBeLessThanOrEqual(25);
    expect(back.segments).toEqual([{ from: 0, to: back.coordinates.length - 1, straight: false }]);
  });
  it('tracé de démonstration : nom préfixé, aucune altitude exportée', () => {
    const rec = mk({ result: { ...result, mock: true } });
    expect(rec.demo).toBe(true);
    const gpx = routeToGpx(rec);
    expect(gpx).not.toContain('<ele>');
    expect(gpx).toContain('DÉMO');
  });
  it('refuse un fichier qui n\'est pas un GPX', () => {
    expect(() => gpxToRecord('pas du xml')).toThrow(/GPX/);
  });
  it('nom de fichier sans accents ni espaces', () => {
    expect(gpxFilename('Sortie du Dimanche à Étel')).toBe('sortie-du-dimanche-a-etel.gpx');
  });
});
