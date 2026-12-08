# UNIVIA — Implementation Inventory

**Snapshot initial:** Main branch — 2026-12-02 (premier état d'inventaire, conservé ci-dessous à titre historique)  
**Purpose:** Track every feature's implementation status per the mandate's status framework.

**Last updated:** 2026-12-08 — état synchronisé avec `main`, la checklist pilote Notion, les issues et les déploiements Vercel vérifiés.


## Dernier état vérifié — 8 décembre 2026 (état courant)

Cette section **remplace les statuts de l'instantané du 3 décembre ci-dessous** lorsqu'ils divergent. Vérifications effectuées sur le commit `902e3b213651c78a6ee10ea4ccb5c873627f1ff8` de `main`, les PR/CI GitHub et les déploiements Vercel visibles. Les migrations, RLS, Auth, Storage et données Supabase Production n'ont pas été modifiés pendant cette vérification.

| Lot | État vérifié au 8 décembre 2026 | Statut |
|---|---|---|
| Dashboards Direction | PR #395 fusionnée ; déploiement Vercel Production `READY` sur le merge commit `d76c92fe6b6106cbbafce95882ec8151272787bd`. Cela prouve l'existence du déploiement, pas une recette fonctionnelle exhaustive. | `DEPLOYED_UNVERIFIED` |
| Dashboards Scolarité, Enseignant et Comptabilité | PR #399 fusionnée dans `main` au commit `902e3b213651c78a6ee10ea4ccb5c873627f1ff8` ; CI PR et CI push main vertes. Aucun déploiement Vercel associé à ce SHA ; le déploiement Production le plus récent vérifié reste celui de #395. | `MERGED_NOT_DEPLOYED` |
| Forfaits SaaS | PR #400 en Draft, HEAD `e5b13b5d4344fc957c2ce2bab0fee82fce319adb`. CI PostgreSQL, unit tests, lint, TypeScript et build verts ; E2E Config Validation ignoré par condition. Les plans/quotas restent une proposition de catalogue, les prix sont à définir et les quotas ne sont pas des capacités serveur validées. | `DRAFT_BLOCKED_BY_307` |
| Entitlements | #307 ouverte. Les guards HTTP ne prouvent pas la protection des RPC `SECURITY DEFINER` directement exécutables, des jobs, exports et clients. Les tables `plans`, `school_subscriptions` et `school_entitlements` sont absentes du schéma Production consulté en lecture seule. | `PARTIALLY_IMPLEMENTED` |
| RLS financière | Correctif Git livré par PR #391 fusionnée et tests PostgreSQL RBAC verts. L'application et la vérification de la migration sur Production restent à faire après sauvegarde, rollback et autorisation. | `MERGED_NOT_DEPLOYED` |
| Privilèges PostgreSQL | Migration ACL présente dans Git et CI synthétique verte ; aucun changement de privilèges Production effectué. | `MERGED_NOT_DEPLOYED` |
| Agent de pointage | #398 ouverte. Le rôle cible est défini dans le cadrage mais absent de `SchoolRole` et des routes scanner autorisées. L'affectation séance/cours et la RLS à accès minimal ne sont pas livrées. | `NOT_IMPLEMENTED` |
| Stockage mobile chiffré | #311 ouverte ; compatibilité crypto Expo SDK 51/Hermes et build natif non validés. | `NOT_IMPLEMENTED` |
| Photos étudiants / Storage | Lecture seule Production : bucket `students` public avec 0 objet ; `student-photos` absent ; `school-documents` privé ; `admission-documents` absent. Les 1 404 références `photo_url` non nulles sont toutes `/students/...` ; leur emplacement physique n'est pas établi. Aucun fichier consulté. Correctif à suivre dans #162/#142 ; aucune mutation Storage autorisée ici. | `BLOCKED_EXTERNAL` |
| Réconciliation et release Production | #130 ouverte : inventaire Git/distants, sauvegarde vérifiée, restore et rollback doivent être traités avant le lot de migrations. Plusieurs noms de migrations datés du 21/25 décembre 2026 sont futurs au regard de la date de ce snapshot et doivent être réconciliés avant toute exécution. | `BLOCKED` |

**Vercel :** au contrôle du 8 décembre, le compte d'équipe est sur le plan Hobby ; la création API d'un nouveau déploiement a été refusée par la limite journalière. Aucun déploiement ne correspond au commit #399. Ne pas promouvoir l'ancien déploiement #395 pour prétendre que #399 est en Production.

**Supabase Production :** la lecture seule a confirmé l'absence des trois tables SaaS citées plus haut. Les migrations ACL, Admissions et Finance présentes dans Git ne sont pas réputées installées en Production. Les prochaines actions Production restent soumises aux cases B1–B5 de la checklist pilote et à la règle de sauvegarde/rollback/autorisation.

## Dernier état vérifié — 2026-12-03 (audit Production lecture seule + synchronisation docs)

Cette section supersède les statuts historiques plus bas lorsque les deux divergent. Les statuts de cette section décrivent explicitement le niveau de preuve disponible ; une CI synthétique verte ne prouve pas qu'une migration est déployée sur Supabase Production.

| Lot | État vérifié | Statut |
|---|---|---|
| P0 — Réconciliation migrations | **38 fichiers locaux** (33 migrations horodatées + 5 legacy) ; Supabase Production ne répertorie que **8 versions appliquées**. 25 migrations locales horodatées + 5 legacy ne figurent pas dans l'historique distant. Les marqueurs SELECT 1; ne remplacent pas un diff objet par objet. | `BLOCKED_EXTERNAL` |
| P0 — État CI du HEAD main | PR #335 **fusionnée** (merge commit `fe8ef0d`). Dernier run CI sur `main` (#47026090130) **SUCCESS** (2026-12-03 03:14). Régression `f308f04` résolue. | `DONE_VERIFIED` |
| P1 — Isolation tenant Production | Les policies RLS Production contiennent encore `private.is_platform_admin()` comme branche alternative au contrôle tenant. CI non-bypass seulement synthétique (run #47025281219 vert). Issue #309 **OPEN**. | `BLOCKED_EXTERNAL` |
| P1 — Confidentialité financière Production | Les policies Production de `payments` et `expenses` permettent encore `director`, `admin` et `accountant`. Les détails doivent être comptable-only. Issue #304 **OPEN**. | `BLOCKED_EXTERNAL` |
| P1 — ACL PostgreSQL Production | `authenticated` a encore `TRUNCATE`, `REFERENCES` et `TRIGGER` sur plusieurs tables métier (students, classes, courses, attendance, fees, payments, expenses). Issue #308 **OPEN**. | `BLOCKED_EXTERNAL` |
| P1 — Auth | Supabase signale la protection contre les mots de passe compromis **désactivée**. Issue #315 **OPEN**. | `BLOCKED_EXTERNAL` |
| P1 — Matricule / QR | PR #330 fusionnée et tests PostgreSQL CI présents ; `students.matricule` absent de Production, anciens dossiers sans backfill, journalisation des scans invalides à compléter. Issue #305 **OPEN**. | `PARTIALLY_IMPLEMENTED` |
| P2 — Modèle académique | PR #331 et #333 fusionnées ; migrations fondatrices passées en CI PostgreSQL 17. Structures génériques non-LMD et validation institutionnelle restent incomplètes ; migrations absentes de Production. Issue #306 **OPEN**. | `PARTIALLY_IMPLEMENTED` |
| P3 — Finance | Tests RLS comptable-only verts sur fixtures PostgreSQL ; la configuration Production actuelle contredit la règle. Crédits, échéanciers, bourses et workflows restent à compléter. | `PARTIALLY_IMPLEMENTED` |
| P4 — Admissions | PR #332 fusionnée ; PR #335 centralise JWT, cookies HTTP-only, suppression compensable ; tests unitaires/TypeScript/build verts. Bucket `admission-documents` **absent de Production**, aucune migration locale pour ce bucket. Smack/versa récupération à vérifier. Issues #317, #318, #319, #320 **OPEN**. | `PARTIALLY_IMPLEMENTED` |
| P5 — Entitlements SaaS | Modèles/migrations dans Git (`20261206000000_plans_entitlements.sql`) ; migration non réconciliée sur Production, contrôles de suspension, grâce et renouvellement à prouver. | `BLOCKED_EXTERNAL` / partiel |
| P6 — Portails | Des dashboards et API existent ; cela ne prouve pas la complétude des parcours ou de leurs droits. Vérification E2E multi-rôles encore requise. | `PARTIALLY_IMPLEMENTED` |
| P7 — Documents / notifications | RPC de notifications durcies (PR #329) et tests CI ; migration fondatrice non présente sur Production. Le bucket privé des admissions et la génération documentaire restent à réaliser. | `PARTIALLY_IMPLEMENTED` |
| P8 — Infrastructure | Déploiement Vercel Production `READY` sur le commit **`fe8ef0d` (main actuel)**. Infrastructure privée décrite, mais provisionnement, sauvegarde restaurable, observabilité et capacité multi-écoles non démontrés en Production. | `PARTIALLY_IMPLEMENTED` |
| P9 — Qualité globale | Run main #47026090130 **SUCCESS** : 8 suites PostgreSQL, installation, 312+ tests unitaires, TypeScript, lint, build web, E2E Config Validation et CI Status. Aucun test local (clone bloqué par DNS). | `DONE_VERIFIED` (CI synthétique) |

### Éléments de déploiement vérifiés

- Supabase Production `univia` (ref: `hdfefhltqyxiqnuruhlp`, région `eu-north-1`) : PostgreSQL 17, statut `ACTIVE_HEALTHY`, **8 migrations enregistrées** dans l'historique distant.
- Vercel : déploiement Production `READY` sur **`fe8ef0d1906f0d9ba8cc36d75c7162eae5503959`** (HEAD main actuel) ; le commit `c0acf564` documenté précédemment est un ancêtre.
- Aucune mutation de Supabase Production et aucun déploiement déclenché pendant cette mission.
- Le statut global reste **NO-GO Production** jusqu'à clôture des blocages P0 (#304, #308, #309, #315) et vérification des parcours critiques.


## Status Framework

- `DONE_VERIFIED` — Behavior implemented and verified by tests/reproducible checks
- `IMPLEMENTED_UNVERIFIED` — Code exists but not yet verified by tests
- `PARTIALLY_IMPLEMENTED` — Core behavior partially covered, missing edge cases
- `NOT_IMPLEMENTED` — Not started
- `BLOCKED_EXTERNAL` — Waiting on external decision/authorization
- `BLOCKED_DECISION` — Waiting on validated product decision

---

## 0. DOCUMENTATION AND REPOSITORY RECONCILIATION (P0)

| Domain | Expected Behavior | Source | Existing Implementation | Related Files | Status |
|---|---|---|---|---|---|---|
| Migration inventory | Réconcilier les **38** fichiers de migration locaux avec Production | Mandate §2 | 33 migrations horodatées + 5 legacy ; 8 versions dans l'historique distant ; 25 migrations horodatées et 5 legacy absentes. Les marqueurs ne remplacent pas un diff objet par objet. | `docs/MIGRATION_RECONCILIATION_PLAN.md` | `BLOCKED_EXTERNAL` |
| Migration production gap | Démontrer chaque écart entre Git et le schéma Production sans réparation artificielle de l'historique | Mandate §4.3 | 25 migrations horodatées locales et 5 fichiers legacy absents des 8 versions distantes. Les objets existants sans migration tracée exigent un diff préalable. | `docs/MIGRATION_RECONCILIATION_PLAN.md` | `BLOCKED_EXTERNAL` |
| API route inventory | 109 handlers catalogued with tenant-scoping | `docs/INVENTORY_API_ROUTES.md` | 109 handlers inventoried | `src/app/api/**/route.ts` | `DONE_VERIFIED` |
| Role-based permissions | Authorization matrix per role | Mandate §4.2 | ROLE_CAPABILITIES in `src/lib/school-permissions.ts` | `src/lib/school-permissions.ts`; tests in `tests/` | `IMPLEMENTED_UNVERIFIED` |
| Security threat model | Documented threats and mitigations | `docs/SECURITY_THREAT_MODEL.md` | Threat model documented | `docs/SECURITY_THREAT_MODEL.md` | `DONE_VERIFIED` |

---

## 1. SECURITY, TENANT ISOLATION AND MIGRATION INTEGRITY (P1)

### 1.1 Tenant Isolation

| Domain | Expected Behavior | Source | Existing Implementation | Related Files | Status |
|---|---|---|---|---|---|---|
| Cross-tenant access prevention | User school A must not access school B's resources | Mandate §4.1 | RLS policies on core tables; `school_id` filtering in API routes | `supabase/migrations/`; `src/lib/school-permissions.ts`; API routes under `/schools/{slug}` | `IMPLEMENTED_UNVERIFIED` |
| School membership isolation | `school_memberships` enforces single-tenant per user | Mandate §4.1 | Table exists locally; not yet in Production | `supabase/migrations/20261129003915.sql`; `src/lib/auth.ts` | `BLOCKED_EXTERNAL` |
| Platform DEV RLS bypass | `is_platform_admin()` must not bypass tenant RLS | Mandate §4.3 | Migration locale présente (`20261130011800_block_platform_dev_tenant_rls_bypass.sql`) et tests CI synthétiques verts (run #47025281219) ; policies Production **toujours avec la branche bypass**. | `supabase/migrations/20261130011800_block_platform_dev_tenant_rls_bypass.sql`; issue #309 | `BLOCKED_EXTERNAL` |

### 1.2 Financial Confidentiality

| Domain | Expected Behavior | Source | Existing Implementation | Related Files | Status |
|---|---|---|---|---|---|---|
| Accountant-only financial detail | Only accountant role can access detailed student financial accounts | Mandate §4.2 | Migration (`20261210000000_finance_accountant_only_rls.sql`) et tests CI synthétiques prêts ; policies Production autorisent encore direction et administration. | `supabase/migrations/20261210000000_finance_accountant_only_rls.sql`; issue #304 | `BLOCKED_EXTERNAL` |
| Direction gets aggregates only | Direction sees authorized aggregate indicators, not individual accounts | Mandate §4.2 | `aggregate financial indicators` test; `school_entitlements` vue | `supabase/migrations/20261206000000_plans_entitlements.sql`; `tests/aggregate-financial-indicators.test.ts` | `IMPLEMENTED_UNVERIFIED` |
| Admissions must not access accounting | Admissions role cannot access accounting data | Mandate §4.2 | `roleCanAccess("admissions", "finance_read")` returns false | `src/lib/school-permissions.ts`; tests validate | `DONE_VERIFIED` |

### 1.3 PostgreSQL Privileges

| Domain | Expected Behavior | Source | Existing Implementation | Related Files | Status |
|---|---|---|---|---|---|---|
| Least privilege | `authenticated`, `anon`, `service_role` with minimal grants | Mandate §4.3 | Migration ACL (`20261130010500_restrict_public_table_acl_defaults.sql`) et test CI disponibles ; privilèges PostgreSQL dangereux **toujours observés sur le rôle `authenticated` en Production** (TRUNCATE, REFERENCES, TRIGGER sur 7 tables). | `supabase/migrations/20261130010500_restrict_public_table_acl_defaults.sql`; issue #308 | `BLOCKED_EXTERNAL` |
| Security definer functions | Functions with `security definer` properly restricted | Mandate §4.3 | `audit_row_change()`, `log_support_action()`, `refresh_school_entitlements()` | `supabase/migrations/` | `IMPLEMENTED_UNVERIFIED` |

### 1.4 Production Migration Reconciliation

| Domain | Expected Behavior | Source | Existing Implementation | Related Files | Status |
|---|---|---|---|---|---|---|
| Git vs Production consistency | Migration timestamps and dependencies consistent | Mandate §4.4 | Écart documenté : **38 fichiers locaux** (33 horodatés + 5 legacy) contre 8 versions distantes ; 25 migrations horodatées et 5 legacy absentes. | `docs/MIGRATION_RECONCILIATION_PLAN.md`; Supabase history read-only | `BLOCKED_EXTERNAL` |
| Safe backup/rollback plan | Never reset Production without plan | Mandate §4.4 | Procédure de sauvegarde/restauration documentée ; **aucune sauvegarde Production n'a été créée/validée pendant cette mission**. | `docs/PRODUCTION_BACKUP_RESTORE_ROLLBACK.md` | `IMPLEMENTED_UNVERIFIED` |

### 1.5 Security Tests

| Domain | Expected Behavior | Source | Existing Implementation | Related Files | Status |
|---|---|---|---|---|---|---|
| Cross-tenant integration tests | Reproducible synthetic PostgreSQL tests for cross-tenant access and platform DEV non-bypass | Mandate §4.5 | Job PostgreSQL « platform DEV tenant-RLS integration test » passe dans CI (#47025281219). Ces tests ne remplacent pas la vérification Production, qui échoue encore sur le bypass actuel. | CI PostgreSQL #47025281219; issue #309 | `DONE_VERIFIED` (CI synthétique seulement) |
| Student access tests | Student role access boundaries | Mandate §4.5 | Part of multi-tenant-isolation.test.ts | `tests/multi-tenant-isolation.test.ts` | `IMPLEMENTED_UNVERIFIED` |

---

## 2. ACADEMIC ORGANIZATION (P2) — Key Blockers

**All LMD foundation structures (`academic_years`, `semesters`, `faculties`, `departments`, `lmd_levels`, `programs`, `curriculum_versions`, `ues`, `ecs`, `administrative_enrollments`, `pedagogical_enrollments`, `academic_rules`) are `BLOCKED_EXTERNAL`** — authorized migration `20261201000000_lmd_foundation.sql` exists locally but not applied to Production. Exception authorized 2026-12-02 but requires Production execution plan.

---

## 3. FINANCIAL MANAGEMENT (P3) — Partially Implemented

**Financial core (`fees`, `payments`, `expenses`, RLS accountant-only) is `PARTIALLY_IMPLEMENTED`** with gaps in installments, payment methods, duplicate prevention, scholarships, student credit system, and dashboards. Production policies contradict accountant-only rule (Issue #304).

---

## 4. ADMISSIONS (P4) — Partially Implemented

**Candidate authentication flow fixed** (login/setSessionCookies, session resolution in PR #335). Core admission API routes present but conversion workflow (`supabase/migrations/20261203000001_admissions_system.sql`) `BLOCKED_EXTERNAL`. Student matricule/QR system partially implemented (PR #330). Bucket `admission-documents` **absent de Production, aucune migration locale créée pour ce bucket** (Issue #318).

---

## 5. SAAS SUBSCRIPTIONS AND ENITLEMENTS (P5) — Partially Implemented

**Plans, modules, entitlements tables and reference data exist** (`supabase/migrations/20261206000000_plans_entitlements.sql`). Gaps in grace period enforcement, suspension/reactivation, usage limits monitoring, commercial invoices, and renewal notifications.

---

## 6. USER Portals (P6) — Partially Implemented

**Core API routes and LMD tables present but not in Production**. Portals (Super Admin, Direction, Accounting, Scolarité, Teachers, Students, Parents, Candidates) are `IMPLEMENTED_UNVERIFIED` with significant gaps, especially financial visibility per authorization model and cross-role access.

---

## 7. DOCUMENTS AND NOTIFICATIONS (P7) — Not Implemented

**Document generation** (receipts, certificates, transcripts, grade reports, deliberation documents) and **notifications** (admission status, payment validation/rejection, deadlines, balances, academic results, subscription expiration, system notifications) are all `NOT_IMPLEMENTED`. No consistent document generation architecture yet. Migration `20261207000000_notifications_event_log.sql` exists locally but not in Production.

---

## 8. PRIVATE INFRASTRUCTURE (P8) — Partially Implemented

**Vercel deployment configured** (`vercel.json`), **Supabase JS client** v2.119.2, basic **PostgreSQL schema**, **Storage buckets** (`school-documents` private, `students` public). Gaps in self-hosting compatibility, background services, email delivery, backup architecture, monitoring, and network segmentation. Production deployment at commit `fe8ef0d` (main).

---

## 9. GLOBAL QUALITY ASSURANCE (P9) — Mixed Results

**312+ tests passing**, CI fully green on main (#47026090130). **TypeScript/lint/build** passing. **PostgreSQL/synthetic CI tests** exist for security concepts (8 suites). **E2E tests** syntax validation only (no browser execution). No local test execution (DNS block).

---

## 10. MIGRATION RECONCILIATION — Critical Gaps (P1)

### Marker Migrations Created (5 files - Reconciliation Markers Only)

> **CRITICAL NOTE:** These markers contain only `SELECT 1;` — they perform **NO DDL**. They must only be applied AFTER verifying the actual SQL objects exist in Production with correct structure. They are NOT a substitute for object-by-object diff verification.

| Migration | Tables / Feature Referenced | Purpose | Status |
|---|---|---|---|
| `20261204000001_marker_classes_v2.sql` | `classes` (niveau, option, departement) | Confirms v2 class structure exists in Production | ✅ Created locally |
| `20261204000002_marker_fees_payments.sql` | `fees`, `payments` | Confirms fee/payment structure exists in Production | ✅ Created locally |
| `20261204000003_marker_expenses.sql` | `expenses` | Confirms expense table exists in Production | ✅ Created locally |
| `20261204000004_marker_student_photos.sql` | `students.photo_url` + demo photos | Confirms photo URL column + demo data exist | ✅ Created locally |
| `20261204000005_marker_academic_roles.sql` | `app_user_roles`, `audit_logs` + triggers | Confirms dev roles + audit exist in Production | ✅ Created locally |

**Correction from previous version:** Marker #5 is `marker_academic_roles.sql` (not `marker_student_photos.sql` for bucket). The `student-photos` bucket has NO marker migration — its existence in Production must be verified separately.

### Critical Migrations Not Applied to Production (High Risk — Require Authorization)

| Order | Migration | Creates | Dependencies | Rollback / Forward-Fix |
|-------|-----------|---------|-------------|------------------------|
| 1 | `20261125020535_academic_management_dev_roles.sql` | `app_user_roles`, `audit_logs`, triggers | None | Forward-fix: disable triggers, drop new columns; Rollback: DROP TABLE (data loss!) |
| 2 | `20261128221000_teacher_management.sql` | `teachers`, `teacher_activities`, `teacher_payrolls` | #1 | Forward-fix: revoke policies, drop FK on courses; Rollback: DROP TABLE |
| 3 | `20261129003915_multi_school_foundation.sql` | `schools`, `school_memberships`, adds `school_id` to ALL core tables | #1, #2 | **HIGH RISK** — alters all core tables. Forward-fix: remove school_id, drop FKs, revoke policies. Rollback: DROP TABLE schools, memberships + revert all ALTER TABLE |
| 4 | `20261129003920_school_roles_storage.sql` | RLS multi-écoles, bucket `school-documents` | #3 | Revoke policies, drop bucket |
| 5 | `20261129003924_school_role_scope_hardening.sql` | Cross-class constraints | #3, #4 | Drop constraints |
| 6 | `20261129003929_school_schedule_conflict_scope.sql` | Conflict scope courses | #3, #4 | Drop constraints |
| 7 | `20261129003933_harden_legacy_upsert_search_path.sql` | Search path functions | #1-4 | Drop/revert functions |
| 8 | `20261130010500_restrict_public_table_acl_defaults.sql` | TRUNCATE/REFERENCES/TRIGGER revoke on authenticated | #3, #4 | Re-grant (requires careful audit) |
| 9 | `20261130011800_block_platform_dev_tenant_rls_bypass.sql` | Disable `is_platform_admin()` bypass on tenant tables | #1, #3 | Re-enable bypass (if rollback needed) |
| 10 | `20261201000000_lmd_foundation.sql` | LMD curriculum, UEs, ECs, enrollments (8 tables) | #3 | Forward-fix: disable triggers, drop new cols. Rollback: DROP TABLE LMD tables |
| 11 | `20261202000000_audit_enhancements.sql` | Audit enhancements (columns, indexes, RLS) | #1 | Drop new columns/triggers |
| 12 | `20261203000000_student_photos_private_storage.sql` | Migrate photos to private storage | #3, #4 | Revert bucket/public policies |
| 13 | `20261203000001_admissions_system.sql` | Admissions (candidates, apps, docs) — 6 tables | #3, #4 | Forward-fix: revoke policies, drop FKs. Rollback: DROP TABLE admissions |

**Pre-approved exceptions (2026-12-02):** `20261201000000_lmd_foundation.sql` and `20261203000001_admissions_system.sql` may be applied with Production execution plan and human review.

### Reconciliation Methodology (Replaces Previous Action Plan)

**Phase 0 — Preconditions (MANDATORY, no exceptions):**
- [ ] **Verified backup**: Production database dump completed, integrity checked, stored off-site
- [ ] **Human authorization**: Maintainer explicitly authorizes each migration step in writing
- [ ] **Network access**: IPv4 connection to Production Supabase confirmed (current limitation)
- [ ] **Rollback/forward-fix plans**: Documented per migration (not just DROP TABLE)
- [ ] **Data compatibility**: Verified for each migration — no data loss, no constraint violations
- [ ] **Object existence verification**: For markers, confirm actual tables/columns/indexes exist with correct structure BEFORE applying

**Phase 1 — Object Inventory & Diff (Read-Only):**
- Query `supabase_migrations.schema_migrations` for remote history
- Query `information_schema` for all objects (tables, columns, constraints, indexes, RLS, functions, triggers)
- Compare object-by-object with local migration DDL
- Document every divergence with evidence

**Phase 2 — Marker Application (Conditional):**
- ONLY after Phase 1 confirms objects exist with correct structure
- Apply 5 marker migrations to reconcile history
- Verify `supabase migration list --remote` reflects all

**Phase 3 — Critical Migrations (Requires Authorization):**
- Execute in dependency order with validation between each step
- Priority: #9 (RLS bypass) → #8 (ACL) → #3-4 (multi-school) → #10, #13 (pre-approved)
- Document each step: timestamp, SQL executed, verification result

**Phase 4 — Post-Migration Verification:**
- Re-run object inventory
- Execute security test suites against Production
- Verify all invariants (tenant isolation, financial confidentiality, least privilege)
- Team lead sign-off

---

*Inventory generated on 2026-12-02. Updated 2026-12-03 by Mission Master (full doc sync + read-only Production audit). Update statuses as work progresses.*