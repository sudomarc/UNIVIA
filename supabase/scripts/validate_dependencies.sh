#!/usr/bin/env bash
# Migration Dependency Validator
# Usage: ./supabase/scripts/validate_dependencies.sh

set -euo pipefail

MIGRATIONS_DIR="supabase/migrations"

echo "=== UNIVIA Migration Dependency Validation ==="
echo "Scanning migrations in $MIGRATIONS_DIR"
echo ""

# Check if migrations directory exists
if [[ ! -d "$MIGRATIONS_DIR" ]]; then
  echo "ERROR: Migrations directory not found: $MIGRATIONS_DIR"
  exit 1
fi

# Extract migration info: timestamp, filename, creates (tables), references (tables/functions)
# Output format: timestamp|filename|creates|references
extract_migration_info() {
  local file="$1"
  local basename=$(basename "$file" .sql)
  local timestamp=""

  # Extract timestamp from filename (14 digits at start)
  if [[ "$basename" =~ ^([0-9]{14})_ ]]; then
    timestamp="${BASH_REMATCH[1]}"
  elif [[ "$basename" =~ ^([0-9]{4}-[0-9]{2}-[0-9]{2})_ ]]; then
    # Legacy format - convert to sortable
    timestamp=$(echo "${BASH_REMATCH[1]}" | tr -d '-')'000000'
  else
    timestamp="00000000000000"
  fi

  # Extract CREATE TABLE names using awk
  local creates=$(grep -iE "CREATE\s+TABLE" "$file" 2>/dev/null | \
    awk '{
      for(i=1;i<=NF;i++) {
        if($i=="TABLE") {
          # Next token might be "IF" or table name
          if($(i+1)=="IF") {
            print $(i+3)
          } else {
            print $(i+1)
          }
          break
        }
      }
    }' | sed 's/[^a-zA-Z0-9_].*$//' | sort -u | tr '\n' ',' | sed 's/,$//')

  # Extract FOREIGN KEY references
  local fk_refs=$(grep -iE 'REFERENCES\s+(\w+)' "$file" 2>/dev/null | \
    sed -E 's/.*REFERENCES\s+([a-zA-Z_][a-zA-Z0-9_]*).*/\1/' | sort -u | tr '\n' ',' | sed 's/,$//')

  # Extract policy ON table references
  local policy_refs=$(grep -iE 'CREATE\s+POLICY\s+.*\s+ON\s+(\w+)' "$file" 2>/dev/null | \
    sed -E 's/.*\s+ON\s+([a-zA-Z_][a-zA-Z0-9_]*).*/\1/' | sort -u | tr '\n' ',' | sed 's/,$//')

  # Extract function references (private.xxx())
  local func_refs=$(grep -oE 'private\.[a-z_]+\(\)' "$file" 2>/dev/null | \
    sed 's/private\.//g' | sed 's/()//g' | sort -u | tr '\n' ',' | sed 's/,$//')

  # Combine all references
  local all_refs=""
  for ref in "$fk_refs" "$policy_refs" "$func_refs"; do
    if [[ -n "$ref" ]]; then
      if [[ -n "$all_refs" ]]; then
        all_refs="$all_refs,$ref"
      else
        all_refs="$ref"
      fi
    fi
  done

  # Deduplicate references
  all_refs=$(echo "$all_refs" | tr ',' '\n' | sort -u | tr '\n' ',' | sed 's/,$//')

  echo "$timestamp|$basename|$creates|$all_refs"
}

# Build migration database
declare -A MIGRATION_CREATES
declare -A MIGRATION_REFS
declare -A MIGRATION_TIMESTAMP
declare -A MIGRATION_NAME
MIGRATION_ORDER=()

for file in "$MIGRATIONS_DIR"/*.sql; do
  [[ -f "$file" ]] || continue
  [[ "$(basename "$file")" == "_marker_template.sql" ]] && continue

  info=$(extract_migration_info "$file")
  timestamp=$(echo "$info" | cut -d'|' -f1)
  name=$(echo "$info" | cut -d'|' -f2)
  creates=$(echo "$info" | cut -d'|' -f3)
  refs=$(echo "$info" | cut -d'|' -f4)

  MIGRATION_TIMESTAMP["$name"]="$timestamp"
  MIGRATION_NAME["$timestamp"]="$name"
  MIGRATION_CREATES["$name"]="$creates"
  MIGRATION_REFS["$name"]="$refs"
  MIGRATION_ORDER+=("$timestamp")
done

# Sort by timestamp (legacy first due to 000000 suffix)
IFS=$'\n' MIGRATION_ORDER=($(sort <<<"${MIGRATION_ORDER[*]}"))
unset IFS

echo "Found ${#MIGRATION_ORDER[@]} migrations"
echo ""

# Build reverse lookup: what creates each table
declare -A TABLE_CREATOR
for name in "${!MIGRATION_CREATES[@]}"; do
  creates="${MIGRATION_CREATES[$name]}"
  if [[ -n "$creates" ]]; then
    IFS=',' read -ra TABLES <<< "$creates"
    for table in "${TABLES[@]}"; do
      TABLE_CREATOR["$table"]="$name"
    done
  fi
done

echo "=== DEPENDENCY ANALYSIS ==="
echo ""

VIOLATIONS=0
WARNINGS=0

# Check each migration's references are satisfied by prior migrations
for ts in "${MIGRATION_ORDER[@]}"; do
  name="${MIGRATION_NAME[$ts]}"
  refs="${MIGRATION_REFS[$name]}"

  if [[ -z "$refs" ]]; then
    continue
  fi

  IFS=',' read -ra REF_TABLES <<< "$refs"
  for ref_table in "${REF_TABLES[@]}"; do
    [[ -z "$ref_table" ]] && continue

    # Check if this reference is a function (not a table)
    if [[ "$ref_table" =~ ^(is_platform_admin|current_school_id|current_school_role|current_teacher_id|has_school_capability)$ ]]; then
      # Function reference - check if function creator is before current
      func_creator="${TABLE_CREATOR[$ref_table]:-}"
      if [[ -n "$func_creator" && "$func_creator" != "$name" ]]; then
        func_ts="${MIGRATION_TIMESTAMP[$func_creator]}"
        if [[ "$func_ts" > "$ts" ]]; then
          echo "⚠️  WARNING: $name references function $ref_table created by $func_creator (later timestamp)"
          WARNINGS=$((WARNINGS + 1))
        fi
      fi
      continue
    fi

    # Table reference - check if table creator is before current
    creator="${TABLE_CREATOR[$ref_table]:-}"
    if [[ -n "$creator" && "$creator" != "$name" ]]; then
      creator_ts="${MIGRATION_TIMESTAMP[$creator]}"
      if [[ "$creator_ts" > "$ts" ]]; then
        echo "❌ VIOLATION: $name (ts=$ts) references $ref_table created by $creator (ts=$creator_ts - LATER)"
        VIOLATIONS=$((VIOLATIONS + 1))
      fi
    else
      # Table not created by any migration in our list
      # Could be created by legacy migration or external
      echo "⚠️  WARNING: $name references $ref_table (no creator found in migration set - may be legacy/external)"
      WARNINGS=$((WARNINGS + 1))
    fi
  done
done

echo ""
echo "=== TOPOLOGICAL ORDER (dependency-respecting) ==="

# Simple topological sort: repeatedly pick migrations whose refs are all satisfied
REMAINING=("${MIGRATION_ORDER[@]}")
TOPO_ORDER=()
SATISFIED=()

while [[ ${#REMAINING[@]} -gt 0 ]]; do
  PROGRESS=0
  NEW_REMAINING=()

  for ts in "${REMAINING[@]}"; do
    name="${MIGRATION_NAME[$ts]}"
    refs="${MIGRATION_REFS[$name]}"

    ALL_SATISFIED=1
    if [[ -n "$refs" ]]; then
      IFS=',' read -ra REF_TABLES <<< "$refs"
      for ref_table in "${REF_TABLES[@]}"; do
        [[ -z "$ref_table" ]] && continue
        # Skip function refs for topo sort
        if [[ "$ref_table" =~ ^(is_platform_admin|current_school_id|current_school_role|current_teacher_id|has_school_capability)$ ]]; then
          continue
        fi
        creator="${TABLE_CREATOR[$ref_table]:-}"
        if [[ -n "$creator" && "$creator" != "$name" ]]; then
          # Check if creator is in SATISFIED
          CREATOR_SATISFIED=0
          for s in "${SATISFIED[@]}"; do
            if [[ "$s" == "$creator" ]]; then
              CREATOR_SATISFIED=1
              break
            fi
          done
          if [[ $CREATOR_SATISFIED -eq 0 ]]; then
            ALL_SATISFIED=0
            break
          fi
        fi
      done
    fi

    if [[ $ALL_SATISFIED -eq 1 ]]; then
      TOPO_ORDER+=("$ts")
      SATISFIED+=("$name")
      PROGRESS=1
    else
      NEW_REMAINING+=("$ts")
    fi
  done

  if [[ $PROGRESS -eq 0 ]]; then
    echo "❌ CYCLE DETECTED! Remaining migrations cannot be ordered:"
    for ts in "${REMAINING[@]}"; do
      name="${MIGRATION_NAME[$ts]}"
      refs="${MIGRATION_REFS[$name]}"
      echo "   $name (ts=$ts) refs: $refs"
    done
    VIOLATIONS=$((VIOLATIONS + 1))
    break
  fi

  REMAINING=("${NEW_REMAINING[@]}")
done

# Print topo order
for ts in "${TOPO_ORDER[@]}"; do
  name="${MIGRATION_NAME[$ts]}"
  echo "  $ts  $name"
done

echo ""
echo "=== CURRENT TIMESTAMP ORDER ==="
for ts in "${MIGRATION_ORDER[@]}"; do
  name="${MIGRATION_NAME[$ts]}"
  echo "  $ts  $name"
done

echo ""
echo "=== SUMMARY ==="
echo "Violations (dependency order): $VIOLATIONS"
echo "Warnings (external refs, function order): $WARNINGS"

if [[ $VIOLATIONS -gt 0 ]]; then
  echo "❌ Dependency validation FAILED"
  exit 1
else
  echo "✅ Dependency validation PASSED"
  exit 0
fi