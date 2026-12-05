-- Dependency Validation Script
-- Purpose: Analyze migration dependencies and detect circular dependencies
-- This documents the approach; actual implementation is in validate_dependencies.sh

\echo '=== UNIVIA Migration Dependency Validation ==='

\echo ''
\echo '=== DEPENDENCY PATTERNS TO ANALYZE ==='

\echo ''
\echo '1. Explicit dependencies (CREATE TABLE references):'
\echo '   - CREATE TABLE ... REFERENCES other_table(column)'
\echo '   - FOREIGN KEY (...) REFERENCES other_table(column)'
\echo '   - This creates a hard dependency: other_table must exist first'

\echo ''
\echo '2. Implicit dependencies (policy/function references):'
\echo '   - Policies using private.current_school_id() require school_memberships table'
\echo '   - Policies using private.current_school_role() require school_memberships table'
\echo '   - Functions referencing tables require those tables to exist'

\echo ''
\echo '3. Schema/object dependencies:'
\echo '   - CREATE INDEX ON table_name requires table_name'
\echo '   - CREATE POLICY ON table_name requires table_name'
\echo '   - CREATE TRIGGER ON table_name requires table_name'
\echo '   - ALTER TABLE table_name requires table_name'

\echo ''
\echo '=== VALIDATION RULES ==='

\echo ''
\echo 'RULE 1: Timestamp order must respect dependencies'
\echo '  - If migration A creates table X'
\echo '  - And migration B creates FK to X or policy on X'
\echo '  - Then timestamp(A) < timestamp(B) must hold'

\echo ''
\echo 'RULE 2: No circular dependencies'
\echo '  - A -> B -> C -> A is forbidden'
\echo '  - Use dependency graph to detect cycles'

\echo ''
\echo 'RULE 3: Legacy migrations (old date format) run first'
\echo '  - 2026-11-15_*, 2026-11-16_* are earliest'
\echo '  - All timestamped migrations (20261124...) come after'

\echo ''
\echo 'RULE 4: Foundation tables before dependent tables'
\echo '  - schools, school_memberships before any table with school_id FK'
\echo '  - app_user_roles before policies using it'
\echo '  - private schema functions before policies using them'

\echo ''
\echo '=== KNOWN DEPENDENCY CHAIN (from docs) ==='

\echo ''
\echo 'Level 0 (Foundation - no deps):'
\echo '  - 2026-11-15_classes_niveaux_option_departement.sql (classes v2)'
\echo '  - 2026-11-16_depenses.sql (expenses)'
\echo '  - 2026-11-16_frais_scolarite.sql (fees, payments)'
\echo '  - 2026-11-24_student_photo_url.sql (students.photo_url)'
\echo '  - 2026-11-24_student_photos_storage.sql (student-photos bucket)'

\echo ''
\echo 'Level 1 (Auth/Roles foundation):'
\echo '  - 20261124133350_restore_student_profile_demo_photos.sql'
\echo '  - 20261124134547_use_public_student_photo_assets.sql'
\echo '  - 20261125020535_academic_management_dev_roles.sql (app_user_roles, audit_logs)'

\echo ''
\echo 'Level 2 (Teacher management):'
\echo '  - 20261128221000_teacher_management.sql (teachers, teacher_activities, teacher_payrolls) [deps: app_user_roles]'

\echo ''
\echo 'Level 3 (Multi-school foundation):'
\echo '  - 20261129003915_20261128233000_multi_school_foundation.sql (schools, school_memberships + legacy data) [deps: Level 1, 2]'

\echo ''
\echo 'Level 4 (RLS/Storage):'
\echo '  - 20261129003920_20261128235000_school_roles_storage.sql (RLS multi-school, school-documents bucket) [deps: Level 3]'
\echo '  - 20261129003924_20261128235900_school_role_scope_hardening.sql (cross-class constraints) [deps: Level 3, 4a]'
\echo '  - 20261129003929_20261128235930_school_schedule_conflict_scope.sql (conflict scope) [deps: Level 3, 4a]'
\echo '  - 20261129003933_20261129001000_harden_legacy_upsert_search_path.sql (search path) [deps: Level 1-4]'

\echo ''
\echo 'Level 5 (Security hardening):'
\echo '  - 20261130010500_restrict_public_table_acl_defaults.sql (ACL) [deps: Level 3, 4]'
\echo '  - 20261130011800_block_platform_dev_tenant_rls_bypass.sql (DEV bypass) [deps: Level 1, 3]'

\echo ''
\echo 'Level 6 (LMD/Admissions/Finance/Notifications - depend on Level 3+):'
\echo '  - 20261201000000_lmd_foundation.sql [deps: Level 3]'
\echo '  - 20261202000000_audit_enhancements.sql [deps: Level 1]'
\echo '  - 20261203000000_student_photos_private_storage.sql [deps: Level 3, 4]'
\echo '  - 20261203000001_admissions_system.sql [deps: Level 3, 4]'
\echo '  - 20261206000000_plans_entitlements.sql [deps: Level 3]'
\echo '  - 20261207000000_notifications_event_log.sql [deps: Level 3]'
\echo '  - 20261210000000_finance_accountant_only_rls.sql [deps: Level 3, 5b]'

\echo ''
\echo '=== AUTOMATED CHECK (run validate_dependencies.sh) ==='

\echo ''
\echo 'The shell wrapper will:'
\echo '  1. Parse all migration files for CREATE TABLE, CREATE INDEX, FOREIGN KEY,'
\echo '     CREATE POLICY, CREATE FUNCTION references'
\echo '  2. Build dependency graph'
\echo '  3. Check timestamp ordering'
\echo '  4. Detect cycles'
\echo '  5. Output topological order vs current order'