# Plan d'exécution — Issues #462 à #464 et #532 à #540

**Date :** 24 décembre 2026 · **Branche :** `docs/boucle-issues-462-540` · **Base :** `origin/main` (`f91c4cb`).

Ce document récapitule, pour chacune des 12 issues relues, l'état réel du code, ce qui a été exécuté dans cette boucle et ce qui reste sous la responsabilité de Patrick ou d'un environnement externe. Aucune issue n'est fermée unilatéralement lorsque des critères dépendent d'éléments hors dépôt (Production, déploiement, preuves réelles, décision produit).

## 1. Périmètre collaborateur réversible (#462, #463, #464)

Ces trois issues demandent explicitement un périmètre limité à des livrables réversibles : documentation, textes, contenu fictif, tests manuels et captures. Aucun changement de backend, de base de données, de migration, d'authentification, de permission, de paiement, de déploiement ou de suppression n'a été effectué. La PR doit être relue et fusionnée par Patrick.

| Issue | Intitulé | Livrable exécuté | Vérification |
| --- | --- | --- | --- |
| #462 | Guide de test manuel de la démo pilote | `docs/GUIDE_TEST_MANUEL_DEMO_PILOTE.md` : 5 étapes numérotées (carte QR fictive, pointage/scan, présence enregistrée et partage entre rôles, accueil Direction, lecture seule étudiant/parent), résultat attendu et conduite à tenir en cas d'écart à chaque étape, données exclusivement fictives. | Parcours réellement exécuté dans `http://localhost:3000/demo/etablissement-1`, étapes 1 à 4 validées ; étape 5 vérifiée par le code (`READ_ONLY_ERROR`, `requesters: []`). |
| #463 | Captures et légendes de la démo pilote | `qa-reports/demo-pilote/` : 4 captures PNG réelles de la démo locale + `README.md` avec 4 légendes courtes en français. | Fichiers produits par le navigateur sur la démo, sans données réelles : `carte-qr-fictive.png`, `scan-qr-demo.png`, `presence-enregistree.png`, `tableau-de-bord-direction.png`. |
| #464 | Relecture des textes en français | `docs/RELECTURE_TEXTES_INTERFACE.md` + 47 textes visibles uniformisés au vouvoiement dans `src/` (messages d'erreur, d'état, d'espaces vides). Aucune logique ni clé de code modifiée. | `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` exécutés sur la branche ; résultats reportés dans la PR. |

## 2. Socle déjà livré avant cette boucle (#532 à #540)

Le socle de code correspondant à ces 9 issues est déjà présent dans `origin/main` (`f91c4cb`), issu notamment des PR #541–#549, #575, #596 et de la décision Patrick du 23 décembre 2026 (#595) appliquée en `2fee2be` : étudiant et parent sont en **lecture seule** (consultation des notes, messages et informations, paiements en attente, présences / rapport mensuel), les demandes sont déposées au **guichet** par le personnel habilité, les 7 types d'action étudiant et 4 types parent restent dormants (`requesters: []`, `READ_ONLY_ERROR = "lecture_seule_etudiant_parent"` dans `src/lib/action-requests.ts`), et la migration `supabase/migrations/20261231000000_read_only_student_guardian.sql` est prête mais **non appliquée en Production**.

| Issue | Intitulé / attente | État code | Reste à faire (hors dépôt ou décision) |
| --- | --- | --- | --- |
| #532 | Canal de communication / messages | Socle lecture seule et guichet en place ; aucun envoi WhatsApp/SMS réel. | Décision Patrick #221/#586 sur le fournisseur réel ; preuve E2E par rôle sur un environnement appliqué. |
| #533 | Notifications et relances | Événements de notification présents (`tests/notification-events.test.ts`) ; relances automatiques non activées. | Autorisation d'envoi réel (#586), preuve E2E et suivi des relances en Production. |
| #534 | Paiement / encaissement mobile | Fournisseur simulé livré en PR #606 (#586), sandbox Orange Money en attente (#587). | Décision Patrick #587 pour sandbox / clés ; aucun paiement réel sans accord. |
| #535 | Suivi des présences et rapports | `AttendanceWorkspace`, carte QR, scanner PWA (`/scanner/`) et rapport mensuel parents présents ; guide et captures livrés ici pour le pilote. | Preuve E2E réelle par rôle, déploiement du scanner PWA et des migrations. |
| #536 | Boîte d'actions / file de travail direction | Accueil Direction « Aujourd'hui / Maintenant / À traiter », sélection de masse et KPI déplacés dans Rapports (#588–#593). | Recette E2E en environnement appliqué et validation du déploiement. |
| #537 | Cahier de textes / devoirs | Migration `20261228000003_course_homework.sql` et écrans correspondants présents. | Application des 4 migrations en Production (autorisation #130) et preuve E2E. |
| #538 | Demandes étudiant / parent (à fermer ou reformuler sous #595) | Décision #595 appliquée : lecture seule + guichet ; 11 types dormants. | **Reformulation ou clôture à décider par Patrick** : l'issue demande explicitement sa fermeture/reformulation, elle n'est donc pas modifiée unilatéralement. |
| #539 | Annonces établissement | Migration `20261228000001_school_announcements.sql` et écrans présents. | Application en Production (#130), déploiement et preuve E2E par rôle. |
| #540 | Clôture de caisse / rapports financiers (à fermer ou reformuler sous #595) | Migration `20261228000002_cash_closures.sql`, workflow dépenses et rapport mensuel présents. | **Reformulation ou clôture à décider par Patrick** ; application Production (#130) et preuves de pièces/relevés réels. |

## 3. Blocages communs et garde-fous

- **Migrations Production :** `20261228000000_action_requests.sql`, `20261228000001_school_announcements.sql`, `20261228000002_cash_closures.sql`, `20261228000003_course_homework.sql` et `20261231000000_read_only_student_guardian.sql` ne sont pas appliquées. Toute mutation de Supabase Production exige autorisation explicite, sauvegarde vérifiée, plan d'exécution/retour et revue humaine (#130).
- **Déploiement :** les changements fusionnés sur `main` nécessitent un redéploiement manuel avant recette en environnement réel.
- **CI GitHub Actions :** bloquée par facturation/quota sur les PR #605 et #606 (seule la vérification `CodeRabbit: COMPLETED SUCCESS` est visible) ; aucune CI n'est présentée comme verte.
- **Invariants préservés :** un compte scolaire attaché à un seul établissement, Super Admin distinct, entitlement et permission indépendants, cartes QR imprimables, scanner PWA et synchronisation hors ligne intacts, parité démo/app et lecture seule étudiant/parent maintenues.
- **Données :** exclusivement fictives dans le guide, les captures et les tests ; aucun secret ni `service_role` côté client ; aucune donnée réelle d'élève, y compris mineur.

## 4. Décisions attendues de Patrick

1. Appliquer les migrations en Production (#130) ou autoriser une fenêtre d'exécution avec sauvegarde et plan de retour.
2. Trancher #538 et #540 (fermeture ou reformulation sous la décision #595).
3. Valider le fournisseur de messagerie/relances (#221, #586) avant tout envoi réel.
4. Autoriser la sandbox Orange Money (#587) avant tout essai de paiement externe.
5. Relire et fusionner la PR de cette boucle après vérifications.
