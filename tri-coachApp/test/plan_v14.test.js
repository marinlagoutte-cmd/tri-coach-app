import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSeasonPlan } from '../lib/seasonImport';

// Plan v14 = v13 + guide allégé (essentiel réécrit, sections 10-12 retirées) + notes de semaine courtes.
const load = (v) => JSON.parse(readFileSync(new URL(`../plans/plan-marin-saison-2027-${v}.json`, import.meta.url), 'utf8'));
const raw13 = load('v13');
const raw14 = load('v14');
const v13 = parseSeasonPlan(raw13);
const v14 = parseSeasonPlan(raw14);
const nSessions = (raw) => raw.weeks.reduce((n, w) => n + w.sessions.length, 0);
const section = (id) => v14.guide.sections.find((s) => s.id === id);
const week = (code) => v14.weeks.find((w) => w.code === code);

describe('plan v14 : accepté par parseSeasonPlan, séances et courses identiques à la v13', () => {
  it('se lit sans erreur, mêmes semaines, mêmes séances, mêmes courses', () => {
    expect(v14.weeks).toHaveLength(v13.weeks.length);
    expect(nSessions(raw14)).toBe(474);
    expect(nSessions(raw14)).toBe(nSessions(raw13));
    expect(v14.weeks.flatMap((w) => w.sessions).length).toBe(v13.weeks.flatMap((w) => w.sessions).length);
    expect(v14.races).toHaveLength(12);
    expect(raw14.races).toEqual(raw13.races);
    expect(v14.meta.title).toMatch(/v14$/);
  });

  it('guide : 13 sections, 10-12 retirées, aucun bloc ignoré par parseGuide', () => {
    const ids = v14.guide.sections.map((s) => s.id);
    expect(ids).toHaveLength(13);
    ['10-reglement-fftri-utile', '11-pilotage-ajustements-decisions', '12-sources'].forEach((id) => expect(ids).not.toContain(id));
    ['1-l-essentiel', 'la-logique-de-la-saison', 'bibliotheque', 'fiche-echappee-belle-integrale', '8-nutrition', 'historique-des-versions'].forEach((id) => expect(ids).toContain(id));
    raw14.guide.sections.forEach((s, i) => expect(v14.guide.sections[i].blocks, s.id).toHaveLength(s.blocks.length));
    expect(section('bibliotheque').blocks.filter((b) => b.t === 'card').length).toBeGreaterThanOrEqual(40);
  });

  it('essentiel : court, titré en h3, sans tableau ni bloc de versions', () => {
    const blocks = section('1-l-essentiel').blocks;
    expect(blocks[0].t).toBe('p');
    expect(blocks.filter((b) => b.t === 'h3').map((b) => b.text)).toEqual(['La saison en 3 objectifs', 'Comment la semaine est organisée', 'Où on en est (28/11)', 'Les 3 règles']);
    expect(blocks.some((b) => b.t === 'table' || b.t === 'callout')).toBe(false);
    const chars = JSON.stringify(blocks).length;
    expect(chars).toBeLessThan(4200);
  });

  it('semaines : label et objectif courts, notes courtes, plus de balises de version', () => {
    v14.weeks.forEach((w) => {
      expect(w.label.length, w.code).toBeLessThanOrEqual(36);
      expect(w.focus.length, w.code).toBeLessThanOrEqual(125);
      w.notes.forEach((n) => {
        expect(n.length, `${w.code} : ${n}`).toBeLessThanOrEqual(160);
        expect(n, w.code).not.toMatch(/\(v\d+\)|Week-end plafonné/);
      });
    });
    expect(week('S1').label).toBe('Reprise après entorse');
  });

  it('faits corrigés : S2 12,3 h et séance longue réelle, S6 2 h 20, S32 renvoie à S22', () => {
    expect(week('S2').plannedHours).toBe(12.3);
    expect(week('S2').notes.join(' ')).toMatch(/14,2 h → 12,3 h/);
    expect(week('S2').notes.join(' ')).not.toMatch(/\(4 h\)|12[.,]9/);
    const sat = week('S2').sessions.filter((s) => s.day === 'Samedi');
    expect(sat.find((s) => s.code === 'V7').duration).toBe('2h00');
    expect(week('S6').notes.join(' ')).toMatch(/trail \(2 h 20\)/);
    expect(week('S6').sessions.find((s) => s.code === 'C7').duration).toBe('2h20');
    expect(week('S32').notes.join(' ')).toMatch(/duathlon \(S22\)/);
    expect(week('S2').dplus).toBe(350);
  });

  it('bloc « weeks » du guide : notes de chaque semaine rattachées, volumes identiques au plan', () => {
    const items = section('plan-semaine-par-semaine').blocks.find((b) => b.t === 'weeks').items;
    expect(items).toHaveLength(46);
    items.forEach((it) => {
      const w = week(it.code);
      expect(it.focus, it.code).toBe(w.focus);
      expect(it.notes || [], it.code).toEqual(w.notes);
      expect(it.dplus, it.code).toBe(w.dplus);
    });
  });
});
