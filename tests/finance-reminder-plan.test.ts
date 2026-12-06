import test from "node:test";
import assert from "node:assert/strict";
import { computeObligations, type FeeRef, type PaymentRef, type StudentRef } from "../src/lib/finance-obligations.ts";
import {
  MAX_REMINDER_ATTEMPTS,
  canRetry,
  dedupePlannedReminders,
  nextRetryAt,
  planAccountantReminders,
  planStudentReminders,
  reconcileReminders,
  reminderIdempotencyKey,
} from "../src/lib/finance-reminder-plan.ts";

const students: StudentRef[] = [
  { id: "st-1", classe_id: "cl-1", nom: "Barry", prenom: "Alpha" },
  { id: "st-2", classe_id: "cl-1", nom: "Camara", prenom: "Fatou" },
];
const fees: FeeRef[] = [
  {
    id: "fee-1",
    classe_id: "cl-1",
    libelle: "Scolarité T1",
    annee_scolaire: "2026-2027",
    montant_gnf: 1_000_000,
    echeance: "2026-12-01",
  },
];

function report(payments: PaymentRef[] = [], fee: Partial<FeeRef> = {}) {
  return computeObligations(
    { students, fees: [{ ...fees[0], ...fee }], payments },
    { today: "2026-12-05" }
  );
}

const baseOptions = { schoolId: "school-1", today: "2026-12-05" };

test("la clé d'idempotence est stable et change avec l'échéance ou le destinataire", () => {
  const base = {
    schoolId: "school-1",
    recipientType: "student" as const,
    recipientRef: "st-1",
    studentId: "st-1",
    feeId: "fee-1",
    channel: "email" as const,
    reason: "echeance_depassee" as const,
    dueDate: "2026-12-01",
  };
  assert.equal(reminderIdempotencyKey(base), reminderIdempotencyKey({ ...base }));
  assert.notEqual(reminderIdempotencyKey(base), reminderIdempotencyKey({ ...base, dueDate: "2026-12-15" }));
  assert.notEqual(reminderIdempotencyKey(base), reminderIdempotencyKey({ ...base, recipientRef: "st-2" }));
  assert.match(reminderIdempotencyKey(base), /^[0-9a-f]{64}$/);
});

test("une sélection explicite de canaux vide ou non prise en charge ne retombe pas sur email", () => {
  const noChannels = planStudentReminders(report().obligations, {
    ...baseOptions,
    studentContacts: { "st-1": { email: "alpha@example.test" } },
    studentChannels: [],
  });
  const inAppOnly = planStudentReminders(report().obligations, {
    ...baseOptions,
    studentContacts: { "st-1": { email: "alpha@example.test" } },
    studentChannels: ["in_app"],
  });
  assert.equal(noChannels.reminders.length, 0);
  assert.equal(inAppOnly.reminders.length, 0);
  assert.equal(noChannels.skipped[0]?.reason, "canal_non_configure");
});

test("une relance étudiante est créée par obligation et par canal disponible", () => {
  const plan = planStudentReminders(report().obligations, {
    ...baseOptions,
    studentContacts: {
      "st-1": { email: "alpha@example.test", phone: "+224600000001" },
      "st-2": { email: "fatou@example.test", phone: null },
    },
    studentChannels: ["email", "sms"],
  });
  assert.equal(plan.blockedByBusinessDay, false);
  assert.equal(plan.reminders.length, 3);
  assert.equal(plan.reminders.filter((row) => row.student_id === "st-1").length, 2);
  assert.equal(plan.reminders.filter((row) => row.student_id === "st-2").length, 1);
  assert.equal(plan.reminders.every((row) => row.recipient_type === "student"), true);
  assert.equal(plan.skipped.length, 0);
});

test("un étudiant sans contact est ignoré sans bloquer les autres relances", () => {
  const plan = planStudentReminders(report().obligations, {
    ...baseOptions,
    studentContacts: { "st-1": { email: "alpha@example.test" } },
    studentChannels: ["email"],
  });
  assert.equal(plan.reminders.length, 1);
  assert.deepEqual(plan.skipped, [
    { student_id: "st-2", fee_id: "fee-1", reason: "contact_indisponible" },
  ]);
});

test("le seuil de jours de retard est respecté", () => {
  const plan = planStudentReminders(report().obligations, {
    ...baseOptions,
    minDaysOverdue: 5,
    studentContacts: { "st-1": { email: "alpha@example.test" } },
  });
  assert.equal(plan.reminders.length, 0);
});

test("aucune relance n'est planifiée un jour non ouvré si la règle locale l'interdit", () => {
  const plan = planStudentReminders(report().obligations, {
    schoolId: "school-1",
    today: "2026-12-06",
    businessDaysOnly: true,
    nonWorkingWeekdays: [0],
    studentContacts: { "st-1": { email: "alpha@example.test" } },
  });
  assert.equal(plan.blockedByBusinessDay, true);
  assert.equal(plan.reminders.length, 0);
});

test("le jour ouvré autorise les relances", () => {
  const plan = planStudentReminders(report().obligations, {
    schoolId: "school-1",
    today: "2026-12-07",
    businessDaysOnly: true,
    nonWorkingWeekdays: [0],
    studentContacts: { "st-1": { email: "alpha@example.test" } },
  });
  assert.equal(plan.blockedByBusinessDay, false);
  assert.equal(plan.reminders.length, 1);
});

test("une seule relance comptable agrégée par destinataire et par cycle", () => {
  const plan = planAccountantReminders(report().obligations, {
    ...baseOptions,
    accountantUserIds: ["user-1", "user-2", "user-1"],
    accountantCycle: "2026-12-05",
  });
  assert.equal(plan.reminders.length, 2);
  assert.equal(plan.reminders[0].recipient_type, "accountant");
  assert.equal(plan.reminders[0].amount_gnf, 2_000_000);
  assert.equal(plan.reminders[0].recipient_user_id, "user-1");
  assert.equal(plan.reminders[1].recipient_user_id, "user-2");
});

test("aucune relance comptable sans obligation échue", () => {
  const plan = planAccountantReminders(report([], { echeance: "2027-01-01" }).obligations, {
    ...baseOptions,
    accountantUserIds: ["user-1"],
  });
  assert.equal(plan.reminders.length, 0);
});

test("la déduplication écarte une relance déjà persistée", () => {
  const plans = planStudentReminders(report().obligations, {
    ...baseOptions,
    studentContacts: { "st-1": { email: "alpha@example.test" } },
  }).reminders;
  const dedupe = dedupePlannedReminders(plans, [plans[0].idempotency_key]);
  assert.equal(dedupe.duplicates.length, 1);
  assert.equal(dedupe.fresh.length, 0);
});

test("la déduplication conserve les relances réellement nouvelles", () => {
  const plan = planStudentReminders(report().obligations, {
    ...baseOptions,
    studentContacts: {
      "st-1": { email: "alpha@example.test" },
      "st-2": { email: "fatou@example.test" },
    },
  }).reminders;
  const dedupe = dedupePlannedReminders(plan, [plan[0].idempotency_key]);
  assert.equal(dedupe.fresh.length, 1);
});

test("reconcile annule une relance en attente devenue soldée", () => {
  const obligations = report([
    { id: "p1", student_id: "st-1", fee_id: "fee-1", montant_gnf: 1_000_000, recu_le: "2026-12-05", status: "validated" },
  ]).obligations;
  const cancellations = reconcileReminders(
    [{
      id: "r1",
      recipient_type: "student",
      student_id: "st-1",
      fee_id: "fee-1",
      due_date: "2026-12-01",
      result: "pending",
    }],
    obligations
  );
  assert.deepEqual(cancellations, [{ id: "r1", reason: "obligation_soldee" }]);
});

test("reconcile annule une relance en échec devenue soldée", () => {
  const obligations = report([
    { id: "p1", student_id: "st-1", fee_id: "fee-1", montant_gnf: 1_000_000, recu_le: "2026-12-05", status: "validated" },
  ]).obligations;
  const cancellations = reconcileReminders(
    [{ id: "r1", recipient_type: "student", student_id: "st-1", fee_id: "fee-1", due_date: "2026-12-01", result: "failed" }],
    obligations
  );
  assert.deepEqual(cancellations, [{ id: "r1", reason: "obligation_soldee" }]);
});

test("reconcile annule une relance devenue contradictoire après changement d'échéance", () => {
  const obligations = report([], { echeance: "2027-01-15" }).obligations;
  const cancellations = reconcileReminders(
    [{ id: "r1", recipient_type: "student", student_id: "st-1", fee_id: "fee-1", due_date: "2026-12-01", result: "pending" }],
    obligations
  );
  assert.deepEqual(cancellations, [{ id: "r1", reason: "echeance_modifiee" }]);
});

test("reconcile annule une relance d'obligation annulée", () => {
  const obligations = report([], { status: "cancelled" }).obligations;
  const cancellations = reconcileReminders(
    [{ id: "r1", recipient_type: "student", student_id: "st-1", fee_id: "fee-1", due_date: "2026-12-01", result: "pending" }],
    obligations
  );
  assert.deepEqual(cancellations, [{ id: "r1", reason: "obligation_annulee" }]);
});

test("reconcile ne réécrit jamais une relance déjà envoyée", () => {
  const obligations = report([], { status: "cancelled" }).obligations;
  const cancellations = reconcileReminders(
    [{ id: "r1", recipient_type: "student", student_id: "st-1", fee_id: "fee-1", due_date: "2026-12-01", result: "sent" }],
    obligations
  );
  assert.deepEqual(cancellations, []);
});

test("reconcile conserve une relance encore valide", () => {
  const obligations = report().obligations;
  const cancellations = reconcileReminders(
    [{ id: "r1", recipient_type: "student", student_id: "st-1", fee_id: "fee-1", due_date: "2026-12-01", result: "pending" }],
    obligations
  );
  assert.deepEqual(cancellations, []);
});

test("reconcile annule la relance comptable quand plus rien n'est échu", () => {
  const obligations = report([], { echeance: "2027-01-01" }).obligations;
  const cancellations = reconcileReminders(
    [{ id: "r1", recipient_type: "accountant", student_id: null, fee_id: null, due_date: null, result: "pending" }],
    obligations
  );
  assert.deepEqual(cancellations, [{ id: "r1", reason: "plus_de_retard" }]);
});

test("le retry applique un backoff borné et s'arrête au maximum", () => {
  const now = new Date("2026-12-05T10:00:00Z");
  assert.equal(nextRetryAt(0, now), "2026-12-05T10:05:00.000Z");
  assert.equal(nextRetryAt(1, now), "2026-12-05T10:10:00.000Z");
  // L'exposant est borné à MAX_REMINDER_ATTEMPTS (5) : 5 min × 2^5 = 2h40.
  assert.equal(nextRetryAt(10, now), "2026-12-05T12:40:00.000Z");
  assert.equal(canRetry(0), true);
  assert.equal(canRetry(MAX_REMINDER_ATTEMPTS - 1), true);
  assert.equal(canRetry(MAX_REMINDER_ATTEMPTS), false);
});
