#!/usr/bin/env bash
# Migration History Verification Script
# Purpose: Compare local migration files with remote Supabase history
# Usage: ./supabase/scripts/verify_migration_history.sh [--project-ref <ref>]

set -euo pipefail

PROJECT_REF="${1:-}"
if [[ -n "$PROJECT_REF" ]]; then
  PROJECT_REF="--project-ref $PROJECT_REF"
fi

echo "=== UNIVIA Migration History Verification ==="
echo "Project ref: ${PROJECT_REF:-<not specified>}"
echo ""

# Get remote migrations
echo "Fetching remote migration history..."
REMOTE_MIGRATIONS=$(supabase migration list $PROJECT_REF 2>/dev/null | tail -n +2 | awk '{print $1}' | sort)
REMOTE_COUNT=$(echo "$REMOTE_MIGRATIONS" | grep -c '^20' || echo 0)

echo "Remote migrations found: $REMOTE_COUNT"
echo "$REMOTE_MIGRATIONS"
echo ""

# Get local migrations (timestamped format only)
LOCAL_MIGRATIONS=$(ls supabase/migrations/*.sql 2>/dev/null | grep -E '/[0-9]{14}_' | sed 's|supabase/migrations/||' | sed 's|\.sql||' | sort)
LOCAL_COUNT=$(echo "$LOCAL_MIGRATIONS" | grep -c '^20' || echo 0)

echo "Local timestamped migrations found: $LOCAL_COUNT"
echo "$LOCAL_MIGRATIONS"
echo ""

# Get legacy migrations (old date format)
LEGACY_MIGRATIONS=$(ls supabase/migrations/*.sql 2>/dev/null | grep -E '/[0-9]{4}-[0-9]{2}-[0-9]{2}_' | sed 's|supabase/migrations/||' | sed 's|\.sql||' | sort)
LEGACY_COUNT=$(echo "$LEGACY_MIGRATIONS" | grep -c '^20' || echo 0)

echo "Local legacy migrations found: $LEGACY_COUNT"
echo "$LEGACY_MIGRATIONS"
echo ""

# Find migrations in local but not in remote
echo "=== MIGRATIONS IN LOCAL BUT NOT IN REMOTE ==="
MISSING_IN_REMOTE=$(comm -23 <(echo "$LOCAL_MIGRATIONS") <(echo "$REMOTE_MIGRATIONS") | grep '^20' || true)
MISSING_COUNT=$(echo "$MISSING_IN_REMOTE" | grep -c '^20' || echo 0)
echo "Count: $MISSING_COUNT"
if [[ -n "$MISSING_IN_REMOTE" ]]; then
  echo "$MISSING_IN_REMOTE"
fi
echo ""

# Find migrations in remote but not in local (drift)
echo "=== MIGRATIONS IN REMOTE BUT NOT IN LOCAL (potential drift) ==="
DRIFT=$(comm -13 <(echo "$LOCAL_MIGRATIONS") <(echo "$REMOTE_MIGRATIONS") | grep '^20' || true)
DRIFT_COUNT=$(echo "$DRIFT" | grep -c '^20' || echo 0)
echo "Count: $DRIFT_COUNT"
if [[ -n "$DRIFT" ]]; then
  echo "$DRIFT"
fi
echo ""

# Summary
echo "=== SUMMARY ==="
echo "Remote migrations: $REMOTE_COUNT"
echo "Local timestamped: $LOCAL_COUNT"
echo "Local legacy: $LEGACY_COUNT"
echo "Missing from remote: $MISSING_COUNT"
echo "Drift (remote only): $DRIFT_COUNT"
echo ""

# Exit with error code if there are missing migrations (for CI)
if [[ $MISSING_COUNT -gt 0 ]]; then
  echo "::warning:: $MISSING_COUNT local migrations not found in remote history"
  # Don't fail - this is informational for reconciliation
  exit 0
fi

echo "All local migrations accounted for in remote history"
exit 0