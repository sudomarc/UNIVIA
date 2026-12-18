import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canAccessCampus,
  consolidatedCampusIds,
  travelTimeConflict,
  validateCampusActivation,
  validateCampusTransfer,
  type CampusDelegation,
} from "../src/lib/multi-campus.ts";

/**
 * #437 — multi-campus dormant : tenant = établissement, activation sur
 * besoin validé seulement, délégations locales, consolidé sans
 * contournement du détail, transferts historisés.
 */

const SETTINGS = { enabled: true, validated_need_reference: "BESOIN-2026-01" };
const CAMPUS_A = { id: "campus-a", school_id: "school-a" };
const CAMPUS_B = { id: "campus-b", school_id: "school-a" };
const CAMPUS_OTHER = { id: "campus-x", school_id: "school-b" };
const DELEGATION: CampusDelegation = {
  school_id: "school-a",
  user_id: "user-1",
  campus_id: "campus-a",
  valid_from: "2026-09-01",
  valid_until: null,
  revoked_at: null,
};
const DATE = "2026-12-18";

test("activation requires a validated real need", () => {
  assert.equal(
    validateCampusActivation({ enabled: false, validated_need_reference: null }).ok,
    true
  );
  assert.equal(
    validateCampusActivation({ enabled: true, validated_need_reference: null }).ok,
    false
  );
  assert.equal(validateCampusActivation(SETTINGS).ok, true);
});

test("disabled module grants no campus access, even to director", () => {
  assert.equal(
    canAccessCampus({
      settings: { enabled: false, validated_need_reference: null },
      role: "director",
      schoolId: "school-a",
      userId: "user-1",
      campus: CAMPUS_A,
      delegations: [DELEGATION],
      date: DATE,
    }),
    false
  );
});

test("central roles see all tenant campuses, local delegation only its own", () => {
  const base = {
    settings: SETTINGS,
    schoolId: "school-a",
    userId: "user-1",
    delegations: [DELEGATION],
    date: DATE,
  };
  assert.equal(canAccessCampus({ ...base, role: "director", campus: CAMPUS_B }), true);
  assert.equal(canAccessCampus({ ...base, role: "registrar", campus: CAMPUS_A }), true);
  assert.equal(canAccessCampus({ ...base, role: "registrar", campus: CAMPUS_B }), false);
  // Jamais un campus d'un autre établissement.
  assert.equal(canAccessCampus({ ...base, role: "director", campus: CAMPUS_OTHER }), false);
  // Délégation révoquée ou expirée : aucun accès.
  assert.equal(
    canAccessCampus({
      ...base,
      role: "registrar",
      campus: CAMPUS_A,
      delegations: [{ ...DELEGATION, revoked_at: "2026-12-01T00:00:00Z" }],
    }),
    false
  );
});

test("consolidated view never bypasses detail permissions", () => {
  const ids = consolidatedCampusIds({
    settings: SETTINGS,
    role: "registrar",
    schoolId: "school-a",
    userId: "user-1",
    campuses: [CAMPUS_A, CAMPUS_B, CAMPUS_OTHER],
    delegations: [DELEGATION],
    date: DATE,
  });
  assert.deepEqual(ids, ["campus-a"]);
});

test("transfers stay inside the tenant and require a reason", () => {
  assert.equal(
    validateCampusTransfer({
      schoolId: "school-a",
      fromCampus: CAMPUS_A,
      toCampus: CAMPUS_B,
      reason: "Réaffectation de groupe",
      effectiveOn: "2027-01-05",
    }).ok,
    true
  );
  assert.equal(
    validateCampusTransfer({
      schoolId: "school-a",
      fromCampus: CAMPUS_A,
      toCampus: CAMPUS_OTHER,
      reason: "Transfert",
      effectiveOn: "2027-01-05",
    }).ok,
    false
  );
  assert.equal(
    validateCampusTransfer({
      schoolId: "school-a",
      fromCampus: CAMPUS_A,
      toCampus: CAMPUS_A,
      reason: "Transfert",
      effectiveOn: "2027-01-05",
    }).ok,
    false
  );
});

test("travel-time conflicts only apply with a validated rule", () => {
  const slot = {
    previousEndsAt: "2026-12-18T10:00:00Z",
    nextStartsAt: "2026-12-18T10:20:00Z",
    sameCampus: false,
  };
  assert.equal(travelTimeConflict({ ...slot, validatedTravelMinutes: null }), false);
  assert.equal(travelTimeConflict({ ...slot, validatedTravelMinutes: 45 }), true);
  assert.equal(
    travelTimeConflict({ ...slot, sameCampus: true, validatedTravelMinutes: 45 }),
    false
  );
});

test("route is director-only, campuses created disabled, 503 fallback", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/campuses/route.ts",
    "utf8"
  );
  assert.match(route, /direction_uniquement/);
  assert.match(route, /status: "disabled"/);
  assert.match(route, /fonctionnalite_non_deployee/);
  const sql = readFileSync(
    "supabase/migrations/20261227000027_multi_campus_dormant.sql",
    "utf8"
  );
  assert.match(sql, /enabled boolean not null default false/);
  assert.match(sql, /references public\.campuses \(school_id, id\)/);
  assert.match(sql, /grant select, insert on public\.campus_transfers/);
});
