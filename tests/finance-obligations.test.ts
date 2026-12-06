import test from "node:test";
import assert from "node:assert/strict";
import {
  computeObligations,
  daysBetween,
  isBusinessDay,
  isRemindable,
  localDate,
  nextBusinessDay,
  type CreditRef,
  type FeeRef,
  type PaymentRef,
  type ScholarshipRef,
  type StudentRef,
} from "../src/lib/finance-obligations.ts";

const students: StudentRef[] = [
  { id: "st-1", classe_id: "cl-1", nom: "Barry", prenom: "Alpha" },
  { id: "st-2", classe_id: "cl-1", nom: "Camara", prenom: "Fatou" },
  { id: "st-3", classe_id: "cl-2", nom: "Diallo", prenom: "Ibrahima" },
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
  {
    id: "fee-2",
    classe_id: "cl-2",
    libelle: "Scolarité T1",
    annee_scolaire: "2026-2027",
    montant_gnf: 800_000,
    echeance: "2026-12-20",
  },
];

function payment(overrides: Partial<PaymentRef> & Pick<PaymentRef, "id" | "student_id" | "fee_id" | "montant_gnf">): PaymentRef {
  return { recu_le: "2026-11-01", status: "validated", ...overrides };
}

function base(extra: {
  payments?: PaymentRef[];
  credits?: CreditRef[];
  scholarships?: ScholarshipRef[];
  feeOverrides?: Partial<FeeRef>[];
} = {}) {
  return computeObligations(
    {
      students,
      fees: fees.map((fee, index) => ({ ...fee, ...(extra.feeOverrides?.[index] ?? {}) })),
      payments: extra.payments ?? [],
      credits: extra.credits,
      scholarships: extra.scholarships,
    },
    { today: "2026-12-05" }
  );
}

function line(studentId: string, feeId: string, report = base()) {
  const row = report.obligations.find((item) => item.student_id === studentId && item.fee_id === feeId);
  assert.ok(row, `obligation ${studentId}/${feeId} introuvable`);
  return row;
}

test("localDate respecte le fuseau de l'établissement", () => {
  const instant = new Date("2026-12-05T23:30:00Z");
  assert.equal(localDate(instant, "Africa/Conakry"), "2026-12-05");
  assert.equal(localDate(instant, "Europe/Paris"), "2026-12-06");
  assert.equal(localDate(instant, "UTC"), "2026-12-05");
  assert.equal(localDate(instant, "Fuseau/Invalide"), "2026-12-05");
});

test("les utilitaires de dates et jours ouvrés sont déterministes", () => {
  assert.equal(daysBetween("2026-12-01", "2026-12-05"), 4);
  assert.equal(daysBetween("2026-12-05", "2026-12-01"), -4);
  // 2026-12-06 est un dimanche.
  assert.equal(isBusinessDay("2026-12-06", [0]), false);
  assert.equal(isBusinessDay("2026-12-07", [0]), true);
  assert.equal(nextBusinessDay("2026-12-06", [0]), "2026-12-07");
});

test("paiement intégral : l'obligation est soldée", () => {
  const report = base({ payments: [payment({ id: "p1", student_id: "st-1", fee_id: "fee-1", montant_gnf: 1_000_000 })] });
  const row = line("st-1", "fee-1", report);
  assert.equal(row.solde_gnf, 0);
  assert.equal(row.statut, "solde");
  assert.equal(row.en_retard, false);
  assert.equal(report.par_statut.solde, 1);
});

test("paiement partiel sur échéance future : partiellement payé", () => {
  const report = base({
    payments: [payment({ id: "p1", student_id: "st-3", fee_id: "fee-2", montant_gnf: 300_000 })],
  });
  const row = line("st-3", "fee-2", report);
  assert.equal(row.montant_exigible_gnf, 800_000);
  assert.equal(row.paiements_valides_gnf, 300_000);
  assert.equal(row.solde_gnf, 500_000);
  assert.equal(row.statut, "partiellement_paye");
  assert.equal(row.en_retard, false);
});

test("paiement partiel sur échéance dépassée : en retard avec jours de retard", () => {
  const report = base({
    payments: [payment({ id: "p1", student_id: "st-1", fee_id: "fee-1", montant_gnf: 250_000 })],
  });
  const row = line("st-1", "fee-1", report);
  assert.equal(row.statut, "en_retard");
  assert.equal(row.en_retard, true);
  assert.equal(row.jours_retard, 4);
  assert.equal(isRemindable(row), true);
});

test("aucun paiement sur échéance dépassée : impayé", () => {
  const row = line("st-2", "fee-1");
  assert.equal(row.statut, "impaye");
  assert.equal(row.en_retard, true);
  assert.equal(row.jours_retard, 4);
});

test("aucun paiement sur échéance future : à échoir", () => {
  const row = line("st-3", "fee-2");
  assert.equal(row.statut, "a_echoir");
  assert.equal(row.en_retard, false);
  assert.equal(isRemindable(row), false);
});

test("un paiement en attente ou rejeté ne réduit jamais le montant exigible", () => {
  const pending = base({
    payments: [payment({ id: "p1", student_id: "st-1", fee_id: "fee-1", montant_gnf: 900_000, status: "pending" })],
  });
  const rejected = base({
    payments: [payment({ id: "p2", student_id: "st-1", fee_id: "fee-1", montant_gnf: 900_000, status: "rejected" })],
  });
  const cancelled = base({
    payments: [payment({ id: "p3", student_id: "st-1", fee_id: "fee-1", montant_gnf: 900_000, status: "cancelled" })],
  });
  for (const report of [pending, rejected, cancelled]) {
    const row = line("st-1", "fee-1", report);
    assert.equal(row.paiements_valides_gnf, 0);
    assert.equal(row.solde_gnf, 1_000_000);
    assert.equal(row.statut, "impaye");
  }
});

test("un paiement validé prime et seul son montant est retenu", () => {
  const report = base({
    payments: [
      payment({ id: "p1", student_id: "st-1", fee_id: "fee-1", montant_gnf: 400_000 }),
      payment({ id: "p2", student_id: "st-1", fee_id: "fee-1", montant_gnf: 600_000 }),
      payment({ id: "p3", student_id: "st-1", fee_id: "fee-1", montant_gnf: 500_000, status: "pending" }),
    ],
  });
  const row = line("st-1", "fee-1", report);
  assert.equal(row.paiements_valides_gnf, 1_000_000);
  assert.equal(row.statut, "solde");
});

test("un crédit disponible réduit le solde sans créer de faux paiement", () => {
  const report = base({
    credits: [{ id: "c1", student_id: "st-1", amount_gnf: 1_000_000, remaining_balance_gnf: 400_000 }],
  });
  const row = line("st-1", "fee-1", report);
  assert.equal(row.credits_gnf, 400_000);
  assert.equal(row.paiements_valides_gnf, 0);
  assert.equal(row.solde_gnf, 600_000);
  assert.equal(row.statut, "en_retard");
});

test("les crédits sont affectés à l'échéance la plus ancienne puis aux suivantes", () => {
  const report = computeObligations(
    {
      students: [students[0]],
      fees: [
        { ...fees[0], id: "fee-late", echeance: "2026-11-01", montant_gnf: 100_000 },
        { ...fees[0], id: "fee-next", echeance: "2027-01-01", montant_gnf: 100_000 },
      ],
      payments: [],
      credits: [{ id: "c1", student_id: "st-1", amount_gnf: 150_000, remaining_balance_gnf: 150_000 }],
    },
    { today: "2026-12-05" }
  );
  assert.equal(line("st-1", "fee-late", report).solde_gnf, 0);
  assert.equal(line("st-1", "fee-late", report).statut, "solde");
  assert.equal(line("st-1", "fee-next", report).credits_gnf, 50_000);
  assert.equal(line("st-1", "fee-next", report).solde_gnf, 50_000);
});

test("une bourse complète solde l'obligation, une bourse partielle la réduit", () => {
  const full = base({
    scholarships: [
      { id: "s1", student_id: "st-1", fee_id: null, type: "full", percentage: null, amount_gnf: null, status: "active" },
    ],
  });
  assert.equal(line("st-1", "fee-1", full).solde_gnf, 0);
  assert.equal(line("st-1", "fee-1", full).statut, "solde");

  const partial = base({
    scholarships: [
      { id: "s2", student_id: "st-1", fee_id: "fee-1", type: "partial", percentage: 50, amount_gnf: null, status: "active" },
    ],
  });
  assert.equal(line("st-1", "fee-1", partial).remise_gnf, 500_000);
  assert.equal(line("st-1", "fee-1", partial).solde_gnf, 500_000);
});

test("une bourse spécifique à un frais ne réduit pas les autres frais", () => {
  const report = computeObligations(
    {
      students: [students[0]],
      fees: [
        { ...fees[0], id: "fee-a", montant_gnf: 100_000 },
        { ...fees[0], id: "fee-b", montant_gnf: 200_000 },
      ],
      payments: [],
      scholarships: [
        { id: "s1", student_id: "st-1", fee_id: "fee-a", type: "fee_specific", percentage: null, amount_gnf: 40_000, status: "active" },
      ],
    },
    { today: "2026-12-05" }
  );
  assert.equal(line("st-1", "fee-a", report).solde_gnf, 60_000);
  assert.equal(line("st-1", "fee-b", report).remise_gnf, 0);
  assert.equal(line("st-1", "fee-b", report).solde_gnf, 200_000);
});

test("une bourse révoquée ou expirée n'est pas appliquée", () => {
  const report = base({
    scholarships: [
      { id: "s1", student_id: "st-1", fee_id: null, type: "full", percentage: null, amount_gnf: null, status: "revoked" },
      { id: "s2", student_id: "st-1", fee_id: null, type: "partial", percentage: 50, amount_gnf: null, status: "expired" },
    ],
  });
  assert.equal(line("st-1", "fee-1", report).solde_gnf, 1_000_000);
});

test("annuler une obligation la retire des montants exigibles et des relances", () => {
  const report = base({ feeOverrides: [{ status: "cancelled" }] });
  assert.equal(report.obligations.some((row) => row.fee_id === "fee-1"), false);
  assert.equal(report.totals.montant_exigible_gnf, 800_000);

  const withCancelled = computeObligations(
    {
      students,
      fees: [{ ...fees[0], status: "cancelled" }],
      payments: [],
    },
    { today: "2026-12-05", includeCancelled: true }
  );
  const row = line("st-1", "fee-1", withCancelled);
  assert.equal(row.statut, "annule");
  assert.equal(row.solde_gnf, 0);
  assert.equal(isRemindable(row), false);
});

test("changer l'échéance modifie l'état sans altérer les montants", () => {
  const before = base();
  const after = base({ feeOverrides: [{ echeance: "2027-01-15" }] });
  const oldRow = line("st-1", "fee-1", before);
  const newRow = line("st-1", "fee-1", after);
  assert.equal(oldRow.statut, "impaye");
  assert.equal(newRow.statut, "a_echoir");
  assert.equal(oldRow.solde_gnf, newRow.solde_gnf);
  assert.equal(newRow.jours_retard, 0);
});

test("un crédit global est affecté avant le filtre annuel et ne change pas le solde", () => {
  const input = {
    students: [students[0]],
    fees: [
      { ...fees[0], id: "fee-old-year", annee_scolaire: "2025-2026", echeance: "2025-10-01", montant_gnf: 100_000 },
      { ...fees[0], id: "fee-current-year", annee_scolaire: "2026-2027", echeance: "2026-11-01", montant_gnf: 100_000 },
    ],
    payments: [],
    credits: [{ id: "school-wide-credit", student_id: "st-1", amount_gnf: 100_000, remaining_balance_gnf: 100_000 }],
  };
  const full = computeObligations(input, { today: "2026-12-05" });
  const filtered = computeObligations(input, { today: "2026-12-05", annee_scolaire: "2026-2027" });
  assert.equal(line("st-1", "fee-old-year", full).credits_gnf, 100_000);
  assert.equal(line("st-1", "fee-current-year", full).credits_gnf, 0);
  assert.equal(line("st-1", "fee-current-year", filtered).credits_gnf, 0);
  assert.equal(line("st-1", "fee-current-year", filtered).solde_gnf, 100_000);
});

test("une bourse ciblée ne consomme pas le pool partagé inutilisé", () => {
  const report = computeObligations(
    {
      students: [students[0]],
      fees: [
        { ...fees[0], id: "fee-targeted", montant_gnf: 100_000, echeance: "2026-11-01" },
        { ...fees[0], id: "fee-shared", montant_gnf: 100_000, echeance: "2026-12-01" },
      ],
      payments: [],
      scholarships: [
        { id: "targeted-full", student_id: "st-1", fee_id: "fee-targeted", type: "full", status: "active" },
        { id: "shared-pool", student_id: "st-1", fee_id: null, type: "fee_specific", amount_gnf: 100_000, status: "active" },
      ],
    },
    { today: "2026-12-05" }
  );
  assert.equal(line("st-1", "fee-targeted", report).remise_gnf, 100_000);
  assert.equal(line("st-1", "fee-shared", report).credits_gnf, 100_000);
});

test("une bourse partagée n'est pas consommée par des frais annulés", () => {
  const report = computeObligations(
    {
      students: [students[0]],
      fees: [
        { ...fees[0], id: "fee-cancelled", status: "cancelled" },
        { ...fees[0], id: "fee-active", echeance: "2026-11-01" },
      ],
      payments: [],
      scholarships: [
        { id: "shared-pool", student_id: "st-1", fee_id: null, type: "fee_specific", amount_gnf: 100_000, status: "active" },
      ],
    },
    { today: "2026-12-05", includeCancelled: true }
  );
  assert.equal(line("st-1", "fee-cancelled", report).remise_gnf, 0);
  assert.equal(line("st-1", "fee-active", report).credits_gnf, 100_000);
});

test("le changement d'année scolaire isole les obligations de l'année demandée", () => {
  const report = computeObligations(
    {
      students,
      fees: [
        ...fees,
        { id: "fee-old", classe_id: "cl-1", libelle: "Ancienne année", annee_scolaire: "2025-2026", montant_gnf: 500_000, echeance: "2025-12-01" },
      ],
      payments: [],
    },
    { today: "2026-12-05", annee_scolaire: "2026-2027" }
  );
  assert.equal(report.obligations.every((row) => row.annee_scolaire === "2026-2027"), true);
});

test("une échéance est comparée dans le fuseau de l'établissement", () => {
  const instant = new Date("2026-12-05T23:30:00Z");
  const conakry = computeObligations(
    {
      students: [students[0]],
      fees: [{ ...fees[0], echeance: "2026-12-05" }],
      payments: [],
    },
    { today: localDate(instant, "Africa/Conakry") }
  );
  const paris = computeObligations(
    {
      students: [students[0]],
      fees: [{ ...fees[0], echeance: "2026-12-05" }],
      payments: [],
    },
    { today: localDate(instant, "Europe/Paris") }
  );
  assert.equal(conakry.obligations[0].statut, "a_echoir");
  assert.equal(paris.obligations[0].statut, "impaye");
  assert.equal(paris.obligations[0].jours_retard, 1);
  assert.equal(conakry.obligations[0].jours_retard, 0);
});

test("les totaux distinguent le solde échu du total restant", () => {
  const report = base({
    payments: [payment({ id: "p1", student_id: "st-3", fee_id: "fee-2", montant_gnf: 300_000 })],
  });
  assert.equal(report.totals.obligations, 3);
  assert.equal(report.totals.en_retard, 2);
  assert.equal(report.totals.solde_gnf, 1_000_000 + 1_000_000 + 500_000);
  assert.equal(report.totals.solde_en_retard_gnf, 2_000_000);
  assert.equal(report.par_statut.impaye, 2);
  assert.equal(report.par_statut.partiellement_paye, 1);
});

test("aucune sanction : le calcul ne contient aucun statut de blocage académique", () => {
  const report = base();
  for (const row of report.obligations) {
    assert.equal(["a_echoir", "en_retard", "partiellement_paye", "impaye", "solde"].includes(row.statut), true);
    assert.equal("blocage" in row, false);
    assert.equal("sanction" in row, false);
  }
});
