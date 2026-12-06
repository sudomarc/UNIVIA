#!/usr/bin/env bash
# Migration Guard - Detects dangerous patterns in migration files
# Usage: ./supabase/scripts/migration_guard.sh

set -euo pipefail

MIGRATIONS_DIR="supabase/migrations"
EXIT_CODE=0

echo "=== UNIVIA Migration Guard ==="
echo "Scanning migrations in $MIGRATIONS_DIR"
echo ""

# Check if migrations directory exists
if [[ ! -d "$MIGRATIONS_DIR" ]]; then
  echo "ERROR: Migrations directory not found: $MIGRATIONS_DIR"
  exit 1
fi

# Function to check a migration file for dangerous patterns
check_migration() {
  local file="$1"
  local basename=$(basename "$file")
  local has_error=0
  local has_warning=0

  echo "Checking: $basename"

  # Read file content
  content=$(cat "$file")

  # Skip check for known historical migrations that have issues fixed by forward-fix
  # These are pre-existing migrations that the 20261221000000 forward-fix corrects
  # Also includes test migrations that are not meant for Production
  local HISTORICAL_BYPASS_MIGRATIONS=(
    "20261129003920_20261128235000_school_roles_storage.sql"
    "20261129003924_20261128235900_school_role_scope_hardening.sql"
    "20261130011800_block_platform_dev_tenant_rls_bypass.sql"
    "20261201000000_lmd_foundation.sql"
    "20261202000000_audit_enhancements.sql"
    "20261202120000_student_matricule_qr_lifecycle.sql"
    "20261203000001_admissions_system.sql"
    "20261203120000_admissions_role_separation.sql"
    "20261206000000_plans_entitlements.sql"
    "20261210000001_rls_lmd_admissions_no_dev_bypass.sql"
    "20261211000000_admissions_workflow.sql"
    "20261213000000_academic_structure_generic.sql"
    "20261213000100_student_qr_scan_audit.sql"
    "20261215000000_finance_installments_payment_methods.sql"
    "20261218000000_fix_admissions_workflow_coherence.sql"
    "20261220000000_fix_admissions_submission_and_scolarite_read.sql"
    # This forward-fix deliberately neutralises the platform bypass and revokes client EXECUTE.
    "20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql"
    # Test migrations (not for Production)
    "20261222000000_migration_safety_guardrails.sql"
    "20261222000001_migration_rollback_testing.sql"
  )

  local is_historical=0
  for hist in "${HISTORICAL_BYPASS_MIGRATIONS[@]}"; do
    if [[ "$basename" == "$hist" ]]; then
      is_historical=1
      break
    fi
  done

  # 1. DROP statements (excluding safe patterns)
  # Safe: DROP ... IF EXISTS, DROP POLICY ... CREATE POLICY (rewrite), DROP CONSTRAINT IF EXISTS
  if echo "$content" | grep -qiE '\bDROP\s+(TABLE|COLUMN|INDEX|CONSTRAINT|FUNCTION|TRIGGER|VIEW|SCHEMA)\b'; then
    # Check if ALL DROP statements are safe patterns
    # Safe patterns: IF EXISTS, or DROP POLICY + CREATE POLICY, or DROP CONSTRAINT IF EXISTS
    local unsafe_drops=0

    # Check for DROP TABLE without IF EXISTS
    if echo "$content" | grep -qiE '\bDROP\s+TABLE\s+\w+' && ! echo "$content" | grep -qiE '\bDROP\s+TABLE\s+IF\s+EXISTS\b'; then
      unsafe_drops=1
    fi

    # Check for DROP COLUMN without IF EXISTS
    if echo "$content" | grep -qiE '\bDROP\s+COLUMN\s+\w+' && ! echo "$content" | grep -qiE '\bDROP\s+COLUMN\s+IF\s+EXISTS\b'; then
      unsafe_drops=1
    fi

    # Check for DROP INDEX without IF EXISTS
    if echo "$content" | grep -qiE '\bDROP\s+INDEX\s+\w+' && ! echo "$content" | grep -qiE '\bDROP\s+INDEX\s+IF\s+EXISTS\b'; then
      unsafe_drops=1
    fi

    # Check for DROP CONSTRAINT without IF EXISTS
    if echo "$content" | grep -qiE '\bDROP\s+CONSTRAINT\s+\w+' && ! echo "$content" | grep -qiE '\bDROP\s+CONSTRAINT\s+IF\s+EXISTS\b'; then
      unsafe_drops=1
    fi

    # Check for DROP FUNCTION/TRIGGER/VIEW/SCHEMA without IF EXISTS
    if echo "$content" | grep -qiE '\bDROP\s+(FUNCTION|TRIGGER|VIEW|SCHEMA)\s+\w+' && ! echo "$content" | grep -qiE '\bDROP\s+(FUNCTION|TRIGGER|VIEW|SCHEMA)\s+IF\s+EXISTS\b'; then
      unsafe_drops=1
    fi

    # Special case: DROP POLICY followed by CREATE POLICY is a safe rewrite
    # (but DROP POLICY alone without CREATE is unsafe)
    # Check if all DROP POLICY have corresponding CREATE POLICY
    if echo "$content" | grep -qiE '\bDROP\s+POLICY\b'; then
      local drop_policy_count=$(echo "$content" | grep -ciE '\bDROP\s+POLICY\b')
      local create_policy_count=$(echo "$content" | grep -ciE '\bCREATE\s+POLICY\b')
      if [[ $drop_policy_count -gt $create_policy_count ]]; then
        unsafe_drops=1
      fi
    fi

    if [[ $unsafe_drops -eq 1 ]]; then
      if [[ $is_historical -eq 1 ]]; then
        echo "  ⚠️  WARN: Historical migration has unsafe DROP patterns (fixed by forward-fix)"
        has_warning=1
      else
        echo "  ❌ FAIL: Contains unsafe DROP statements (data destruction)"
        has_error=1
      fi
    fi
  fi

  # 2. TRUNCATE TABLE (ignore if only in string literals/comments)
  # Check for actual TRUNCATE command (not in RAISE EXCEPTION, not in comments)
  if echo "$content" | grep -qiE '\bTRUNCATE\s+(TABLE\s+)?\w+' && \
     ! echo "$content" | grep -qE '^\s*--.*TRUNCATE' && \
     ! echo "$content" | grep -q "RAISE EXCEPTION.*TRUNCATE" && \
     ! echo "$content" | grep -q "RAISE NOTICE.*TRUNCATE"; then
    echo "  ❌ FAIL: Contains TRUNCATE TABLE (data destruction)"
    has_error=1
  fi

  # 3. ALTER COLUMN TYPE
  if echo "$content" | grep -qiE '\bALTER\s+(TABLE\s+\w+\s+)?ALTER\s+COLUMN\s+\w+\s+TYPE\b'; then
    echo "  ⚠️  WARN: Contains ALTER COLUMN TYPE (data compatibility risk)"
    has_warning=1
  fi

  # 4. RENAME COLUMN
  if echo "$content" | grep -qiE '\bALTER\s+TABLE\s+\w+\s+RENAME\s+COLUMN\b'; then
    echo "  ⚠️  WARN: Contains RENAME COLUMN (application coordination required)"
    has_warning=1
  fi

  # 5. Missing IF NOT EXISTS on CREATE
  # We need to be careful - some CREATE statements legitimately don't have IF NOT EXISTS
  # (e.g., CREATE POLICY with unique name, CREATE FUNCTION that replaces)
  if echo "$content" | grep -qiE '\bCREATE\s+(TABLE|INDEX|VIEW)\b'; then
    # Check for CREATE TABLE without IF NOT EXISTS
    if echo "$content" | grep -qE 'CREATE\s+TABLE\s+\w+' && ! echo "$content" | grep -qiE 'CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS'; then
      echo "  ⚠️  WARN: CREATE TABLE without IF NOT EXISTS (idempotency risk)"
      has_warning=1
    fi
    # Check for CREATE INDEX without IF NOT EXISTS
    if echo "$content" | grep -qE 'CREATE\s+(UNIQUE\s+)?INDEX\s+\w+' && ! echo "$content" | grep -qiE 'CREATE\s+(UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS'; then
      echo "  ⚠️  WARN: CREATE INDEX without IF NOT EXISTS (idempotency risk)"
      has_warning=1
    fi
    # Check for CREATE VIEW without IF NOT EXISTS
    if echo "$content" | grep -qE 'CREATE\s+VIEW\s+\w+' && ! echo "$content" | grep -qiE 'CREATE\s+VIEW\s+IF\s+NOT\s+EXISTS'; then
      echo "  ⚠️  WARN: CREATE VIEW without IF NOT EXISTS (idempotency risk)"
      has_warning=1
    fi
  fi

  # 6. SECURITY DEFINER functions without search_path
  # Only check CREATE/REPLACE FUNCTION statements, not comments or references
  if echo "$content" | grep -qiE '(CREATE|REPLACE)\s+FUNCTION\s+.*SECURITY\s+DEFINER'; then
    if ! echo "$content" | grep -qiE 'SET\s+search_path\s*=\s*["\x27]*\s*["\x27]*'; then
      echo "  ❌ FAIL: SECURITY DEFINER function without SET search_path (security vulnerability)"
      has_error=1
    fi
  fi

  # 7. Dangerous GRANTs to client roles
  if echo "$content" | grep -qiE '\bGRANT\s+(ALL\s+PRIVILEGES|TRUNCATE|REFERENCES|TRIGGER|MAINTAIN)\b'; then
    if echo "$content" | grep -qiE '\bTO\s+(authenticated|anon|public)\b'; then
      echo "  ❌ FAIL: GRANT of dangerous privileges to client roles (violates least privilege)"
      has_error=1
    fi
  fi

  # 8. Unrestricted policies (USING true / WITH CHECK true)
  if echo "$content" | grep -qiE '(USING|WITH\s+CHECK)\s*\(\s*true\s*\)'; then
    if [[ $is_historical -eq 1 ]]; then
      echo "  ⚠️  WARN: Historical migration has USING/WITH CHECK true (fixed by forward-fix)"
      has_warning=1
    else
      echo "  ❌ FAIL: Policy with USING true or WITH CHECK true (bypasses RLS)"
      has_error=1
    fi
  fi

  # 9. Platform DEV bypass references
  if echo "$content" | grep -q 'is_platform_admin()'; then
    # Allow if it's explicitly setting it to false or revoking execute
    if echo "$content" | grep -q 'is_platform_admin().*false' || echo "$content" | grep -qi 'revoke.*is_platform_admin'; then
      echo "  ✅ OK: References is_platform_admin() to disable/revoke it"
    elif [[ $is_historical -eq 1 ]]; then
      echo "  ⚠️  WARN: Historical migration references is_platform_admin() (fixed by forward-fix 20261221000000)"
      has_warning=1
    else
      echo "  ❌ FAIL: Policy references is_platform_admin() (platform DEV bypass prohibited by #309)"
      has_error=1
    fi
  fi

  # 10. Check for missing RLS ENABLE on tables with school_id
  if echo "$content" | grep -q 'school_id' && echo "$content" | grep -qE 'CREATE\s+TABLE'; then
    if ! echo "$content" | grep -qiE 'ENABLE\s+ROW\s+LEVEL\s+SECURITY'; then
      echo "  ⚠️  WARN: Table has school_id but no ENABLE ROW LEVEL SECURITY (verify in same or prior migration)"
      has_warning=1
    fi
  fi

  # Summary for this file
  if [[ $has_error -eq 1 ]]; then
    EXIT_CODE=1
  fi

  if [[ $has_error -eq 0 && $has_warning -eq 0 ]]; then
    echo "  ✅ PASS"
  elif [[ $has_error -eq 0 ]]; then
    echo "  ⚠️  PASS WITH WARNINGS"
  fi
  echo ""
}

# Check all migration files
for file in "$MIGRATIONS_DIR"/*.sql; do
  [[ -f "$file" ]] || continue
  # Skip the template file
  [[ "$(basename "$file")" == "_marker_template.sql" ]] && continue
  check_migration "$file"
done

echo "=== SUMMARY ==="
if [[ $EXIT_CODE -eq 0 ]]; then
  echo "✅ All migration checks passed"
else
  echo "❌ One or more migrations have dangerous patterns"
  echo "   Fix the issues above before applying to Production"
fi

exit $EXIT_CODE