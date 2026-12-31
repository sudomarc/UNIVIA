import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assetTransitionNeedsReason,
  canManageInventory,
  canPublishAssetValues,
  canTransitionAsset,
  canTransitionWorkOrder,
  inventoryModuleOperational,
  inventoryReconciliation,
  overdueMaintenance,
  reservationConflicts,
  validateInventoryActivation,
} from "../src/lib/inventory.ts";

/**
 * #441 — inventaire dormant, identifiant stable, historique non
 * destructif, réservations sans chevauchement, rapprochement honnête.
 */

test("activation requires a validated need; asset values need accounting scope", () => {
  assert.equal(
    validateInventoryActivation({
      enabled: true,
      validated_need_reference: null,
      accounting_scope_reference: null,
    }).ok,
    false
  );
  const settings = {
    enabled: true,
    validated_need_reference: "BESOIN-INV-01",
    accounting_scope_reference: null,
  };
  assert.equal(validateInventoryActivation(settings).ok, true);
  assert.equal(canPublishAssetValues(settings), false);
  assert.equal(
    canPublishAssetValues({ ...settings, accounting_scope_reference: "COMPTA-01" }),
    true
  );
});

test("les mutations du module dormant sont fermées sauf activation explicite du tenant", () => {
  assert.equal(inventoryModuleOperational(null), false);
  assert.equal(inventoryModuleOperational(undefined), false);
  assert.equal(inventoryModuleOperational({ enabled: false }), false);
  assert.equal(inventoryModuleOperational({ enabled: true }), true);

  const route = readFileSync(
    new URL("../src/app/api/schools/[slug]/inventory/route.ts", import.meta.url),
    "utf8"
  );
  const settingsBranch = route.indexOf('if (body.kind === "settings")');
  const operationGate = route.indexOf("inventoryModuleOperational(operationalSettings)");
  const firstOperation = route.indexOf('if (body.kind === "asset")');
  assert.ok(settingsBranch >= 0 && operationGate > settingsBranch);
  assert.ok(firstOperation > operationGate);
  assert.match(route, /"asset",\s*"transition",\s*"transfer",\s*"reservation",\s*"work_order"/);
  assert.match(route, /error: "inventaire_inactif"/);

  const workOrderBlock = route.slice(route.indexOf('if (body.kind === "work_order")'));
  const assetScopeCheck = workOrderBlock.indexOf('.eq("school_id", access.school.id)');
  const workOrderInsert = workOrderBlock.indexOf('.from("inventory_work_orders")');
  assert.ok(assetScopeCheck >= 0 && assetScopeCheck < workOrderInsert);
  assert.match(workOrderBlock, /if \(!asset\)[\s\S]*equipement_introuvable/);
});

test("asset transitions are guarded and disposal is terminal", () => {
  assert.equal(canTransitionAsset("in_stock", "in_service"), true);
  assert.equal(canTransitionAsset("in_service", "in_maintenance"), true);
  assert.equal(canTransitionAsset("disposed", "in_service"), false);
  assert.equal(canTransitionAsset("out_of_service", "in_service"), false);
  assert.equal(assetTransitionNeedsReason("disposed"), true);
  assert.equal(assetTransitionNeedsReason("in_service"), false);
});

test("reservations never overlap on the same asset; adjacency is fine", () => {
  const existing = [
    {
      asset_id: "a1",
      starts_at: "2026-12-20T08:00:00Z",
      ends_at: "2026-12-20T10:00:00Z",
      status: "active" as const,
    },
  ];
  assert.equal(
    reservationConflicts(existing, {
      asset_id: "a1",
      starts_at: "2026-12-20T09:00:00Z",
      ends_at: "2026-12-20T11:00:00Z",
    }),
    true
  );
  assert.equal(
    reservationConflicts(existing, {
      asset_id: "a1",
      starts_at: "2026-12-20T10:00:00Z",
      ends_at: "2026-12-20T12:00:00Z",
    }),
    false
  );
  assert.equal(
    reservationConflicts(existing, {
      asset_id: "a2",
      starts_at: "2026-12-20T09:00:00Z",
      ends_at: "2026-12-20T11:00:00Z",
    }),
    false
  );
  assert.equal(
    reservationConflicts(
      [{ ...existing[0], status: "cancelled" as const }],
      {
        asset_id: "a1",
        starts_at: "2026-12-20T09:00:00Z",
        ends_at: "2026-12-20T11:00:00Z",
      }
    ),
    false
  );
});

test("work order transitions and inventory roles are guarded", () => {
  assert.equal(canTransitionWorkOrder("open", "in_progress"), true);
  assert.equal(canTransitionWorkOrder("done", "open"), false);
  assert.equal(canManageInventory("director"), true);
  assert.equal(canManageInventory("teacher"), false);
  assert.equal(canManageInventory("attendance_agent"), false);
});

test("reconciliation counts by status and reports explicit discrepancy", () => {
  const assets = [
    { status: "in_service" as const },
    { status: "in_service" as const },
    { status: "disposed" as const },
  ];
  const report = inventoryReconciliation(assets, 4);
  assert.equal(report.total, 3);
  assert.equal(report.byStatus.in_service, 2);
  assert.equal(report.discrepancy, -1);
  assert.equal(inventoryReconciliation(assets, null).discrepancy, null);
});

test("overdue preventive maintenance is listed, nothing invented", () => {
  const plans = [
    { due_at: "2026-12-01T00:00:00Z", status: "scheduled" },
    { due_at: "2027-01-01T00:00:00Z", status: "scheduled" },
    { due_at: "2026-12-01T00:00:00Z", status: "done" },
  ];
  assert.equal(overdueMaintenance(plans, "2026-12-18T00:00:00Z").length, 1);
});

test("migration keeps stable ids, dormant default and append-only history", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261227000031_inventory_dormant.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /enabled boolean not null default false/);
  assert.match(sql, /unique \(school_id, inventory_number\)/);
  assert.match(sql, /grant select, insert on public\.inventory_events/);
  assert.match(sql, /revoke all on public\.inventory_settings/);
});
