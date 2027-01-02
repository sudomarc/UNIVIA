import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ageLabel,
  buildNowFocus,
  planBulkDecision,
  sortWorkQueue,
  summarizeBulkResults,
} from "../src/lib/work-queue.ts";
import {
  getSchoolNavigation,
  getSchoolWorkspaces,
} from "../src/lib/school-navigation.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";
import { createDemoState } from "../src/lib/demo-app-store.ts";

const NOW = Date.parse("2026-12-23T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

test("#588 file triée par urgence puis ancienneté, âge lisible", () => {
  const items = [
    { id: "a", type: "appointment", status: "pending" as const, created_at: hoursAgo(1) },
    { id: "b", type: "deliberation_validation", status: "pending" as const, created_at: hoursAgo(1) },
    { id: "c", type: "appointment", status: "pending" as const, created_at: hoursAgo(72) },
  ];
  const sorted = sortWorkQueue(items, NOW).map((i) => i.id);
  assert.equal(sorted[0], "b"); // bloquant d'abord
  assert.equal(sorted[1], "c"); // l'ancienneté finit par dépasser
  assert.equal(ageLabel(hoursAgo(3), NOW), "il y a 3 h");
  assert.equal(ageLabel(hoursAgo(50), NOW), "il y a 2 j");
});

test("#589 plan de masse : éligibles, exclus motivés, lecture seule, plafond", () => {
  const items = [
    { id: "1", type: "fee_discount", status: "pending" as const, created_at: hoursAgo(2), handler_role: "director", amount_gnf: 100 },
    { id: "2", type: "room_change", status: "pending" as const, created_at: hoursAgo(2), handler_role: "registrar", amount_gnf: null },
    { id: "3", type: "fee_discount", status: "approved" as const, created_at: hoursAgo(2), handler_role: "director", amount_gnf: 50 },
  ];
  const plan = planBulkDecision({
    items, selectedIds: ["1", "2", "3", "1"], decision: "approved", actorRole: "director",
  });
  assert.deepEqual(plan.eligible.map((i) => i.id), ["1"]);
  assert.equal(plan.totalAmountGnf, 100);
  assert.equal(plan.excluded.length, 2);
  assert.match(plan.excluded[0].reason, /rôle traitant/);

  const readOnly = planBulkDecision({
    items, selectedIds: ["1"], decision: "approved", actorRole: "student",
  });
  assert.equal(readOnly.eligible.length, 0);
  assert.match(readOnly.excluded[0].reason, /lecture seule/);

  const noReason = planBulkDecision({
    items, selectedIds: ["1"], decision: "rejected", actorRole: "director",
  });
  assert.equal(noReason.eligible.length, 0);

  const summary = summarizeBulkResults([
    { id: "1", ok: true },
    { id: "2", ok: false, error: "transition_interdite" },
  ]);
  assert.equal(summary.succeeded, 1);
  assert.equal(summary.failed.length, 1);
  assert.match(summary.label, /1 refusée/);
});

test("#589 démo : lot ligne par ligne, exception isolée, impayés simulés", () => {
  const state = createDemoState();
  const directorIds = state.actionRequests
    .filter((r) => r.handler_role === "director" && r.status === "pending")
    .map((r) => String(r.id));
  assert.ok(directorIds.length >= 3);
  const registrarId = String(
    state.actionRequests.find((r) => r.handler_role === "registrar")!.id
  );
  const result = handleDemoApi(state, "director", "PATCH", "/api/schools/etablissement-1/action-requests", {
    request_ids: [...directorIds.slice(0, 2), registrarId],
    decision: "approved",
  });
  assert.equal(result.status, 200);
  const results = (result.json as { results: { id: string; ok: boolean; error?: string }[] }).results;
  assert.equal(results.filter((r) => r.ok).length, 2);
  assert.equal(results.find((r) => r.id === registrarId)?.ok, false);

  const overdue = handleDemoApi(state, "accountant", "GET", "/api/schools/etablissement-1/accounting/overdue");
  assert.equal(overdue.status, 200);
  const rows = (overdue.json as { overdue: { key: string }[] }).overdue;
  assert.ok(rows.length > 0);
  const relance = handleDemoApi(state, "accountant", "POST", "/api/schools/etablissement-1/accounting/overdue", {
    obligation_keys: [rows[0].key],
  });
  assert.equal((relance.json as { simulated: boolean; alerted: number }).simulated, true);
  assert.equal((relance.json as { alerted: number }).alerted, 1);
  // Un autre rôle ne relance pas.
  const denied = handleDemoApi(state, "teacher", "POST", "/api/schools/etablissement-1/accounting/overdue", {});
  assert.equal(denied.status, 403);
});

test("#590 maintenant : cours en cours, prochain, file, vide honnête", () => {
  const courses = [
    { nom: "Compta", classe: "L1", salle: "A-201", heure_debut: "08:00", heure_fin: "10:00" },
    { nom: "Droit", classe: "L1", salle: "B-102", heure_debut: "10:30", heure_fin: "12:30" },
  ];
  const now = buildNowFocus({ role: "teacher", slug: "demo1", heure: "09:00", coursesToday: courses, queueCount: 0 });
  assert.equal(now.state, "now");
  assert.match(now.title, /Compta/);
  const next = buildNowFocus({ role: "attendance_agent", slug: "demo1", heure: "10:10", coursesToday: courses, queueCount: 0 });
  assert.equal(next.state, "next");
  assert.match(next.actionLabel ?? "", /pointage/);
  const after = buildNowFocus({ role: "teacher", slug: "demo1", heure: "18:00", coursesToday: courses, queueCount: 2 });
  assert.equal(after.state, "queue");
  const empty = buildNowFocus({ role: "director", slug: "demo1", heure: "18:00", coursesToday: [], queueCount: 0 });
  assert.equal(empty.state, "empty");
  assert.match(empty.detail, /Rapports/);
  const accountant = buildNowFocus({
    role: "accountant", slug: "demo1", heure: "09:00", coursesToday: [], queueCount: 0, paymentsPending: 3,
  });
  assert.match(accountant.title, /3 paiement/);
});

test("#593 espaces de travail : rien de perdu, rapports pour tous sauf agent", () => {
  const roles = ["director", "admin", "accountant", "registrar", "teacher", "admissions", "attendance_agent"] as const;
  for (const role of roles) {
    for (const pilot of [true, false]) {
      const items = getSchoolNavigation("demo1", role, pilot);
      assert.equal(items.some((i) => i.href.endsWith("/reports")), role !== "attendance_agent", `${role} rapports`);
      const inWorkspaces = getSchoolWorkspaces("demo1", role, pilot).flatMap((w) => w.items);
      assert.equal(inWorkspaces.length, items.length, `${role} perte`);
      // Accueil du rôle en tête : Admissions pour admissions
      // (/dashboard le redirige), Aujourd'hui pour les autres.
      assert.equal(
        items[0].href,
        role === "admissions" ? "/demo1/admissions" : "/demo1/dashboard"
      );
    }
  }
  const shell = readFileSync("src/components/schools/SchoolShell.tsx", "utf8");
  // Disposition 2 (2027-01-02) : rail d'espaces + commande permanente
  // remplacent le menu « Plus » / la barre basse #593, sans perte.
  assert.match(shell, /getSchoolWorkspaces/);
  assert.match(shell, /aria-label="Navigation de l'établissement"/);
  assert.match(shell, /mobileCommandBar/);
});

test("#588 accueil sans KPI, KPI dans Rapports, parité démo", () => {
  const dashboard = readFileSync("src/app/[slug]/dashboard/page.tsx", "utf8");
  assert.match(dashboard, /NowFocus/);
  assert.match(dashboard, /ActionInbox/);
  assert.doesNotMatch(dashboard, /DirectorDashboardLive|RoleDashboardInsights|styles\.metric/);
  const reports = readFileSync("src/app/[slug]/reports/page.tsx", "utf8");
  assert.match(reports, /RoleKpiSection/);
  const kpi = readFileSync("src/components/schools/RoleKpiSection.tsx", "utf8");
  assert.match(kpi, /DirectorDashboardLive/);
  assert.match(kpi, /RoleDashboardInsights/);
  const demo = readFileSync("src/components/demo/DemoApp.tsx", "utf8");
  assert.match(demo, /NowFocus/);
  assert.match(demo, /renderKpi\(role\)/);
  assert.match(demo, /OverdueBulkRelance/);
  const inbox = readFileSync("src/components/schools/ActionInbox.tsx", "utf8");
  assert.match(inbox, /sortWorkQueue/);
  assert.match(inbox, /Approuver la sélection/);
  assert.match(inbox, /Confirmation claire/);
});
