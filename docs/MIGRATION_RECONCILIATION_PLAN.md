# UNIVIA — Plan de Réconciliation Migrations / Schéma Production

**Issue :** #157 — Réconcilier l'historique des migrations avec le schéma réel Supabase Production  
**Audit Production en lecture seule :** 2026-12-16 (UTC)  
**Projet :** `univia` — `hdfefhltqyxiqnuruhlp` — région `eu-north-1`  
**Base :** PostgreSQL 17.12 — état projet `ACTIVE_HEALTHY`

> **Règle absolue :** ce document est un inventaire et un plan de réconciliation, pas une autorisation d'exécuter des migrations. Aucune mutation Production n'a été effectuée pendant l'audit. Ne pas exécuter `db push`, `migration repair`, SQL correctif, modification de données, Auth ou Storage sans autorisation explicite, sauvegarde vérifiée, plan de retour et revue humaine.

## 0. Snapshot courant — 2026-12-16

### 0.1 Historique des migrations

La requête read-only `list_migrations` retourne 10 versions :

| Version | Migration |
|---|---|
| `20261124133350` | `restore_student_profile_demo_photos` |
| `20261124134547` | `use_public_student_photo_assets` |
| `20261125020535` | `academic_management_dev_roles` |
| `20261129003915` | `20261128233000_multi_school_foundation` |
| `20261129003920` | `20261128235000_school_roles_storage` |
| `20261129003924` | `20261128235900_school_role_scope_hardening` |
| `20261129003929` | `20261128235930_school_schedule_conflict_scope` |
| `20261129003933` | `20261129001000_harden_legacy_upsert_search_path` |
| `20261130011800` | `block_platform_dev_tenant_rls_bypass` |
| `20261221000000` | `remove_platform_dev_bypass_from_tenant_policies` |

Inventaire Git sur `main` :

- 53 fichiers SQL horodatés au format `YYYYMMDDHHMMSS_*.sql`.
- 5 fichiers SQL historiques au format `YYYY-MM-DD_*.sql`.
- 1 fichier modèle `_marker_template.sql`.
- 59 entrées au total dans `supabase/migrations/`.
- Les 10 versions distantes ont un fichier local correspondant ; 43 fichiers SQL horodatés du dépôt ne figurent pas dans l'historique distant.

**Anomalie chronologique P0 :** la version distante `20261221000000` est datée du 21 décembre 2026, alors que `CURRENT_DATE` sur la base et la date de cet audit sont le 16 décembre 2026 (UTC). Ne pas supposer qu'il s'agit d'une simple erreur de nommage et ne pas effectuer de `migration repair` ou de nouvelle migration avant d'avoir expliqué et validé cette divergence.

### 0.2 Schéma Production observé

Le schéma `public` contient 14 tables :

`app_user_roles`, `attendance`, `audit_logs`, `classes`, `courses`, `expenses`, `fees`, `payments`, `school_memberships`, `schools`, `students`, `teacher_activities`, `teacher_payrolls`, `teachers`.

RLS est activée sur les 14 tables.

Les tables/modules LMD, Admissions/candidats, notifications et entitlements SaaS ne figurent pas parmi les tables publiques retournées par l'inspection actuelle. Leur présence dans le dépôt ou dans les tests CI ne prouve pas leur présence dans Production.

### 0.3 RLS, bypass plateforme et finance

- Les expressions des policies dans les schémas `public` et `storage` ne contiennent plus de référence à `private.is_platform_admin()`.
- La fonction Production `private.is_platform_admin()` retourne `false`.
- Le bypass plateforme suivi par #309 est donc absent des policies contrôlées lors de cet audit.
- Les policies Production `payments` autorisent néanmoins `director`, `admin` et `accountant` en lecture/gestion. Le critère de confidentialité de #304 exige que les paiements individuels soient réservés à `accountant`.
- Les policies `expenses` autorisent également `director`, `admin` et `accountant` ; leur périmètre doit rester distingué de celui des paiements individuels.

### 0.4 Privilèges PostgreSQL

Le rôle `authenticated` possède encore `TRUNCATE`, `REFERENCES` et `TRIGGER` sur 7 tables :

- `attendance`
- `classes`
- `courses`
- `expenses`
- `fees`
- `payments`
- `students`

La vérification actuelle retourne 21 couples table/privilège (7 × 3). Aucun privilège `MAINTAIN` n'est retourné par cette requête.

Les migrations correctives ACL présentes dans Git ne figurent pas dans l'historique Production. #308 avait été fermée, mais le constat direct actuel montre que son critère de révocation n'est pas satisfait : l'issue doit être réouverte.

### 0.5 Storage et références photos

Buckets Production observés :

| Bucket | Public | Nombre d'objets |
|---|---:|---:|
| `school-documents` | non | 0 |
| `students` | **oui** | 0 |

Les buckets `student-photos` et `admission-documents` sont absents.

Le comptage agrégé de `public.students.photo_url` retourne 1 404 valeurs non nulles ; 1 404 utilisent le chemin `/students/...`. Aucun fichier n'a été téléchargé ni inspecté. Le chemin root-relative ne prouve pas que l'objet existe dans le bucket Storage.

### 0.6 Auth et advisors

- Supabase Auth : warning `auth_leaked_password_protection` — protection contre les mots de passe compromis désactivée.
- Performance : warning `multiple_permissive_policies` sur 7 tables (`classes`, `courses`, `expenses`, `fees`, `payments`, `students`, `teachers`).

### 0.7 Séparation CI / Production

Les migrations et tests PostgreSQL CI s'exécutent sur des bases synthétiques éphémères. Leur réussite n'applique aucune migration en Production et ne démontre pas que les mêmes politiques ou privilèges sont actifs sur la base distante.

## 1. Procédure de réconciliation obligatoire

1. Confirmer l'anomalie de date de `20261221000000` et l'origine de son enregistrement distant.
2. Pour chaque version locale absente, comparer objets réels et SQL attendu : tables, colonnes, contraintes, index, policies, grants, triggers, fonctions et Storage.
3. Pour les migrations marker, vérifier les objets réels un par un ; ne jamais les marquer arbitrairement comme appliquées.
4. Préparer une migration corrective additive pour chaque écart confirmé.
5. Vérifier une sauvegarde réellement disponible et restaurable.
6. Documenter préconditions, ordre d'exécution, vérifications et rollback/forward-fix.
7. Obtenir revue humaine et autorisation explicite avant toute mutation Production.

## 2. Garde-fous non négociables

- Ne jamais exécuter `supabase db push`, `migration repair`, `DROP`, `TRUNCATE` ou un SQL correctif sur Production sans autorisation.
- Ne pas créer un projet Supabase distant supplémentaire, staging, clone ou branche Supabase distante.
- Ne pas injecter de données synthétiques dans les données réelles Production.
- Ne pas déduire qu'une migration a été appliquée parce qu'elle existe dans Git ou que ses tests CI passent.
- Conserver l'historique original ; corriger les écarts par une migration additive et traçable.

---

## ARCHIVE — AUDIT READ-ONLY DU 2 DÉCEMBRE 2026 (SUPERSEDED)

> **ARCHIVE — snapshot remplacé par l'audit du 16 décembre 2026 ci-dessus.** Les chiffres, policies, grants et références ci-dessous sont historiques ; ne pas les utiliser pour décider d'une opération Production.

### Inventaire des migrations

- Dépôt Git : **38 fichiers** dans `supabase/migrations/` — 33 migrations horodatées et 5 fichiers historiques au format date simple.
  > **Vérification du 4 décembre 2026.** Deux migrations horodatées ont été ajoutées sur `main` depuis ce snapshot (`20261210000001_rls_lmd_admissions_no_dev_bypass.sql` et `20261215000000_finance_installments_payment_methods.sql`, commit `e2e5150`). Le dépôt contient désormais **40 fichiers — 35 migrations horodatées et 5 fichiers historiques**, soit **27 migrations horodatées absentes** de l'historique distant plus les 5 fichiers historiques. Le reste du snapshot (schéma Production, Storage, Auth) n'a pas été réinspecté et reste daté du 2 décembre 2026.
- Historique distant Supabase Production : **8 versions appliquées** :
  - `20261124133350`
  - `20261124134547`
  - `20261125020535`
  - `20261129003915`
  - `20261129003920`
  - `20261129003924`
  - `20261129003929`
  - `20261129003933`
- **30 migrations locales ne figurent pas dans l'historique distant** : 25 migrations horodatées absentes et les 5 fichiers historiques au format date simple. La présence d'un objet SQL ne permet pas de marquer arbitrairement une migration comme appliquée.
- Écart notable : `20261128221000_teacher_management.sql` est local et absent de l'historique distant, alors que les tables `teachers`, `teacher_activities` et `teacher_payrolls` existent en Production. L'origine exacte de ces objets n'est pas démontrée ; ne pas rejouer la migration sans diff complet.

### Schéma Production constaté

Le schéma `public` contient **14 tables** :

`app_user_roles`, `attendance`, `audit_logs`, `classes`, `courses`, `expenses`, `fees`, `payments`, `school_memberships`, `schools`, `students`, `teacher_activities`, `teacher_payrolls`, `teachers`.

Les tables/modules académiques LMD, admissions/candidats, notifications/journal d'événements et abonnements/entitlements SaaS ne sont pas présents dans le schéma Production inspecté. Les noms exacts testés incluent notamment `academic_years`, `semesters`, `faculties`, `departments`, `lmd_levels`, `programs`, `curriculum_versions`, `administrative_enrollments`, `pedagogical_enrollments`, `candidates`, `admission_applications`, `admission_documents`, `application_events`, `candidate_notifications`, `school_subscriptions`, `school_entitlements` et `notification_templates` ; aucun de ces noms n'a été trouvé.

### Storage et Auth

- Buckets Production : `school-documents` privé ; `students` public.
- Le bucket `students` contient **0 objet** ; les **1 404** valeurs non nulles de `students.photo_url` sont des chemins root-relative `/students/...`, pas des clés de ce bucket. Aucun fichier/photo n'a été téléchargé ou inspecté.
- Le bucket `admission-documents` utilisé par le code candidat est absent de Production.
- Supabase Security Advisor : `auth_leaked_password_protection` toujours WARN ; aucune configuration Auth modifiée.

### Contrôles supplémentaires Production — 2026-12-03 (lecture seule)

Une seconde inspection directe du catalogue PostgreSQL, des privilèges, des policies RLS et de Storage a confirmé que les problèmes P0 ci-dessous sont toujours actifs dans Production :

- **Bypass tenant DEV :** les policies actives de `students`, `classes`, `courses`, `attendance`, `teachers`, `audit_logs` et d'autres tables conservent une branche `private.is_platform_admin()` en alternative au contrôle d'appartenance scolaire. La fonction et les policies de la migration locale `20261130011800_block_platform_dev_tenant_rls_bypass.sql` ne sont pas reflétées dans l'état distant vérifié.
- **Confidentialité financière :** les policies actuelles de `payments` et `expenses` autorisent encore `director`, `admin` et `accountant`, avec le bypass plateforme. La migration locale `20261210000000_finance_accountant_only_rls.sql` recrée des policies accountant-only, mais n'est pas appliquée à Production.
- **Privilèges ACL :** `has_table_privilege` confirme que `authenticated` détient `TRUNCATE`, `REFERENCES` et `TRIGGER` sur plusieurs tables métier. La migration `20261130010500_restrict_public_table_acl_defaults.sql` est présente dans Git mais absente de l'historique distant.
- **Storage :** l'inspection `storage.buckets` retrouve `school-documents` privé et `students` public. Les buckets `student-photos` et `admission-documents` ne sont pas présents au moment du contrôle.
- **Student matricule :** la table Production `students` ne possède pas la colonne `matricule` introduite par le code et la migration en préparation côté Git.
- **Auth :** le contrôle Supabase continue de remonter `auth_leaked_password_protection` en warning.

Ces vérifications n'ont exécuté que des lectures de catalogue et des requêtes SELECT. Les commentaires de preuve correspondants ont été ajoutés aux issues #304, #308, #309 et #315. Elles restent ouvertes.

### Déploiement Vercel observé — 2026-12-03

Le déploiement Production Vercel le plus récent consulté est à l'état `READY`, relié au commit `c0acf564c09fb58b2117096e5b98c811489f1f2c` de `main`. Les alias Production sont associés à cette version antérieure ; le HEAD `f308f04` audité n'est pas ce déploiement. Cela ne signifie pas que l'application entière est prête : les schémas Supabase et les migrations ne sont pas réconciliés. Aucun déploiement n'a été déclenché pendant cette mission.

### Migrations critiques présentes dans Git mais non appliquées

- `20261130010500_restrict_public_table_acl_defaults.sql` — ACL PostgreSQL.
- `20261130011800_block_platform_dev_tenant_rls_bypass.sql` — retrait du bypass DEV.
- `20261202000000_audit_enhancements.sql` — audit (corrigée en PR #328, CI PostgreSQL en cours).
- `20261203000000_student_photos_private_storage.sql` — Storage photos (migration actuelle incomplète, #162).
- `20261203000001_admissions_system.sql` — admissions (dépendances Production absentes, #317–#320).
- `20261206000000_plans_entitlements.sql` — SaaS (#307).
- `20261207000000_notifications_event_log.sql` et `20261209000000_support_notifications_hardening.sql` — notifications (corrigées en PR #329, CI PostgreSQL en cours).
- `20261210000000_finance_accountant_only_rls.sql` — finances (testée en PR #323 sur PostgreSQL synthétique, CI réussie).

### Preuves CI synthétiques — ne valent pas déploiement

- PR #321 : ACL PostgreSQL 17, CI #46906901061 réussie.
- PR #322 : isolation tenant DEV, CI #46907131487 réussie.
- PR #323 : RLS financière, CI #46909134806 réussie.
- PR #328 : test PostgreSQL audit réussi dans #46912031027 ; autres jobs encore en cours.
- PR #329 : corrections notification en cours de test ; les premiers runs ont révélé des erreurs SQL corrigées, nouveau run en attente.

### Règle de réconciliation

1. Ne jamais exécuter `supabase db push`, `migration repair`, un `DROP TABLE`, un `TRUNCATE` ou une migration Production depuis ce plan.
2. Pour chaque migration absente, produire un diff exact entre le schéma attendu et les objets réels, y compris contraintes, index, policies, grants, triggers, fonctions et Storage.
3. Les migrations « marker » ne peuvent être considérées comme preuve d'application sans validation de chaque objet et dépendance ; ne pas les appliquer pour faire correspondre artificiellement l'historique.
4. Toute réconciliation Production exige autorisation explicite, sauvegarde vérifiée, plan de rollback non destructif, revue humaine et vérification post-opération.
5. Les tests PostgreSQL CI doivent rester synthétiques ; aucune donnée réelle d'établissement ne doit être injectée.

> **ARCHIVE — snapshot du 1er décembre 2026, obsolète et non exécutable sans réconciliation avec la section 0.**

---

## 1. Constat Actuel (Inspection Lecture Seule — 2026-12-01)

### Migrations Locales (19 fichiers dans `supabase/migrations/`)
| # | Fichier | Description | Tables |
|---|---------|-------------|--------|
| 1 | `2026-11-15_classes_niveaux_option_departement.sql` | Schéma v2 classes | classes |
| 2 | `2026-11-16_depenses.sql` | Dépenses | expenses |
| 3 | `2026-11-16_frais_scolarite.sql` | Frais/Paiements | fees, payments |
| 4 | `2026-11-24_student_photo_url.sql` | Colonne photo_url | students |
| 5 | `2026-11-24_student_photos_storage.sql` | Bucket photos | storage |
| 6 | `20261124133350_restore_student_profile_demo_photos.sql` | Photos démo | students |
| 7 | `20261124134547_use_public_student_photo_assets.sql` | Assets publics | students |
| 8 | `20261125020535_academic_management_dev_roles.sql` | Rôles + audit | app_user_roles, audit_logs |
| 9 | `20261128221000_teacher_management.sql` | Enseignants | teachers, activities, payrolls |
| 10 | `20261129003915_20261128233000_multi_school_foundation.sql` | Multi-écoles | schools, memberships + data legacy |
| 11 | `20261129003920_20261128235000_school_roles_storage.sql` | RLS rôles + storage | policies, school-documents |
| 12 | `20261129003924_20261128235900_school_role_scope_hardening.sql` | Cross-class constraints | attendance |
| 13 | `20261129003929_20261128235930_school_schedule_conflict_scope.sql` | Conflict scope | courses |
| 14 | `20261129003933_20261129001000_harden_legacy_upsert_search_path.sql` | Search path | functions |
| 15 | `20261130010500_restrict_public_table_acl_defaults.sql` | TRUNCATE revoke | grants |
| 16 | `20261130011800_block_platform_dev_tenant_rls_bypass.sql` | Platform DEV RLS bypass | functions |
| 17 | `20261201000000_lmd_foundation.sql` | LMD foundation | curriculum, UEs, ECs, enrollments |
| 18 | `20261202000000_audit_enhancements.sql` | Audit enhancements | audit_logs |
| 19 | `20261203000000_student_photos_private_storage.sql` | Student photos private | storage |
| 20 | `20261203000001_admissions_system.sql` | Admissions system | candidates, applications, documents |

### Historique Distant Production (11 entrées appliquées)
Résultat de `supabase migration list --remote hdfefhltqyxiqnuruhlp` :

| # | Migration Locale | Statut Distant | Heure Application |
|---|------------------|----------------|-------------------|
| 1 | `20261124133350` | ✅ Appliquée | 2026-11-24 13:33:50 |
| 2 | `20261124134547` | ✅ Appliquée | 2026-11-24 13:45:47 |
| 3 | `20261125020535` | ✅ Appliquée | 2026-11-25 02:05:35 |
| 4 | `20261128221000` | ❌ **Non appliquée** | — |
| 5 | `20261129003915` | ✅ Appliquée | 2026-11-29 00:39:15 |
| 6 | `20261129003920` | ✅ Appliquée | 2026-11-29 00:39:20 |
| 7 | `20261129003924` | ✅ Appliquée | 2026-11-29 00:39:24 |
| 8 | `20261129003929` | ✅ Appliquée | 2026-11-29 00:39:29 |
| 9 | `20261129003933` | ✅ Appliquée | 2026-11-29 00:39:33 |
| 10 | `20261130010500` | ❌ **Non appliquée** | — |
| 11 | `20261130011800` | ❌ **Non appliquée** | — |
| 12 | `20261201000000` | ❌ **Non appliquée** | — |
| 13 | `20261202000000` | ❌ **Non appliquée** | — |
| 14 | `20261203000000` | ❌ **Non appliquée** | — |
| 15 | `20261203000001` | ❌ **Non appliquée** | — |

**Migrations locales ancien format (ignorées par l'outil)** : Les 3 premières migrations (`2026-11-15_*`, `2026-11-16_*`) ne suivent pas le pattern `<timestamp>_name.sql` et sont ignorées par `supabase migration list`. Elles sont probablement déjà appliquées (tables `fees`, `payments`, `expenses`, `classes` modifiées existent en Production).

**Écarts confirmés** :
- ✅ **9 migrations appliquées** sur 20 locales (45%)
- ❌ **11 migrations locales non appliquées** en Production
- Tables `fees`, `payments`, `expenses` **existent** avec `school_id` et RLS (confirmé #113) mais migrations `#2`, `#3` non tracées
- Tables multi-écoles (`schools`, `school_memberships`, `app_user_roles`, `teachers`) **absentes** — migrations #8, #9, #10 non appliquées
- RLS multi-écoles et buckets absents — migrations #11, #15-19 non appliquées

---

## 2. Procédure de Réconciliation

### Étape 1 : Inventaire Complet (Lecture Seule)
```bash
# 1. Lister migrations distantes
supabase migration list --project-ref <PROD_REF> > remote_migrations.txt

# 2. Dump schéma complet Production
supabase db dump --schema-only --project-ref <PROD_REF> > prod_schema.sql

# 3. Extraire tables concernées
grep -E "CREATE TABLE (fees|payments|expenses|schools|school_memberships|teachers|app_user_roles|audit_logs)" prod_schema.sql

# Ne pas utiliser --data-only pour un inventaire de métadonnées :
# cette option exporte des lignes de données et peut exposer des informations personnelles.
# Utiliser uniquement les vues de catalogue et des commandes de schéma en lecture seule.
# Exemple SQL sans lecture des lignes métier :
psql "$PROD_READONLY_URL" -X -v ON_ERROR_STOP=1 -c "SELECT schemaname, tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;"
```

### Étape 2 : Comparaison Locale vs Distant
```bash
# Comparer migrations locales vs distantes
diff <(cut -d' ' -f1 remote_migrations.txt | sort) <(ls supabase/migrations/*.sql | sed 's|supabase/migrations/||' | sed 's|\.sql||' | sort)

# Identifier :
# - Migrations locales non appliquées (à déployer)
# - Migrations distantes non locales (drift ou appliquées manuellement)
# - Tables existantes sans migration correspondante
```

### Étape 3 : Analyse de Drift Schéma
Pour chaque table critique, vérifier :

| Table | Local (fichier) | Production (dump) | Drift ? | Action |
|-------|-----------------|-------------------|---------|--------|
| `fees` | `2026-11-16_frais_scolarite.sql` | Existe déjà | Probable | Vérifier colonnes, FK, RLS |
| `payments` | `2026-11-16_frais_scolarite.sql` | Existe déjà | Probable | Vérifier colonnes, FK, RLS |
| `expenses` | `2026-11-16_depenses.sql` | Existe déjà | Probable | Vérifier colonnes, FK, RLS |
| `schools` | Migration #10 | ? | ? | Vérifier |
| `school_memberships` | Migration #10 | ? | ? | Vérifier |
| `app_user_roles` | Migration #8 | ? | ? | Vérifier |
| `audit_logs` | Migration #8 + triggers | ? | ? | Vérifier |
| `teachers` + activités | Migration #9 | ? | ? | Vérifier |
| RLS policies | #10, #11 | ? | ? | Vérifier |
| `school-documents` bucket | Migration #11 | ? | ? | Vérifier |

---

## 3. Scénarios de Réconciliation

### Scénario A : Schéma Identique, Historique Manquant
**Symptômes** : Tables existent, colonnes/indexes/FK/RLS identiques, mais `migration list` ne les montre pas.

**Solution** : Créer migration "marker" vide pour marquer comme appliquée
```sql
-- supabase/migrations/20261201000001_reconcile_marker.sql
-- Marker de réconciliation : tables multi-écoles déjà présentes
-- Aucune opération DDL — uniquement marker d'historique
SELECT 1;
```
Puis appliquer sur Production (autorisation requise).

### Scénario B : Drift Mineur (Colonnes/Indexes/RLS Manquants)
**Symptômes** : Tables existent mais différences colonnes, index, FK, RLS.

**Solution** : Créer migration de correction incrémentale
```sql
-- supabase/migrations/20261201000002_fix_drift_fees.sql
-- Correction drift table fees
ALTER TABLE public.fees ADD COLUMN IF NOT EXISTS school_id uuid REFERENCES public.schools(id);
-- ... autres corrections DDL
```

### Scénario C : Drift Majeur (Structure Différente)
**Symptômes** : Tables manquantes, colonnes critiques absentes, RLS absent, structure divergente.

**Solution** :
1. Documenter précisément les différences
2. Créer migration de "rattrapage" complète
3. Test intensif en local + CI
4. Plan de rollback détaillé
5. **Revue humaine obligatoire** + autorisation renforcée

---

## 3b. Plan de Réconciliation Concret (Basé sur Inspection)

### Phase 1 : Markers pour tables déjà présentes (Scénario A — Faible Risque)
Ces migrations créent des tables/colonnes qui **existent déjà** en Production avec la bonne structure. Il faut seulement marquer l'historique.

| Migration | Tables Concernées | Fichier Marker à Créer |
|-----------|-------------------|------------------------|
| `2026-11-15_classes_niveaux_option_departement.sql` | `classes` (niveau, option, departement) | `20261204000001_marker_classes_v2.sql` |
| `2026-11-16_frais_scolarite.sql` | `fees`, `payments` | `20261204000002_marker_fees_payments.sql` |
| `2026-11-16_depenses.sql` | `expenses` | `20261204000003_marker_expenses.sql` |
| `2026-11-24_student_photo_url.sql` | `students.photo_url` | `20261204000004_marker_student_photo_url.sql` |
| `2026-11-24_student_photos_storage.sql` + photos | `student-photos` bucket | `20261204000005_marker_student_photos.sql` |

**Action** : Créer 5 migrations "marker" (SELECT 1;) + appliquer sur Production (autorisation requise).

### Phase 2 : Migrations Critiques Manquantes (Scénario C — Risque Critique)
Ces migrations créent des tables/RLS/buckets **absents** de Production. Nécessitent plan complet.

| Ordre | Migration | Description | Dépendances | Rollback |
|-------|-----------|-------------|-------------|----------|
| 1 | `20261125020535_academic_management_dev_roles.sql` | `app_user_roles`, `audit_logs`, triggers | Aucune | `DROP TABLE app_user_roles, audit_logs` |
| 2 | `20261128221000_teacher_management.sql` | `teachers`, `teacher_activities`, `teacher_payrolls` | #1 (app_user_roles) | `DROP TABLE teachers, teacher_activities, teacher_payrolls` |
| 3 | `20261129003915_20261128233000_multi_school_foundation.sql` | `schools`, `school_memberships`, data legacy | #1, #2 | `DROP TABLE schools, school_memberships` |
| 4 | `20261129003920_20261128235000_school_roles_storage.sql` | RLS multi-écoles, bucket `school-documents` | #3 | Revoke policies, drop bucket |
| 5 | `20261129003924_20261128235900_school_role_scope_hardening.sql` | Cross-class constraints | #3, #4 | Drop constraints |
| 6 | `20261129003929_20261128235930_school_schedule_conflict_scope.sql` | Conflict scope courses | #3, #4 | Drop constraints |
| 7 | `20261129003933_20261129001000_harden_legacy_upsert_search_path.sql` | Search path functions | #1-4 | Drop/revert functions |
| 8 | `20261130010500_restrict_public_table_acl_defaults.sql` | TRUNCATE revoke grants | #3, #4 | Re-grant (dangereux) |
| 9 | `20261130011800_block_platform_dev_tenant_rls_bypass.sql` | Disable `is_platform_admin()` bypass | #1, #3 | Re-enable bypass |
| 10 | `20261201000000_lmd_foundation.sql` | LMD curriculum, UEs, ECs, enrollments | #3 | `DROP TABLE` LMD tables |
| 11 | `20261202000000_audit_enhancements.sql` | Audit enhancements | #1 | Drop new columns/triggers |
| 12 | `20261203000000_student_photos_private_storage.sql` | Migrate photos to private | #3, #4 | Revert bucket/public policies |
| 13 | `20261203000001_admissions_system.sql` | Admissions (candidates, apps, docs) | #3, #4 | `DROP TABLE` admissions |

**Prérequis Phase 2** :
- Sauvegarde vérifiée de la base Production
- Plan d'exécution séquentiel avec validation entre chaque étape
- Rollback/forward-fix documenté par migration
- Revue humaine **obligatoire** avant chaque migration critique
- Autorisation explicite du mainteneur à chaque étape

---

## 4. Matrice de Décision par Table (Mis à jour après inspection)

| Table | État Confirmé | Action Recommandée | Risque | Revu |
|-------|---------------|-------------------|--------|------|
| `fees` | Existe, `school_id` + RLS OK | **Scénario A** : Marker migration #2, #3 | Faible | ✅ |
| `payments` | Existe, `school_id` + RLS OK | **Scénario A** : Marker migration #2, #3 | Faible | ✅ |
| `expenses` | Existe, `school_id` + RLS OK | **Scénario A** : Marker migration #2, #3 | Faible | ✅ |
| `classes` | Existe, colonnes `niveau`, `option`, `departement` | **Scénario A** : Marker migration #1 | Faible | ✅ |
| `students` | Existe, `photo_url` | **Scénario A** : Marker migrations #4-7 | Faible | ✅ |
| `schools` | **Absente** | Appliquer migration #10 (`20261129003915`) | **Critique** | ⬜ |
| `school_memberships` | **Absente** | Appliquer migration #10 | **Critique** | ⬜ |
| `app_user_roles` | **Absente** | Appliquer migration #8 (`20261125020535`) | **Critique** | ⬜ |
| `audit_logs` | **Absente** (partielle) | Appliquer #8 + #18 (`20261202000000`) | **Critique** | ⬜ |
| `teachers` + activités | **Absente** | Appliquer migration #9 (`20261128221000`) | **Critique** | ⬜ |
| RLS multi-écoles | **Absente** | Appliquer #10 + #11 (`20261129003920`) | **Critique** | ⬜ |
| `school-documents` bucket | **Absent** | Appliquer migration #11 | **Haut** | ⬜ |
| `admission-documents` bucket | **Absent** | Appliquer migration #20 | **Haut** | ⬜ |
| LMD tables | **Absentes** | Appliquer migration #17 | **Haut** | ⬜ |
| Platform DEV RLS bypass | Actif (ancien) | Appliquer migration #16 (`20261130011800`) | **Critique** | ⬜ |
| Student photos private | Public actuel | Appliquer migrations #19 + #20 | **Haut** | ⬜ |

---

## 5. Checklist Validation Post-Réconciliation

Après application migrations sur Production :

- [ ] `supabase migration list` affiche toutes les 15+ migrations
- [ ] Toutes tables critiques existent avec colonnes exactes
- [ ] FK constraints valides (pas d'orphelins)
- [ ] RLS activé sur toutes tables tenant
- [ ] Policies RLS correspondent au code (`resolveSchoolAccess`, `roleCanAccess`)
- [ ] Index composites `(school_id, id)` présents
- [ ] Triggers audit fonctionnels sur tables critiques
- [ ] Bucket `school-documents` créé + policies
- [ ] Bucket `student-photos` privé + policies
- [ ] Données démo (is_demo=true) accessibles
- [ ] Test isolation : user school A ne peut pas lire school B
- [ ] API `/api/schools/[slug]/*` fonctionnelles
- [ ] Dashboard `scolarite` + `comptabilite` fonctionnelles

---

## 6. Commandes de Validation Post-Déploiement

```bash
# 1. Vérifier migrations appliquées
supabase migration list --project-ref <PROD_REF>

# 2. Vérifier tables critiques
supabase db dump --schema-only --project-ref <PROD_REF> \
  | grep -E "(CREATE TABLE|CREATE POLICY|CREATE INDEX|REFERENCES)" \
  | grep -E "(fees|payments|expenses|schools|school_memberships|teachers|app_user_roles|audit_logs)"

# 3. Vérifier RLS
supabase db dump --schema-only --project-ref <PROD_REF> \
  | grep -A2 -B2 "ROW LEVEL SECURITY" \
  | grep -E "(fees|payments|expenses|schools|school_memberships|teachers)"

# 4. Test API isolation (avec token valide)
curl -H "Authorization: Bearer <TOKEN_SCHOOL_A>" \
  https://<PROD_URL>/api/schools/school-a/students

curl -H "Authorization: Bearer <TOKEN_SCHOOL_B>" \
  https://<PROD_URL>/api/schools/school-a/students
# Doit retourner 403

# 5. Test finances
curl -H "Authorization: Bearer <TOKEN_ADMIN>" \
  https://<PROD_URL>/api/scolarite
# Doit retourner données (pas 500)

curl -H "Authorization: Bearer <TOKEN_ADMIN>" \
  https://<PROD_URL>/api/comptabilite
# Doit retourner grand livre
```

---

## 7. Document de Traçabilité

Ce document doit être mis à jour après chaque étape :
- Date/heure lecture seule
- Résultats diff
- Décisions prises (A/B/C par table)
- Migrations créées/appliquées
- Résultats validation post-déploiement
- Approbation mainteneur

---

**Prochaine étape** : Exécuter lecture seule Production → Compléter tableau Section 4 → Définir plan exact.

---

## 3. Exception pré-déploiement — migrations fondatrices LMD et Admissions (2026-12-02)

### Autorisation et périmètre

Le mainteneur a autorisé le 2 décembre 2026 la correction pré-déploiement de ces deux migrations, non présentes dans l'historique Supabase Production inspecté :

- `20261201000000_lmd_foundation.sql`
- `20261203000001_admissions_system.sql`

Cette exception est limitée à ces fichiers. Elle n'autorise ni la réécriture d'une migration appliquée, ni la modification de l'historique distant, ni une opération de déploiement Supabase Production.

### Corrections

- LMD : ajout de `school_id` à `curriculum_versions`, index uniques requis pour les FK composites, cohérence des relations multi-établissements et correction des clauses `FOR ALL`.
- Admissions : index unique partiel pour les candidatures actives, policies INSERT/UPDATE/DELETE distinctes, prise en charge du type d'événement `updated`, correction du trigger DELETE et FK composites anti-références inter-établissements.
- CI : job PostgreSQL 17 synthétique exécutant les deux migrations dans l'ordre et les assertions de schéma, d'intégrité et d'isolation des établissements. Ce job doit coexister avec les tests PostgreSQL ACL et academic rules.

### Validation et limites

Le run CI #46997231203 a réussi sur le commit `ca20ff9bcc6db054cb2cf8912845d6158208ea0e`, y compris le job PostgreSQL 17 et les assertions renforcées sur les inscriptions administratives. Le job E2E Config Validation avait été ignoré lorsque la PR était encore en brouillon ; les checks seront relancés après mise à jour de branche.

Les tests utilisent un schéma synthétique et ne démontrent pas la compatibilité exhaustive avec le schéma Production, ses ACL, policies, Auth ou Storage.

### Production

Aucune migration n'a été appliquée à Supabase Production. Aucun historique distant ni donnée réelle n'a été modifié. Toute opération Supabase Production demeure hors périmètre de cette correction et exige un plan et une autorisation distincts.

---

## NOUVEAUTES — 3 Décembre 2026

### Migrations RLS critiques ajoutées

Suite à l'audit QA, les migrations suivantes ont été créées pour corriger les lacunes de sécurité :

#### 1. RLS LMD/Admissions Hardening — `20261210000001_rls_lmd_admissions_no_dev_bypass.sql`

**Problème :** Les tables LMD et Admissions utilisaient `private.is_platform_admin()` dans leurs policies RLS, ce qui permettait au rôle DEV de contourner l'isolation tenant.

**Solution :** Migration qui remplace toutes les policies utilisant `is_platform_admin()` par des clauses tenant-scoped uniquement.

**Tables impactées :**
- `academic_years`, `semesters`, `faculties`, `departments`, `lmd_levels`, `programs`, `curriculum_versions`, `ues`, `ecs`
- `administrative_enrollments`, `pedagogical_enrollments`, `academic_rules`
- `admission_programs`, `applications`, `application_documents`, `application_events`, `candidate_notifications`
- Storage policies pour bucket `admission-documents`

#### 2. Finance RBAC (P3 Features) — `20261215000000_finance_installments_payment_methods.sql`

**Problème :** Tables manquantes pour les features financières P3 (payment_methods, installments, student_credits, scholarships, overdue_alerts).

**Solution :** Migration complète avec :
- Schéma de tables
- RLS policies selon matrice de rôles
- Triggers de mise à jour
- Contraintes d'intégrité

### Nouveaux tests CI PostgreSQL

Deux nouveaux jobs CI ont été ajoutés :

- **`postgres-finance-rbac`** : Tests RLS pour les nouvelles tables financières (payment_methods, installments, student_credits, scholarships, overdue_alerts)
- **`postgres-lmd-admissions-rls`** : Tests d'isolation tenant pour LMD et Admissions après suppression du bypass DEV

### Résumé des migrations critiques

| Ordre | Migration | Statut |
|-------|-----------|--------|
| 1 | `20261130011800_block_platform_dev_tenant_rls_bypass.sql` (#309) | À déployer |
| 2 | `20261210000000_finance_accountant_only_rls.sql` (#304) | À déployer |
| 3 | `20261210000001_rls_lmd_admissions_no_dev_bypass.sql` | Nouvelle |
| 4 | `20261215000000_finance_installments_payment_methods.sql` | Nouvelle |
| 5 | `20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql` (#309) | Livrée dans Git, vérifiée en CI, **non appliquée en Production** |

### Migration #309 du 4 décembre 2026 — `20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql`

**Constat.** La lecture de `pg_policies` sur Production montre **25 policies** contenant encore une branche `private.is_platform_admin()` (`students`, `classes`, `courses`, `attendance`, `teachers`, `teacher_activities`, `teacher_payrolls`, `fees`, `payments`, `expenses`, `audit_logs`, `schools`, `school_memberships`), et `pg_get_functiondef('private.is_platform_admin()')` confirme que la fonction renvoie toujours `true` pour un utilisateur `app_user_roles.role = 'dev'` actif. Le bypass est donc réellement accordé, pas simplement référencé.

**Contenu de la migration.**
- Réaffirme `private.is_platform_admin()` → `false` et **révoque** son `EXECUTE` aux rôles clients : une policy qui l'appellerait encore échouerait en fermeture au lieu d'accorder l'accès.
- Supprime `platform admins manage applications` (policy dont tout le prédicat était le bypass).
- Réécrit chaque policy publique/storage contenant `private.is_platform_admin() OR <contrôle tenant>` en `<contrôle tenant>` seul. Retirer un opérande `OR` constant-faux conserve exactement la sémantique tenant et ne peut rien élargir.
- Filet de sécurité générique : toute policy restante qui référence encore le bypass est réécrite en retirant son opérande `OR` de tête ; une forme inattendue fait échouer la transaction.
- Durcit `v_school_settings_resolved` (`security_invoker` + filtre tenant) et révoque l'`EXECUTE` `PUBLIC` de `get_current_school_settings()`.
- Ferme le `WITH CHECK (true)` de `student_credit_usages`, qui permettait d'attacher une écriture au crédit d'un autre établissement.
- Chaque instruction est gardée par un test d'existence de table/vue/fonction, donc le même fichier s'applique au schéma complet **et** au schéma des 8 migrations réellement présentes en Production.

**Preuves (synthetic PostgreSQL 17, jamais Production).**
- Job CI `postgres-tenant-isolation` : chaîne de migration ordonnée complète + seed synthétique à deux établissements + assertions comportementales (SELECT/INSERT/UPDATE/DELETE, RPC, vues, Storage, policies cumulatives, UUID/slug/school_id altérés, membership absent ou suspendu) → exit 0.
- Même job sur le schéma « forme Production » (8 migrations seulement) → exit 0, 25 policies bypass → 0.
- Contrôles négatifs : en retenant les migrations correctives, `DEV` lit **127 élèves** et le job échoue sur l'assertion attendue.
- Contrôle de défense en profondeur : en réactivant `is_platform_admin()` à `true`, `DEV` ne lit toujours rien, ce qui prouve qu'aucune policy ne dépend plus du bypass.
- `npm run typecheck`, `npm run lint`, `npm test` (405 tests), `npm run build` → OK en local.

**Production.** Aucune migration appliquée. L'historique distant contient toujours 8 versions. Les privilèges `authenticated` conservent encore `TRUNCATE`, `REFERENCES`, `TRIGGER` et `MAINTAIN` sur `students`, `classes`, `courses`, `attendance`, `fees`, `payments`, `expenses` (objet de #308). L'application en Production exige une sauvegarde vérifiée, un plan d'exécution/retour, une autorisation explicite du mainteneur et une revue humaine.

### Checklist mise à jour

- [ ] `supabase migration list` affiche toutes les 19+ migrations
- [ ] Toutes tables critiques existent avec colonnes exactes
- [ ] FK constraints valides (pas d'orphelins)
- [ ] RLS activé sur toutes tables tenant
- [ ] **Policies RLS accountant-only pour payments/expenses** (migration #304)
- [ ] **Policies LMD/Admissions sans is_platform_admin()** (nouvelle migration)
- [ ] Index composites `(school_id, id)` présents
- [ ] Triggers audit fonctionnels sur tables critiques
- [ ] Bucket `school-documents` créé + policies
- [ ] Bucket `admission-documents` créé
- [ ] Données démo (is_demo=true) accessibles
- [ ] Test isolation : user school A ne peut pas lire school B
- [ ] Test finance : DEV ne peut pas lire payments/expenses
- [ ] Test finance : accountant seul peut écrire payments
- [ ] API `/api/schools/[slug]/*` fonctionnelles
- [ ] Dashboard `scolarite` + `comptabilite` fonctionnelles
