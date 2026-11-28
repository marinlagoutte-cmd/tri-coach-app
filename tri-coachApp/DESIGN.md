---
name: Tri-Coach
description: Coach d'entraînement mobile d'abord, habillé de l'identité du site mobile de l'Ultra Tour de la Ria (brand book V1, 10/2026).
colors:
  etel: "#307BBF"
  etel-action: "#2C73B3"
  etel-f2: "#0C4270"
  foret: "#566331"
  foret-f2: "#3C441E"
  foret-light: "#8DA55A"
  terrain: "#6E3D25"
  terrain-f2: "#472E1D"
  terrain-light: "#C9855F"
  creme: "#F5F1EA"
  ink-dark-page: "#0B0C0D"
  ink-dark-card: "#151719"
  ink-dark-text: "#F5F1EA"
  ink-light-page: "#F5F1EA"
  ink-light-card: "#FFFFFF"
  ink-light-text: "#141412"
typography:
  display:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "0em"
  headline:
    fontFamily: "Comico, ui-serif, Georgia, serif"
    fontSize: "1.625rem"
    fontWeight: 400
    lineHeight: 1.1
  body:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9286rem"
    fontWeight: 400
    lineHeight: 1.45
  body-md:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  body-sm:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 800
    lineHeight: 1.3
  caption:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1.3
  micro:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "10px"
    fontWeight: 700
    lineHeight: 1.2
  numeric:
    fontFamily: "Technor, Inter, ui-sans-serif, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.01em"
rounded:
  sm: "2px"
  md: "4px"
  card: "6px"
  sheet: "8px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  button-primary:
    backgroundColor: "{colors.etel-action}"
    textColor: "#FFFFFF"
    rounded: "{rounded.sm}"
    height: "44px"
  button-outline:
    textColor: "{colors.etel-action}"
    rounded: "{rounded.sm}"
    height: "44px"
  tag-skewed:
    backgroundColor: "{colors.etel-action}"
    textColor: "#FFFFFF"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
  card-session:
    backgroundColor: "{colors.ink-dark-card}"
    textColor: "{colors.ink-dark-text}"
    rounded: "{rounded.card}"
    padding: "14px"
---

# Design System: Tri-Coach

## Overview

Tri-Coach est un outil de travail quotidien (mode Operate) : l'athlète ouvre l'app pour savoir ce qu'il fait aujourd'hui, valider la séance, consulter la semaine et le plan de saison. Son identité vient du site mobile de l'Ultra Tour de la Ria : noir ou papier crème, bleu Étel, forêt et terrain, titres en italique capitales, chiffres en Technor, et un seul geste de signature, le parallélogramme incliné de 10°. La navigation et les contrôles restent ceux qu'on attend d'une app (barre du bas, onglets, feuilles qui montent du bas) ; le monde UTR n'apporte que la typographie, la palette, la densité et la signature.

Source : `~/Documents/Claude Code/UTR/site-web/app/globals.css` et `app/fonts/`. Surface brief : `.impeccable/surfaces/pages-index-js.md`.

## Colors

- **Étel (#307BBF, action #2C73B3)** : la seule couleur d'action (boutons pleins, onglet actif, liens, sélection). Le bleu d'action est #2C73B3, soit l'Étel assombri de 6 % pour tenir 5:1 sous texte blanc. En texte sur sombre : `#5B9BD3` (fait par `.dark .text-volt-500`), sur clair : `#245F96`.
- **Forêt (#566331)** : repos, décharge, validation, course à pied. **Terrain (#6E3D25)** : vélo, effort, alerte douce. Versions F2 (fonds sous texte blanc) et « light » (texte sur fond sombre).
- **Discipline** : natation = Étel, vélo = terrain, course = forêt, enchaînement = dégradé des trois, renfo et repos = neutres. Le orange #FC4C02 est une exception assumée : il ne sert plus qu'à ce qui est Strava (bloc Strava des réglages, lien d'activité fusionnée) ; le détecteur le signale comme « couleur hors DESIGN.md », c'est voulu.
- **Neutres chauds** : en sombre, page #0B0C0D, cartes #151719, texte crème #F5F1EA ; en clair, page crème #F5F1EA, cartes blanches, texte #141412. L'échelle `ink-50…950` (variables CSS dans `styles/globals.css`) porte les deux thèmes ; ne jamais coder un gris.
- Le nom Tailwind `volt` est conservé pour l'accent afin de ne toucher aucun composant ; `flare` est son voisin foncé pour les dégradés.

## Typography

- **Inter** (400–800, normal et italique) pour tout le texte. Titres `h1`–`h3` et `.font-display` : 800 italique capitales (écriture des titres d'UTR), interlettrage 0.
- **Technor** (`font-technor`, aussi derrière `font-mono`) pour les chiffres et valeurs d'instrument : durée, watts, allure courte, jours restants. Les valeurs de plus de 9 caractères (allures détaillées) restent en Inter 13 px.
- **Comico** (`font-comico`) une seule fois par écran : le titre du jour sur « Aujourd'hui ». Jamais dans un bouton, une étiquette ou un tableau.
- Base 14 px (`html`) ; échelle utilisée : 9 (libellés de la barre du bas), 10, 11 (étiquettes), 12, 13 (texte courant des cartes), 14, puis 17–20 (titres), 22 (croix de fermeture des feuilles), 26 (Comico), 28 (chiffre héros des cartes de Progression), 34 (visite guidée). Étiquettes en capitales italique, interlettrage jamais sous −0,04 em.

## Layout

Mobile d'abord, colonne unique de 448 px au plus, marges de 12 px. En-tête compact (mot-symbole « TRI » + encart incliné « COACH », avatar), filet en pointillés dessous. Barre du bas pleine largeur de 56 px (4 onglets + bouton d'actions rapides central). Cibles tactiles de 44 px au moins.

## Elevation & Depth

Plat. Les cartes se détachent par un filet fin (`ink-800`), jamais par un halo. Une ombre n'existe que sous le bouton central d'actions (décalage vertical + flou, teinte chaude). Séparateurs en pointillés fins (`.rule-dotted`, `border-dashed`) pour les en-têtes et les titres de section.

## Shapes

Presque carré : 2 à 6 px sur les cartes, champs et feuilles ; pastilles rondes seulement pour les avatars, points d'état et puces minuscules. **Signature : le parallélogramme incliné de 10°** (`.skew-utr` incline le cadre et redresse le contenu ; `.skew-utr-bg` incline seulement le fond, variable `--skew-bg`). Il habille : l'encart « COACH », la barre d'onglet active, le bouton central, les étiquettes de phase et les filtres de sport, tous les boutons pleins bleus (règle globale sur `button.bg-volt-500`), le bouton « Voir la séance » (cadre).

## Components

- **Bouton principal** : plein bleu d'action, texte blanc, parallélogramme, 44 px. **Bouton secondaire** : cadre bleu incliné, texte bleu, flèche.
- **Carte séance** (Aujourd'hui) : discipline en capitales italique avec pastille carrée, titre Inter 800, trois valeurs Technor (durée, intensité, zone), consigne, bouton « Voir la séance ».
- **Onglets** : texte capitales italique, actif souligné par un parallélogramme de 3 px.
- **Filtres** : étiquettes inclinées, actif bleu plein, inactif gris chaud.
- **Feuilles** (détail de séance, réglages, wizard) : montent du bas, coins du haut de 8 px, titre en capitales italique.
- **Progression** (`components/progress/`, d'après Strava Premium) : pile de cartes d'aperçu (toute la carte est un bouton : titre, chiffre héros en Technor 28 px + variation, mini-graphe, une phrase) qui ouvrent une feuille plein écran ; une seule période pour toutes les cartes (1S · 1M · 3M · 6M · Année · 1A) ; graphes au doigt (on touche n'importe où, curseur vertical, les chiffres héros suivent) ; variations en forêt si elles montent, neutres si elles baissent, jamais de rouge ; « Comment lire ce graphe » replié sous chaque graphe.

## Do's and Don'ts

- Faire : utiliser les jetons (`ink-*`, `volt-*`, `foret`, `terrain`) ; chiffres en Technor ; titres en capitales italique ; un seul Comico par écran ; contrastes AA en clair et en sombre.
- Ne pas faire : coder un gris ou un orange à la main ; mettre du Comico dans un contrôle ; empiler des cartes dans des cartes ; ajouter un halo coloré ou un dégradé de texte ; incliner un champ de saisie ou un texte courant ; remettre le liseré tricolore sous l'en-tête.
