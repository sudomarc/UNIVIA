import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canViewSensitiveAssignment,
  checkServiceAssignment,
  occupancyRate,
  servicePenaltyGnf,
  serviceTariffGnf,
  validateCampusServiceActivation,
  type CampusServiceSettings,
  type ServiceResource,
} from "../src/lib/campus-services.ts";

/**
 * #440 — services de campus dormants, capacité bornée, tarifs jamais
 * supposés, données sensibles limitées aux rôles nécessaires.
 */

const SETTINGS: CampusServiceSettings = {
  service: "residence",
  enabled: true,
  validated_need_reference: "BESOIN-RES-01",
  owner_role: "registrar",
};
const RESOURCE: ServiceResource = {
  service: "residence",
  capacity: 2,
  occupied: 1,
  status: "active",
};

test("each service activates independently with validated need and owner", () => {
  assert.equal(validateCampusServiceActivation(SETTINGS).ok, true);
  assert.equal(
    validateCampusServiceActivation({
      ...SETTINGS,
      validated_need_reference: null,
    }).ok,
    false
  );
  assert.equal(
    validateCampusServiceActivation({ ...SETTINGS, owner_role: null }).ok,
    false
  );
  // Désactivé : aucune exigence, les autres services ne sont pas forcés.
  assert.equal(
    validateCampusServiceActivation({
      service: "transport",
      enabled: false,
      validated_need_reference: null,
      owner_role: null,
    }).ok,
    true
  );
});

test("assignment requires enabled service, member and free capacity", () => {
  const base = {
    settings: SETTINGS,
    resource: RESOURCE,
    memberAuthorized: true,
    alreadyAssigned: false,
  };
  assert.deepEqual(checkServiceAssignment(base), { allowed: true });
  assert.equal(
    checkServiceAssignment({
      ...base,
      settings: { ...SETTINGS, enabled: false },
    }).allowed,
    false
  );
  assert.equal(
    checkServiceAssignment({ ...base, memberAuthorized: false }).allowed,
    false
  );
  assert.equal(
    checkServiceAssignment({ ...base, alreadyAssigned: true }).allowed,
    false
  );
  assert.equal(
    checkServiceAssignment({
      ...base,
      resource: { ...RESOURCE, occupied: 2 },
    }).allowed,
    false
  );
  assert.equal(
    checkServiceAssignment({
      ...base,
      resource: { ...RESOURCE, status: "maintenance" },
    }).allowed,
    false
  );
  assert.equal(
    checkServiceAssignment({
      ...base,
      resource: { ...RESOURCE, service: "transport" },
    }).allowed,
    false
  );
});

test("tariffs and penalties stay undecided until an approved rule", () => {
  const draft = {
    status: "draft" as const,
    tariff_gnf: 500000,
    penalty_gnf: 50000,
    approved_by: null,
  };
  assert.equal(serviceTariffGnf(draft), null);
  assert.equal(servicePenaltyGnf(draft), 0);
  const approved = { ...draft, status: "approved" as const, approved_by: "d1" };
  assert.equal(serviceTariffGnf(approved), 500000);
  assert.equal(servicePenaltyGnf(approved), 50000);
  assert.equal(serviceTariffGnf({ ...approved, tariff_gnf: null }), null);
});

test("sensitive assignment data is limited to necessary roles", () => {
  assert.equal(
    canViewSensitiveAssignment({ role: "teacher", ownerRole: "registrar", isSelf: false }),
    false
  );
  assert.equal(
    canViewSensitiveAssignment({ role: "registrar", ownerRole: "registrar", isSelf: false }),
    true
  );
  assert.equal(
    canViewSensitiveAssignment({ role: "director", ownerRole: "registrar", isSelf: false }),
    true
  );
  assert.equal(
    canViewSensitiveAssignment({ role: "teacher", ownerRole: null, isSelf: true }),
    true
  );
});

test("occupancy rate is bounded and never invented", () => {
  assert.equal(occupancyRate(RESOURCE), 0.5);
  assert.equal(occupancyRate({ ...RESOURCE, capacity: 0 }), null);
});

test("migration keeps capacity bounded, services dormant and events append-only", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261227000030_campus_services_dormant.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /enabled boolean not null default false/);
  assert.match(sql, /check \(occupied <= capacity\)/);
  assert.match(sql, /campus_assignments_one_active/);
  assert.match(sql, /grant select, insert on public\.campus_service_events/);
  assert.match(sql, /revoke all on public\.campus_service_settings/);
});
