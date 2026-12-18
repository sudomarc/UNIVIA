import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canEditFeeSchedule,
  feeScheduleTotals,
  orderFeeItemsForCredit,
  parseFeeScheduleItems,
} from "../src/lib/fee-schedule.ts";

/**
 * #312 — barèmes par formation/année, versionnés, catégories
 * obligatoire/facultatif, immuabilité après publication.
 */

test("schedule items are validated: category, amount, duplicates", () => {
  const ok = parseFeeScheduleItems([
    { libelle: "Scolarite", category: "mandatory", montant_gnf: 500_000, echeance: "2026-10-15" },
    { libelle: "Cantine", category: "optional", montant_gnf: 100_000 },
  ]);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(feeScheduleTotals(ok.items), {
      total_gnf: 600_000,
      mandatory_gnf: 500_000,
      optional_gnf: 100_000,
    });
  }
  assert.equal(parseFeeScheduleItems([]).ok, false);
  assert.equal(
    parseFeeScheduleItems([{ libelle: "X", category: "other", montant_gnf: 1 }]).ok,
    false
  );
  assert.equal(
    parseFeeScheduleItems([{ libelle: "Scolarite", category: "mandatory", montant_gnf: 0 }]).ok,
    false
  );
  assert.equal(
    parseFeeScheduleItems([
      { libelle: "Scolarite", category: "mandatory", montant_gnf: 1 },
      { libelle: "scolarite", category: "mandatory", montant_gnf: 2 },
    ]).ok,
    false
  );
});

test("credit order puts mandatory fees before optional ones", () => {
  const ordered = orderFeeItemsForCredit([
    { libelle: "Cantine", category: "optional" as const, montant_gnf: 1, echeance: "2026-09-01" },
    { libelle: "Scolarite", category: "mandatory" as const, montant_gnf: 1, echeance: "2027-01-01" },
    { libelle: "Inscription", category: "mandatory" as const, montant_gnf: 1, echeance: "2026-09-15" },
  ]);
  assert.deepEqual(ordered.map((i) => i.libelle), ["Inscription", "Scolarite", "Cantine"]);
});

test("only drafts are editable", () => {
  assert.equal(canEditFeeSchedule("draft"), true);
  assert.equal(canEditFeeSchedule("published"), false);
  assert.equal(canEditFeeSchedule("archived"), false);
});

test("migration: versioned schedules, one published per program/year, immutable, credit priority", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000002_fee_schedules.sql",
    "utf8"
  );
  assert.match(migration, /create table if not exists public\.fee_schedules/);
  assert.match(migration, /program_id uuid not null references public\.programs/);
  assert.match(migration, /academic_year_id uuid not null references public\.academic_years/);
  assert.match(migration, /fee_schedules_one_published_uidx/);
  assert.match(migration, /fee_schedule_immutable_after_publication/);
  assert.match(migration, /create or replace function public\.publish_fee_schedule/);
  assert.match(migration, /add column if not exists category text not null default 'mandatory'/);
  assert.match(migration, /case when f\.category = 'mandatory' then 0 else 1 end/);
  assert.doesNotMatch(migration, /is_platform_admin/);
});

test("routes restrict schedule writes to director/admin", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/fee-schedules/route.ts",
    "utf8"
  );
  const publish = readFileSync(
    "src/app/api/schools/[slug]/accounting/fee-schedules/[id]/publish/route.ts",
    "utf8"
  );
  assert.match(route, /WRITE_ROLES = \["director", "admin"\]/);
  assert.match(publish, /\["director", "admin"\]\.includes\(access\.role\)/);
  assert.match(publish, /publish_fee_schedule/);
});

import {
  canGenerateFeeObligations,
  parseFeeObligationGenerationReport,
} from "../src/lib/fee-schedule.ts";

test("obligation generation is limited to director/admin/accountant", () => {
  assert.equal(canGenerateFeeObligations("director"), true);
  assert.equal(canGenerateFeeObligations("admin"), true);
  assert.equal(canGenerateFeeObligations("accountant"), true);
  assert.equal(canGenerateFeeObligations("registrar"), false);
  assert.equal(canGenerateFeeObligations("teacher"), false);
  assert.equal(canGenerateFeeObligations("admissions"), false);
});

test("generation report must be internally consistent", () => {
  const report = {
    fee_schedule_id: "schedule-1",
    version: 2,
    academic_year: "2026-2027",
    item_count: 3,
    class_count: 2,
    student_count: 40,
    expected_count: 6,
    created_count: 4,
    existing_count: 2,
    skipped_enrollment_count: 1,
    generated_at: "2026-12-18T01:00:00Z",
  };
  assert.deepEqual(parseFeeObligationGenerationReport(report), report);
  // Rejeu idempotent : tout existe déjà, rien de créé.
  assert.equal(
    parseFeeObligationGenerationReport({
      ...report,
      created_count: 0,
      existing_count: 6,
    })?.created_count,
    0
  );
  assert.equal(
    parseFeeObligationGenerationReport({ ...report, created_count: 5 }),
    null
  );
  assert.equal(
    parseFeeObligationGenerationReport({ ...report, expected_count: 7 }),
    null
  );
  assert.equal(parseFeeObligationGenerationReport(null), null);
});

test("generation migration is idempotent, tenant/role checked, published only", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261227000035_fee_obligation_generation.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /fees_generated_obligation_uidx/);
  assert.match(sql, /on conflict \(school_id, fee_schedule_item_id, classe_id\)/);
  assert.match(sql, /do nothing/);
  assert.match(sql, /fee_schedule_not_published/);
  assert.match(sql, /'director', 'admin', 'accountant'/);
  assert.match(sql, /e\.status in \('validated', 'active'\)/);
  assert.match(sql, /fee_schedule_generation_runs/);
  assert.doesNotMatch(sql, /update public\.fees|delete from public\.fees/i);
});

test("generation route and screen enforce role and explicit states", () => {
  const route = readFileSync(
    new URL(
      "../src/app/api/schools/[slug]/accounting/fee-schedules/[id]/generate-obligations/route.ts",
      import.meta.url
    ),
    "utf8"
  );
  const component = readFileSync(
    new URL("../src/components/schools/FeeObligationGeneration.tsx", import.meta.url),
    "utf8"
  );
  const page = readFileSync(
    new URL("../src/app/[slug]/accounting/page.tsx", import.meta.url),
    "utf8"
  );
  assert.match(route, /canGenerateFeeObligations\(access\.role\)/);
  assert.match(route, /generate_fee_schedule_obligations/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.match(component, /Rapport de génération/);
  assert.match(component, /Aucune grille publiée/);
  assert.match(component, /Fonctionnalité non déployée/);
  assert.match(component, /Accès refusé/);
  assert.match(page, /FeeObligationGeneration/);
});
