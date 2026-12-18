import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canAccessDigitalResource,
  canReserve,
  checkLoan,
  latePenaltyGnf,
  nextReservation,
  validateLibraryActivation,
  type LoanRule,
} from "../src/lib/library.ts";

/**
 * #439 — bibliothèque dormante, prêts cohérents, pénalités désactivées
 * sans règle approuvée, réservations et licences respectées.
 */

const SETTINGS = { enabled: true, validated_need_reference: "BESOIN-BIB-01" };
const RULE: LoanRule = {
  status: "approved",
  loan_days: 14,
  max_concurrent_loans: 3,
  penalty_per_day_gnf: null,
  approved_by: "director-1",
};

test("module activation requires a validated need", () => {
  assert.equal(
    validateLibraryActivation({ enabled: true, validated_need_reference: null }).ok,
    false
  );
  assert.equal(validateLibraryActivation(SETTINGS).ok, true);
});

test("loan requires enabled module, available copy, member and approved rule", () => {
  const base = {
    settings: SETTINGS,
    copyStatus: "available" as const,
    memberAuthorized: true,
    rule: RULE,
    activeLoanCount: 1,
  };
  assert.deepEqual(checkLoan(base), { allowed: true, dueInDays: 14 });
  assert.equal(
    checkLoan({ ...base, settings: { enabled: false, validated_need_reference: null } })
      .allowed,
    false
  );
  assert.equal(checkLoan({ ...base, copyStatus: "on_loan" }).allowed, false);
  assert.equal(checkLoan({ ...base, memberAuthorized: false }).allowed, false);
  assert.equal(
    checkLoan({ ...base, rule: { ...RULE, status: "draft" } }).allowed,
    false
  );
  assert.equal(checkLoan({ ...base, activeLoanCount: 3 }).allowed, false);
});

test("penalties stay zero until an approved penalty rule exists", () => {
  const late = { dueAt: "2026-12-01T00:00:00Z", returnedAt: "2026-12-04T00:00:00Z" };
  assert.equal(latePenaltyGnf({ rule: RULE, ...late }), 0);
  assert.equal(
    latePenaltyGnf({ rule: { ...RULE, penalty_per_day_gnf: 1000 }, ...late }),
    3000
  );
  assert.equal(
    latePenaltyGnf({
      rule: { ...RULE, status: "draft", penalty_per_day_gnf: 1000 },
      ...late,
    }),
    0
  );
  assert.equal(
    latePenaltyGnf({
      rule: { ...RULE, penalty_per_day_gnf: 1000 },
      dueAt: late.returnedAt,
      returnedAt: late.dueAt,
    }),
    0
  );
});

test("reservations are first-come and without duplicates", () => {
  const reservations = [
    { member_id: "m2", created_at: "2026-12-02T00:00:00Z", status: "waiting" as const },
    { member_id: "m1", created_at: "2026-12-01T00:00:00Z", status: "waiting" as const },
    { member_id: "m3", created_at: "2026-11-30T00:00:00Z", status: "cancelled" as const },
  ];
  assert.equal(nextReservation(reservations)?.member_id, "m1");
  assert.equal(canReserve(reservations, "m1", "on_loan"), false);
  assert.equal(canReserve(reservations, "m4", "on_loan"), true);
  assert.equal(canReserve(reservations, "m4", "available"), false);
});

test("digital resources respect licence expiry and access scope", () => {
  const base = { now: "2026-12-18T00:00:00Z" };
  assert.equal(
    canAccessDigitalResource({
      ...base,
      licenceExpiresAt: "2026-12-01T00:00:00Z",
      accessScope: "all_members",
      memberKind: "student",
    }),
    false
  );
  assert.equal(
    canAccessDigitalResource({
      ...base,
      licenceExpiresAt: "2027-12-01T00:00:00Z",
      accessScope: "teachers",
      memberKind: "student",
    }),
    false
  );
  assert.equal(
    canAccessDigitalResource({
      ...base,
      licenceExpiresAt: null,
      accessScope: "students",
      memberKind: "student",
    }),
    true
  );
});

test("route claims copies optimistically and falls back to 503", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/library/route.ts",
    "utf8"
  );
  assert.match(route, /exemplaire_deja_prete/);
  assert.match(route, /fonctionnalite_non_deployee/);
  const sql = readFileSync(
    "supabase/migrations/20261227000029_library_dormant.sql",
    "utf8"
  );
  assert.match(sql, /library_loans_one_active_per_copy/);
  assert.match(sql, /enabled boolean not null default false/);
  assert.match(sql, /grant select, insert on public\.library_events/);
});
