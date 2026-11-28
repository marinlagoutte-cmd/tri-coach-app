import { describe, it, expect } from 'vitest';
import {
  triGroups, triBags, formatSummary, trailGear, clampBases,
  emptyList, normalizeGearState, listFor, updateList, toggleChecked, removeItem, addItem, visibleGroups, progress,
  triScope, trailScope, bagKey, BASE_BAG_ITEMS,
} from '../lib/raceGear';
import { TRI_FORMATS } from '../lib/trailRaces';

const items = (groups) => groups.flatMap((g) => g.items);

describe('matériel de course : triathlon', () => {
  it('les formats longs ajoutent des éléments, les courts gardent la base', () => {
    const xs = items(triGroups('xs')).length;
    const s = items(triGroups('s')).length;
    const m = items(triGroups('m')).length;
    const l = items(triGroups('l')).length;
    const xl = items(triGroups('xl')).length;
    expect(s).toBe(xs);
    expect(m).toBeGreaterThan(s);
    expect(l).toBeGreaterThan(m);
    expect(xl).toBeGreaterThan(l);
    expect(items(triGroups('l')).join('|')).toContain('Deuxième chambre à air');
    expect(items(triGroups('s')).join('|')).not.toContain('Deuxième chambre à air');
  });
  it('adapte les catégories au sport (duathlon : pas de natation)', () => {
    expect(triGroups('l', 'triathlon').map((g) => g.id)).toContain('natation');
    expect(triGroups('l', 'duathlon').map((g) => g.id)).not.toContain('natation');
    expect(items(triGroups('xl', 'duathlon')).join('|')).not.toMatch(/natation/i);
  });
  it('sacs de transition : M, L et XL seulement ; duathlon sans matériel de natation', () => {
    expect(triBags('xs')).toEqual([]);
    expect(triBags('s')).toEqual([]);
    expect(triBags('m').map((b) => b.id).sort()).toEqual(['depart', 't1', 't2']);
    const du = triBags('l', 'duathlon');
    expect(du.find((b) => b.id === 't1').hint).toBe('course → vélo');
    expect(du.flatMap((b) => b.items).join('|')).not.toMatch(/natation|combinaison|bonnet/i);
    expect(triBags('xl', 'triathlon').find((b) => b.id === 'depart').items.join('|')).toContain('Combinaison');
  });
  it('résumé des formats', () => {
    const f = Object.fromEntries(TRI_FORMATS.map((x) => [x.id, x]));
    expect(formatSummary(f.s)).toBe('750 m · 20 km · 5 km');
    expect(formatSummary(f.l)).toBe('1,9 km · 90 km · 21,1 km');
    expect(formatSummary(f.m, 'duathlon')).toBe('Format M');
  });
});

describe('matériel de course : trail', () => {
  it('présélectionne selon la distance', () => {
    expect(trailGear({ km: 0 })).toBeNull();
    expect(trailGear({ km: '' })).toBeNull();
    const court = trailGear({ km: 21 });
    const moyen = trailGear({ km: 35 });
    const ultra = trailGear({ km: 150 });
    expect(court.category.id).toBe('court');
    expect(trailGear({ km: '41,5' }).category.id).toBe('moyen');
    const mand = (g) => g.groups.find((x) => x.id === 'mandatory').items;
    expect(mand(moyen).length).toBeGreaterThan(mand(court).length);
    expect(mand(ultra).length).toBeGreaterThan(mand(moyen).length);
    expect(court.groups.map((g) => g.id)).toEqual(['mandatory', 'advised', 'pack']);
  });
  it('sacs d\'allègement : ultras seulement', () => {
    expect(trailGear({ km: 35 }).bases).toBeNull();
    expect(trailGear({ km: 80 }).bases).toBeNull();
    const u = trailGear({ km: 120, name: 'Autre course' });
    expect(u.bases.defaultCount).toBe(1);
    expect(u.bases.items).toEqual(BASE_BAG_ITEMS);
    expect(trailGear({ km: 170 }).bases).not.toBeNull();
  });
  it('liste type par défaut, liste officielle sourcée pour l\'Échappée Belle Intégrale', () => {
    const t = trailGear({ km: 35, name: "Montan'Aspe — 35 km" });
    expect(t.official).toBeNull();
    expect(t.groups.every((g) => g.basis === 'type')).toBe(true);
    const eb = trailGear({ km: 150, name: "L'Échappée Belle — Intégrale" });
    expect(eb.official).toMatchObject({ year: 2026 });
    expect(eb.official.source).toMatch(/^https:\/\//);
    expect(eb.groups.find((g) => g.id === 'mandatory').basis).toBe('official');
    expect(eb.groups.find((g) => g.id === 'mandatory').items).toContain('Sifflet');
    expect(eb.bases.defaultCount).toBe(2);
  });
  it('UT4M : liste type, avec lien vers le briefing de l\'organisation', () => {
    const ut = trailGear({ km: 41.5, name: 'UT4M — format Belledonne' });
    expect(ut.official).toBeNull();
    expect(ut.verify.url).toMatch(/ut4m\.fr/);
  });
  it('nombre de bases borné', () => {
    expect(clampBases(0)).toBe(1);
    expect(clampBases('3')).toBe(3);
    expect(clampBases(99)).toBe(6);
    expect(clampBases('x')).toBe(1);
  });
});

describe('matériel de course : état mémorisé', () => {
  it('clés par course, par format et par sac', () => {
    expect(triScope('season-HOS', 's')).toBe('tri:season-HOS');
    expect(triScope(null, 'm')).toBe('tri:fmt-m');
    expect(trailScope('season-EB')).toBe('trail:season-EB');
    expect(trailScope(null)).toBe('trail:autre');
    expect(bagKey('tri:fmt-l', 't1')).toBe('tri:fmt-l#t1');
  });
  it('normalise un état vide ou abîmé', () => {
    expect(normalizeGearState(null)).toMatchObject({ mode: null, lists: {}, meta: {}, legacyDone: false });
    expect(normalizeGearState({ mode: 'trail', lists: { a: emptyList() } }).mode).toBe('trail');
    expect(normalizeGearState('n\'importe quoi').lists).toEqual({});
  });
  it('coche, ajoute, masque et retire', () => {
    let l = emptyList();
    l = toggleChecked(l, 'Casque');
    expect(l.checked).toEqual(['Casque']);
    l = toggleChecked(l, 'Casque');
    expect(l.checked).toEqual([]);
    l = addItem(l, '  Mon gel  ', ['Casque']);
    expect(l.custom).toEqual(['Mon gel']);
    expect(addItem(l, 'Mon gel')).toBe(l);
    expect(addItem(l, 'Casque', ['Casque'])).toBe(l);
    expect(addItem(l, '   ')).toBe(l);
    l = toggleChecked(toggleChecked(l, 'Mon gel'), 'Casque');
    l = removeItem(l, 'Mon gel');
    expect(l).toEqual({ custom: [], hidden: [], checked: ['Casque'] });
    l = removeItem(l, 'Casque');
    expect(l).toEqual({ custom: [], hidden: ['Casque'], checked: [] });
    expect(removeItem(l, 'Casque').hidden).toEqual(['Casque']);
  });
  it('affiche les éléments type non masqués puis « Mes ajouts »', () => {
    const groups = [{ id: 'velo', label: 'Vélo', items: ['Casque', 'Bidon'] }];
    const v = visibleGroups(groups, { custom: ['Mon gel'], hidden: ['Bidon'], checked: [] });
    expect(v.map((g) => [g.id, g.items])).toEqual([['velo', ['Casque']], ['perso', ['Mon gel']]]);
    expect(visibleGroups(groups, emptyList()).map((g) => g.id)).toEqual(['velo']);
    expect(progress(groups, { custom: ['Mon gel'], hidden: ['Bidon'], checked: ['Casque', 'Bidon'] })).toEqual({ done: 1, total: 2 });
  });
  it('reprend l\'ancienne liste Transitions dans la première liste triathlon modifiée, une seule fois', () => {
    const legacy = { items: ['Puce de chronométrage', 'Mon gel préféré'], checked: ['Mon gel préféré'] };
    let st = normalizeGearState(null);
    // avant toute modification : l'ancienne liste est visible sur n'importe quelle liste triathlon
    expect(listFor(st, 'tri:fmt-s', legacy)).toEqual({ custom: ['Mon gel préféré'], hidden: [], checked: ['Mon gel préféré'] });
    expect(listFor(st, 'tri:fmt-m', legacy).custom).toEqual(['Mon gel préféré']);
    // jamais sur un sac ni sur le trail
    expect(listFor(st, 'tri:fmt-m#t1', legacy)).toEqual(emptyList());
    expect(listFor(st, 'trail:autre', legacy)).toEqual(emptyList());
    // la première modification d'une liste triathlon la consomme
    st = updateList(st, 'tri:fmt-s', (l) => toggleChecked(l, 'Casque'), legacy);
    expect(st.legacyDone).toBe(true);
    expect(st.lists['tri:fmt-s']).toEqual({ custom: ['Mon gel préféré'], hidden: [], checked: ['Mon gel préféré', 'Casque'] });
    expect(listFor(st, 'tri:fmt-m', legacy)).toEqual(emptyList());
  });
  it('modifier un sac ou une liste trail ne consomme pas l\'ancienne liste', () => {
    let st = normalizeGearState(null);
    st = updateList(st, 'tri:fmt-m#t1', (l) => toggleChecked(l, 'Casque'));
    st = updateList(st, 'trail:autre', (l) => toggleChecked(l, 'Sifflet'));
    expect(st.legacyDone).toBe(false);
  });
});
