# Corrections fonctionnelles — Admissions, Académique, Finance

Branche : `fix/modules-admissions-academic-finance`
Base : `origin/main` (`e2e5150`)
Date : 2026-12-04

> **Portée.** Cette branche corrige des bugs fonctionnels concrets trouvés dans les
> modules Admissions (cycle candidat), Académique (modèle, notes, identifiant
> étudiant) et Finance (fondations). Ce n'est pas une spécification : chaque point
> ci-dessous est livré avec un correctif et un test, ou est explicitement signalé
> comme bloqué par une dépendance de schéma.
>
> **Aucune PR n'a été fusionnée, `main` n'a pas été modifié, aucune mutation
> Supabase Production n'a été effectuée.** La branche contient deux commits
> d'intégration locale (PR `#343` académique, `#349` admissions) sans lesquels le
> code corrigé n'existe pas dans l'arbre ; ils sont à traiter comme du matériau de
> revue, pas comme une fusion. **Cette branche ne doit pas être fusionnée en l'état** :
> les correctifs sont à reporter sur chaque PR concernée (voir « Reporter sur les PR »).

---

## 1. Vérifications réellement exécutées

| Contrôle | Résultat |
| --- | --- |
| `npm run typecheck` | succès (0 erreur) |
| `npm run lint` | succès (0 warning) |
| `npm test` | **376 tests, 376 pass, 0 fail** (312 sur `main` nu) |
| `npm run build` | succès (`✓ Compiled successfully`) |
| `.github/workflows/ci.yml` | YAML valide, 18 jobs, job `postgres-migrations` étendu |
| CI : Build web, Lint, Type check, Unit tests, E2E, deps | succès |
| CI PostgreSQL : `postgres-migrations` (migration + fixture ajoutés) | **succès sur PostgreSQL 17** |
| CI PostgreSQL : `postgres-lmd-admissions-rls` | **échec préexistant sur `main`** (voir section 8) |

**Non exécuté localement : les jobs PostgreSQL.** Aucun PostgreSQL ni Docker n'est
disponible sur ce poste et `sudo` exige un mot de passe. Les deux premiers
ajustements du fixture (contrainte `programs_code_check`, clé étrangère
`application_events_actor_id`) ont été trouvés par la CI puis corrigés ; le job
`postgres-migrations` est vert au HEAD final.

---

## 2. Admissions et cycle candidat (priorité 1)

### 2.1 P0 — Toute transition de statut par le personnel échouait en 500

`src/app/api/schools/[slug]/admissions/applications/[id]/route.ts` appelait
`transition_application` via `createSupabaseAdmin()` (client `service_role`).
Or le RPC commence par :

```sql
if auth.uid() is null then
  raise exception 'authentication required' using errcode = '42501';
```

Un appel `service_role` n'a pas de `auth.uid()` : **chaque PATCH de statut
renvoyait 500 `mise_a_jour_impossible`**. La route documents utilisait déjà
`access.supabase.rpc(...)` (JWT de l'appelant) ; la route applications ne le
faisait pas.

Correctif : appel via `guard.access.supabase`, donc acteur, rôle scolaire et tenant
sont ceux de l'appelant authentifié, et `decided_by` / `reviewed_by` sont réellement
attribués.

### 2.2 P0 — La décision officielle n'avait pas de motif et fuitait les notes internes

Le même PATCH passait `p_reason: adminNotes ?? ""`. Deux défauts :

1. `admin_notes` est un champ **interne** (exclu des réponses candidat et des
   snapshots d'événements) ; l'utiliser comme `decision_reason` l'exposait au
   candidat via l'espace candidat.
2. Lorsque aucune note interne n'était fournie, le motif était `""` → le RPC
   refusait (`decision reason required`) → 500. **La direction ne pouvait donc
   jamais accepter ni refuser un dossier.**

Correctif : champ distinct `decision_reason` (≥ 5 caractères, ≤ 1000), obligatoire
uniquement pour `accepted` / `rejected`, validé avant l'appel RPC, et les notes
internes envoyées dans la même requête sont persistées **après** la transition
(auparavant elles étaient silencieusement perdues). Les erreurs RPC sont maintenant
traduites en codes HTTP exacts (400 motif, 403 permission, 409 transition/pièces)
au lieu d'un 500 générique.

### 2.3 P0 — L'espace de travail admissions ne demandait jamais le motif

`AdmissionsWorkspace` envoyait `{ status }` seul : la décision était donc
systématiquement refusée par le serveur (2.2). Ajout du champ « Motif de la
décision (communiqué au candidat) », du blocage des boutons Accepter/Refuser tant
que le motif est absent, et de l'affichage du motif existant à l'ouverture d'un
dossier déjà décidé.

### 2.4 P0 — La soumission candidat était impossible

`src/app/api/admissions/candidates/me/applications/[id]/route.ts` écrivait
`submitted_at` depuis le client. Le trigger
`private.enforce_application_status_transition` interdit à un candidat de modifier
un champ institutionnel, `submitted_at` inclus → `raise exception 'candidates
cannot change institutional fields'` → **500 `soumission_impossible` à chaque
soumission**.

Correctif : nouvelle RPC `public.submit_candidate_application(...)`
(migration `20261218000000_…`) qui, sous verrou :

- vérifie `auth.uid() = candidate_id` ;
- exige le statut `draft` ;
- revérifie que le programme est publié et dans sa fenêtre d'ouverture ;
- refuse une seconde candidature active pour le même programme ;
- écrit `form_data`, `status = 'submitted'` et `submitted_at = now()`.

Le garde-fou du trigger est simultanément **resserré sur son intention réelle** :
`submitted_at` ne peut plus être écrit que lorsqu'il était `NULL` **et** que le
statut passe à `submitted`. Tout le reste (décision, notes, champs convertis)
demeure interdit au candidat.

### 2.5 P1 — Incohérence décision : `admin` pouvait décider, la matrice de capacités non

`transition_application` autorisait `v_role in ('director', 'admin')` pour
`accepted` / `rejected`, alors que `private.has_school_capability` n'accorde
`admissions_decide` qu'à `director`, que la machine à états TypeScript ne l'accorde
qu'à `director`, et que le trigger lui-même lève « only the director may decide an
application ». Le RPC était la seule sortie.

Correctif : la décision est réservée à `director` (ou Super Admin plateforme), via
`create or replace` dans la nouvelle migration.

### 2.6 P1 — Machine à états dupliquée et divergente

`src/lib/admissions-workflow.ts` était une **copie morte** (aucun import) de la
machine à états, avec des règles différentes : `rejected → withdrawn` (refusé par
PostgreSQL), `under_review → withdrawn` pour le personnel (refusé), et surtout
`canDecideAdmission` limité à `director` alors que le RPC autorisait `admin`.
Supprimée : `src/lib/admissions.ts` est désormais l'unique source, et un test
vérifie que les deux restent alignées.

### 2.7 P1 — Une transition offerte par l'UI mais refusée par la base

`ADMISSIONS_WRITE_TRANSITIONS` autorisait `additional_docs_requested → under_review`,
que le trigger refuse (« invalid application transition »). L'UI proposait donc
« Reprendre l'instruction » et l'API répondait 500. Retirée de la matrice : le
parcours correct existe déjà (`additional_docs_requested → submitted` par le
candidat, puis `submitted → under_review`).

### 2.8 P1 — `decision_reason` invisible du candidat

Le dossier candidat ne renvoyait pas `decision_reason`, alors que les notifications
disent « le motif est consultable dans votre espace ». Champ ajouté à la sélection.

### 2.9 P1 — Modification d'un dossier déjà décidé

Le PATCH candidat permettait d'écrire `form_data` sur une candidature
`accepted` / `rejected` / `converted` ; la policy RLS limitait à 0 ligne et l'API
répondait `{ application: null }` en 200. Refus explicite en 409
(`candidature_non_modifiable`).

---

## 3. Modèle académique et identifiant étudiant (priorité 2)

### 3.1 P1 — Une composante de poids 0 gonflait la moyenne

`computeWeightedAverage` calculait
`weight = base * weightFactor || base` : pour `weight: 0` (composante
explicitement « non comptée »), `weight` valait `0` puis retombait sur le
**coefficient brut**. Une note hors barème de coefficient 2 pesait donc autant
qu'une note de coefficient 2 comptée normalement.

Correctif : helper `componentWeight()` (poids négatif ou nul ⇒ 0, pas de repli),
utilisé par `computeWeightedAverage` et par le nouveau `averageOfGrades()`.

### 3.2 P1 — Deux règles de pondération divergentes dans le même calcul

`student-results` recalculait la moyenne par UE en inline avec
`grade.weight ? coefficient * (weight/100) : coefficient` — une **autre** règle que
celle de `computeWeightedAverage`, notamment pour `weight: 0`. La validation par UE
pouvait donc conclure l'inverse de la moyenne globale.

Correctif : les deux chemins utilisent `averageOfGrades()`. Un test verrouille
l'égalité des deux règles.

### 3.3 P1 — Un résultat de semestre 2 écrasait celui de semestre 1

Le calcul cherchait le « résultat précédent » sans filtrer la période :
`.eq("administrative_enrollment_id", …).eq("academic_year_id", …)`. Calculer S2
marquait donc le résultat de S1 `superseded`, et renvoyait 409
(`resultat_deja_valide` / `resultat_publie_verrouille`) si S1 avait été validé ou
publié. Correctif : filtre explicite sur `academic_period_id` **et** `semester_id`
(`is(..., null)` ou `eq(..., valeur)`).

### 3.4 P1 — Les enseignants ne pouvaient pas saisir de notes

`student-grades` POST s'autorisait sur la seule capacité `academic_read`, que les
enseignants n'ont pas (`teacher: ["school_read", "teacher_workspace"]`). Le
contrôle de rôle juste en dessous (`if (access.role !== "teacher" && …)`) était
donc **du code mort** : aucun enseignant ne l'atteignait jamais.

Correctif : nouvel helper `authorizeAcademicRequestAny(...)` acceptant
`academic_read` **ou** `teacher_workspace` ; la validation et la publication
restent réservées (directeur/admin/registrar).

---

## 4. Finance (priorité 3)

### 4.1 P1 — Un doublon de règlement était persisté avant toute confirmation

`POST /api/schools/[slug]/accounting/payments` et le legacy
`POST /api/scolarite/reglement` appelaient `isReglementDuplicate`, **inséraient
quand même** la ligne, puis renvoyaient `doublon: true`. L'avertissement arrivait
après persistance : un double clic ou un retry créait un second règlement.
(Anomalie signalée dans #302.)

Correctif : refus en **409 `doublon_confirme`** avec le candidat de doublon, et
écriture seulement après `confirm_duplicate: true`. Deux règlements réellement
distincts (autre date, autre montant, autre frais) ne sont ni signalés ni bloqués.
`AccountingWorkspace` demande la confirmation explicite, réaffiche le bouton
« Confirmer le règlement malgré le doublon », et remet le compteur à zéro dès que
l'élève ou les frais changent.

### 4.2 Non corrigé — dépendance de schéma : conflit de migration finance

`20261215000000_finance_installments_payment_methods.sql` existe en **deux versions
incompatibles** :

- sur `main` (`e2e5150`) : tables `payment_methods` / `installments` /
  `student_credits` / `student_credit_usages` / `scholarships` / `overdue_alerts`,
  **sans** `payments.status`, `validated_by`, `rejection_reason`,
  `payment_method_id`, `idempotency_key` ;
- sur la PR `#347` : mêmes noms de tables mais colonnes différentes
  (`payment_methods.code`, `display_order`, `fee_schedules` au lieu de
  `installments`) **plus** les colonnes de statut de `payments`, les policies
  comptable-only et le seeding `service_role`.

C'est un conflit `add/add` : impossible de fusionner sans décision humaine. La PR
`#347` sélectionne `status,validated_at,validated_by,rejection_reason` sur
`payments` ; contre le schéma de `main`, PostgREST renvoie « column does not
exist » et la création de règlement casse. Tant que cette décision n'est pas
prise, **le workflow de validation comptable (#302) et l'idempotence technique des
retries restent bloqués** : la colonne `idempotency_key` (index unique partiel dans
la version `#347`) est le seul moyen propre de rendre un retry réseau neutre.
Aucune migration Production n'a été appliquée.

---

## 5. Dépendances de schéma ou de sécurité à coordonner

1. **Conflit de migration finance (section 4.2)** — arbitrage requis avant toute
   fusion de `#347`. Recommandation : conserver la version appliquée de `main` et
   livrer le durcissement de `#347` dans une **nouvelle migration incrémentale**
   (`create or replace` + `alter table … add column if not exists`), pour ne pas
   réécrire l'historique appliqué (AGENTS.md).
2. **RPC `private.*` appelées via PostgREST.** `log_student_qr_scan`,
   `is_student_qr_revoked` et `backfill_student_matricules` sont déclarées dans le
   schéma `private` et appelées par `supabase.rpc("nom")`. PostgREST résout les RPC
   dans `public` (schéma exposé) : sauf configuration `db-extra-search-path` (aucun
   `supabase/config.toml` dans le dépôt), ces trois appels renvoient
   « function not found ». Le journal des scans QR, la détection de QR révoqué et
   le backfill des matricules sont donc concernés. À trancher par l'agent sécurité :
   soit exposer des enveloppes `public`, soit déplacer les fonctions. Aucun correctif
   appliqué ici faute de pouvoir vérifier la configuration réelle du déploiement.
3. **Unicité candidat → étudiant.** `students` n'a aucune référence vers
   `candidates` ; `applications.converted_student_id` est unique **par
   candidature**. Un même candidat accepté sur deux programmes d'un même
   établissement serait donc converti en **deux dossiers étudiants**, ce qui
   contrevient à « le candidat devient étudiant une seule fois » (#319 / #320).
   Correctif proposé (schéma, non appliqué) : `students.candidate_id` + index
   unique partiel, ou garde dans `convert_application_to_student` interdisant une
   conversion si une autre candidature du même candidat et du même établissement
   est déjà convertie.
4. **Atomicité du calcul de résultat.** `student-results` lit le résultat
   précédent, le marque `superseded`, puis insère la nouvelle révision. Deux appels
   concurrents peuvent produire deux révisions. Correctif proposé : RPC
   `security definer` faisant le tout sous `select … for update`.
5. **Garde-fou assoupli (section 2.4).** Le trigger
   `enforce_application_status_transition` autorise désormais l'écriture de
   `submitted_at` dans le seul cas `NULL → now()` lors d'un passage à `submitted`.
   C'est la seule relaxation de sécurité de cette branche ; elle est vérifiée par
   le fixture PostgreSQL `admissions_workflow_coherence_assertions.sql`
   (réécriture interdite après coup). À confirmer en revue sécurité.

---

## 6. Échec CI préexistant, hors périmètre de cette branche

Le job `PostgreSQL LMD and Admissions RLS integration test` échoue
**également sur `main`** (HEAD `e2e5150`), avant toute modification de cette
branche :

```
psql:supabase/migrations/20261130011800_block_platform_dev_tenant_rls_bypass.sql:37:
ERROR:  relation "public.app_user_roles" does not exist
```

Le job applique `20261130011800_block_platform_dev_tenant_rls_bypass.sql` après
`foundational_migrations_bootstrap.sql`, or cette migration attend une base déjà
migrée (table `public.app_user_roles` créée par une migration antérieure, absente
du bootstrap synthétique). Cela relève du périmètre sécurité (revue des bypass
Super Admin / RLS) : signalé, **non corrigé ici** pour ne pas mélanger les
périmètres.

---

## 7. Reporter sur les PR

| Correctif | À reporter sur |
| --- | --- |
| 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9 | PR `#349` (`feat/admissions-complete-mainline`) |
| 3.1, 3.2, 3.3, 3.4 | PR `#343` (`agent/academic-student-lifecycle`) |
| 4.1 | PR `#347` et `main` (indépendant du conflit de migration) |

---

## 8. Issues

- **#320** (P1 workflow admission, audit, conversion) : 2.1, 2.2, 2.3, 2.4, 2.7, 2.8
  apportent une partie des transitions, événements et idempotence demandés.
  Reste ouvert : reçu PDF, workflow documents d'admission, tests Storage complets.
- **#319** (P1 séparation Admissions / Scolarité) : 2.5, 2.6 renforcent la matrice.
  Reste ouvert : point 5.3 (unicité candidat → étudiant).
- **#305** (P1 matricule permanent) : non traité dans cette branche ; point 5.2
  (backfill inatteignable) à lever d'abord.
- **#302** (P1 validation comptable) : 4.1 corrige l'anomalie de doublon. Reste
  ouvert, bloqué par 4.2 / 5.2.
- **#303** (P1 crédit étudiant) : non traité, dépend de #302.
- **#306** (P0 modèle académique configurable) : 3.1, 3.2, 3.3 corrigent le calcul.
  Reste ouvert : interface de configuration, fixtures multi-modèles en CI.
