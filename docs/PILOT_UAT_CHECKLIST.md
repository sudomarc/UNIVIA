# Checklist UAT pilote

**Statut :** préqualification technique documentée ; UAT métier non exécutée. Aucun établissement synthétique, test mobile réel ou Go/No-Go n'est présumé.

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

## 1. Informations de l'essai

| Champ | Valeur |
|---|---|
| Établissement synthétique | À renseigner pendant l'UAT autorisée |
| Version / commit | |
| Environnement autorisé | |
| Date | |
| Responsable UAT | |
| Participants | |
| Décision finale | Go / No-Go |

## 2. Portes techniques

| Porte | Résultat attendu | Résultat | Preuve |
|---|---|---|---|
| CI | Tests, lint, typecheck, build verts | Préqualification CI verte ; voir section 0 | Run CI |
| Identité single | Aucun compte scolaire multi-école | Non testé en UAT | |
| Isolation tenant | Deux tenants, accès croisé refusé | CI PostgreSQL synthétique ; UAT non exécutée | |
| Storage | URLs signées, MIME/size, ACL | Bloqué : bucket `student-photos` absent en Production | |
| Finance | Totaux, paiements, doublons, exports | Bloqué : policies Production à corriger (#304) | |
| QR | Scan confirmé, doublon, hors ligne, reprise | Tests CI ; scan mobile réel non exécuté | |
| Rôles | directeur, admin, admissions, registrar, comptable, enseignant | Couverture CI partielle ; UAT non exécutée | |
| Confidentialité | Inventaire, responsables, export/effacement décidés | À valider par les responsables compétents | |
| UAT | Parcours réels sur données synthétiques | Non exécutée | |
| Autorisation Production | Sauvegarde, revue, plan retour | Non autorisée | |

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
