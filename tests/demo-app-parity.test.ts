import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createDemoState, DEMO_SLUG } from "../src/lib/demo-app-store.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";

const api = (state: ReturnType<typeof createDemoState>, actor: Parameters<typeof handleDemoApi>[1], method: string, path: string, body: Record<string, unknown> = {}) =>
  handleDemoApi(state, actor, method, path, body);

const json = (result: ReturnType<typeof handleDemoApi>) => result.json as Record<string, any>;

test("démo parité : l'ancien code démo dupliqué a disparu, la démo rend les composants de l'app", () => {
  for (const path of [
    "src/components/demo/Demo1Workspace.tsx",
    "src/components/demo/Demo1ParitySections.tsx",
    "src/components/demo/Demo1Workspace.module.css",
    "src/lib/demo1-parity.ts",
    "src/lib/demo1-permissions.ts",
  ]) {
    assert.equal(existsSync(path), false, path);
  }
  const demo = readFileSync("src/components/demo/DemoApp.tsx", "utf8");
  for (const component of [
    "SchoolShell",
    "DirectorDashboardLive",
    "RoleDashboardInsights",
    "AccountingWorkspace",
    "AttendanceWorkspace",
    "StudentManager",
    "TeacherWorkspace",
    "QrWorkspace",
    "SettingsHub",
    "AccountWorkspace",
    "ReportsWorkspace",
    "SupportWorkspace",
    "AdmissionsWorkspace",
    "ScolariteTreatment",
    "StudentPortal",
    "GuardianMonthlyReports",
    "ParentSpace",
    "NotificationCenter",
    "CandidatePortal",
    "ActionInbox",
  ]) {
    assert.ok(demo.includes(component), component);
  }
  const page = readFileSync("src/app/demo/etablissement-1/page.tsx", "utf8");
  assert.ok(page.includes("DemoApp"));
});

test("démo parité : aucun appel réseau réel, interception /api locale uniquement", () => {
  const demo = readFileSync("src/components/demo/DemoApp.tsx", "utf8");
  assert.ok(demo.includes('url.pathname.startsWith("/api/")'));
  assert.ok(demo.includes("handleDemoApi"));
  for (const path of ["src/lib/demo-app-store.ts", "src/lib/demo-app-api.ts"]) {
    const source = readFileSync(path, "utf8");
    assert.ok(!source.includes("fetch("), path);
    assert.ok(!source.toLowerCase().includes("supabase"), path);
  }
  // Une route inconnue répond localement en 404, jamais un appel sortant.
  const state = createDemoState();
  const result = api(state, "director", "GET", "/api/schools/autre-ecole/students");
  assert.equal(result.status, 404);
});

test("impact croisé lecture seule : la comptabilité encaisse, l'étudiant voit, il ne déclare rien", () => {
  const state = createDemoState();
  const portalBefore = json(api(state, "student", "GET", `/api/schools/${DEMO_SLUG}/student-portal`));
  const collectedBefore = portalBefore.finance.collected_gnf;
  assert.ok(portalBefore.finance.pending_payments.length > 0);

  // L'étudiant ne peut plus déclarer un paiement (lecture seule).
  const declared = api(state, "student", "POST", `/api/schools/${DEMO_SLUG}/action-requests`, {
    type: "payment_declaration",
    title: "Paiement déclaré — test",
    details: "Virement de test déclaré par l'étudiant.",
    amount_gnf: 400000,
    idempotency_key: "test-declaration-001",
  });
  assert.equal(declared.status, 403);
  assert.equal(json(declared).error, "lecture_seule_etudiant_parent");

  // La comptabilité encaisse au guichet pour l'étudiant de démo.
  const fee = state.fees.find((item) => item.classe_id === state.students[0].classe_id) ?? state.fees[0];
  const collected = api(state, "accountant", "POST", `/api/schools/${DEMO_SLUG}/accounting/payments`, {
    student_id: "demo1-student-001",
    fee_id: fee.id,
    montant_gnf: 400000,
    recu_le: state.today,
    note: "Encaissement guichet (test démo)",
  });
  assert.equal(collected.status, 201);

  const portalAfter = json(api(state, "student", "GET", `/api/schools/${DEMO_SLUG}/student-portal`));
  assert.equal(portalAfter.finance.collected_gnf, collectedBefore + 400000);

  // Étudiant et parent sont notifiés, en consultation uniquement.
  const notifications = json(api(state, "student", "GET", "/api/notifications?limit=10&offset=0"));
  assert.ok(notifications.notifications.some((item: any) => String(item.title).includes("encaissé")));
  const guardianNotifications = json(api(state, "guardian", "GET", "/api/notifications?limit=10&offset=0"));
  assert.ok(guardianNotifications.notifications.some((item: any) => String(item.title).includes("encaissé")));
  const report = json(api(state, "guardian", "GET", `/api/schools/${DEMO_SLUG}/guardian/monthly-reports`));
  assert.equal(report.reports.length, 1);
});

test("impact croisé : la Direction approuve une remise, la bourse apparaît côté comptabilité", () => {
  const state = createDemoState();
  const inbox = json(api(state, "director", "GET", `/api/schools/${DEMO_SLUG}/action-requests`));
  const discount = inbox.inbox.find((item: any) => item.type === "fee_discount");
  assert.ok(discount);
  const decided = api(state, "director", "PATCH", `/api/schools/${DEMO_SLUG}/action-requests`, {
    request_id: discount.id,
    decision: "approved",
  });
  assert.equal(decided.status, 200);
  const scholarships = json(
    api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/accounting/scholarships`)
  );
  assert.ok(scholarships.scholarships.some((item: any) => item.kind === "reduction" && item.amount_gnf === 250000));
});

test("impact croisé : valider un paiement en attente le fait entrer dans les encaissés", () => {
  const state = createDemoState();
  const overviewBefore = json(api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/overview`));
  const result = api(
    state,
    "accountant",
    "PATCH",
    `/api/schools/${DEMO_SLUG}/accounting/payments/demo1-payment-pending-001/validation`,
    { action: "validate" }
  );
  assert.equal(result.status, 200);
  const overviewAfter = json(api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/overview`));
  assert.equal(overviewAfter.finance.collected, overviewBefore.finance.collected + 1000000);
});

test("impact croisé : le candidat soumet, les admissions voient et décident, le candidat est notifié", () => {
  const state = createDemoState();
  const created = api(state, "candidate", "POST", "/api/admissions/candidates/me/applications", {
    admission_program_id: state.catalogue[0].id,
    form_data: { program_name: "Licence Gestion" },
  });
  assert.equal(created.status, 201);
  const applicationId = json(created).application.id;
  const submitted = api(state, "candidate", "PATCH", `/api/admissions/candidates/me/applications/${applicationId}`, {
    submit: true,
  });
  assert.equal(submitted.status, 200);

  const admissions = json(
    api(state, "admissions", "GET", `/api/schools/${DEMO_SLUG}/admissions/applications?page=1&perPage=25`)
  );
  assert.ok(admissions.applications.some((app: any) => app.id === applicationId && app.status === "submitted"));

  const decided = api(
    state,
    "director",
    "PATCH",
    `/api/schools/${DEMO_SLUG}/admissions/applications/${applicationId}`,
    { status: "accepted", decision_reason: "Dossier complet (test démo)." }
  );
  assert.equal(decided.status, 200);
  const mine = json(api(state, "candidate", "GET", "/api/admissions/candidates/me/applications?perPage=20"));
  assert.equal(mine.applications.find((app: any) => app.id === applicationId).status, "accepted");
  const notifications = json(api(state, "candidate", "GET", "/api/admissions/candidates/me/notifications?perPage=10"));
  assert.ok(notifications.notifications.some((item: any) => String(item.message).includes("accepted")));
});

test("impact croisé : un pointage saisi par la scolarité apparaît dans l'historique des présences", () => {
  const state = createDemoState();
  const course = state.courses[0];
  const student = state.students.find((item) => item.classe_id === course.classe_id)!;
  const created = api(state, "registrar", "POST", `/api/schools/${DEMO_SLUG}/attendance`, {
    student_id: student.id,
    course_id: course.id,
    date: state.today,
    heure: "08:10",
    statut: "present",
    motif: "Pointage test démo",
  });
  assert.equal(created.status, 201);
  const history = json(
    api(state, "teacher", "GET", `/api/schools/${DEMO_SLUG}/attendance?date=${state.today}&cours=${course.id}&page=1&perPage=25`)
  );
  assert.ok(history.attendances.some((entry: any) => entry.student_id === student.id && entry.statut === "present"));
});

test("démo parité : les écrans principaux répondent depuis l'état fictif", () => {
  const state = createDemoState();
  const checks: [Parameters<typeof handleDemoApi>[1], string][] = [
    ["registrar", `/api/schools/${DEMO_SLUG}/students?page=1&perPage=25`],
    ["registrar", `/api/schools/${DEMO_SLUG}/classes`],
    ["registrar", `/api/schools/${DEMO_SLUG}/teachers`],
    ["registrar", `/api/schools/${DEMO_SLUG}/courses`],
    ["director", `/api/schools/${DEMO_SLUG}/members`],
    ["director", `/api/schools/${DEMO_SLUG}/overview`],
    ["director", `/api/schools/${DEMO_SLUG}/search?q=diallo`],
    ["accountant", `/api/schools/${DEMO_SLUG}/accounting/lookup?q=diallo`],
    ["accountant", `/api/schools/${DEMO_SLUG}/accounting/payment-methods`],
    ["accountant", `/api/schools/${DEMO_SLUG}/accounting/fee-schedules`],
    ["registrar", `/api/schools/${DEMO_SLUG}/school-life/fees`],
    ["director", `/api/schools/${DEMO_SLUG}/support/tickets`],
    ["director", `/api/schools/${DEMO_SLUG}/support/incidents`],
    ["admissions", `/api/schools/${DEMO_SLUG}/admissions/applications?page=1&perPage=25`],
    ["admissions", `/api/schools/${DEMO_SLUG}/admissions/programs`],
    ["teacher", `/api/schools/${DEMO_SLUG}/lesson-logs`],
    ["director", `/api/schools/${DEMO_SLUG}/teaching-sessions`],
    ["director", `/api/schools/${DEMO_SLUG}/faculties`],
    ["director", `/api/schools/${DEMO_SLUG}/subscription`],
    ["student", `/api/schools/${DEMO_SLUG}/student-portal`],
    ["guardian", `/api/schools/${DEMO_SLUG}/guardian/monthly-reports`],
    ["guardian", `/api/schools/${DEMO_SLUG}/guardian/results`],
    ["registrar", `/api/schools/${DEMO_SLUG}/student-results/ranking`],
    ["guardian", `/api/schools/${DEMO_SLUG}/guardian/overview`],
    ["guardian", `/api/schools/${DEMO_SLUG}/guardian/attendance?student_id=demo1-student-001`],
    ["guardian", `/api/schools/${DEMO_SLUG}/guardian/payments?student_id=demo1-student-001`],
    ["guardian", `/api/schools/${DEMO_SLUG}/guardian/announcements`],
    ["candidate", "/api/admissions/programs"],
    ["candidate", "/api/admissions/candidates/auth/session"],
    ["director", "/api/notifications?limit=6&offset=0"],
    ["director", "/api/notifications/preferences"],
  ];
  for (const [actor, path] of checks) {
    const result = api(state, actor, "GET", path);
    assert.equal(result.status, 200, `${actor} ${path}`);
  }
});
