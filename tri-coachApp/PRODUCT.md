# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Marin Lagoutte (triathlète / traileur, club D3 à Bordeaux) et quelques athlètes de son club. Usage quotidien, surtout sur téléphone (Samsung S24 Ultra, navigateur ou application installée), parfois sur Mac. Le geste type : ouvrir l'app le matin ou le soir pour voir la séance du jour, la faire, puis la valider ou la noter ; consulter la semaine et le plan de saison ; demander un conseil au coach.

## Product Purpose
Coach d'entraînement personnel pour le triathlon, le duathlon, la course à pied et le trail : plan de saison, séances du jour, suivi des charges et des courses, outils d'athlète (allures, nutrition, transitions, météo, parcours, pression des pneus, matériel), synchronisation Strava, conseils d'un coach IA. Réussir = l'athlète sait en 5 secondes ce qu'il fait aujourd'hui et pourquoi, et le plan reste cohérent avec sa vie réelle (créneaux club, blessure, courses).

## Positioning
Un plan de saison importable séance par séance (fichier JSON), un guide de saison intégré et un coach qui connaît les contraintes réelles de l'athlète (créneaux club, dimanche off, reprise après blessure). Aucun concurrent grand public ne se cale sur le calendrier d'un club ni sur un plan écrit à la main.

## Operating Context
- Créneaux club fixes (Bordeaux) : natation mardi et vendredi matin, piste (fractionné) jeudi soir ; jour off = dimanche.
- Plan de saison importé depuis un fichier `TRICOACH_plan_saison_*.json` (Réglages → Plan de saison), généré par les scripts de `scripts/season-plan/` ou à la main.
- Données : Supabase (comptes), Strava (sorties), stockage local du navigateur.
- Interface en français.

## Capabilities and Constraints
- Next.js 14 (pages router) + Tailwind 3 ; thème clair/sombre par variables CSS ; PWA (service worker généré par `scripts/generate-sw.js`).
- Onglets du bas : Aujourd'hui, Calendrier, Objectif, Progression ; Coach par la bulle en haut (entre l'aide et la photo) ; Profil par la photo en haut à droite ; Outils par le bouton central (icône clé à molette : guide saison, allures, matériel de course, météo, nutrition, parcours, pression des pneus, mes équipements).
- Rien d'inventé : pas de texte, de chiffre ou de fonction nouvelle sans accord de Marin.
- À décider plus tard : publier la nouvelle DA à tous les athlètes ou seulement à Marin.

## Brand Commitments
Marin demande que la direction visuelle de l'app reprenne celle du site mobile de l'Ultra Tour de la Ria (UTR) : charte du brand book V1 d'octobre 2026 (bleu Étel #307bbf, forêt #566331, terrain #6e3d25 et leurs versions foncées F2, fond crème #f5f1ea), polices Inter, Comico et Technor, encarts et boutons inclinés de 10°, titres en Inter 800 italique capitales, chiffres en Technor, en-tête compact, barre d'action en bas. Source : `~/Documents/Claude Code/UTR/site-web` (`app/globals.css`, `app/fonts/`).

## Evidence on Hand
- Site UTR mobile (export statique) : `~/Documents/Claude Code/UTR/apercus/actuelle-2026-11-05/site`.
- Plan de saison v11 de Marin : `plans/plan-marin-saison-2027-v11.json` (475 séances, 46 semaines, 12 courses, guide de 13 sections).
- Pas de photos de marque propres à Tri-Coach : ne pas en inventer ; les photos UTR appartiennent à l'événement UTR.

## Product Principles
1. La séance du jour d'abord : tout le reste est à un geste de là.
2. Le plan reste crédible : créneaux club, repos et reprise progressive visibles, jamais cachés.
3. Lisible dehors et en mouvement : contrastes forts, cibles de 44 px, une main.
4. Une seule identité visuelle (celle d'UTR), pas un mélange avec l'ancienne.

## Accessibility & Inclusion
Contrastes WCAG AA au minimum en clair et en sombre ; cibles tactiles de 44 px ; pas de texte justifié dans les contrôles ; respect de `prefers-reduced-motion`.
