import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoState, DEMO_SLUG, DEMO_STUDENT_ID } from "../src/lib/demo-app-store.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";
import { validateGradeRow } from "../src/lib/grade-entry.ts";
import { ageLabel } from "../src/lib/work-queue.ts";
import { emitNotificationEvent, processNotificationOutbox } from "../src/lib/notification-emit.ts";
import { READ_ONLY_ERROR } from "../src/lib/action-requests.ts";

/**
 * Matrice actions/réactions (2026-12-23), §10 : les 8 scénarios joués
 * de bout en bout sur la démo parité app, état fictif partagé entre
 * rôles. Chaque scénario se termine par ce que chaque rôle observe.
 * Limites honnêtes : le scan téléphone réel reste #420, l'envoi réel
 * de notification reste #586 (scénario 8 le prouve), la sync
 * quotidienne du modèle local-first n'est pas simulée ici (démo web).
 */

const S = `/api/schools/${DEMO_SLUG}`;
type State = ReturnType<typeof createDemoState>;
const api = (state: State, actor: Parameters<typeof handleDemoApi>[1], method: string, path: string, body: Record<string, unknown> = {}) =>
  handleDemoApi(state, actor, method, path, body);
const json = (r: ReturnType<typeof handleDemoApi>) => r.json as Record<string, any>;

test("scénario 1 argent : encaissement guichet, même montant partout, clôture du jour", () => {
  const state = createDemoState();
  const collectedBefore = json(api(state, "student", "GET", `${S}/student-portal`)).finance.collected_gnf;
  const overviewBefore = json(api(state, "director", "GET", `${S}/overview`)).finance.collected;

  const pay = api(state, "accountant", "POST", `${S}/accounting/payments`, {
    student_id: DEMO_STUDENT_ID, fee_id: state.fees[0].id, montant_gnf: 250000, method: "especes",
  });
  assert.equal(pay.status, 201);
  const paymentId = json(pay).payment.id;

  // Étudiant, parent, Direction : le même montant, partout.
  assert.equal(json(api(state, "student", "GET", `${S}/student-portal`)).finance.collected_gnf, collectedBefore + 250000);
  assert.ok(json(api(state, "guardian", "GET", `${S}/guardian/payments`)).payments.some((p: any) => p.id === paymentId && p.montant_gnf === 250000));
  assert.equal(json(api(state, "director", "GET", `${S}/overview`)).finance.collected, overviewBefore + 250000);
  assert.equal(api(state, "accountant", "GET", `${S}/accounting/payments/${paymentId}/receipt`).status, 200);
  assert.ok(state.notifications.some((n) => n.title === "Paiement encaissé" && n.recipient_user_id === "demo1-guardian-user-001"));

  // Clôture : écart sans note refusé, écart nul accepté, rejeu refusé.
  const summary = json(api(state, "accountant", "GET", `${S}/cash-closure`)).summary;
  assert.equal(summary.cashExpectedGnf, 250000);
  const bad = api(state, "accountant", "POST", `${S}/cash-closure`, { counted_cash_gnf: 240000 });
  assert.equal(bad.status, 400);
  assert.equal(json(bad).error, "note_requise_si_ecart");
  assert.equal(json(bad).discrepancy_gnf, -10000);
  const closure = api(state, "accountant", "POST", `${S}/cash-closure`, { counted_cash_gnf: 250000 });
  assert.equal(closure.status, 201);
  assert.equal(json(closure).closure.discrepancy_gnf, 0);
  assert.equal(api(state, "accountant", "POST", `${S}/cash-closure`, { counted_cash_gnf: 250000 }).status, 409);
  assert.ok(state.notifications.some((n) => n.title === "Clôture de journée" && n.recipient_user_id === "demo1-user-director"));
});

test("scénario 2 présence : scan QR, rejeu sans doublon, enseignant/Direction/parent voient", () => {
  const state = createDemoState();
  const student = state.students.find((s) => s.id === "demo1-student-002")!;
  const course = state.courses.find(
    (c) => !state.attendance.some((a) => a.student_id === student.id && a.course_id === c.id)
  )!;
  const before = state.attendance.length;

  const scan = api(state, "attendance_agent", "POST", `${S}/scan`, { code_qr: student.code_qr, course_id: course.id });
  assert.equal(scan.status, 201);
  assert.equal(json(scan).attendance.statut, "present");
  assert.equal(json(scan).attendance.source, "qr");

  // Resynchronisation / double scan : présence unique, aucun doublon.
  const replay = api(state, "attendance_agent", "POST", `${S}/scan`, { code_qr: student.code_qr, course_id: course.id });
  assert.equal(replay.status, 200);
  assert.equal(json(replay).deduplicated, true);
  assert.equal(state.attendance.length, before + 1);
  assert.equal(api(state, "attendance_agent", "POST", `${S}/scan`, { code_qr: "DEMO-QR-INCONNU" }).status, 404);
  assert.equal(api(state, "teacher", "POST", `${S}/scan`, { code_qr: student.code_qr, course_id: course.id }).status, 403);

  // Enseignant et Direction lisent la présence du jour sans appel oral.
  const today = json(api(state, "teacher", "GET", `${S}/attendance?date=${state.today}`));
  assert.ok(today.attendances.some((a: any) => a.student_id === student.id && a.statut === "present"));
  // Direction : tout l'établissement ; enseignant scopé à ses cours
  // (total inférieur ou égal, jamais les cours des collègues).
  const directorTotal = json(api(state, "director", "GET", `${S}/attendance?date=${state.today}`)).total;
  assert.ok(directorTotal >= today.total);
  // Parent : présence de son enfant en consultation.
  const guardian = json(api(state, "guardian", "GET", `${S}/guardian/attendance`)).attendance;
  assert.ok(guardian.length > 0 && guardian.every((a: any) => a.student_id === DEMO_STUDENT_ID));
  const report = json(api(state, "guardian", "GET", `${S}/guardian/monthly-reports`)).reports[0];
  assert.ok(report.present_count >= 1);
});

test("scénario 3 notes : invisible avant publication, visible après, présent sans score ≠ zéro", () => {
  const state = createDemoState();
  // Présent sans score : jamais transformé en zéro.
  const missing = validateGradeRow({
    draft: { gradeState: "manquante", scoreText: "", correctionReason: "" },
    maxScore: 20, existingStatus: null,
  });
  assert.deepEqual(missing, { ok: true, score: null });
  const presentNoScore = validateGradeRow({
    draft: { gradeState: "present", scoreText: "", correctionReason: "" },
    maxScore: 20, existingStatus: null,
  });
  assert.equal(presentNoScore.ok, false); // refusé, jamais converti en zéro

  const resultsBefore = json(api(state, "student", "GET", `${S}/student-portal`)).results.map((r: any) => r.id);
  const grade = api(state, "teacher", "POST", `${S}/student-grades`, { student_id: DEMO_STUDENT_ID, score: 17, status: "submitted" });
  assert.equal(grade.status, 201);
  assert.equal(api(state, "registrar", "PATCH", `${S}/student-grades`, { id: json(grade).grade.id, action: "validate" }).status, 200);
  // Note saisie/validée mais résultat non publié : famille ne voit rien de nouveau.
  assert.deepEqual(json(api(state, "student", "GET", `${S}/student-portal`)).results.map((r: any) => r.id), resultsBefore);
  assert.ok(!json(api(state, "guardian", "GET", `${S}/guardian/results`)).results.some((r: any) => r.id === "demo1-result-002"));

  // Publication directe d'un résultat seulement calculé : refusée.
  assert.equal(api(state, "registrar", "POST", `${S}/student-results`, { result_id: "demo1-result-001", action: "publish" }).status, 409);
  // Direction valide les délibérations, Scolarité publie.
  assert.equal(api(state, "director", "PATCH", `${S}/action-requests`, { request_id: "demo1-action-deliberation", decision: "approved" }).status, 200);
  assert.equal(api(state, "registrar", "POST", `${S}/student-results`, { result_id: "demo1-result-002", action: "publish" }).status, 200);

  const studentResults = json(api(state, "student", "GET", `${S}/student-portal`)).results;
  assert.ok(studentResults.some((r: any) => r.id === "demo1-result-002" && r.average === 13.8));
  const guardianResults = json(api(state, "guardian", "GET", `${S}/guardian/results`)).results;
  assert.ok(guardianResults.some((r: any) => r.id === "demo1-result-002" && r.student_name === "Mamadou Diallo"));
});

test("scénario 4 décision : refus sans motif impossible, motif vu, approbation appliquée et vue par la famille", () => {
  const state = createDemoState();
  const create = (key: string) => api(state, "accountant", "POST", `${S}/action-requests`, {
    type: "fee_discount", title: "Remise matrice", details: "Détails fictifs matrice",
    amount_gnf: 100000, student_id: DEMO_STUDENT_ID, idempotency_key: key,
  });
  const first = create("matrice-decision-0001");
  assert.equal(first.status, 201);
  const firstId = json(first).request.id;
  assert.ok(json(api(state, "director", "GET", `${S}/action-requests`)).inbox.some((r: any) => r.id === firstId));

  const noReason = api(state, "director", "PATCH", `${S}/action-requests`, { request_id: firstId, decision: "rejected" });
  assert.equal(noReason.status, 400);
  assert.equal(json(noReason).error, "motif_refus_requis");
  const refused = api(state, "director", "PATCH", `${S}/action-requests`, {
    request_id: firstId, decision: "rejected", reason: "Budget insuffisant ce mois (démo)",
  });
  assert.equal(refused.status, 200);
  const mine = json(api(state, "accountant", "GET", `${S}/action-requests`)).mine.find((r: any) => r.id === firstId);
  assert.equal(mine.status, "rejected");
  assert.equal(mine.decision_reason, "Budget insuffisant ce mois (démo)");
  assert.ok(mine.decided_by && mine.decided_at);
  assert.ok(state.notifications.some((n) => n.recipient_user_id === "demo1-user-accountant" && String(n.body).includes("Budget insuffisant")));

  const second = create("matrice-decision-0002");
  assert.equal(api(state, "director", "PATCH", `${S}/action-requests`, { request_id: json(second).request.id, decision: "approved" }).status, 200);
  // Solde ajusté côté famille : la réduction approuvée est visible en consultation.
  assert.equal(json(api(state, "student", "GET", `${S}/student-portal`)).finance.reductions_gnf, 100000);
  assert.equal(json(api(state, "guardian", "GET", `${S}/guardian/payments`)).reductions_gnf, 100000);
});

test("scénario 5 admission : dossier → décision → conversion unique → carte scannable, échéancier rattaché", () => {
  const state = createDemoState();
  const studentsBefore = state.students.length;
  // Conversion avant acceptation : refusée.
  assert.equal(api(state, "admissions", "POST", `${S}/admissions/applications/demo1-application-001/convert`).status, 409);
  assert.equal(api(state, "admissions", "PATCH", `${S}/admissions/applications/demo1-application-001`, { status: "under_review" }).status, 200);
  assert.equal(api(state, "admissions", "PATCH", `${S}/admissions/applications/demo1-application-001`, { status: "accepted", decision_reason: "Dossier complet (démo)" }).status, 200);

  const converted = api(state, "admissions", "POST", `${S}/admissions/applications/demo1-application-001/convert`);
  assert.equal(converted.status, 201);
  const student = json(converted).student;
  assert.ok(student.code_qr && student.matricule);
  assert.ok(json(converted).fee_schedule_id);
  assert.equal(state.students.length, studentsBefore + 1);

  // Rejeu : aucun doublon d'étudiant.
  const replay = api(state, "admissions", "POST", `${S}/admissions/applications/demo1-application-001/convert`);
  assert.equal(replay.status, 200);
  assert.equal(json(replay).deduplicated, true);
  assert.equal(json(replay).student.id, student.id);
  assert.equal(state.students.length, studentsBefore + 1);

  // L'étudiant converti apparaît dans les listes et l'Agent peut scanner sa carte.
  assert.ok(json(api(state, "registrar", "GET", `${S}/students?perPage=50`)).students.some((s: any) => s.id === student.id));
  assert.equal(api(state, "attendance_agent", "POST", `${S}/scan`, { code_qr: student.code_qr }).status, 201);
  assert.ok(state.notifications.some((n) => n.title === "Nouvel étudiant à facturer" && n.recipient_user_id === "demo1-user-accountant"));
});

test("scénario 6 incident : agent signale, scolarité réorganise, familles informées dans l'outil", () => {
  const state = createDemoState();
  const started = Date.now();
  const incident = api(state, "attendance_agent", "POST", `${S}/support/incidents`, {
    title: "Enseignant absent — salle vide (démo)", severity: "high",
  });
  assert.equal(incident.status, 201);
  assert.ok(state.notifications.some((n) => n.title === "Incident signalé" && n.recipient_user_id === "demo1-user-registrar"));
  assert.ok(state.notifications.some((n) => n.title === "Incident signalé" && n.recipient_user_id === "demo1-user-director"));

  const session = state.teachingSessions[0];
  assert.equal(api(state, "registrar", "PATCH", `${S}/teaching-sessions`, {
    id: session.id, action: "cancel", cancel_reason: "Enseignant absent (démo)",
  }).status, 200);
  assert.equal(api(state, "registrar", "POST", `${S}/announcements`, { title: "Cours reporté", body: "Reporté à demain (démo)" }).status, 403);
  assert.equal(api(state, "director", "POST", `${S}/announcements`, {
    title: "Cours reporté (démo)", body: "Le cours de ce matin est reporté à demain.", audience: "guardians",
  }).status, 201);

  // Dans l'outil web, l'information atteint les familles immédiatement ;
  // avec la sync quotidienne local-first, elle arriverait le soir :
  // l'urgence du matin reste hors outil (matrice §8, trou 3).
  assert.ok(json(api(state, "guardian", "GET", `${S}/guardian/announcements`)).announcements.some((a: any) => a.title === "Cours reporté (démo)"));
  assert.ok(state.notifications.some((n) => n.title === "Séance annulée" && n.recipient_user_id === "demo1-student-user-001"));
  assert.ok(Date.now() - started < 5000);
});

test("scénario 7 lecture seule : écritures étudiant/parent refusées, consultation OK", () => {
  const state = createDemoState();
  for (const actor of ["student", "guardian"] as const) {
    for (const [method, path, body] of [
      ["POST", `${S}/action-requests`, { type: "attestation", title: "Demande test", details: "Détails test", idempotency_key: "matrice-lecture-01" }],
      ["POST", `${S}/accounting/payments`, { student_id: DEMO_STUDENT_ID, montant_gnf: 1000 }],
      ["POST", `${S}/scan`, { code_qr: "DEMO-QR-D1-26-001" }],
      ["POST", `${S}/announcements`, { title: "Annonce test", body: "Corps test" }],
      ["POST", `${S}/cash-closure`, { counted_cash_gnf: 0 }],
      ["PATCH", `${S}/action-requests`, { request_id: "demo1-action-discount", decision: "approved" }],
    ] as const) {
      const result = api(state, actor, method, path, { ...body });
      assert.equal(result.status, 403, `${actor} ${method} ${path}`);
      assert.equal(json(result).error, READ_ONLY_ERROR);
    }
  }
  assert.equal(api(state, "student", "GET", `${S}/student-portal`).status, 200);
  assert.equal(api(state, "guardian", "GET", `${S}/guardian/overview`).status, 200);
  assert.equal(api(state, "guardian", "GET", `${S}/guardian/payments`).status, 200);
  assert.equal(api(state, "guardian", "GET", `${S}/guardian/results`).status, 200);
});

test("scénario 8 file qui dort : 48 h sans traitement, rien ne relance, aucun envoi réel", async () => {
  const state = createDemoState();
  const created = api(state, "teacher", "POST", `${S}/action-requests`, {
    type: "room_change", title: "Salle trop petite matrice", details: "Détails fictifs matrice",
    idempotency_key: "matrice-dort-00001",
  });
  assert.equal(created.status, 201);
  const row = state.actionRequests.find((r) => r.id === json(created).request.id)!;
  const createdAt = new Date(Date.now() - 48 * 3600_000);
  row.created_at = createdAt.toISOString();
  row.updated_at = row.created_at;

  // 48 h plus tard : toujours en attente, visible avec son âge, aucune escalade.
  const inbox = json(api(state, "registrar", "GET", `${S}/action-requests`)).inbox;
  assert.ok(inbox.some((r: any) => r.id === row.id && r.status === "pending"));
  assert.match(ageLabel(row.created_at as string, Date.now()), /2 j|48/);
  const registrarNotifs = state.notifications.filter((n) => n.recipient_user_id === "demo1-user-registrar");
  assert.ok(registrarNotifs.every((n) => n.channel === "in_app"));

  // Outbox réelle : l'e-mail est supprimé faute de fournisseur, jamais envoyé.
  const inserted: any[] = [];
  const emitted = await emitNotificationEvent(
    {
      getPreferences: async () => ({ in_app_enabled: true, email_enabled: true }),
      insertOutbox: async (rows) => { inserted.push(...rows); return { inserted: rows.length }; },
    },
    {
      schoolId: "demo1-school", schoolSlug: DEMO_SLUG, recipientUserId: "demo1-user-registrar",
      event: {
        event_code: "candidate.decision_published", dedupe_key: `action:${row.id}:pending`,
        payload: { reference: row.id, status: "pending" },
        action_path: `/${DEMO_SLUG}/dashboard`,
      },
    }
  );
  assert.equal(emitted.ok, true);
  const emailRow = inserted.find((r) => r.channel === "email");
  assert.equal(emailRow.status, "suppressed");
  assert.ok(emailRow.suppression_reason);

  const summary = await processNotificationOutbox(
    {
      listDue: async () => inserted.map((r, i) => ({
        id: `outbox-${i}`, channel: r.channel, status: "queued", attempts: 0,
        payload: r.payload, action_path: r.action_path,
      })),
      recordAttempt: async () => {},
      updateOutbox: async () => {},
      sendEmail: null,
    },
    {}
  );
  // Aucun envoi réel : sendEmail est null, le canal e-mail est supprimé.
  assert.equal(summary.suppressed, 1);
  assert.equal(summary.sent, 1); // in_app uniquement : rien ne réveille hors de l'outil (#586)
});
