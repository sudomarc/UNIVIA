# Audit Data Entry & CRUD — LOT 0

**Périmètre :** `main` au commit `11a8aa56`. Lecture du code uniquement ; aucune mutation Supabase Production, aucune migration appliquée.
**Statut :** audit initial. Les constats ci-dessous sont vérifiés dans le code ; les statuts suivent le cadre de `implementation-inventory.md`.

## 1. Méthode et limites

- Inspection des routes `src/app/api/schools/[slug]/**/route.ts` (≈109 handlers) et des gardes `roleCanAccess` / `validateAcademicWrite`.
- Inspection des issues GitHub ouvertes (≈70) pour éviter les doublons.
- Non réalisé dans cette passe : lecture des pages/formulaires UI un par un, tests E2E, vérification RLS sur fixtures PostgreSQL, Notion (non consulté).
- Les migrations Git ne sont pas réputées appliquées en Production (8 versions distantes sur 38 fichiers locaux, cf. `implementation-inventory.md`).

## 2. Matrice Data Entry (vérifiée dans le code)

| Information | Création | Lecture | Modification | Archivage / suppression | Garde serveur | Statut |
|---|---|---|---|---|---|---|
| Étudiant | `POST schools/[slug]/students` (`academic_write`) | `GET` (archivés réservés scolarité) | `PATCH students/[id]` (archivage via `archived`) | `DELETE` **définitif**, confirmation textuelle | `validateAcademicWrite` | `PARTIALLY_IMPLEMENTED` — voir défaut D1 |
| Import étudiants | `POST schools/[slug]/students/import` | — | — | — | à vérifier | `IMPLEMENTED_UNVERIFIED` |
| Cours | `POST schools/[slug]/courses` (`academic_write`) | `GET` (non archivés) | `PATCH courses/[id]` | `DELETE` | `roleCanAccess` | `IMPLEMENTED_UNVERIFIED` |
| Enseignant | `POST schools/[slug]/teachers` | `GET` | à vérifier (pas de `PATCH` sur `teachers/route.ts`) | — | `permission_enseignants_requise` | `PARTIALLY_IMPLEMENTED` — voir D3 |
| Activité enseignant | `POST teachers/[teacherId]/activities` | — | `PATCH` / `DELETE` sur `[activityId]` | `DELETE` | à vérifier | `IMPLEMENTED_UNVERIFIED` |
| Paiement | `POST accounting/payments` (`finance_write`) | `GET accounting` | validation `accounting/payments/[id]/validation` | — | `finance_write` | `PARTIALLY_IMPLEMENTED` — voir D2 |
| Dépense | `POST accounting/expenses` (`finance_write`) | `GET accounting` | **absente** | **absente** | `finance_write` | `PARTIALLY_IMPLEMENTED` — voir D4 |
| Moyens de paiement | — | — | `PATCH/DELETE accounting/payment-methods/[id]` | — | à vérifier | `PARTIALLY_IMPLEMENTED` |
| Barème de frais | `school-life/fees` | — | — | — | à vérifier | `PARTIALLY_IMPLEMENTED` (#312 ouverte) |
| Candidature | `admissions/applications` (+ conversion) | `GET` | `PATCH admissions/applications/[id]` | — | à vérifier | `PARTIALLY_IMPLEMENTED` (#320 ouverte) |
| Affectation enseignement | `teaching-assignments` | — | `PATCH`/`DELETE` | `DELETE` | à vérifier | `IMPLEMENTED_UNVERIFIED` |
| Notes | `student-grades` | — | `PATCH`/`DELETE` | — | à vérifier | `PARTIALLY_IMPLEMENTED` (#185 ouverte) |
| Présence | `attendance` | `GET` + export | `PATCH attendance/[id]` | — | à vérifier | `IMPLEMENTED_UNVERIFIED` |
| Agent de pointage | `attendance-agent-assignments` | — | — | — | rôle absent de `SchoolRole` | `NOT_IMPLEMENTED` (#398, #458) |
| Document officiel | — | — | — | — | — | `NOT_IMPLEMENTED` (#386) |
| Notification | `notifications` | `GET` | `preferences` | — | — | `PARTIALLY_IMPLEMENTED` (#221 ouverte) |

## 3. Défauts confirmés dans le code

**D1 — Suppression définitive d'étudiant accessible (critique, confirmé).**
`src/app/api/schools/[slug]/students/[id]/route.ts`, `DELETE`, exécute `students.delete()` physique, protégé seulement par la chaîne `"SUPPRIMER DEFINITIVEMENT"`. Contredit la règle de conservation des historiques. Les tables liées sont en `ON DELETE CASCADE` sur `students` : `fees` (`2026-11-16_frais_scolarite.sql`), `lmd_foundation` (`20261201000000`), `finance_installments_payment_methods` (`20261215000000`) et `payment_methods_installments` (`20261227000003`). Une suppression supprime donc aussi des enregistrements financiers. Correction proposée : interdire la suppression physique dès qu'un historique existe (paiements, inscriptions, présences), ou la réserver à un flux plateforme ; privilégier `archived_at`.

**D2 — Validation de paiement : workflow non prouvé bout en bout.**
La route `accounting/payments/[id]/validation` existe, mais le cycle création → validation → reçu → solde n'est couvert par aucun test E2E. Dépend de #302 et #303 (ouvertes). Statut : partiel, non démontré.

**D3 — Incohérence de surface API pour les enseignants (corrigé après vérification).**
Une route `PATCH` existe bien dans la surface legacy `src/app/api/teachers/[id]/route.ts`, mais la surface scolaire `schools/[slug]/teachers/` n'expose que `GET`/`POST` sur la racine et `PATCH`/`DELETE` sur les activités. L'édition d'un enseignant n'est donc pas disponible dans le modèle multi-établissement actuel ; elle passe par une route hors tenant. Statut : à corriger en routant la modification dans le contexte `schools/[slug]`.

**D4 — Dépenses : création sans modification ni archivage.**
`accounting/expenses/route.ts` ne propose que `POST`. Pas de correction ni d'annulation traçable, ce qui est incompatible avec « corrections traçables » (AGENTS.md §4.6, §5.2).

**D5 — Dépendances non fermées entre modules.**
Les issues #312 (barèmes), #313 (moyens de paiement et échéanciers), #314 (bourses, réductions, exonérations), #303 (crédit étudiant) et #320 (conversion candidat → étudiant) restent ouvertes. Les routes correspondantes existent partiellement, mais le processus métier complet n'est pas démontrable.

## 4. Points de sécurité bloquants (hors périmètre code, déjà ouverts)

- #304 : politiques RLS Production permettent `director`/`admin`/`accountant` sur `payments` et `expenses`.
- #309 : bypass `is_platform_admin()` toujours présent en Production.
- #308 : privilèges dangereux accordés à `authenticated` en Production.
- #315 : protection des mots de passe compromis désactivée.
- Ces points conditionnent la validité de toute fonctionnalité financière ou multi-tenant.

## 5. Issues existantes à réutiliser (pas de doublon)

Admissions : #320, #317–#319. Finance : #302, #303, #312, #313, #314, #304. Académique : #182, #185, #171, #174. Documents : #386. Agent de pointage : #398, #458. Notifications : #221. Actions par rôle : #532–#537. Sécurité : #308, #309, #315.

## 6. Recommandation LOT 1 (fondation CRUD)

Ordre conservateur, petites PR, tests synthétiques uniquement :

1. D1 : rendre la suppression définitive d'étudiant non disponible hors plateforme, ou la bloquer dès qu'un historique existe ; tests d'intégration sur fixtures.
2. D4 : ajouter correction et annulation traçable des dépenses (journal, pas de mise à jour silencieuse).
3. D3 : vérifier puis compléter l'édition d'enseignant.
4. Tests de refus de permission et de cross-tenant pour chaque route modifiée.

Les LOTs 2 à 8 restent conditionnés à la résolution des blocages P0 de sécurité et à la réconciliation des migrations, qui exigent une décision humaine.

## 7. Re-vérification bloc E (2026-12-24, main dd419bc)

Matrice entité × opération sur la surface tenant `schools/[slug]` (C=création,
L=lecture, M=modification, A=archivage/annulation douce, S=suppression
encadrée, ✓ présent, — absent, ~ partiel). Écrans : pages `[slug]/…`
correspondantes présentes pour scolarité, comptabilité, admissions,
présences, notes, vie scolaire ; aucun formulaire mort détecté par
inspection (les écrans non déployés affichent un état « non déployée »
explicite quand la migration n'est pas appliquée).

| Entité | C | L | M | A | S | Audit/Export | Verdict |
|---|---|---|---|---|---|---|---|
| Étudiants | ✓ | ✓ | ✓ | ✓ `archived` | ✓ garde D1 | import ✓ | corrigé bloc E (voir ci-dessous) |
| Enseignants | ✓ | ✓ | ✓ tenant | ✓ `archived` | — (archivage seul) | — | D3 corrigé (PATCH tenant) |
| Cours | ✓ | ✓ | ✓ | ~ | ✓ si aucune activité | — | ok, confirmation requise |
| Affectations | ✓ | ✓ | ✓ PATCH | — | — | — | pas d'annulation datée (#182) |
| Admissions | candidat | ✓ | ✓ PATCH | — | — | lettre ✓ | conversion ✓ (#320 reste ouvert : audit complet) |
| Conversion candidat | ✓ POST convert | — | — | — | — | — | idempotence à prouver en réel (#320) |
| Notes | ✓ | ✓ | ~ validation | — | — | bulletin ✓ | correction post-publication (#185) |
| Présences | ✓ scan/manuel | ✓ | ~ legacy seulement | — | — | export ✓ | correction tenant absente (à ajouter) |
| Frais/barèmes | ✓ | ✓ | — | — | — | obligations ✓ | édition barème absente (#312) |
| Paiements | ✓ | ✓ | validation ✓ | rejet ✓ | — | reçu PDF ✓ | D2 : cycle présent, preuve E2E réelle manquante (#302) |
| Dépenses | ✓ | ✓ | ✓ motif requis | ✓ annulation douce | — | — | D4 corrigé |
| Bourses | ✓ | ✓ | — | révocation ✓ | — | documents ✓ | édition absente (#314) |
| Échéanciers | ✓ | ✓ | — | — | — | retards ✓ | modification/annulation absentes (#313) |
| Documents officiels | ✓ | ✓ | — | révocation ✓ | — | vérification ✓ | #386 reste ouvert (modèles/signature) |

Rôles (10) : director, admin, accountant, registrar, teacher, admissions,
attendance_agent (capacités `school-permissions.ts`), étudiant et parent en
lecture seule (portails dédiés, test `read-only-student-guardian`), Super
Admin plateforme distinct. File d'actions par rôle : `action-requests`,
`scolarite-queue`, file de validation paiements.

### Défaut D1 re-prouvé et corrigé (bloc E)

La garde tenant ne vérifiait que 5 tables et était **fail-open** (une erreur
de comptage valait « aucun historique »), et la route legacy
`DELETE /api/students/[id]` supprimait **sans filtre tenant ni contrôle
d'historique** (`history_deleted: true`), contournant entièrement la garde.
Correction : garde partagée `src/lib/student-deletion.ts` (15 tables
d'historique, fail-closed 503, 409 si historique, 404 hors tenant) appliquée
aux deux routes ; tests `tests/bloc-e-student-deletion-guard.test.ts`.
