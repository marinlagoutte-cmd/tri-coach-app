import { describe, it, expect } from 'vitest';
import season from '../plans/plan-marin-saison-2027-v13.json';
import { trailRacesFromPlan } from '../lib/trailRaces';
import { deriveRaceProfile, buildStaticAdvice, getCarbRangeForDuration, raceToConstraints } from '../lib/nutritionData';
import {
  defaultSettings, newStop, buildTrailPlan, normalizePlan, syncFinish, addStop, removeStop, applyPassage,
  computeTrail, onSiteSupply, bundleFromNeeds, bundleTotals, buildBags, computeTri, defaultTriSettings,
  carbTargetFromSheet, startTimeFromSheet, guideTargets, stopsFromGuide, fmtHM, fmtKm, fmtClock, parseTime,
} from '../lib/trailFuel';

// Course d'essai : 40 km, 2 000 m D+, départ 06:00, un ravito au km 20, arrivée au km 40.
function simplePlan(over = {}) {
  const settings = { ...defaultSettings({ km: 40, dplus: 2000 }), flatPace: 6, vam: 600, descentCredit: 0, startTime: '06:00', stopMin: 10, baseStopMin: 30, carbsPerHour: 60, fluidPerHour: 600, sodiumPerHour: 400, ...over.settings };
  return {
    settings, date: '2027-06-05', overrides: {},
    stops: [
      newStop({ id: 'a', name: 'Col', km: 20, dplus: 1200 }),
      newStop({ id: 'b', name: 'Arrivée', km: 40, dplus: 800 }),
    ],
    ...over.rest,
  };
}

describe('modèle de temps', () => {
  it('durée = km × allure + D+ ÷ vitesse de montée', () => {
    const c = computeTrail(simplePlan());
    // 20 km × 6 = 120 min ; 1200 m / 600 m/h = 120 min
    expect(c.segments[0].moveMin).toBeCloseTo(240);
    // 20 km × 6 = 120 min ; 800 / 600 h = 80 min
    expect(c.segments[1].moveMin).toBeCloseTo(200);
  });

  it('cumule les temps, les arrêts et l\'heure d\'arrivée', () => {
    const c = computeTrail(simplePlan());
    expect(c.segments[0].arriveMin).toBeCloseTo(240);
    expect(c.segments[0].stopMin).toBe(10);
    expect(c.segments[1].arriveMin).toBeCloseTo(240 + 10 + 200);
    expect(c.totals.totalMin).toBeCloseTo(450);
    expect(c.segments[0].arriveClock.time).toBe('10:00'); // 06:00 + 4 h
    expect(c.totals.finishClock.time).toBe('13:30');
    expect(c.totals.dplus).toBe(2000);
  });

  it('la décote en descente retire du temps, la durée saisie remplace le modèle', () => {
    const p = simplePlan({ settings: { descentCredit: 2 } });
    p.stops[0].dminus = 500; // 5 × 2 min
    expect(computeTrail(p).segments[0].moveMin).toBeCloseTo(230);
    p.stops[0].manualMin = 200;
    const s = computeTrail(p).segments[0];
    expect(s.moveMin).toBe(200);
    expect(s.manual).toBe(true);
  });

  it('une base de vie arrête plus longtemps (réglage), un arrêt saisi prime', () => {
    const p = simplePlan();
    p.stops[0].assist = 'bag';
    expect(computeTrail(p).segments[0].stopMin).toBe(30);
    p.stops[0].stopMin = 12;
    expect(computeTrail(p).segments[0].stopMin).toBe(12);
  });

  it('étiquette l\'horloge avec le jour de la semaine', () => {
    // 5 juin 2027 = samedi ; 25 h après minuit = dimanche 01:00
    expect(fmtClock(25 * 60, 6).label).toBe('dim. 01:00');
    expect(fmtClock(90, null).label).toBe('01:30');
    expect(fmtHM(2460)).toBe('41h00');
    expect(parseTime('05:30')).toBe(330);
    expect(parseTime('25:00')).toBe(null);
  });
});

describe('besoins et « à emporter en sortie »', () => {
  it('besoin du tronçon = durée × cible horaire', () => {
    const c = computeTrail(simplePlan());
    // 240 min = 4 h à 60 g/h
    expect(c.segments[0].need.carbs).toBeCloseTo(240);
    expect(c.segments[0].need.fluid).toBeCloseTo(2400);
    expect(c.totals.carbs).toBeCloseTo(240 + 200);
  });

  it('à emporter = besoin du tronçon suivant − ce que le ravito fournit', () => {
    const p = simplePlan();
    p.stops[0].foods = { pates: 1, soupe: 1 }; // 40 + 3 g, 350 + 150 mg Na
    const c = computeTrail(p);
    expect(onSiteSupply(p.stops[0]).carbs).toBe(43);
    // sortie du ravito 1 : tronçon 2 (200 min = 3,33 h → 200 g) − 43 g
    const out = c.sortie[1];
    expect(out.need.carbs).toBeCloseTo(200);
    expect(out.carry.carbs).toBeCloseTo(157);
    // jamais négatif
    p.stops[0].foods = { pates: 10 };
    expect(computeTrail(p).sortie[1].carry.carbs).toBe(0);
  });

  it('au départ, on emporte tout le besoin du premier tronçon', () => {
    const c = computeTrail(simplePlan());
    expect(c.sortie[0].from).toBe('start');
    expect(c.sortie[0].carry.carbs).toBeCloseTo(c.segments[0].need.carbs);
  });

  it('un ravito sans eau ajoute le liquide du tronçon suivant', () => {
    const p = simplePlan();
    p.stops.splice(1, 0, newStop({ id: 'm', name: 'Crête', km: 30, dplus: 300 }), );
    p.stops[2] = { ...p.stops[2], dplus: 500 };
    p.stops[0].noWater = true; // pas d'eau au km 20
    const c = computeTrail(p);
    // sortie du départ : tronçon 0 + tronçon 1 (jusqu'au km 30 où il y a de l'eau)
    expect(c.sortie[0].carry.fluid).toBeCloseTo(c.segments[0].need.fluid + c.segments[1].need.fluid);
    expect(c.sortie[0].carry.fluidKm).toBe(30);
  });

  it('alertes : tronçon long, liquide au-dessus du seuil, barrière', () => {
    const p = simplePlan({ settings: { longSegmentMin: 200, maxCarryMl: 2000 } });
    p.stops[0].cutoff = { day: 0, time: '09:30' }; // départ du ravito à 10:10 → dépassé de 40 min
    const kinds = computeTrail(p).segments[0].alerts.map((a) => a.kind);
    expect(kinds).toContain('long');
    expect(kinds).toContain('water');
    const cut = computeTrail(p).segments[0].alerts.find((a) => a.kind === 'cutoff');
    expect(cut.level).toBe('danger');
    expect(computeTrail(p).segments[1].alerts.map((a) => a.kind)).not.toContain('long'); // 200 min, pas au-dessus du seuil
  });

  it('marge de barrière serrée = avertissement', () => {
    const p = simplePlan();
    p.stops[0].cutoff = { day: 0, time: '11:00' }; // départ à 10:10 → marge 50 min
    const a = computeTrail(p).segments[0].alerts.find((x) => x.kind === 'cutoff');
    expect(a.level).toBe('warn');
  });
});

describe('sacs', () => {
  it('convertit les glucides en gels, barres et boisson avec marge', () => {
    const st = { ...defaultSettings({ km: 40 }), gelShare: 50, solidShare: 25, reservePct: 0, gelCarbs: 22 };
    const items = bundleFromNeeds({ carbs: 200, sodium: 0 }, st);
    const byId = Object.fromEntries(items.map((i) => [i.id, i.qty]));
    expect(byId.gel_std).toBe(5); // 100 g / 22
    expect(byId.barre).toBe(2); // 50 g / 35
    expect(byId.boisson_iso).toBe(2); // 50 g / 30
    expect(bundleTotals(items).gels).toBe(5);
    // la marge augmente les quantités
    const more = bundleFromNeeds({ carbs: 200, sodium: 0 }, { ...st, reservePct: 20 });
    expect(bundleTotals(more).carbs).toBeGreaterThan(bundleTotals(items).carbs);
  });

  it('ajoute des comprimés de sel quand le sodium des produits ne suffit pas', () => {
    const st = { ...defaultSettings({ km: 40 }), reservePct: 0 };
    const items = bundleFromNeeds({ carbs: 0, sodium: 800 }, st);
    expect(items.find((i) => i.id === 'comprime_sel').qty).toBe(4);
  });

  it('sac de départ jusqu\'au premier sac d\'allègement, puis un sac par base de vie', () => {
    const p = simplePlan();
    p.stops.splice(1, 0, newStop({ id: 'm', name: 'Base', km: 30, dplus: 300, assist: 'bag' }));
    p.stops[2] = { ...p.stops[2], dplus: 500 };
    const c = computeTrail(p);
    const bags = buildBags(p, c);
    expect(bags.packs.map((x) => x.id)).toEqual(['start', 'm']);
    expect(bags.packs[0].untilKm).toBe(30);
    expect(bags.packs[1].fromKm).toBe(30);
    expect(bags.packs[1].untilKm).toBe(40);
    // le sac de départ couvre les deux premiers tronçons
    expect(bags.packs[0].own.carbs).toBeCloseTo(c.sortie[0].carry.carbs + c.sortie[1].carry.carbs);
    expect(bags.exits).toHaveLength(3);
    expect(bags.prepTotals.gels).toBeGreaterThan(0);
  });

  it('une liste modifiée à la main prime sur le calcul', () => {
    const p = simplePlan();
    p.overrides = { 'bag:start': [{ id: 'gel_std', name: 'Gel', category: 'Gel', qty: 99, carbs: 22, sodium: 0, fluid: 0 }] };
    const bags = buildBags(p, computeTrail(p));
    expect(bags.packs[0].edited).toBe(true);
    expect(bags.prepTotals.gels).toBe(99);
  });
});

describe('plan : ajout, retrait, synchronisation', () => {
  it('ajoute un ravito au milieu du plus long tronçon en répartissant le D+', () => {
    const p = addStop(simplePlan());
    expect(p.stops).toHaveLength(3);
    expect(p.stops[0].km).toBe(10);
    expect(p.stops[0].dplus + p.stops[1].dplus).toBe(1200);
    expect(p.stops.reduce((t, s) => t + s.dplus, 0)).toBe(2000);
  });

  it('retire un ravito en reportant son D+ sur le tronçon suivant, jamais l\'arrivée', () => {
    const p = removeStop(simplePlan(), 'a');
    expect(p.stops).toHaveLength(1);
    expect(p.stops[0].dplus).toBe(2000);
    expect(removeStop(p, p.stops[0].id).stops).toHaveLength(1);
  });

  it('course « autre » : l\'arrivée suit le km et le D+ saisis', () => {
    const p = syncFinish(simplePlan(), 45, 2500);
    expect(p.stops[1].km).toBe(45);
    expect(p.stops[1].dplus).toBe(1300);
  });

  it('normalise un plan ancien avec les réglages par défaut', () => {
    const n = normalizePlan({ km: 40, dplus: 1000, settings: { carbsPerHour: 50 }, stops: [{ id: 'z', km: 40 }] });
    expect(n.settings.carbsPerHour).toBe(50);
    expect(n.settings.vam).toBeGreaterThan(0);
    expect(n.stops[0].foods).toEqual({});
    expect(normalizePlan({ stops: [] })).toBe(null);
  });
});

describe('pré-remplissage depuis le plan v13', () => {
  const races = trailRacesFromPlan(season.races);
  const eb = races.find((r) => /chapp/i.test(r.name));
  const ma = races.find((r) => /Aspe/i.test(r.name));

  it('lit la cible glucides et l\'heure de départ dans la fiche', () => {
    expect(carbTargetFromSheet(ma.sheet)).toEqual([60, 75]);
    expect(startTimeFromSheet(eb.sheet)).toBe('05:00');
    expect(startTimeFromSheet(ma.sheet)).toBe(null);
  });

  it('lit les cibles de l\'Échappée Belle dans le guide', () => {
    expect(guideTargets(season.guide, eb.name)).toEqual({ carbs: [60, 75], sodium: [250, 500], fluid: [450, 750] });
    expect(guideTargets(season.guide, ma.name)).toEqual({});
  });

  it('reprend les 10 ravitos et l\'arrivée de l\'Échappée Belle (km, D+, sacs, barrières)', () => {
    const g = stopsFromGuide(season.guide, eb);
    expect(g.stops).toHaveLength(11);
    expect(g.stops[0].name).toBe('Arselle');
    expect(g.stops[0].km).toBe(17.5);
    expect(g.stops.at(-1).name).toBe('Arrivée');
    expect(g.stops.at(-1).km).toBe(150);
    expect(g.stops.reduce((t, s) => t + s.dplus, 0)).toBe(11200);
    expect(g.stops.filter((s) => s.assist === 'bag').map((s) => s.name)).toEqual(['Fond-de-France', 'Super Collet']);
    const pra = g.stops.find((s) => /Pra/.test(s.name));
    expect(pra.cutoff).toEqual({ day: 0, time: '15:00' });
    expect(g.stops.find((s) => s.name === 'Fond-de-France').cutoff).toEqual({ day: 1, time: '04:00' });
    // aucune nourriture n'est inventée : seule la note du plan est reprise
    expect(g.stops.every((s) => Object.keys(s.foods).length === 0)).toBe(true);
    expect(g.passage.target.at(-1)).toBe(41 * 60);
    expect(g.passage.safe.at(-1)).toBe(45 * 60 + 7);
  });

  it('Montan\'Aspe : pas de ravitos inventés, départ → arrivée avec le D+ de la fiche', () => {
    const plan = buildTrailPlan({ race: ma, guide: season.guide });
    expect(plan.stops).toHaveLength(1);
    expect(plan.stops[0]).toMatchObject({ name: 'Arrivée', km: 35, dplus: 2631 });
    expect(plan.settings.carbsPerHour).toBe(70); // milieu de 60-75 g/h, arrondi à 5
    expect(plan.prefill.fromGuide).toBe(false);
  });

  it('plan EB : cibles du guide, départ 5 h, plan de passage cible (≈ 41 h) appliqué par défaut', () => {
    const plan = buildTrailPlan({ race: eb, guide: season.guide });
    expect(plan.settings.startTime).toBe('05:00');
    expect(plan.settings.sodiumPerHour).toBe(375);
    expect(plan.settings.fluidPerHour).toBe(600);
    expect(plan.timing).toBe('target');
    const c = computeTrail(plan);
    expect(c.segments[1].arriveMin).toBe(5 * 60 + 15); // Pra : 5:15 écoulées
    expect(c.totals.totalMin).toBe(41 * 60);
    expect(c.segments[1].arriveClock.label).toBe('ven. 10:15'); // départ 5 h + 5 h 15
  });

  it('plan de passage prudent, puis retour au modèle réglable (durée du même ordre)', () => {
    const plan = buildTrailPlan({ race: eb, guide: season.guide });
    expect(computeTrail(applyPassage(plan, 'safe')).totals.totalMin).toBe(45 * 60 + 7);
    const model = applyPassage(plan, null);
    expect(model.timing).toBe('model');
    expect(model.stops.every((s) => s.manualMin == null)).toBe(true);
    const h = computeTrail(model).totals.totalMin / 60;
    expect(h).toBeGreaterThan(38);
    expect(h).toBeLessThan(50);
  });
});

describe('triathlon : nutrition par sac', () => {
  it('format M : besoins par partie et sacs T1 / vélo / T2 / course', () => {
    const st = defaultTriSettings('m');
    const t = computeTri('m', st);
    expect(t.phases.swimMin).toBeCloseTo(15 * 1.9);
    expect(t.phases.bikeMin).toBeCloseTo((40 / 32) * 60);
    expect(t.bags.map((b) => b.id)).toEqual(['t1', 'bike', 't2', 'run']);
    // le vélo (75 min) à carbsBike g/h
    expect(t.needs.bike.carbs).toBeCloseTo((t.phases.bikeMin / 60) * st.carbsBike);
    const bike = t.bags.find((b) => b.id === 'bike').items;
    expect(bundleTotals(bike).fluid).toBeGreaterThanOrEqual(t.needs.bike.fluid - 500);
    expect(t.bags.find((b) => b.id === 't1').items.every((i) => i.category !== 'Boisson')).toBe(true);
  });

  it('plus la course est longue, plus la cible glucides monte, plafonnée à 80 g/h sur le vélo', () => {
    expect(defaultTriSettings('xl').carbsBike).toBeLessThanOrEqual(80);
    expect(defaultTriSettings('xl').carbsBike).toBeGreaterThan(defaultTriSettings('m').carbsBike);
    expect(defaultTriSettings('l').carbsRun).toBeLessThan(defaultTriSettings('l').carbsBike);
  });
});

describe('conseil nutrition selon la course choisie', () => {
  it('une course explicite prime sur le questionnaire', () => {
    const p = deriveRaceProfile({ constraints: { sportType: 'triathlon' }, race: { sport: 'trail', distanceKm: 150, elevationM: 11200, durationMin: 2460, label: 'EB' } });
    expect(p).toMatchObject({ sportType: 'running', isTrail: true, distanceKm: 150, elevationM: 11200, tier: 'ultra', label: 'EB' });
    const tri = deriveRaceProfile({ race: { sport: 'triathlon', distanceKm: 40, durationMin: 160, label: 'Triathlon M' } });
    expect(tri).toMatchObject({ sportType: 'triathlon', isTrail: false, tier: 'long' });
    // sans course explicite : comportement inchangé
    expect(deriveRaceProfile({ constraints: { sportType: 'running', distance: 'Marathon', targetTime: '3h30' } }).distanceKm).toBeCloseTo(42.195);
  });

  it('le palier glucides suit la durée : 60-90 g/h en trail dès 4 h, 90-120 g/h sur route', () => {
    expect(getCarbRangeForDuration(300)).toMatchObject({ min: 90, max: 120 });
    expect(getCarbRangeForDuration(300, { trail: true })).toMatchObject({ min: 60, max: 90 });
    expect(getCarbRangeForDuration(600)).toMatchObject({ min: 60, max: 90 });
    expect(getCarbRangeForDuration(100)).toMatchObject({ min: 30, max: 60 });
  });

  it('le texte de course cite la distance et le D+ du trail choisi', () => {
    const p = deriveRaceProfile({ race: { sport: 'trail', distanceKm: 35, elevationM: 2631, durationMin: 368, label: 'MA' } });
    const txt = buildStaticAdvice(p).raceAdvice;
    expect(txt).toContain('35 km');
    expect(txt).toContain('60-90g');
  });

  it('les contraintes équivalentes redonnent le même profil côté serveur', () => {
    const race = { sport: 'trail', distanceKm: 41.5, elevationM: 2741, durationMin: 411, label: 'UT4M' };
    const c = raceToConstraints(race, { sportType: 'triathlon' });
    const p = deriveRaceProfile({ constraints: c });
    expect(p).toMatchObject({ sportType: 'running', isTrail: true, distanceKm: 41.5, elevationM: 2741 });
    expect(p.durationMin).toBe(411);
    const tri = raceToConstraints({ sport: 'triathlon', formatLabel: 'M', distances: { swim: 1.5, bike: 40, run: 10 }, durationMin: 155 }, {});
    expect(deriveRaceProfile({ constraints: tri })).toMatchObject({ sportType: 'triathlon', distanceKm: 51.5, durationMin: 155 });
  });

  it('formate les distances à la française', () => {
    expect(fmtKm(17.5)).toBe('17,5');
    expect(fmtKm(150)).toBe('150');
  });
});
