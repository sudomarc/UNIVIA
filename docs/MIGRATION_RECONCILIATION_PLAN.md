# UNIVIA — Plan de Réconciliation Migrations / Schéma Production

**Issue** : #157 — Réconcilier l'historique des migrations avec le schéma réel Supabase Production  
**Date** : 2026-12-01 (mis à jour après inspection lecture seule)  
**Prérequis** : Lecture seule autorisée sur projet Supabase Production `univia` (ref: `hdfefhltqyxiqnuruhlp`)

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

Le mainteneur a explicitement autorisé le 2 décembre 2026 une correction pré-déploiement, limitée aux deux migrations suivantes, après constat qu'elles ne figurent pas dans l'historique des migrations Supabase Production inspecté :

- `20261201000000_lmd_foundation.sql`
- `20261203000001_admissions_system.sql`

Cette autorisation est une exception ciblée à la règle générale de non-réécriture de l'historique : elle s'applique uniquement à ces fichiers non enregistrés comme appliqués en Production. Elle ne permet ni de modifier une migration déjà appliquée, ni de réparer/insérer une entrée dans l'historique distant, ni de lancer `db push`, `migration repair`, `apply_migration` ou toute autre opération Production.

### Corrections livrées dans la PR #333

- LMD : ajouter le rattachement `school_id` à `curriculum_versions`, créer les index uniques requis par les clés étrangères composites, et faire porter les relations programme/année/maquette/étudiant sur le même établissement.
- LMD : corriger les clauses de policies `FOR ALL` afin d'utiliser la syntaxe PostgreSQL.
- Admissions : déplacer l'unicité conditionnelle des candidatures actives vers un index unique partiel PostgreSQL ; l'unicité porte sur candidat + programme, indépendamment du statut actif.
- Admissions : remplacer la policy multi-commandes invalide par des policies INSERT, UPDATE et DELETE séparées.
- Admissions : autoriser le type d'événement `updated` déjà produit par le trigger d'audit.

### Validation CI — résultat observé

Run GitHub Actions #46996741436 : SUCCESS sur le commit `27605ff6ff63454767c6b8208fc0b082f68a2f46`. Les deux migrations ont été exécutées dans l'ordre sur PostgreSQL 17 éphémère ; les assertions de schéma, index, FK multi-tenant, unicité partielle, policies documents et événement de décision ont réussi. Les jobs dépendances, tests unitaires web/mobile, TypeScript web/mobile, lint web/mobile, build web et `CI Status` ont également réussi. E2E Config Validation a été ignoré car la PR #333 est en brouillon ; le gate global accepte explicitement ce cas.

Cette validation CI ne prouve ni la compatibilité avec toutes les particularités du schéma Production, ni l'état de ses données, grants, policies ou objets Storage. Elle ne remplace pas une revue humaine SQL/RLS.

### État Production et garde-fou

Aucune connexion d'écriture à Supabase Production n'est utilisée par cette PR. Aucune migration n'est appliquée, aucun historique distant n'est réparé et aucune donnée réelle n'est lue ou modifiée. Une éventuelle livraison Production reste soumise à un plan distinct, une sauvegarde vérifiée, une revue humaine et une autorisation explicite supplémentaire.
