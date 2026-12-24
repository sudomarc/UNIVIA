import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  "supabase/migrations/20270101000000_security_hardening_finance_acl.sql",
  "utf8"
);

test("student_credit_usages: la policy OR director/admin est supprimée (#304)", () => {
  assert.match(
    migration,
    /drop policy if exists "finance roles manage credit usages"\s+on public\.student_credit_usages;/
  );
  assert.doesNotMatch(migration, /create policy "finance roles manage credit usages"/);
});

test("cash_closures: insert comptable seul, aligné finance_write", () => {
  const start = migration.indexOf('create policy "cash closures insert accountant"');
  assert.notEqual(start, -1);
  const statement = migration.slice(start, migration.indexOf(";", start) + 1);
  assert.match(statement, /current_school_role\(\)\) = 'accountant'/);
  assert.doesNotMatch(statement, /'admin'|'director'|'registrar'/);
  assert.match(statement, /closed_by = \(select auth\.uid\(\)\)/);
});

test("scholarship_documents: école qualifiée, pas de tautologie cross-tenant", () => {
  assert.match(migration, /s\.school_id = scholarship_documents\.school_id/);
  assert.doesNotMatch(migration, /s\.school_id = s\.school_id/);
  assert.match(migration, /s\.id = scholarship_documents\.scholarship_id/);
});

test("SECURITY DEFINER restantes: search_path vide, dont univia_ingest_events", () => {
  assert.match(migration, /set search_path = %L', fn, ''/);
  for (const fn of [
    "private.prevent_finance_monthly_report_rewrite()",
    "private.check_guardian_link_tenant()",
    "public.univia_ingest_events(text,jsonb,jsonb)",
  ]) {
    assert.ok(migration.includes(fn), fn);
  }
});

test("privilèges structurels révoqués sans toucher au DML authenticated (#308)", () => {
  assert.match(
    migration,
    /revoke truncate, references, trigger, maintain\s+on all tables in schema public from authenticated;/i
  );
  assert.match(migration, /revoke all privileges on all tables in schema public from anon;/i);
  assert.match(migration, /revoke execute on all functions in schema public from anon;/i);
  assert.doesNotMatch(migration, /revoke (select|insert|delete)[^;]*from authenticated/i);
  assert.doesNotMatch(migration, /revoke update on (all )?tables[^;]*from authenticated/i);
  assert.doesNotMatch(migration, /from service_role/i);
});

test("migration transactionnelle, aucune donnée touchée", () => {
  assert.match(migration.trimStart(), /^--[\s\S]*?begin;/);
  assert.match(migration.trimEnd(), /commit;$/);
  assert.doesNotMatch(migration, /\b(delete from|update public\.|insert into public\.|drop table|truncate table)\b/i);
});

test("GET accounting/payments exige student_finance_read, pas finance_read (#304)", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/payments/route.ts",
    "utf8"
  );
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.match(get, /roleCanAccess\(access\.role, "student_finance_read"\)/);
  assert.doesNotMatch(get, /"finance_read"/);
});
