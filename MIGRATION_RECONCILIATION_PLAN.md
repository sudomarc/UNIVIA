# UNIVIA — Migration Reconciliation Plan

**Mission Master Update: 2026-12-03** — Complete rewrite replacing previous plan. Old procedures marked **HISTORICAL / NON-EXECUTABLE**.

---

## Executive Summary

**Local migrations:** 38 files (33 timestamped `YYYYMMDDHHMMSS_*.sql` + 5 legacy `YYYY-MM-DD_*.sql`)
**Production applied:** 8 migrations only (per `supabase_migrations.schema_migrations`)
**Gap:** 30 migrations absent from remote history

**Critical finding:** The previous plan's "marker migrations" (SELECT 1;) are **dangerous if applied without prior object verification**. They claim tables exist without PROOF. This plan mandates object-by-object diff BEFORE any marker application.

---

## 1. Inventory of Local Migrations

### Legacy Format (4 files)

| File | Creates/Modifies | Key DDL |
|------|-----------------|---------|
| `2026-11-15_classes_niveaux_option_departement.sql` | `classes` + columns: `niveau`, `option`, `departement` + check constraints + index | `ALTER TABLE classes ADD COLUMN...` |
| `2026-11-16_depenses.sql` | `expenses` table + RLS + policies | `CREATE TABLE expenses...; ALTER TABLE... ENABLE ROW LEVEL SECURITY; CREATE POLICY...` |
| `2026-11-16_frais_scolarite.sql` | `fees` + `payments` tables + RLS + policies + indexes | `CREATE TABLE fees...; CREATE TABLE payments...; CREATE POLICY...` |
| `2026-11-24_student_photo_url.sql` | `students.photo_url` column | `ALTER TABLE students ADD COLUMN photo_url text;` |

### Timestamped Migrations (29 files)

| # | File | Creates/Modifies | Risk |
|---|------|-----------------|------|
| 1 | `20261124133350_restore_student_profile_demo_photos.sql` | `students` data only | LOW (data) |
| 2 | `20261124134547_use_public_student_photo_assets.sql` | `students` data only | LOW (data) |
| 3 | `2026-11-24_student_photos_storage.sql` | Storage bucket + policies | MEDIUM (Storage) |
| 4 | `20261125020535_academic_management_dev_roles.sql` | Core table enhancements (archived_at, is_demo, prenom, email, telephone, enseignant, statut, source) | MEDIUM (ALTER TABLE on 4 tables) |
| 5 | `20261128221000_teacher_management.sql` | `teachers`, `teacher_activities`, `teacher_payrolls`, FK on `courses` + triggers + RLS | HIGH (new tables + FK) |
| 6 | `20261129003915_multi_school_foundation.sql` | `schools`, `school_memberships` + `school_id` on ALL core tables + FKs + RLS | **CRITICAL** (alters ALL tables) |
| 7 | `20261129003920_school_roles_storage.sql` | RLS policies for all core tables + `teacher_id` on `school_memberships` + bucket | HIGH (RLS + Storage) |
| 8 | `20261129003924_school_role_scope_hardening.sql` | RLS policies hardening | MEDIUM (policy changes) |
| 9 | `20261129003929_school_schedule_conflict_scope.sql` | Functions/triggers for schedule conflicts | MEDIUM (functions) |
| 10 | `20261129003933_harden_legacy_upsert_search_path.sql` | Function search_path hardening | LOW (functions) |
| 11 | `20261130010500_restrict_public_table_acl_defaults.sql` | Revoke default privileges (TRUNCATE, REFERENCES, TRIGGER) | **HIGH** (security) |
| 12 | `20261130011800_block_platform_dev_tenant_rls_bypass.sql` | Remove `is_platform_admin()` from tenant RLS policies | **CRITICAL** (security) |
| 13 | `20261130090000_teacher_class_attendance.sql` | Columns on `courses`, `teacher_activities` + triggers | MEDIUM |
| 14 | `20261201000000_lmd_foundation.sql` | 8 LMD tables: `academic_years`, `semesters`, `faculties`, `departments`, `lmd_levels`, `programs`, `curriculum_versions`, `ues` + indexes | **HIGH** (new tables, pre-approved) |
| 15 | `20261201130000_temporary_support_access.sql` | Support system: `support_requests`, `support_approvals`, `support_grants`, `support_audit_events` + RLS | MEDIUM |
| 16 | `20261201225000_repair_classes_timestamps.sql` | `classes` created_at/updated_at | LOW |
| 17 | `20261202000000_audit_enhancements.sql` | `audit_logs` columns + indexes + RLS | MEDIUM |
| 18 | `20261202120000_student_matricule_qr_lifecycle.sql` | `students` + `student_matricule_counters` + `student_qr_token_history` + trigger | MEDIUM |
| 19 | `20261202130000_academic_rules_program_scope.sql` | `academic_rules` + validation trigger | MEDIUM |
| 20 | `20261203000000_student_photos_private_storage.sql` | Storage policies for private photos | MEDIUM (Storage) |
| 21 | `20261203000001_admissions_system.sql` | 6 admissions tables + indexes | **HIGH** (pre-approved) |
| 22 | `20261203000002_candidate_password_hash_deprecation.sql` | `candidates.password_hash` nullable | LOW |
| 23 | `20261205000000_school_settings_localization.sql` | `school_settings` + RLS + trigger | MEDIUM |
| 24 | `20261206000000_plans_entitlements.sql` | 7 SaaS tables + indexes | HIGH |
| 25 | `20261207000000_notifications_event_log.sql` | 6 notification tables + indexes | HIGH |
| 26 | `20261208000000_harden_school_settings_localization.sql` | `school_settings` NOT NULL + defaults | LOW |
| 27 | `20261208090000_support_incident_register.sql` | 4 support tables + RLS + triggers | MEDIUM |
| 28 | `20261209000000_support_notifications_hardening.sql` | Notifications integration hardening | LOW |
| 29 | `20261210000000_finance_accountant_only_rls.sql` | RLS policies: payments/expenses → accountant only | **CRITICAL** (security) |

### Marker Migrations (5 files — NO DDL)

| File | References | Purpose |
|------|------------|---------|
| `20261204000001_marker_classes_v2.sql` | Legacy #1 | Classes v2 structure |
| `20261204000002_marker_fees_payments.sql` | Legacy #3 | Fees & payments tables |
| `20261204000003_marker_expenses.sql` | Legacy #2 | Expenses table |
| `20261204000004_marker_student_photos.sql` | Legacy #4 + restore migrations | Student photo URL + demo data |
| `20261204000005_marker_academic_roles.sql` | Timestamped #4 | Dev roles + audit logs |

---

## 2. Inventory of Remote Migrations (Production)

**To be populated by read-only query:**
```sql
SELECT version, name, executed_at FROM supabase_migrations.schema_migrations ORDER BY version;
```

**Known from audit (2026-12-03):** Only 8 entries exist. Exact versions to be documented after query execution.

---

## 3. Object-by-Object Comparison (Required Before Any Action)

**Methodology:** For each local migration, extract DDL objects and compare with Production `information_schema` / `pg_catalog`.

### Required Queries (Read-Only)

```sql
-- Tables & columns
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns WHERE table_schema = 'public';

-- Constraints
SELECT tc.table_name, tc.constraint_name, tc.constraint_type, 
       kcu.column_name, ccu.table_name AS ref_table, ccu.column_name AS ref_column
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
LEFT JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name = ccu.constraint_name
WHERE tc.table_schema = 'public';

-- Indexes
SELECT indexname, tablename, indexdef FROM pg_indexes WHERE schemaname = 'public';

-- RLS Policies
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public';

-- Functions
SELECT n.nspname, p.proname, pg_get_functiondef(p.oid)
FROM pg_proc p JOIN pg_namespace n ON p.pronamespace = n.oid
WHERE n.nspname = 'public';

-- Triggers
SELECT trigger_name, event_object_table, action_statement, action_timing, event_manipulation
FROM information_schema.triggers WHERE trigger_schema = 'public';

-- Storage buckets & policies
SELECT * FROM storage.buckets;
SELECT * FROM storage.policies;
```

**Output:** Comparison matrix per table showing: Local DDL vs Production Actual vs Divergence Status (MATCH / MISSING / DIVERGENT / EXTRA_IN_PROD)

---

## 4. Divergence Detection & Evidence

**Template for each divergence:**

| Object | Local Definition | Production State | Evidence | Risk | Action |
|--------|------------------|------------------|----------|------|--------|
| e.g. `students.matricule` | Added by `20261202120000` | MISSING | `information_schema.columns` query | P1 — matricule required for QR | Apply migration after backup |
| e.g. `payments` RLS | Accountant-only by `20261210000000` | DIVERGENT — allows director/admin | `pg_policies` query | P0 — financial confidentiality | Apply migration #29 |

---

## 5. Dependency Graph & Execution Order

```
Base Schema (pre-migrations)
    │
    ├─► Legacy #1-4 (2026-11-15 to 2026-11-24)
    │     classes, expenses, fees/payments, student photos
    │
    ├─► #4 academic_management_dev_roles (core table enhancements)
    │
    ├─► #5 teacher_management (teachers + FK on courses) 
    │
    └─► #6 multi_school_foundation ──────────────────────────────┐
          Adds school_id + FKs + RLS to ALL core tables          │
                                                                 │
          ├─► #7 school_roles_storage (RLS policies + bucket)    │
          │         │                                             │
          │         ├─► #8 role_scope_hardening                   │
          │         ├─► #9 schedule_conflict_scope                │
          │         ├─► #11 restrict_public_acl (privileges)      │
          │         ├─► #12 block_platform_dev_bypass  ★ P0 SECURITY
          │         ├─► #13 teacher_class_attendance              │
          │         ├─► #17 audit_enhancements                    │
          │         ├─► #18 student_matricule_qr                  │
          │         ├─► #19 academic_rules (needs #14)            │
          │         ├─► #15 temporary_support_access              │
          │         ├─► #20 student_photos_private_storage        │
          │         ├─► #21 admissions_system  ★ PRE-APPROVED     │
          │         ├─► #23 school_settings_localization          │
          │         │         └─► #26 harden_school_settings      │
          │         ├─► #24 plans_entitlements                    │
          │         ├─► #25 notifications_event_log               │
          │         ├─► #27 support_incident_register             │
          │         │         └─► #28 support_notifications       │
          │         └─► #29 finance_accountant_only_rls  ★ P0 SECURITY
          │
          └─► #14 lmd_foundation ────────────────► #19 academic_rules  ★ PRE-APPROVED
```

**Execution Priority (Security First):**
1. **#12** — Block Platform DEV RLS bypass (tenant isolation)
2. **#11** — Restrict authenticated privileges (least privilege)
3. **#29** — Finance accountant-only RLS (financial confidentiality)
4. **#6-7** — Multi-school foundation + RLS (tenant isolation base)
5. **#14** — LMD foundation (pre-approved)
6. **#21** — Admissions system (pre-approved)
7. Remaining per authorization

---

## 6. Preconditions (MANDATORY — No Exceptions)

| Precondition | Verification Method | Status |
|-------------|---------------------|--------|
| **Verified backup** | `pg_dump` completed, checksum validated, stored off-site (S3/other region) | ❌ NOT DONE |
| **Human authorization** | Written approval per migration step from maintainer | ❌ NOT DONE |
| **Network access** | IPv4 connectivity to `db.hdfefhltqyxiqnuruhlp.supabase.co:5432` confirmed | ⚠️ LIMITED |
| **Rollback/forward-fix plans** | Documented per migration (see Section 7) | ✅ DOCUMENTED |
| **Data compatibility** | Verified per migration — no constraint violations, no data loss | ❌ PENDING |
| **Object verification for markers** | Phase 3 comparison confirms objects exist | ❌ PENDING |

---

## 7. Rollback / Forward-Fix Plans (Per Migration)

> **Principle:** Never use bare `DROP TABLE` as rollback if data exists. Prefer forward-fix (revert specific changes) over rollback.

| Migration | Forward-Fix (Preferred) | Rollback (Last Resort) |
|-----------|------------------------|------------------------|
| #4 `academic_management_dev_roles` | `ALTER TABLE ... DROP COLUMN archived_at, is_demo, ...; DISABLE TRIGGER...` | `DROP TABLE app_user_roles, audit_logs` (data loss!) |
| #5 `teacher_management` | `ALTER TABLE courses DROP CONSTRAINT...; REVOKE policies; DROP TRIGGERS` | `DROP TABLE teachers, teacher_activities, teacher_payrolls` |
| #6 `multi_school_foundation` | `ALTER TABLE ... DROP COLUMN school_id; DROP CONSTRAINT fks; REVOKE policies` | **HIGH RISK** — `DROP TABLE schools, school_memberships` + revert ALL `ALTER TABLE` |
| #7 `school_roles_storage` | `REVOKE policies; DROP POLICIES; DROP BUCKET school-documents` | Same |
| #11 `restrict_public_acl` | `GRANT TRUNCATE, REFERENCES, TRIGGER ON ... TO authenticated` (audit first!) | Same |
| #12 `block_platform_dev_bypass` | Re-add `OR private.is_platform_admin()` to affected policies | Same |
| #14 `lmd_foundation` | `DISABLE TRIGGERS; ALTER TABLE ... DROP COLUMN...; DROP TABLE lmd tables` | `DROP TABLE academic_years, semesters, faculties, departments, lmd_levels, programs, curriculum_versions, ues` |
| #21 `admissions_system` | `REVOKE policies; DROP CONSTRAINT fks; DROP TABLE admissions tables` | `DROP TABLE candidates, admission_programs, applications, application_documents, application_events, candidate_notifications` |
| #29 `finance_accountant_only_rls` | Re-create previous permissive policies | Re-create previous policies |

---

## 8. Phase 1 — Object Inventory & Diff (READ-ONLY)

**Goal:** Complete comparison matrix before ANY write operation.

**Steps:**
1. Execute read-only queries from Section 3 against Production
2. Parse local migration DDL into object catalog
3. Generate comparison matrix (automated + manual review)
4. Document every divergence with evidence
5. Classify each: MATCH / MISSING_IN_PROD / DIVERGENT / EXTRA_IN_PROD
6. **Only after this phase:** Proceed to marker application

**Deliverable:** `MIGRATION_DIFF_REPORT_2026-12-03.md` with full matrix.

---

## 9. Phase 2 — Marker Application (CONDITIONAL)

**Precondition:** Phase 1 confirms objects exist with correct structure.

**Markers to apply (5 files):**
1. `20261204000001_marker_classes_v2.sql` — after verifying `classes.{niveau,option,departement}`
2. `20261204000002_marker_fees_payments.sql` — after verifying `fees` + `payments` structure
3. `20261204000003_marker_expenses.sql` — after verifying `expenses` structure
4. `20261204000004_marker_student_photos.sql` — after verifying `students.photo_url` + demo data
5. `20261204000005_marker_academic_roles.sql` — after verifying `app_user_roles` + `audit_logs` + triggers

**Verification after each:**
```bash
supabase migration list --remote hdfefhltqyxiqnuruhlp
```

---

## 10. Phase 3 — Critical Migrations (AUTHORIZATION REQUIRED)

**Order per Section 5. Prerequisites per Section 6 MUST be satisfied.**

**Execution protocol per migration:**
```bash
# 1. Document current state
supabase migration list --remote hdfefhltqyxiqnuruhlp > /tmp/before_<migration>.txt

# 2. Execute in transaction
psql "postgresql://..." -v ON_ERROR_STOP=1 -f supabase/migrations/<migration>.sql

# 3. Verify
supabase migration list --remote hdfefhltqyxiqnuruhlp > /tmp/after_<migration>.txt
# Run object verification queries for affected tables

# 4. Run security test subset against Production (read-only)
# 5. Log: timestamp, migration, SQL executed, verification result, any anomalies
```

---

## 11. Post-Migration Verification

**Required checks after ALL migrations:**
- [ ] `supabase migration list --remote` shows all 38 local migrations
- [ ] Object inventory re-run: zero unexplained divergences
- [ ] Security test suites pass against Production:
  - Cross-tenant isolation (Issue #309)
  - Financial confidentiality (Issue #304)
  - Least privilege (Issue #308)
  - Auth configuration (Issue #315)
- [ ] All invariants verified:
  - User belongs to ONE school
  - School A never accesses School B data
  - Platform Super Admin has NO implicit business data access
  - Only Accounting accesses individual student financial details
- [ ] Team lead sign-off documented

---

## 12. Required Authorizations (Explicit List)

| Migration | Authorization Required | From |
|-----------|----------------------|------|
| All phases | Verified backup existence + integrity | Maintainer |
| Phase 2 (markers) | Confirmation objects verified | Maintainer |
| Phase 3 — #12, #11, #29 | Security-critical: explicit written approval | Maintainer |
| Phase 3 — #6, #7 | Schema-altering: explicit written approval | Maintainer |
| Phase 3 — #14, #21 | Pre-approved (2026-12-02) but requires execution plan | Maintainer |
| Phase 3 — remaining | Per-migration approval | Maintainer |

---

## 13. Historical / Non-Executable Procedures

> **The following procedures from the previous plan version are MARKED HISTORICAL AND MUST NOT BE EXECUTED:**

| Procedure | Reason |
|-----------|--------|
| "Apply 5 marker SELECT 1; migrations to reconcile existing tables" (without prior object verification) | **Dangerous** — claims existence without proof |
| "Rollback: DROP TABLE" for multi-table migrations (#6, #14, #21) | **Data loss** — forward-fix required instead |
| "Phase 2 - Critical Migrations: Apply migrations #1-2... Apply #9... Apply #3-4..." (without preconditions) | **Missing mandatory preconditions** |
| Any `db push`, `db reset`, `migration repair` on Production | **Prohibited** by mandate |
| Assuming marker validity because "table with same name exists" | **Invalid** — structure may differ |

---

## Overall Status

| Phase | Status | Next Action |
|-------|--------|-------------|
| Phase 0 — Preconditions | ❌ **NOT SATISFIED** | Complete backup, authorization, network |
| Phase 1 — Object Inventory & Diff | ❌ **NOT STARTED** | Execute read-only queries, generate diff report |
| Phase 2 — Marker Application | ⏳ **BLOCKED** | Wait for Phase 1 completion |
| Phase 3 — Critical Migrations | ⏳ **BLOCKED** | Wait for preconditions + Phase 2 |
| Phase 4 — Post-Verification | ⏳ **BLOCKED** | Wait for Phase 3 |

---

**Plan generated:** 2026-12-02  
**Plan rewritten:** 2026-12-03 by Mission Master (reconnaissance + doc sync)  
**Next update:** After Phase 1 diff report completion

*All claims supported by repository state and reconciliation analysis. No Production mutations performed during this mission.*