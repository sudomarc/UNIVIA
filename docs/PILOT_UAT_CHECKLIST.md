# Checklist UAT pilote

**Statut (2026-12-24, Bloc G) :** recette pilote automatisée exécutée sur données
100 % fictives (scénario ci-dessous, 11/11 étapes vertes en local). Restent
**non prouvés** : scan par téléphone réel (#420), carte QR imprimée, poste
Windows/LAN réel, cloud réel, validation visuelle par un humain. Le
**Go/No-Go pilote est une décision de Patrick**, pas encore prise.

## 0. Preuves de préqualification technique — 2026-12-16

> Cette section consigne les contrôles automatisés déjà exécutés. Elle ne coche aucun scénario UAT métier et ne prouve pas le fonctionnement bout-en-bout avec un établissement ou un appareil mobile.

| Contrôle | Résultat vérifié | Preuve |
|---|---|---|
| Commit examiné | `11a8aa5682b62e43559dfe1bea2c048b2b7d3280` sur `main` | [Commit](https://github.com/sudomarc/UNIVIA/commit/11a8aa5682b62e43559dfe1bea2c048b2b7d3280) |
| CI globale | Réussie | [Run CI 49871305553](https://github.com/sudomarc/UNIVIA/actions/runs/49871305553) |
| Tests web | 478/478 réussis | Job Unit tests du run CI |
| Tests mobile | 28/28 réussis | Job Unit tests du run CI |
| Typecheck web/mobile | Réussi | Job Type check |
| Lint web/mobile | Réussi | Job Lint |
| Build web | Réussi | Job Build web |
| Tests PostgreSQL | Jobs CI synthétiques réussis | Run CI, jobs PostgreSQL 17 |
| E2E navigateur | 10/10 tests Chromium réussis ; 1 smoke dashboard réel + 9 tests de fixtures | [Run PR #451](https://github.com/sudomarc/UNIVIA/actions/runs/49875373739) ; n'est pas la recette métier QR/mobile |
| Déploiement Vercel | READY sur le même commit | [Déploiement](https://vercel.com/patrickk2s-projects/univia/6JCXtQWfnUoRaMr8STWqgHqo5Bte) |
| Health check Production | HTTP 200 | [`/api/health`](https://univiaschool.vercel.app/api/health) |

### État des environnements

- Supabase Production est le seul projet distant autorisé.
- Aucune donnée synthétique n'a été créée dans Production.
- Les contrôles PostgreSQL ont utilisé des bases éphémères CI avec fixtures synthétiques.
- Aucun scan par appareil mobile, test hors ligne sur appareil, export PDF imprimé ou vérification visuelle par utilisateur n'a été réalisé.
- Les constats Production bloquants sont détaillés dans `docs/SECURITY_REVIEW_PILOT.md` et `docs/MIGRATION_RECONCILIATION_PLAN.md`.

**Conclusion préqualification :** CI technique verte ; recette métier non commencée. Le Go/No-Go reste indéterminé.

## 0 bis. Recette pilote automatisée — Bloc G, 2026-12-24

Scénario séquentiel `tests/pilot-uat-scenario.test.ts`, exécuté sur le vrai
code desktop local-first (serveur HTTP loopback + SQLite éphémère, deux
écoles fictives), base `main` `803e1aa`. Données 100 % fictives, aucun
envoi, aucun paiement, aucun déploiement.

| Étape | Résultat | Preuve / limite |
|---|---|---|
| 1. École fictive + direction liée à l'école | ✅ prouvé | contexte `schoolId` + rôle `director` |
| 2. Comptes scolarité/enseignant/agent par la direction | ✅ prouvé | création non-direction refusée 403 |
| 3. Classe + étudiants fictifs (×3) | ✅ prouvé, avec limite | desktop local : pas d'entité classe/cours, `className` porté par l'étudiant |
| 4. Carte QR (payload `UNIVIA:<id>`) | ⚠️ partiel | payload + QR inconnu refusé 404 ; **carte imprimée non prouvée** |
| 5. Scan simulé code/API → présence, doublon dédupliqué | ✅ prouvé (simulé) | **téléphone réel non prouvé (#420, Patrick)** ; mauvais rôle 403 |
| 6. Cours : note d'Algèbre, invisible famille avant publication | ✅ prouvé, avec limite | cours = matière de la note, pas d'entité cours locale |
| 7. Hors ligne : cloud injoignable, travail local continue, file conservée | ✅ prouvé | sync 502, aucun événement perdu ni marqué envoyé |
| 8. Synchronisation : reprise complète, re-sync idempotente | ✅ prouvé, avec constat | reprise **après backoff 30 s**, pas instantanée au clic sync |
| 9. Vérification scolarité + direction (publication, files, statut) | ✅ prouvé | note publiée visible en projection, file direction cohérente |
| 10. Cross-établissement refusé | ✅ prouvé | jeton de A rejeté par B (401), QR de A inconnu chez B (404), liste B vide |
| 11. Étudiant/parent lecture seule | ✅ prouvé | toutes les écritures du catalogue refusées 403 ; projection = publié seul |

Contrôles locaux du même jour (CI GitHub bloquée par la facturation, jamais
présentée comme verte) : `npm test` 1061/1061, `npm run desktop:test`
31/31, typecheck, lint, build, `npm run db:check:ephemeral` (Postgres
éphémère PGlite : 164/164 tables RLS, assertions deux tenants vertes).

**Non prouvé à ce jour :** scan téléphone réel Android/PWA (#420), carte QR
physique imprimée et scannée, installation Windows + second poste LAN +
auto-update, synchronisation vers le cloud réel (sink fictif ici),
notifications/paiements réels (simulation/sandbox seulement, Bloc F),
validation visuelle des écrans connectés par Patrick, UAT avec un vrai
établissement. **Décision Go/No-Go : Patrick.**

## 1. Informations de l'essai

| Champ | Valeur |
|---|---|
| Établissement synthétique | Institut Fictif Pilote (+ Institut Fictif Voisin pour le cross-établissement) |
| Version / commit | base `main` `803e1aa`, branche Bloc G |
| Environnement autorisé | local éphémère (loopback + SQLite + Postgres PGlite), aucune Production touchée |
| Date | 2026-12-24 |
| Responsable UAT | automatisée (Bloc G) ; validation humaine Patrick en attente |
| Participants | rôles fictifs direction/scolarité/enseignant/agent |
| Décision finale | **Go / No-Go : à décider par Patrick** |

## 2. Portes techniques

| Porte | Résultat attendu | Résultat | Preuve |
|---|---|---|---|
| CI | Tests, lint, typecheck, build verts | CI bloquée (facturation) ; **preuve locale** 2026-12-24 : 1061/1061 + desktop 31/31 + typecheck/lint/build + PG éphémère | Section 0 bis |
| Identité single | Aucun compte scolaire multi-école | Prouvé localement (jeton A rejeté par B) | Scénario étape 10 |
| Isolation tenant | Deux tenants, accès croisé refusé | Prouvé localement (desktop + RLS Postgres éphémère) | Étapes 10, `db:check:ephemeral` |
| Storage | URLs signées, MIME/size, ACL | Non prouvé en recette ; bucket `student-photos` à décider (#162) | |
| Finance | Totaux, paiements, doublons, exports | Partiel : solde projection prouvé ; parcours financier complet non rejoué ici | Étape 9 |
| QR | Scan confirmé, doublon, hors ligne, reprise | Prouvé en scan simulé API ; **scan mobile réel non exécuté (#420)** | Étapes 4–8 |
| Rôles | directeur, admin, admissions, registrar, comptable, enseignant | Prouvé localement pour direction/scolarité/enseignant/agent + lecture seule famille | Étapes 2, 5, 9, 11 |
| Confidentialité | Inventaire, responsables, export/effacement décidés | À valider par les responsables compétents | |
| UAT | Parcours réels sur données synthétiques | Automatisée exécutée (11/11) ; UAT humaine/établissement non exécutée | Section 0 bis |
| Autorisation Production | Sauvegarde, revue, plan retour | Non autorisée par cette recette | |

## 3. Scénarios financiers synthétiques

- frais complets ;
- paiement partiel ;
- paiement double ;
- trop-perçu ;
- dépense ;
- soldes ;
- export ;
- accès comptable autorisé ;
- accès registrar/enseignant refusé ;
- mauvais tenant refusé.

## 4. Scénarios QR synthétiques

- scan accepté ;
- doublon ;
- changement de séance ;
- session expirée ;
- perte réseau ;
- reprise hors ligne ;
- changement de compte ;
- changement d'établissement ;
- scan non confirmé absent des présences.

## 5. Scénarios rôle

- Super Admin reste plateforme ;
- directeur/admin restent tenant-scoped ;
- comptable n'accède pas aux vues académiques non autorisées ;
- registrar n'accède pas aux opérations financières ;
- Admissions est limité aux candidatures de son tenant et ne peut pas accepter/refuser ;
- seul le directeur peut accepter/refuser une candidature, y compris via API/RLS ;
- enseignant reste dans son périmètre ;
- chaque lien directeur vers une vue placeholder est identifiable comme non livré.

## 6. Décision

- Aucune sélection Go n'est valide tant que les portes bloquantes ne sont pas toutes passées.
- Une décision humaine est nécessaire.
- Une autorisation Production nécessite une porte distincte avec preuve écrite.
- Les limites ouvertes doivent être consignées dans le rapport.
