# UNIVIA — Backlog des issues prioritaires (mise à jour 2026-12-25)

Ce document recense les **issues prioritaires restantes** après la merge des PR #613, #614, #615 (plans d'exécution et revues). Il sert à "piocher" les issues à traiter dans le backlog.

**Règle d'or :** aucune issue n'est close tant que tous ses critères d'acceptation ne sont pas satisfaits. Les PR #613/#614/#615 utilisent `Refs` (pas `Closes`) : elles documentent l'état sans fermer les issues.

## Issues prioritaires à traiter (ordre suggéré)

| # | Titre | Priorité | État du socle | Bloquants avant fermeture |
|---|-------|----------|---------------|---------------------------|
| #458 | Rôle Agent de pointage avec affectations limitées (pilote) | P0 | Code+migration+tests sur `main`, tests locaux 9/9 pass | Preuves PostgreSQL/RLS sur base éphémère (2 tenants, rôles autorisés/refusés, IDs forgés, révocation/expiration) ; tests mobile ; UAT QR + synchro hors ligne données synthétiques ; application Production des migrations `20261226000001` + `20261229000000` sous #130 (autorisation explicite + sauvegarde vérifiée + plan de retour + revue humaine) |
| #586 | Notifications WhatsApp/SMS réelles sur l'outbox | P1 | Simulation sur outbox livrée (PR #609/#606), fail-closed `live`, tests pass | Décision fournisseur + coût/message de Patrick (#221) ; migration Bloc F non appliquée en Production (#130) ; preuve d'un message reçu sur un vrai téléphone (données fictives, capture) + échec réessayé sans doublon en réel |
| #587 | Paiement Orange Money (sandbox) | P1 | Sandbox + rapprochement livrés (PR #609/#606), fail-closed `live`, tests pass | Compte marchand + frais + autorisation explicite Patrick ; migration Bloc F non appliquée en Production (#130) ; preuve sandbox distante bout-en-bout + exceptions avec captures |
| #600 | UNIVIA Setup Windows local/cloud | P1 | Setup intégré (PR #610), tests desktop/sync/tauri pass | Preuve Windows réelle (install, LAN multi-postes, désinstallation/restauration) ; certificat Authenticode ; clés updater ; validation visuelle/accessibilité ; visite par rôle/reprise en cours |
| #591 | Lien parent sans compte (lecture seule) | P2 | Lien magic-link livré (PR #605), tests pass | Migration `20261231000300_guardian_magic_links.sql` non appliquée en Production (#130) ; activation école pilote ; lien réellement reçu et lu ; révocation/expiration en conditions réelles ; paiement/justificatif hors périmètre (décision Patrick 2026-12-23 = parent lecture seule) sauf re-décision |
| #602 | Logo harmonisé + loader premium | P2 | Logo/loader livrés (PR #603), tests pass | Validation visuelle de Patrick ; déploiement manuel avec son accord ; test Android réel icône/splash ; parité `univia-landing` |
| #460 | Suivi de réussite étudiante / interventions (post-pilote, dormant) | P2 | Module dormant `student-success.ts` + migration + tests sur `main`, tests 6/6 pass | Cadrage établissement (ateliers, matrice rôles/visibilité, seuils, conservation, consentements) ; branchement signaux sources fiables ; écrans conseiller→intervention→suivi→clôture ; preuves PG/RLS + E2E synthétique ; Production sous #130 |
| #442 | Stages, mémoires, recherche, alumni (post-pilote, dormant) | P3 | Module dormant `career-alumni.ts` + migration + tests sur `main`, tests 6/6 pass | Cadrage établissement (vocabulaire, responsabilités, processus) ; workflows complets ; consentement alumni explicite ; stockage privé par rôle/tenant ; rapports confirmés/manquants/déclaratifs ; preuves PG/RLS/Storage + E2E ; Production sous #130 |
| #441 | Inventaire, équipements, laboratoires, maintenance (post-pilote, dormant) | P3 | Module dormant `inventory.ts` + migration + tests sur `main`, tests 7/7 pass | Validation établissement (vocabulaire, responsabilités, périmètre comptable immobilisations) ; écrans/workflows complets ; contrôles accès tenant/campus ; preuves PG/RLS + E2E ; Production sous #130 |

## Issues déjà planifiées (PR mergées, issues laissées ouvertes)

- #462 / #463 / #464 : périmètre collaborateur réversible uniquement (docs, textes, captures) — PR #613 mergée, issues laissées ouvertes (preuves externes / décisions Patrick restantes).
- #532 à #540 : socle code déjà fusionné sur `origin/main` (PR #541–#549, #575, #596) ; #538/#540 demandent fermeture/reformulation sous #595 — décision laissée à Patrick.

## Garde-fous applicables à toutes les issues de ce backlog

- Aucune mutation Supabase Production (SQL/migration, données, Auth, Storage, config) sans : autorisation explicite de Patrick, sauvegarde vérifiée, plan d'exécution/retour, revue humaine (#130).
- Aucun envoi WhatsApp/SMS réel ; aucun paiement réel / argent réel ; aucune donnée réelle d'élèves (fixtures synthétiques uniquement).
- Aucun déploiement sans CI verte (CI GitHub Actions bloquée par facturation/quota constaté sur les PR récentes — ne pas présenter comme verte sans exécution réussie).
- Les modules post-pilote (#441, #442, #460) restent dormants par défaut tant que la validation établissement n'est pas faite.
- Ne pas revendiquer de preuve PostgreSQL/RLS réelle, de capture Production, d'UAT mobile-réel ou de déploiement sans preuve correspondante.

## Prochaine étape suggérée

Prioriser #458 (P0 pilote) et #586 (P1) dès que les décisions externes (Patrick #221/#130) et l'environnement de test (dépendance `@electric-sql/pglite` pour `npm run db:check:ephemeral`, téléphone réel pour #586) seront disponibles.
