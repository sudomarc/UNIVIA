-- Migration Guard Script
-- Purpose: Detect dangerous migration patterns before they are applied
-- Run with: psql -h <host> -U <user> -d <db> -v ON_ERROR_STOP=1 -f supabase/scripts/migration_guard.sql
-- This is a READ-ONLY analysis script - it parses migration files from the filesystem

\echo '=== UNIVIA Migration Guard Analysis ==='
\echo 'This script analyzes local migration files for dangerous patterns.'
\echo 'Run this script from the repository root.'
\echo ''

-- Note: This SQL script provides the query patterns.
-- The actual file parsing is done by the shell wrapper (migration_guard.sh)
-- This file documents the patterns to detect.

\echo '=== DANGEROUS PATTERNS TO DETECT ==='

\echo ''
\echo '1. DROP TABLE / DROP COLUMN / DROP INDEX / DROP CONSTRAINT'
\echo '   Pattern: DROP (TABLE|COLUMN|INDEX|CONSTRAINT|POLICY|FUNCTION|TRIGGER|VIEW|SCHEMA)'
\echo '   Action: FAIL - Requires explicit approval and rollback plan'

\echo ''
\echo '2. TRUNCATE TABLE'
\echo '   Pattern: TRUNCATE (TABLE )?'
\echo '   Action: FAIL - Data destruction, requires explicit approval'

\echo ''
\echo '3. ALTER COLUMN TYPE (data loss risk)'
\echo '   Pattern: ALTER (TABLE|COLUMN) .* TYPE'
\echo '   Action: WARN - Requires data compatibility verification'

\echo ''
\echo '4. RENAME COLUMN (breaks application code)'
\echo '   Pattern: ALTER TABLE .* RENAME COLUMN'
\echo '   Action: WARN - Requires application deployment coordination'

\echo ''
\echo '5. Missing IF NOT EXISTS / IF EXISTS guards'
\echo '   Pattern: CREATE (TABLE|INDEX|FUNCTION|POLICY|TRIGGER|VIEW) without IF NOT EXISTS'
\echo '   Pattern: DROP (TABLE|INDEX|FUNCTION|POLICY|TRIGGER|VIEW) without IF EXISTS'
\echo '   Action: WARN - Idempotency issue'

\echo ''
\echo '6. SECURITY DEFINER functions without search_path'
\echo '   Pattern: CREATE OR REPLACE FUNCTION .* SECURITY DEFINER without SET search_path'
\echo '   Action: FAIL - Security vulnerability (CVE-2024-XXXX class)'

\echo ''
\echo '7. GRANT ALL PRIVILEGES / GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN'
\echo '   Pattern: GRANT (ALL|TRUNCATE|REFERENCES|TRIGGER|MAINTAIN) ON .* TO (authenticated|anon|public)'
\echo '   Action: FAIL - Violates least privilege principle'

\echo ''
\echo '8. Policies with USING true / WITH CHECK true (unrestricted)'
\echo '   Pattern: (USING|WITH CHECK) \( *true *\)'
\echo '   Action: FAIL - Bypasses RLS'

\echo ''
\echo '9. Policies referencing private.is_platform_admin()'
\echo '   Pattern: private\.is_platform_admin\(\)'
\echo '   Action: FAIL - Platform DEV bypass prohibited (issue #309)'

\echo ''
\echo '10. Missing RLS ENABLE on tenant tables'
\echo '    Pattern: CREATE TABLE with tenant scope (has school_id) without ALTER TABLE ... ENABLE ROW LEVEL SECURITY'
\echo '    Action: FAIL - Data isolation violation'

\echo ''
\echo '=== SAFE PATTERNS (explicitly allowed) ==='

\echo ''
\echo '- CREATE TABLE with proper RLS'
\echo '- CREATE INDEX with IF NOT EXISTS'
\echo '- CREATE POLICY with proper tenant scoping'
\echo '- ALTER TABLE ADD COLUMN with proper defaults'
\echo '- ALTER TABLE ALTER COLUMN SET DEFAULT'
\echo '- CREATE FUNCTION with SECURITY DEFINER and SET search_path = \"\"'
\echo '- REVOKE dangerous privileges'
\echo '- ALTER DEFAULT PRIVILEGES to restrict future grants'

\echo ''
\echo '=== USAGE ==='

\echo ''
\echo 'Run the shell wrapper:'
\echo '  ./supabase/scripts/migration_guard.sh'
\echo ''
\echo 'The shell wrapper parses each migration file and runs these pattern checks.'
\echo 'It will output PASS/FAIL/WARN for each migration file.'