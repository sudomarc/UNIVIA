import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

const migrationPath = "supabase/migrations/20261224000000_finance_overdue_reminders.sql";
const overdueRoute = "src/app/api/schools/[slug]/accounting/overdue/route.ts";
const remindersRoute = "src/app/api/schools/[slug]/accounting/reminders/route.ts";

test("la migration est additive et ne réécrit aucune table existante", () => {
  const sql = read(migrationPath);
  assert.match(sql.trimStart(), /^--[\s\S]*?begin;/);
  assert.match(sql.trimEnd(), /commit;$/);
  assert.doesNotMatch(sql, /drop\s+table/i);
  assert.doesNotMatch(sql, /truncate/i);
  assert.match(sql, /alter table public\.payments\s+add column if not exists status/);
  assert.match(sql, /alter table public\.fees\s+add column if not exists status/);
});

test("seuls les paiements validés sont la valeur par défaut et le statut est contraint", () => {
  const sql = read(migrationPath);
  assert.match(sql, /add column if not exists status text not null default 'validated'/);
  assert.match(sql, /check \(status in \('pending', 'validated', 'rejected', 'cancelled'\)\)/);
  assert.match(sql, /add column if not exists status text not null default 'active'/);
  assert.match(sql, /check \(status in \('active', 'cancelled'\)\)/);
});

test("l'historique de relance conserve destinataire, canal, motif, résultat et retry", () => {
  const sql = read(migrationPath);
  for (const column of [
    "school_id",
    "student_id",
    "fee_id",
    "recipient_type",
    "recipient_user_id",
    "channel",
    "reason",
    "result",
    "attempts",
    "due_date",
    "last_attempt_at",
    "next_attempt_at",
    "error_code",
    "idempotency_key",
  ]) {
    assert.match(sql, new RegExp(`\\b${column}\\b`), column);
  }
  assert.match(sql, /create unique index if not exists finance_reminders_school_idempotency_uidx/);
  assert.match(sql, /on public\.finance_reminders \(school_id, idempotency_key\)/);
});

test("les relances sont isolées au tenant et réservées à la Comptabilité", () => {
  const sql = read(migrationPath);
  assert.match(sql, /alter table public\.finance_reminders enable row level security/);
  assert.match(sql, /revoke all on public\.finance_reminders from anon, authenticated/);

  const selectPolicy = sql.match(/create policy "accountants read finance reminders"[\s\S]*?;/)?.[0] ?? "";
  const managePolicy = sql.match(/create policy "accountants manage finance reminders"[\s\S]*?;/)?.[0] ?? "";
  assert.match(selectPolicy, /private\.current_school_id\(\)/);
  assert.match(selectPolicy, /private\.current_school_role\(\)\)\s*=\s*'accountant'/);
  assert.match(managePolicy, /private\.current_school_id\(\)/);
  assert.match(managePolicy, /private\.current_school_role\(\)\)\s*=\s*'accountant'/);
  assert.doesNotMatch(selectPolicy, /'director'|'admin'|'registrar'|'teacher'|is_platform_admin/);
  assert.doesNotMatch(managePolicy, /'director'|'admin'|'registrar'|'teacher'|is_platform_admin/);
});

test("la migration n'ajoute aucun blocage ni sanction automatique", () => {
  const sql = read(migrationPath);
  for (const table of [
    "attendance",
    "administrative_enrollments",
    "pedagogical_enrollments",
    "student_results",
    "student_grades",
    "student_photo",
    "documents",
  ]) {
    assert.doesNotMatch(sql, new RegExp(`(insert into|update|delete from|alter table)\\s+public\\.${table}`, "i"), table);
  }
});

test("les routes d'échéances exigent les capacités financières serveur", () => {
  const overdue = read(overdueRoute);
  assert.match(overdue, /resolveSchoolAccess/);
  assert.match(overdue, /roleCanAccess\(access\.role, "student_finance_read"\)/);
  assert.match(overdue, /roleCanAccess\(access\.role, "finance_read"\)/);
  assert.match(overdue, /detail: "reserve_comptabilite"/);

  const reminders = read(remindersRoute);
  assert.match(reminders, /resolveSchoolAccess/);
  assert.match(reminders, /roleCanAccess\(access\.role, "student_finance_read"\)/);
  assert.match(reminders, /roleCanAccess\(access\.role, "finance_write"\)/);
});

test("les routes d'échéances n'écrivent jamais dans les parcours académiques", () => {
  for (const path of [overdueRoute, remindersRoute]) {
    const source = read(path);
    for (const table of ["attendance", "administrative_enrollments", "pedagogical_enrollments", "student_results", "student_grades"]) {
      assert.doesNotMatch(source, new RegExp(`\\.from\\("${table}"\\)`), `${path}:${table}`);
    }
  }
});

test("la migration conditionne le template de notification à l'existence du système #144", () => {
  const sql = read(migrationPath);
  assert.match(sql, /to_regclass\('public\.notification_templates'\) is not null/);
  assert.match(sql, /'finance\.overdue\.accountant'/);
});

test("le service de relances vérifie le destinataire comptable dans le tenant avant l'envoi", () => {
  const service = read("src/lib/finance-overdue.ts");
  assert.match(service, /\.from\("school_memberships"\)/);
  assert.match(service, /\.eq\("school_id", access\.school\.id\)/);
  assert.match(service, /\.eq\("role", "accountant"\)/);
  assert.match(service, /admin\.rpc\("send_notification"/);
  assert.match(service, /p_template_code: "finance\.overdue\.accountant"/);
  // Aucun envoi étudiant n'est déclaré envoyé sans fournisseur configuré.
  assert.match(service, /fournisseur_email_non_configure/);
});
