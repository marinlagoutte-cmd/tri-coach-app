import { describe, it, expect } from 'vitest';
import { formatNotes, splitSentences, splitLabel } from '../lib/notesFormat';

const texts = (items) => items.map((i) => (i.label ? `${i.label} | ${i.text || i.parts.join(' / ')}` : i.text));

describe('formatNotes — notes courtes (convention)', () => {
  it('une note = une puce, « Titre : détail » met le titre en étiquette', () => {
    const items = formatNotes(['Cheville : strap sur toutes les sorties.', 'Dimanche off.']);
    expect(items).toEqual([
      { label: 'Cheville', text: 'strap sur toutes les sorties.', parts: [] },
      { label: null, text: 'Dimanche off.', parts: [] },
    ]);
  });

  it('entrées vides, absentes ou non textuelles : liste vide', () => {
    expect(formatNotes(undefined)).toEqual([]);
    expect(formatNotes(null)).toEqual([]);
    expect(formatNotes(['', '  ', 42, null])).toEqual([]);
  });

  it('une chaîne multi-lignes donne une note par ligne, puces et tirets retirés', () => {
    expect(texts(formatNotes('- Un.\n• Deux.\n\n– Trois.'))).toEqual(['Un.', 'Deux.', 'Trois.']);
  });

  it("ne confond pas notation d'intervalle, heure ou ratio avec une étiquette", () => {
    expect(formatNotes("6*100 R : 15''")[0].label).toBeNull();
    expect(formatNotes('Départ 15:30 puis ratio 1:1')[0].label).toBeNull();
    expect(formatNotes('Ex. : 5,5 km/h à 15 % = 825 m/h.')[0].label).toBeNull();
  });
});

describe('formatNotes — anciennes notes longues', () => {
  it('découpe en phrases sans couper décimaux ni abréviations', () => {
    const items = formatNotes('Volume 14.2 h → 12.9 h (cf. S2). Reprise le 22/11 : 14,1 km en 1 h 28 (6\'13/km) avec strap.');
    expect(texts(items)).toEqual([
      'Volume 14.2 h → 12.9 h (cf. S2).',
      "Reprise le 22/11 | 14,1 km en 1 h 28 (6'13/km) avec strap.",
    ]);
  });

  it('éclate un « ; » en phrases quand le détail est long et sans étiquette', () => {
    const items = formatNotes('Strap ou chevillère semi-rigide sur toutes les sorties ; en trail, garde-la 12 mois (récidives 15 % contre 27 %, Janssen 2014).');
    expect(texts(items)).toEqual([
      'Strap ou chevillère semi-rigide sur toutes les sorties.',
      'En trail, garde-la 12 mois (récidives 15 % contre 27 %, Janssen 2014).',
    ]);
  });

  it('avec une étiquette, les segments deviennent des sous-puces', () => {
    const [tests] = formatNotes('Tests : CSS mardi matin (nage du club) ; test 5 km reporté au jeudi 10/12 ; test FTP samedi 5/12 (route ou home-trainer).');
    expect(tests.label).toBe('Tests');
    expect(tests.text).toBe('');
    expect(tests.parts).toEqual([
      'CSS mardi matin (nage du club)',
      'test 5 km reporté au jeudi 10/12',
      'test FTP samedi 5/12 (route ou home-trainer)',
    ]);
  });

  it('un « ; » entre parenthèses ne coupe rien', () => {
    const items = formatNotes("Footing à FC ≤ 145 (≈ 5'00-5'20/km ; ton seuil aérobie est vers 150 bpm). L'allure suit le cardio, pas l'inverse.");
    expect(items).toHaveLength(2);
    expect(items[0].parts).toEqual([]);
  });

  it('regroupe deux phrases très courtes d\'une même note, jamais deux notes distinctes', () => {
    expect(texts(formatNotes('Pyrénées 1×/mois au printemps. Dimanche = repos.'))).toEqual(['Pyrénées 1×/mois au printemps. Dimanche = repos.']);
    expect(formatNotes(['Pyrénées 1×/mois.', 'Dimanche = repos.'])).toHaveLength(2);
  });

  it('note réelle du plan (S1) : aucune information perdue', () => {
    const note = "Garmin au 22/11 : nuit de 4 h 18 (5 h 42 la veille), VFC 67 (moyenne 7 j 82, équilibrée), FC repos 47, préparation 34, statut RÉCUPÉRATION, ratio de charge 0,4. Lundi reste léger ; si la VFC 7 j passe sous le bas de ta plage Garmin (79 au 22/11) deux jours de suite avant samedi, vélo long ramené à 2 h 30.";
    const items = formatNotes(note);
    expect(items.map((i) => i.label)).toEqual(['Garmin au 22/11', null, null]);
    expect(items[1].text).toBe('Lundi reste léger.');
    // Chaque mot d'origine se retrouve dans la sortie (ponctuation de découpe mise à part).
    const words = (s) => s.replace(/[;.:]/g, ' ').toLowerCase().split(/\s+/).filter(Boolean);
    const out = items.flatMap((i) => [i.label || '', i.text, ...i.parts]).join(' ');
    expect(words(out)).toEqual(words(note));
  });

  it('options : split=false garde le détail entier, merge=false garde chaque phrase', () => {
    const long = 'Strap ou chevillère semi-rigide sur toutes les sorties ; en trail, garde-la 12 mois (récidives 15 % contre 27 %, Janssen 2014).';
    expect(formatNotes(long, { split: false })).toHaveLength(1);
    expect(formatNotes('Un mot. Deux mots.', { merge: false })).toHaveLength(2);
  });
});

describe('helpers', () => {
  it('splitSentences : ordinal de liste et initiales gardés', () => {
    expect(splitSentences('1. Échauffement puis séries.')).toEqual(['1. Échauffement puis séries.']);
  });

  it('splitLabel : étiquette trop longue ou avec virgule refusée', () => {
    expect(splitLabel('Si la VFC passe sous 79, vélo court : 2 h 30').label).toBeNull();
    expect(splitLabel('Bilan du 23 au 27/11 (Garmin + Strava) : 4 jours').label).toBe('Bilan du 23 au 27/11 (Garmin + Strava)');
  });
});
