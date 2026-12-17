import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * #325 — every foreign key flagged by the Supabase Performance advisor
 * (Production read-only finding, 2026-12-02) must have a covering index
 * somewhere in the migration chain, in FK column order. This is a static
 * chain check; the advisors must still be re-read after an authorised
 * Production deployment, which this test does not replace.
 */

const migrationsDir = join(process.cwd(), "supabase", "migrations");
const chain = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(join(migrationsDir, name), "utf8"))
  .join("\n")
  .toLowerCase()
  .replace(/\s+/g, " ");

/** table -> FK column lists flagged by the advisor. */
const FLAGGED_FKS: Record<string, string[][]> = {
  attendance: [["school_id", "course_id"], ["school_id", "student_id"], ["updated_by"]],
  audit_logs: [["actor_id"], ["school_id"]],
  courses: [["school_id", "classe_id"], ["school_id", "teacher_id"]],
  payments: [["school_id", "fee_id"]],
  teacher_activities: [
    ["classe_id"],
    ["created_by"],
    ["school_id", "classe_id"],
    ["school_id"],
    ["school_id", "teacher_id"],
    ["validated_by"],
  ],
  teacher_payrolls: [["finalized_by"], ["school_id"], ["school_id", "teacher_id"]],
};

function hasCoveringIndex(table: string, columns: string[]): boolean {
  // Any index on the table whose leading columns start with the FK columns.
  const pattern = new RegExp(
    `create (?:unique )?index (?:if not exists )?\\w+ on (?:public\\.)?${table} \\(\\s*${columns.join("\\s*,\\s*")}(?:\\s*,|\\s*\\))`,
  );
  return pattern.test(chain);
}

test("every advisor-flagged FK has a covering index in the migration chain", () => {
  const missing: string[] = [];
  for (const [table, fks] of Object.entries(FLAGGED_FKS)) {
    for (const columns of fks) {
      if (!hasCoveringIndex(table, columns)) missing.push(`${table}(${columns.join(",")})`);
    }
  }
  assert.deepEqual(missing, []);
});

test("the #325 migration adds indexes only: no policy change, no index drop", () => {
  const migration = readFileSync(
    join(migrationsDir, "20261226000000_fk_covering_indexes.sql"),
    "utf8",
  ).toLowerCase();
  assert.equal(migration.includes("create policy"), false);
  assert.equal(migration.includes("drop policy"), false);
  assert.equal(migration.includes("drop index"), false);
  assert.equal(migration.includes("alter table"), false);
});

test("advisor-unused indexes are not dropped by the #325 migration", () => {
  const migration = readFileSync(
    join(migrationsDir, "20261226000000_fk_covering_indexes.sql"),
    "utf8",
  );
  for (const name of [
    "fees_classe_idx",
    "payments_fee_idx",
    "expenses_date_idx",
    "expenses_categorie_idx",
    "courses_teacher_schedule_active_idx",
  ]) {
    assert.equal(migration.includes(`drop index if exists ${name}`), false, name);
  }
});
