# Refonte disposition 2 — commande centrale + espaces de travail

## Contexte

Choix de Patrick (2027-01-02) : **disposition 2**. On ne navigue
plus par un long menu : une barre de commande permanente
« Que veux-tu faire ? » (⌘K/Ctrl-K, barre basse mobile) et des
**espaces de travail** (Pilotage, Élèves & académique, Présence,
Finances, Administration, Rapports, Assistance selon le rôle).
Règles tenues sur les 5 tranches : un sujet par écran, actions
dans des menus …, bouton + pour créer, formulaires en feuilles/
fenêtres, animations façon Apple (transform/opacity,
`prefers-reduced-motion`), **3 thèmes** Clair / Sombre /
Éditorial, aucune fonctionnalité perdue, modules gelés du pilote
jamais exposés, données synthétiques seulement dans les tests et
la démo, français simple, cibles tactiles 44 px.

## Tranches

1. **Socle** (`7ba1b3b`) — thèmes par tokens (choix persisté par
   utilisateur, cookie anti-flash, site statique préservé),
   primitives d'animation, shell disposition 2 (rail d'espaces
   dérivé de la navigation du rôle, panneau/feuille, commande à
   intentions bornées par rôle, clavier complet), menus/feuilles/
   panneaux harmonisés.
2. **Parcours critiques** (`2877af4`) — connexion/setup,
   Aujourd'hui (« Maintenant » = une prochaine action, compteurs
   animés), élèves + fiche en panneau (segments Scolarité/
   Présence/Notes hors pilote), présence QR guidée + feedback
   scanner, notes harmonisées (toujours gelées en pilote),
   commande : recherche d'élèves par nom via l'API tenant gardée
   (établissement, rôle, module, rate-limit).
3. **Scolarité, finances, classes, admissions, équipe**
   (`28eda9b`) — encaissement en feuille en 3 temps (saisie →
   confirmation avant → reçu après, doublon confirmé
   explicitement), validation comptable confirmée, impayés,
   classes + emploi du temps, admissions (catalogue/workflows
   derrière le menu …), équipe/enseignants, finances annexes.
4. **Paramètres, abonnement, rapports, support, portails,
   notifications, compte** (`263f61b`) — audit tokens complet
   (zéro couleur en dur dans `schools` + portails, exceptions
   justifiées verrouillées par test), abonnement et portails
   élève/parent en lecture seule prouvée, squelettes/erreurs avec
   « Réessayer » partout.
5. **Polish** (ce commit) — reprise Pilotage « où tu étais »
   (dernier écran par utilisateur, local, validé contre la
   navigation du rôle) + actions épinglées par rôle dans le
   panneau Pilotage et la commande vide ; Comptabilité regroupée
   en sous-vues (Synthèse / Opérations / À traiter / Rapport /
   Frais et aides, un sujet à la fois, lien profond `?vue=`) ;
   accessibilité (lien d'évitement, squelettes annoncés, cibles
   44 px, contrastes WCAG ≥ 4,5 prouvés par calcul dans les
   3 thèmes) ; performance (barres en transform, plus de
   transitions de largeur) ; captures finales 3 thèmes
   mobile + desktop relues.

Chaque tranche a eu **trois cycles de review** documentés
(`docs/redesign-tranche1-review.md` …
`docs/redesign-tranche5-review.md`), corrections entre cycles.

## Preuves (réellement exécutées)

- **Unitaires : 1238/1238** (`npm test`), dont les tests des
  5 tranches (navigation par rôle × pilote, intentions bornées,
  lecture seule abonnement/portails, reprise/épinglées,
  contrastes, audit tokens).
- **Typecheck** `tsc --noEmit` vert ; **eslint** des fichiers
  touchés vert (`--max-warnings 0`).
- **Build** `npm run build` vert, pages statiques préservées
  (`/login`, `/setup`, `/demo/etablissement-1` en ○).
- **E2E Playwright démo synthétique : 31/32 verts** (shell,
  tranches 2-5, démo, dashboard, parcours pilote), 0 requête
  Supabase assertée. Captures 3 thèmes desktop + mobile relues
  visuellement à chaque tranche.
- Aucune API, aucun contrat, aucun droit, aucune migration
  touchés par la refonte ; mêmes endpoints tenant, mêmes gardes
  serveur. Aucun module gelé dé-gelé, aucune entrée de navigation
  ajoutée ou retirée (prouvé par test, 7 rôles × pilote on/off).

## Limites honnêtes

- **E2E « impact croisé » étudiant rouge, préexistant** : il
  échoue depuis avant la refonte (bouton « Nouvelle demande »
  absent du portail étudiant actuel, aucun fichier de la refonte
  impliqué). À traiter hors refonte.
- **Emploi du temps sans démo** : harmonisé (tranche 3) mais pas
  d'écran de démo dédié — non prouvé visuellement en démo.
- **Portails réels non testés** : compte élève/parent connecté
  jamais exercé ; démo synthétique + tests de source seulement.
- **Vrai téléphone / Windows non testés** : ni téléphone bas de
  gamme, ni application Windows/Tauri. Garanties actuelles :
  animations transform/opacity, `prefers-reduced-motion`,
  cibles 44 px, captures mobile 390 px.
- Thème et reprise persistés **par appareil + par compte local**,
  pas de synchro multi-appareils (demanderait une colonne
  profil + migration, décision à prendre).
- Segment Notes de la fiche élève = porte vers l'écran Notes
  (pas d'API « notes d'un élève » sûre ; module gelé en pilote) ;
  présence de la fiche = pointages du jour seulement.
- Scanner PWA : thème de l'app non partagé (PWA autonome) ;
  feedback amélioré, pas de Clair/Éditorial dedans.
- Lint complet du dépôt rouge sur 11 erreurs préexistantes de
  l'import IA (`data-import-*`), hors refonte.

## Déploiement

Rien n'est mergé ni déployé par cette branche. Merge et
déploiement coordonnés par le parent, avec l'accord explicite de
Patrick, sauvegarde vérifiée avant toute mutation production
(règles habituelles UNIVIA).
