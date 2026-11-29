import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSeasonPlan } from '../lib/seasonImport';

// Plan v15 = v14 + cohérence de la semaine du 30/11 et revue complète (28/11/2026). Les plans personnels ne sont pas dans le dépôt public.
const load = (v) => JSON.parse(readFileSync(new URL(`../plans/plan-marin-saison-2027-${v}.json`, import.meta.url), 'utf8'));
const raw14 = load('v14');
const raw15 = load('v15');
const plan = parseSeasonPlan(raw15);
const all = raw15.weeks.flatMap((w) => w.sessions);
const on = (iso) => all.filter((s) => s.sessionDate === iso);

describe('plan v15', () => {
  it('se lit sans erreur, mêmes séances et mêmes courses que la v14', () => {
    expect(plan.weeks).toHaveLength(parseSeasonPlan(raw14).weeks.length);
    expect(all).toHaveLength(474);
    expect(raw15.races).toEqual(raw14.races);
    expect(raw15.meta.title).toMatch(/v15$/);
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
  });

  it('semaine du 30/11 : footing de reprise, veille de test sans excentrique, seuil à pied reporté', () => {
    const mon = on('2026-11-30').find((s) => s.code === 'C7');
    expect(mon.title).toBe('Footing de reprise (plat)');
    expect(mon.duration).toBe('1h00');
    expect(mon.desc).toContain('1 h 30');
    const fri = on('2026-12-04').map((s) => s.code);
    expect(fri).not.toContain('R2');
    expect(fri).not.toContain('R1');
    const sat = on('2026-12-05');
    expect(sat.map((s) => s.code)).toEqual(['VT', 'V7', 'E1']);
    expect(sat[2].intensity).not.toMatch(/seuil/);
    expect(sat[0].notes).not.toContain('excentrique de la veille mises à part');
  });

  it('tapis D+ : marche ou trot lent, plus de « marche, pas course »', () => {
    const t = on('2026-12-01').find((s) => s.code === 'C9');
    expect(t.title).toBe('Tapis D+ : marche et trot lent');
    expect(t.desc).toContain('trot lent');
    const txt = JSON.stringify(raw15);
    expect(txt).not.toContain('Marche, pas course');
    expect(txt).not.toContain("plus économique à ton allure d'ultra");
    expect(raw15.guide.sections.find((s) => s.id === '3-reperes-zones-allures-tapis-tests').blocks[14].text).toContain('28 %');
  });

  it('tests : 5 km avec sa propre intensité, 5RM décalé, jamais de force lourde 48 h avant un test jambes', () => {
    const ct = on('2026-12-10').find((s) => s.code === 'CT');
    expect(ct.intensity).toContain('5 km à fond');
    expect(ct.intensity).not.toContain('30/30');
    expect(on('2026-12-08').some((s) => s.code === 'R1')).toBe(false);
    expect(on('2026-12-15').find((s) => s.code === 'R1').title).toContain('5RM');
  });

  it('libellés : plus de « sortie longue » de moins de 2 h à vélo ni de 1 h à pied', () => {
    const mins = (d) => { const h = /(\d+)\s*h\s*(\d+)?/.exec(d); return h ? +h[1] * 60 + +(h[2] || 0) : +/(\d+)/.exec(d)[1]; };
    all.filter((s) => /sortie longue/i.test(s.title) && s.type === 'CYCLISME').forEach((s) => expect(mins(s.duration), s.title + s.sessionDate).toBeGreaterThanOrEqual(120));
    all.filter((s) => /sortie longue/i.test(s.title) && s.type === 'C.A.P' && s.sessionDate >= '2026-11-30' && !['EB', 'MA', 'UT'].includes(s.code)).forEach((s) => expect(mins(s.duration), s.title + s.sessionDate).toBeGreaterThanOrEqual(90));
  });

  it('semaines : heures et D+ = somme des séances', () => {
    raw15.weeks.filter((w) => w.code !== 'S39').forEach((w) => {
      const m = w.sessions.reduce((n, s) => { const h = /(\d+)\s*h\s*(\d+)?/.exec(s.duration); return n + (h ? +h[1] * 60 + +(h[2] || 0) : +/(\d+)/.exec(s.duration)[1]); }, 0);
      expect(Math.abs(m / 60 - w.plannedHours), w.code).toBeLessThanOrEqual(0.051); // l'arrondi de .x5 diffère entre Python et JS
      expect(w.sessions.reduce((n, s) => n + (s.dplus || 0), 0), w.code).toBe(w.dplus);
    });
  });
});
