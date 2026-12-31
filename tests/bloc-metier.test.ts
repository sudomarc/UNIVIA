import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildObligations,
  overdueStudentAlertDedupeKey,
} from "../src/lib/overdue.ts";
import {
  overdueStudentAlertEvent,
  quotaAlertEvent,
} from "../src/lib/notification-emit.ts";
import { validateNotificationEvent } from "../src/lib/notification-events.ts";
import {
  authorizePortalDocument,
  portalDocumentStoragePath,
  PORTAL_DOCUMENT_SIGNED_URL_TTL_SECONDS,
} from "../src/lib/student-portal.ts";
import { buildTranscript, buildTranscriptPdf } from "../src/lib/transcript.ts";
import {
  accountingReportPrintLines,
  buildAccountingReport,
  buildAccountingReportCsv,
  parseAccountingReportFilters,
} from "../src/lib/comptabilite.ts";
import {
  scolariteTaskTiming,
  sortScolariteTasksByUrgency,
  summarizeQueueTiming,
} from "../src/lib/scolarite-workspace.ts";
import {
  evaluateQuota,
  quotaAlerts,
  storageGbFromBytes,
} from "../src/lib/quotas.ts";
import { createDemoState, DEMO_SLUG, DEMO_STUDENT_ID } from "../src/lib/demo-app-store.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";

/**
 * Bloc métier #316 #203 #202 #201 #187 #211 : manques précis d'audit.
 * Aucune prod, aucune vraie donnée, aucun envoi réel.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// --- #316 ---------------------------------------------------------------

test("#316 obligations hors échéancier, échéancier prioritaire, sans double compte", () => {
  const obligations = buildObligations({
    installments: [
      { student_id: "s1", fee_id: "f1", amount_gnf: 60_000, due_date: "2026-12-01" },
      { student_id: "s1", fee_id: "f1", amount_gnf: 40_000, due_date: "2027-01-01" },
    ],
    fees: [
      { id: "f1", classe_id: "c1", montant_gnf: 100_000, echeance: "2026-12-01" },
      { id: "f2", classe_id: "c1", montant_gnf: 50_000, echeance: "2026-12-10" },
      { id: "f3", classe_id: "c1", montant_gnf: 30_000, echeance: null },
      { id: "f4", classe_id: "c2", montant_gnf: 99_000, echeance: "2026-12-01" },
    ],
    students: [
      { id: "s1", classe_id: "c1" },
      { id: "s2", classe_id: "c1" },
    ],
    coverageByStudentFee: new Map([
      ["s1:f1", 60_000],
      ["s1:f2", 20_000],
    ]),
    todayIso: "2026-12-17",
  });
  const byKey = new Map(obligations.map((o) => [o.key, o]));
  // Échéancier s1/f1 : premier versement soldé, second à échoir, pas de doublon fee.
  assert.equal(byKey.get("s1:f1:2026-12-01")?.state, "solde");
  assert.equal(byKey.get("s1:f1:2027-01-01")?.state, "a_echoir");
  assert.equal(obligations.filter((o) => o.student_id === "s1" && o.fee_id === "f1").length, 2);
  // Hors échéancier partiel en retard.
  const f2 = byKey.get("s1:f2:2026-12-10");
  assert.equal(f2?.source, "fee");
  assert.equal(f2?.state, "partiellement_paye");
  assert.equal(f2?.remaining_gnf, 30_000);
  assert.equal(f2?.days_overdue, 7);
  // Sans échéance : impayé, aucune date inventée, pas en retard.
  const f3 = byKey.get("s1:f3:sans-echeance");
  assert.equal(f3?.state, "impaye");
  assert.equal(f3?.due_date, null);
  assert.equal(f3?.days_overdue, 0);
  // Autre classe jamais incluse ; s2 sans couverture en retard sur f1/f2.
  assert.equal(obligations.some((o) => o.fee_id === "f4"), false);
  assert.equal(byKey.get("s2:f2:2026-12-10")?.state, "en_retard");
});

test("#316 notification étudiant lecture seule, payload minimal, dédupliquée", () => {
  const event = overdueStudentAlertEvent({
    studentId: "s1",
    feeId: "f2",
    dueDate: "2026-12-10",
    thresholdDays: 7,
    schoolSlug: "ecole-a",
  });
  assert.equal(event.action_path, "/ecole-a/student-portal");
  assert.deepEqual(Object.keys(event.payload ?? {}).sort(), ["deadline", "threshold"]);
  assert.equal(JSON.stringify(event.payload).includes("30000"), false);
  assert.equal(
    event.dedupe_key,
    overdueStudentAlertDedupeKey({
      studentId: "s1",
      feeId: "f2",
      dueDate: "2026-12-10",
      thresholdDays: 7,
    })
  );
  assert.equal(validateNotificationEvent(event, "ecole-a").ok, true);
  // Canal message simulé réservé comptabilité : étudiant in-app seul.
  assert.match(read("src/lib/notification-message.ts"), /"payment\.overdue_alert": \["accountant"\]/);
  const route = read("src/app/api/schools/[slug]/accounting/overdue/route.ts");
  assert.match(route, /student_account_links/);
  assert.match(route, /students_without_link/);
  assert.match(route, /sanctions_applied: 0/);
  assert.doesNotMatch(route, /block|sanction_applied: [1-9]/);
});

// --- #203 ---------------------------------------------------------------

test("#203 document personnel : ID forgé autre étudiant/tenant/révoqué refusé", () => {
  const doc = {
    id: "d1",
    school_id: "school-a",
    student_id: "s1",
    status: "valid",
    document_type: "attestation_scolarite",
    reference: "DOC-1",
  };
  assert.equal(authorizePortalDocument(doc, { schoolId: "school-a", studentId: "s1" }).ok, true);
  for (const forged of [
    { ...doc, student_id: "s2" },
    { ...doc, school_id: "school-b" },
    { ...doc, status: "revoked" },
    { ...doc, student_id: null },
    null,
  ]) {
    const result = authorizePortalDocument(forged, { schoolId: "school-a", studentId: "s1" });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 404);
  }
  assert.equal(PORTAL_DOCUMENT_SIGNED_URL_TTL_SECONDS, 60);
  assert.equal(
    portalDocumentStoragePath({ schoolId: "school-a", studentId: "s1", documentId: "d1" }),
    "school-a/student-portal/s1/d1.pdf"
  );
  const route = read(
    "src/app/api/schools/[slug]/student-portal/documents/[id]/download/route.ts"
  );
  assert.match(route, /createSignedUrl\(storagePath, PORTAL_DOCUMENT_SIGNED_URL_TTL_SECONDS/);
  assert.match(route, /resolvePortalContext/);
  assert.match(route, /\.eq\("student_id", studentId\)/);
  assert.match(route, /matchesOfficialDocumentContentHash/);
});

// --- #187 ---------------------------------------------------------------

test("#187 relevé versionné : publiés du seul étudiant, non officiel, PDF", () => {
  const base = {
    schoolName: "École A",
    studentName: "Awa Diallo",
    matricule: "M-1",
    studentId: "s1",
    generatedAt: "2026-12-30T00:00:00.000Z",
  };
  const results = [
    {
      id: "r1", student_id: "s1", status: "published", average: 14.5,
      credits_earned: 30, decision: "admitted", published_at: "2026-12-01",
      period_label: "Semestre 1", academic_rule_id: "rule-1",
      deliberation_reference: "PV-2026-01", revision: 1,
    },
    {
      id: "r2", student_id: "s1", status: "calculated", average: 9,
      credits_earned: 0, decision: null, published_at: null,
      period_label: "Semestre 2",
    },
    {
      id: "r3", student_id: "s2", status: "published", average: 18,
      credits_earned: 30, decision: "admitted", published_at: "2026-12-01",
      period_label: "Semestre 1",
    },
  ];
  const transcript = buildTranscript({ ...base, results });
  assert.equal(transcript.official, false);
  assert.equal(transcript.results.length, 1);
  assert.equal(transcript.total_credits, 30);
  assert.match(transcript.version, /^REL-[0-9A-F]{12}$/);
  assert.ok(transcript.lines.some((line) => line.includes("ne vaut pas releve")));
  assert.ok(transcript.lines.some((line) => line.includes("PV-2026-01")));
  // Version stable à contenu égal, différente après correction publiée.
  assert.equal(buildTranscript({ ...base, results }).version, transcript.version);
  const corrected = results.map((r) => (r.id === "r1" ? { ...r, average: 15, revision: 2 } : r));
  assert.notEqual(buildTranscript({ ...base, results: corrected }).version, transcript.version);
  const pdf = buildTranscriptPdf(transcript);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 4)), "%PDF");
});

// --- #202 ---------------------------------------------------------------

test("#202 rapport compta : filtres, totaux cohérents écran/CSV/impression", () => {
  const raw = {
    payments: [
      { id: "p1", montant_gnf: 100_000, recu_le: "2026-12-05", validation_status: "validated" as const, student_name: "Awa Diallo", fee_label: "Tranche 1" },
      { id: "p2", montant_gnf: 50_000, recu_le: "2026-12-06", validation_status: "pending" as const, student_name: "Mamadou Bah", fee_label: "Tranche 1" },
      { id: "p3", montant_gnf: 70_000, recu_le: "2026-11-06", validation_status: "legacy" as const, student_name: "Awa Diallo", fee_label: "Tranche 1" },
    ],
    expenses: [
      { id: "e1", libelle: "Papier", categorie: "fournitures" as const, montant_gnf: 10_000, date_depense: "2026-12-07" },
      { id: "e2", libelle: "Loyer annulé", categorie: "loyer" as const, montant_gnf: 90_000, date_depense: "2026-12-08", cancelled_at: "2026-12-09" },
    ],
  };
  const filters = { from: "2026-12-01", to: "2026-12-31" };
  const report = buildAccountingReport(raw, filters);
  assert.equal(report.totaux.recettes_gnf, 100_000);
  assert.equal(report.totaux.depenses_gnf, 10_000);
  assert.equal(report.totaux.solde_gnf, 90_000);
  assert.equal(report.totaux.nb_non_comptabilisees, 2);
  const csv = buildAccountingReportCsv(report);
  assert.match(csv, /total_recettes.*100000/);
  assert.match(csv, /solde.*90000/);
  const lines = accountingReportPrintLines({
    schoolName: "École A", filters, report, generatedAt: "2026-12-30",
  });
  assert.ok(lines.some((line) => line.includes("Solde : 90000 GNF")));
  // Filtres : statut, catégorie, recherche, type.
  assert.equal(buildAccountingReport(raw, { status: "pending" }).rows.length, 1);
  assert.equal(buildAccountingReport(raw, { categorie: "fournitures" }).rows.length, 1);
  assert.equal(buildAccountingReport(raw, { query: "awa" }).rows.length, 2);
  assert.equal(buildAccountingReport(raw, { kind: "depense" }).totaux.recettes_gnf, 0);
  const parsed = parseAccountingReportFilters(
    new URLSearchParams("from=2026-13-01&kind=recette")
  );
  assert.equal(parsed.ok, false);
  const route = read("src/app/api/schools/[slug]/accounting/report/route.ts");
  assert.match(route, /canAccessAccountingWorkspace/);
  assert.match(route, /format === "csv"/);
  assert.match(route, /format === "print"/);
});

// --- #201 ---------------------------------------------------------------

test("#201 files scolarité : ancienneté, échéance réelle, tri urgent", () => {
  const overdue = scolariteTaskTiming({
    createdAt: "2026-12-20T09:00:00.000Z",
    dueDate: "2026-12-25",
    todayIso: "2026-12-30",
  });
  assert.equal(overdue.age_days, 10);
  assert.equal(overdue.days_overdue, 5);
  assert.match(overdue.label, /dépassée de 5/);
  const noDue = scolariteTaskTiming({ createdAt: "2026-12-30", todayIso: "2026-12-30" });
  assert.equal(noDue.days_overdue, 0);
  assert.equal(noDue.label, "En attente aujourd'hui");
  const sorted = sortScolariteTasksByUrgency([
    { id: "a", timing: noDue },
    { id: "b", timing: overdue },
  ]);
  assert.equal(sorted[0].id, "b");
  const summary = summarizeQueueTiming([overdue, noDue]);
  assert.equal(summary.oldest_age_days, 10);
  assert.equal(summary.overdue_count, 1);
  assert.equal(summarizeQueueTiming([]).label, "Aucune tâche");
});

// --- #211 ---------------------------------------------------------------

test("#211 quotas : stockage/scans mesurés, alertes sans blocage inventé", () => {
  assert.equal(storageGbFromBytes(1_500_000_000), 1.5);
  assert.equal(storageGbFromBytes(0), 0);
  const evaluations = [
    evaluateQuota("storage_gb", 19, 20),
    evaluateQuota("scans", 500, null),
    evaluateQuota("students", 2100, 2000),
    evaluateQuota("users", 10, 50),
  ];
  const alerts = quotaAlerts(evaluations, "2026-12");
  assert.deepEqual(alerts.map((a) => a.metric), ["storage_gb", "students"]);
  assert.ok(alerts.every((a) => a.action === "warn"));
  assert.equal(alerts[0].dedupe_key, "quota:storage_gb:2026-12:warning");
  const event = quotaAlertEvent({
    metric: "storage_gb", state: "warning", period: "2026-12", schoolSlug: "ecole-a",
  });
  assert.equal(validateNotificationEvent(event, "ecole-a").ok, true);
  const server = read("src/lib/quotas-server.ts");
  assert.match(server, /scholarship_documents/);
  assert.match(server, /application_documents/);
  assert.match(server, /\.eq\("source", "scan"\)/);
  assert.match(server, /max_scans: null/);
  const usageRoute = read("src/app/api/schools/[slug]/subscription/usage/route.ts");
  assert.match(usageRoute, /blocking_policy: "a_decider"/);
  assert.match(usageRoute, /blocking_applied: false/);
  assert.match(read("src/app/api/platform/usage/route.ts"), /requirePlatformDev/);
});

// --- Démo parité ----------------------------------------------------------

test("démo parité : overdue, rapport, portail, relevé, quotas", () => {
  const state = createDemoState();
  const api = (actor: Parameters<typeof handleDemoApi>[1], method: string, path: string, body: Record<string, unknown> = {}) =>
    handleDemoApi(state, actor, method, path, body);
  const json = (result: ReturnType<typeof handleDemoApi>) =>
    result.json as Record<string, any>;

  const overdue = json(api("accountant", "GET", `/api/schools/${DEMO_SLUG}/accounting/overdue`));
  assert.ok(overdue.overdue.length > 0);
  assert.ok(overdue.overdue.every((o: any) => o.source === "fee" && o.days_overdue > 0));
  assert.equal(api("registrar", "GET", `/api/schools/${DEMO_SLUG}/accounting/overdue`).status, 403);
  const relance = json(api("accountant", "POST", `/api/schools/${DEMO_SLUG}/accounting/overdue`, {}));
  assert.equal(relance.sanctions_applied, 0);
  assert.ok(relance.student_alerts_considered > 0);

  const report = json(api("accountant", "GET", `/api/schools/${DEMO_SLUG}/accounting/report?kind=recette`));
  assert.ok(report.rows.every((row: any) => row.type === "recette"));
  const csv = api("accountant", "GET", `/api/schools/${DEMO_SLUG}/accounting/report?format=csv`);
  assert.match(csv.text ?? "", /total_recettes/);
  assert.equal(api("director", "GET", `/api/schools/${DEMO_SLUG}/accounting/report`).status, 403);

  const download = json(api("student", "GET", `/api/schools/${DEMO_SLUG}/student-portal/documents/demo1-doc-001/download`));
  assert.equal(download.expires_in, 60);
  assert.equal(
    api("student", "GET", `/api/schools/${DEMO_SLUG}/student-portal/documents/demo1-doc-999/download`).status,
    404
  );
  assert.equal(
    api("student", "GET", `/api/schools/${DEMO_SLUG}/student-portal/documents/demo1-doc-001/download?student_id=autre`).status,
    403
  );
  const transcript = json(api("student", "GET", `/api/schools/${DEMO_SLUG}/student-portal/transcript?format=json`));
  assert.equal(transcript.official, false);
  assert.ok(transcript.results.every((r: any) => r.student_id === DEMO_STUDENT_ID && r.status === "published"));

  const usage = json(api("director", "GET", `/api/schools/${DEMO_SLUG}/subscription/usage`));
  assert.deepEqual(
    usage.usage.map((entry: any) => entry.metric_name).sort(),
    ["scans", "storage_gb", "students", "users"]
  );
  assert.equal(usage.blocking_policy, "a_decider");
  const declared = api("director", "POST", `/api/schools/${DEMO_SLUG}/subscription/usage`, { value: 999 });
  assert.equal(declared.status, 403);
  const evaluated = json(api("director", "POST", `/api/schools/${DEMO_SLUG}/subscription/usage`, { action: "evaluate_alerts" }));
  assert.equal(evaluated.blocking_applied, false);
});
