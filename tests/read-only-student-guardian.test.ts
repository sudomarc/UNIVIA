import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACTION_REQUEST_CATALOG,
  READ_ONLY_ERROR,
  checkActionDecision,
  checkActionRequestInput,
  isReadOnlyActor,
  type ActionRequestType,
} from "../src/lib/action-requests.ts";
import { createDemoState, DEMO_SLUG, DEMO_STUDENT_ID } from "../src/lib/demo-app-store.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";

/**
 * Preuve lecture seule étudiant/parent (décision Patrick, 2026-12-23,
 * #595 ; matrice §7, scénario test 7) : tenter chaque écriture en
 * étudiant et en parent, aucune ne passe ; consultation toujours OK.
 * Le candidat (trou 8, non tranché) garde son comportement.
 */

const STUDENT_TYPES: ActionRequestType[] = [
  "attestation", "certificate", "absence_justification",
  "payment_declaration", "grade_contestation", "option_enrollment",
  "appointment",
];
const GUARDIAN_TYPES: ActionRequestType[] = [
  "guardian_absence_justification", "guardian_payment_declaration",
  "outing_authorization", "guardian_message",
];
const base = {
  title: "Demande de test",
  details: "Détails de test fictifs.",
  amount_gnf: 100000,
  idempotency_key: "read-only-test-0001",
};

test("catalogue : aucun type ne liste étudiant ou parent comme demandeur", () => {
  for (const [type, rule] of Object.entries(ACTION_REQUEST_CATALOG)) {
    assert.ok(!rule.requesters.includes("student"), type);
    assert.ok(!rule.requesters.includes("guardian"), type);
  }
  assert.equal(isReadOnlyActor("student"), true);
  assert.equal(isReadOnlyActor("guardian"), true);
  assert.equal(isReadOnlyActor("candidate"), false);
  assert.equal(isReadOnlyActor("registrar"), false);
});

test("création : tous les types refusés en étudiant et en parent", () => {
  const allTypes = Object.keys(ACTION_REQUEST_CATALOG) as ActionRequestType[];
  for (const role of ["student", "guardian"] as const) {
    for (const type of allTypes) {
      for (const dormantEnabled of [false, true]) {
        const result = checkActionRequestInput({ ...base, type }, role, { dormantEnabled });
        assert.equal(result.ok, false, `${role} ${type}`);
        assert.equal(!result.ok && result.error, READ_ONLY_ERROR, `${role} ${type}`);
        assert.equal(!result.ok && result.status, 403, `${role} ${type}`);
      }
    }
  }
});

test("décision/annulation : refusées en étudiant et en parent, école et candidat inchangés", () => {
  const request = { status: "pending" as const, handler_role: "registrar", requester_user_id: "u-1" };
  for (const role of ["student", "guardian"] as const) {
    for (const decision of ["in_review", "approved", "rejected", "completed", "cancelled"]) {
      const result = checkActionDecision({
        request, actorUserId: "u-1", actorRole: role, decision, reason: "Motif de test",
      });
      assert.equal(result.ok, false, `${role} ${decision}`);
      assert.equal(!result.ok && result.error, READ_ONLY_ERROR, `${role} ${decision}`);
    }
  }
  assert.equal(checkActionDecision({
    request, actorUserId: "reg-1", actorRole: "registrar", decision: "approved", reason: null,
  }).ok, true);
  assert.equal(checkActionDecision({
    request, actorUserId: "u-1", actorRole: "candidate", decision: "cancelled", reason: null,
  }).ok, true);
  // Candidat inchangé (trou 8) : ses demandes restent créables.
  for (const type of ["application_completion", "candidate_appointment", "application_fee_declaration"] as const) {
    assert.equal(checkActionRequestInput({ ...base, type }, "candidate").ok, true, type);
  }
  // Personnel inchangé.
  assert.equal(checkActionRequestInput({ ...base, type: "room_change" }, "teacher").ok, true);
  assert.equal(checkActionRequestInput({ ...base, type: "fee_discount" }, "accountant").ok, true);
});

test("routes serveur : refus explicite, consultation conservée, aucune écriture", () => {
  const studentRoute = readFileSync(
    new URL("../src/app/api/schools/[slug]/student-actions/route.ts", import.meta.url), "utf8"
  );
  assert.match(studentRoute, /export async function GET/);
  assert.match(studentRoute, /READ_ONLY_ERROR/);
  assert.doesNotMatch(studentRoute, /\.insert\(|\.update\(|\.delete\(/);
  const guardianRoute = readFileSync(
    new URL("../src/app/api/guardian/actions/route.ts", import.meta.url), "utf8"
  );
  assert.match(guardianRoute, /READ_ONLY_ERROR/);
  assert.doesNotMatch(guardianRoute, /\.insert\(|\.update\(|\.delete\(/);
  const portalRoute = readFileSync(
    new URL("../src/app/api/schools/[slug]/student-portal/route.ts", import.meta.url), "utf8"
  );
  assert.match(portalRoute, /pending_payments/);
  assert.doesNotMatch(portalRoute, /export async function (POST|PATCH|PUT|DELETE)/);
});

test("migration RLS : accès direct fermé, candidat préservé, non appliquée notée", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261231000000_read_only_student_guardian.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /requester_role not in \('student', 'guardian'\)/);
  assert.match(sql, /actor_role not in \('student', 'guardian'\)/);
  assert.match(sql, /'payment_declaration'/);
  assert.match(sql, /'guardian_message'/);
  assert.match(sql, /requester_role = 'candidate'/);
  assert.match(sql, /current_school_role\(\)\) = requester_role/);
  assert.match(sql, /NON appliquée en Production/);
});

test("écrans : aucun formulaire d'action étudiant/parent, consultation affichée", () => {
  const portal = readFileSync(new URL("../src/components/schools/StudentPortal.tsx", import.meta.url), "utf8");
  assert.match(portal, /Consultation uniquement/);
  assert.match(portal, /Paiements en attente/);
  assert.doesNotMatch(portal, /method: "POST"|method: "PATCH"/);
  const inbox = readFileSync(new URL("../src/components/schools/ActionInbox.tsx", import.meta.url), "utf8");
  assert.match(inbox, /actorRole !== "student" && actorRole !== "guardian"/);
  const demo = readFileSync(new URL("../src/components/demo/DemoApp.tsx", import.meta.url), "utf8");
  assert.match(demo, /"guardian"/);
  assert.match(demo, /GuardianMonthlyReports/);
  assert.doesNotMatch(demo, /actorRole="student"/);
  assert.doesNotMatch(demo, /actorRole="guardian"/);
});

const api = (
  state: ReturnType<typeof createDemoState>,
  actor: Parameters<typeof handleDemoApi>[1],
  method: string,
  path: string,
  body: Record<string, unknown> = {}
) => handleDemoApi(state, actor, method, path, body);

test("démo : chaque écriture tentée en étudiant et en parent est refusée, état inchangé", () => {
  const state = createDemoState();
  const before = {
    requests: state.actionRequests.length,
    payments: state.payments.length,
    students: state.students.length,
    attendance: state.attendance.length,
  };
  const writes: [string, string, Record<string, unknown>][] = [
    ...[...STUDENT_TYPES, ...GUARDIAN_TYPES].map(
      (type): [string, string, Record<string, unknown>] => [
        "POST", `/api/schools/${DEMO_SLUG}/action-requests`, { ...base, type },
      ]
    ),
    ["PATCH", `/api/schools/${DEMO_SLUG}/action-requests`, { request_id: "demo1-action-discount", decision: "approved" }],
    ["PATCH", `/api/schools/${DEMO_SLUG}/action-requests`, { request_id: "demo1-action-discount", decision: "cancelled" }],
    ["POST", `/api/schools/${DEMO_SLUG}/student-actions`, { ...base, type: "attestation" }],
    ["PATCH", `/api/schools/${DEMO_SLUG}/student-actions`, { request_id: "x" }],
    ["POST", "/api/guardian/actions", { ...base, type: "guardian_message", student_id: DEMO_STUDENT_ID }],
    ["POST", `/api/schools/${DEMO_SLUG}/accounting/payments`, { student_id: DEMO_STUDENT_ID, montant_gnf: 1000 }],
    ["PATCH", `/api/schools/${DEMO_SLUG}/accounting/payments/demo1-payment-pending-003/validation`, { action: "validate" }],
    ["POST", `/api/schools/${DEMO_SLUG}/students`, { nom: "Test", prenom: "Test" }],
    ["POST", `/api/schools/${DEMO_SLUG}/attendance`, { student_id: DEMO_STUDENT_ID, statut: "present" }],
    ["POST", `/api/schools/${DEMO_SLUG}/official-documents`, { student_id: DEMO_STUDENT_ID }],
    ["POST", `/api/schools/${DEMO_SLUG}/announcements`, { title: "Test" }],
    ["DELETE", `/api/schools/${DEMO_SLUG}/students/${DEMO_STUDENT_ID}`, {}],
  ];
  for (const actor of ["student", "guardian"] as const) {
    for (const [method, path, body] of writes) {
      const result = api(state, actor, method, path, body);
      assert.equal(result.status, 403, `${actor} ${method} ${path}`);
      assert.equal((result.json as { error?: string }).error, READ_ONLY_ERROR, `${actor} ${method} ${path}`);
    }
  }
  assert.equal(state.actionRequests.length, before.requests);
  assert.equal(state.payments.length, before.payments);
  assert.equal(state.students.length, before.students);
  assert.equal(state.attendance.length, before.attendance);
});

test("démo : consultation étudiant et parent toujours OK, aucune demande étudiante/parent seedée", () => {
  const state = createDemoState();
  assert.ok(state.actionRequests.every(
    (item) => item.requester_role !== "student" && item.requester_role !== "guardian"
  ));
  const portal = api(state, "student", "GET", `/api/schools/${DEMO_SLUG}/student-portal`);
  assert.equal(portal.status, 200);
  const portalJson = portal.json as { finance: { pending_payments: unknown[]; collected_gnf: number }; results: unknown[] };
  assert.ok(portalJson.finance.pending_payments.length > 0);
  assert.ok(portalJson.finance.collected_gnf > 0);
  const report = api(state, "guardian", "GET", `/api/schools/${DEMO_SLUG}/guardian/monthly-reports`);
  assert.equal(report.status, 200);
  assert.equal(api(state, "student", "GET", "/api/notifications?limit=5&offset=0").status, 200);
  assert.equal(api(state, "guardian", "GET", "/api/notifications?limit=5&offset=0").status, 200);
  assert.equal(api(state, "student", "GET", `/api/schools/${DEMO_SLUG}/student-actions`).status, 200);
});
