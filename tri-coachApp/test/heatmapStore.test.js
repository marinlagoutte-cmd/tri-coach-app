import { describe, it, expect, beforeAll, afterAll } from 'vitest';

// IndexedDB minimal en mémoire : juste ce que lib/heatmap/store.js appelle (open, transaction, getAll, getAllKeys, put, delete, clear).
function fakeIndexedDB() {
  const data = new Map();
  const later = (fn) => setTimeout(fn, 0);
  const request = (compute) => { const r = {}; later(() => { r.result = compute(); r.onsuccess?.(); }); return r; };
  const db = {
    createObjectStore: () => {},
    transaction: () => {
      const tx = {};
      tx.objectStore = () => ({
        getAll: () => request(() => [...data.values()]),
        getAllKeys: () => request(() => [...data.keys()]),
        put: (v) => { data.set(v.id, v); },
        delete: (k) => { data.delete(k); },
        clear: () => { data.clear(); },
      });
      later(() => tx.oncomplete?.());
      return tx;
    },
  };
  return { open: () => { const r = {}; later(() => { r.result = db; r.onupgradeneeded?.(); r.onsuccess?.(); }); return r; }, data };
}

const rec = (id, extra = {}) => ({ id, sport: 'run', start: 1000, name: '', km: 5, pts: Int32Array.from([1, 2, 3, 4]), cuts: [], bb: [0, 0, 0, 0], ...extra });

describe('stockage IndexedDB', () => {
  let store;
  let fake;
  beforeAll(async () => {
    fake = fakeIndexedDB();
    globalThis.indexedDB = fake;
    store = await import('../lib/heatmap/store');
  });
  afterAll(() => { delete globalThis.indexedDB; });

  it('disponible, vide au départ, ajoute et relit', async () => {
    expect(store.storageAvailable()).toBe(true);
    expect(await store.getAll()).toEqual([]);
    expect(await store.putMany([rec('a'), rec('b', { sport: 'bike', km: 20 })])).toEqual({ saved: 2, rejected: 0 });
    const all = await store.getAll();
    expect(all.map((r) => r.id)).toEqual(['a', 'b']);
    expect(all[0].pts).toBeInstanceOf(Int32Array);
  });

  it('remplace un id existant au lieu de le doubler', async () => {
    await store.putMany([rec('a', { km: 99 })]);
    const all = await store.getAll();
    expect(all).toHaveLength(2);
    expect(all.find((r) => r.id === 'a').km).toBe(99);
  });

  it('stats : activités, km, période, sports', async () => {
    await store.putMany([rec('c', { start: 5000, km: 1 }), rec('d', { start: null, sport: 'swim', km: 2 })]);
    const s = await store.stats();
    expect(s.count).toBe(4);
    expect(s.km).toBeCloseTo(99 + 20 + 1 + 2, 5);
    expect(s.first).toBe(1000);
    expect(s.last).toBe(5000);
    expect(s.sports).toEqual({ run: 2, bike: 1, swim: 1, other: 0 });
  });

  it('supprimer une activité', async () => {
    await store.remove('c');
    expect((await store.getAll()).map((r) => r.id).sort()).toEqual(['a', 'b', 'd']);
  });

  it('tout supprimer', async () => {
    await store.clearAll();
    expect(await store.getAll()).toEqual([]);
    expect(await store.count()).toBe(0);
  });

  it(`quota de ${2000} activités : les suivantes sont refusées et comptées, un id déjà présent reste modifiable`, async () => {
    const many = Array.from({ length: store.MAX_ACTIVITIES + 3 }, (_, i) => rec(`x${i}`));
    expect(await store.putMany(many)).toEqual({ saved: store.MAX_ACTIVITIES, rejected: 3 });
    expect(await store.count()).toBe(store.MAX_ACTIVITIES);
    expect(await store.putMany([rec('x0', { km: 7 }), rec('nouveau')])).toEqual({ saved: 1, rejected: 1 });
    expect((await store.getAll()).find((r) => r.id === 'x0').km).toBe(7);
    await store.clearAll();
  });
});
