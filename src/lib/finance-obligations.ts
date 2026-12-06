/**
 * Suivi des obligations financières et des échéances (Issue #316).
 *
 * Logique pure, testable sans base de données. Le calcul est **dérivé** :
 * aucun statut d'échéance n'est stocké (comme pour `src/lib/scolarite.ts`).
 *
 * Règles produit validées :
 * - un paiement en attente, rejeté ou annulé ne réduit jamais le montant exigible ;
 * - seuls les paiements `validated` sont retenus ;
 * - les bourses/exonérations actives et les crédits disponibles réduisent le
 *   montant exigible ;
 * - une obligation annulée n'est ni due ni relancée ;
 * - la date du jour est calculée dans le fuseau de l'établissement ;
 * - aucun blocage, sanction ou changement d'accès n'est décidé ici.
 *
 * Ce module ne décide d'aucune sanction : il ne produit que des états et des
 * montants destinés au suivi et aux alertes.
 */

export type PaymentStatus = "pending" | "validated" | "rejected" | "cancelled";
export type FeeStatus = "active" | "cancelled";

export type ObligationStatus =
  | "a_echoir"
  | "en_retard"
  | "partiellement_paye"
  | "impaye"
  | "solde"
  | "annule";

export const OBLIGATION_STATUS_LABEL: Record<ObligationStatus, string> = {
  a_echoir: "À échoir",
  en_retard: "En retard",
  partiellement_paye: "Partiellement payé",
  impaye: "Impayé",
  solde: "Soldé",
  annule: "Annulé",
};

export type StudentRef = {
  id: string;
  classe_id: string;
  nom?: string | null;
  prenom?: string | null;
};

export type FeeRef = {
  id: string;
  classe_id: string;
  libelle: string;
  annee_scolaire: string;
  montant_gnf: number;
  echeance: string | null;
  status?: FeeStatus | null;
};

export type PaymentRef = {
  id: string;
  student_id: string;
  fee_id: string;
  montant_gnf: number;
  /** Date de réception (YYYY-MM-DD). */
  recu_le: string;
  /** Absent sur les anciens enregistrements : considéré validé. */
  status?: PaymentStatus | null;
};

export type CreditRef = {
  id: string;
  student_id: string;
  amount_gnf: number;
  remaining_balance_gnf?: number | null;
};

export type ScholarshipRef = {
  id: string;
  student_id: string | null;
  fee_id: string | null;
  type: "full" | "partial" | "fee_specific";
  percentage?: number | null;
  amount_gnf?: number | null;
  status: "active" | "revoked" | "expired";
};

export type Obligation = {
  student_id: string;
  student_name: string;
  fee_id: string;
  fee_label: string;
  classe_id: string;
  annee_scolaire: string;
  echeance: string | null;
  montant_brut_gnf: number;
  remise_gnf: number;
  montant_exigible_gnf: number;
  paiements_valides_gnf: number;
  credits_gnf: number;
  montant_regle_gnf: number;
  solde_gnf: number;
  statut: ObligationStatus;
  /** Vrai dès que l'échéance est dépassée et qu'il reste un solde. */
  en_retard: boolean;
  jours_retard: number;
};

export type ObligationTotals = {
  obligations: number;
  montant_brut_gnf: number;
  remises_gnf: number;
  montant_exigible_gnf: number;
  paiements_valides_gnf: number;
  credits_gnf: number;
  montant_regle_gnf: number;
  solde_gnf: number;
  en_retard: number;
  solde_en_retard_gnf: number;
};

export type ObligationReport = {
  today: string;
  timezone: string;
  obligations: Obligation[];
  totals: ObligationTotals;
  par_statut: Record<ObligationStatus, number>;
};

export type ComputeObligationsInput = {
  students: StudentRef[];
  fees: FeeRef[];
  payments: PaymentRef[];
  credits?: CreditRef[];
  scholarships?: ScholarshipRef[];
};

export type ComputeObligationsOptions = {
  /** Date locale YYYY-MM-DD. Sinon calculée dans `timeZone`. */
  today?: string;
  timeZone?: string;
  /** Filtre optionnel sur l'année scolaire. */
  annee_scolaire?: string;
  /** Inclure les obligations annulées dans la sortie (exclues par défaut). */
  includeCancelled?: boolean;
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_GNF = Number.MAX_SAFE_INTEGER;

function clampAmount(value: unknown): number {
  const amount = typeof value === "string" ? Number(value) : value;
  if (typeof amount !== "number" || !Number.isFinite(amount)) return 0;
  return Math.max(0, Math.min(MAX_GNF, Math.round(amount)));
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && ISO_DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/**
 * Date locale de l'établissement au format YYYY-MM-DD.
 * Un fuseau invalide retombe sur Africa/Conakry plutôt que de faire échouer un calcul.
 */
export function localDate(at: Date = new Date(), timeZone = "Africa/Conakry"): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(at);

  try {
    return format(timeZone);
  } catch {
    return format("Africa/Conakry");
  }
}

/** Nombre de jours calendaires entre deux dates YYYY-MM-DD (b - a). */
export function daysBetween(from: string, to: string): number {
  if (!isIsoDate(from) || !isIsoDate(to)) return 0;
  const fromUtc = Date.parse(`${from}T00:00:00Z`);
  const toUtc = Date.parse(`${to}T00:00:00Z`);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

/** 0 = dimanche … 6 = samedi. */
export function isoWeekday(isoDate: string): number {
  if (!isIsoDate(isoDate)) return -1;
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

/**
 * Vrai si la date est un jour ouvré selon la règle locale.
 * Par défaut, aucun jour n'est exclu : la règle doit être explicitement fournie.
 */
export function isBusinessDay(isoDate: string, nonWorkingWeekdays: readonly number[] = []): boolean {
  const day = isoWeekday(isoDate);
  if (day < 0) return false;
  return !nonWorkingWeekdays.includes(day);
}

export function addDays(isoDate: string, days: number): string {
  if (!isIsoDate(isoDate)) return isoDate;
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Prochain jour ouvré (renvoie la même date si elle est déjà ouvrée). */
export function nextBusinessDay(isoDate: string, nonWorkingWeekdays: readonly number[] = []): string {
  if (!isIsoDate(isoDate)) return isoDate;
  let cursor = isoDate;
  for (let guard = 0; guard < 14; guard += 1) {
    if (isBusinessDay(cursor, nonWorkingWeekdays)) return cursor;
    cursor = addDays(cursor, 1);
  }
  return isoDate;
}

function scholarshipDiscount(
  studentId: string,
  fee: FeeRef,
  gross: number,
  scholarships: ScholarshipRef[],
  pool: Map<string, number>
): number {
  let targetedDiscount = 0;
  for (const scholarship of scholarships) {
    if (scholarship.status !== "active" || scholarship.student_id !== studentId) continue;
    if (scholarship.fee_id && scholarship.fee_id !== fee.id) continue;
    if (scholarship.type === "full") {
      targetedDiscount += gross;
    } else if (scholarship.type === "partial") {
      const percentage = Math.min(100, clampAmount(scholarship.percentage ?? 0));
      targetedDiscount += Number((BigInt(gross) * BigInt(percentage)) / 100n);
    } else if (scholarship.type === "fee_specific" && scholarship.fee_id) {
      targetedDiscount += Math.min(clampAmount(scholarship.amount_gnf ?? 0), gross);
    }
  }
  // Targeted awards take precedence. A shared pool is debited only for the
  // remaining charge, so a fully waived/cancelled fee consumes none of it.
  const targetedApplied = Math.min(gross, targetedDiscount);
  const available = pool.get(studentId) ?? 0;
  const sharedApplied = Math.min(available, Math.max(0, gross - targetedApplied));
  if (sharedApplied > 0) pool.set(studentId, available - sharedApplied);
  return targetedApplied + sharedApplied;
}
function classify(input: {
  active: boolean;
  due: string | null;
  today: string;
  exigible: number;
  covered: number;
}): { statut: ObligationStatus; en_retard: boolean; jours_retard: number } {
  const remaining = input.exigible - input.covered;
  const late = input.due !== null && input.due < input.today;
  const daysLate = late && input.due ? daysBetween(input.due, input.today) : 0;

  if (!input.active) return { statut: "annule", en_retard: false, jours_retard: 0 };
  if (input.exigible <= 0 || remaining <= 0) {
    return { statut: "solde", en_retard: false, jours_retard: 0 };
  }
  if (input.covered <= 0) {
    return late
      ? { statut: "impaye", en_retard: true, jours_retard: daysLate }
      : { statut: "a_echoir", en_retard: false, jours_retard: 0 };
  }
  return late
    ? { statut: "en_retard", en_retard: true, jours_retard: daysLate }
    : { statut: "partiellement_paye", en_retard: false, jours_retard: 0 };
}

/**
 * Calcule les obligations d'une école : une ligne par élève et par frais.
 *
 * Les crédits disponibles sont affectés aux obligations ouvertes de l'élève,
 * de la plus ancienne échéance à la plus récente, puis par identifiant de frais.
 * Cette affectation est déterministe et ne modifie aucune donnée.
 */
export function computeObligations(
  input: ComputeObligationsInput,
  options: ComputeObligationsOptions = {}
): ObligationReport {
  const timezone = options.timeZone ?? "Africa/Conakry";
  const today = options.today && isIsoDate(options.today) ? options.today : localDate(new Date(), timezone);
  const scholarships = (input.scholarships ?? []).filter((s) => s.status === "active");
  const feeSpecificPools = new Map<string, number>();
  for (const scholarship of scholarships) {
    if (scholarship.type !== "fee_specific" || scholarship.fee_id || !scholarship.student_id) continue;
    const current = feeSpecificPools.get(scholarship.student_id) ?? 0;
    feeSpecificPools.set(
      scholarship.student_id,
      current + clampAmount(scholarship.amount_gnf ?? 0)
    );
  }

  // Allocate school-wide credits across the complete fee history before applying
  // a display filter. A year filter must never change an individual fee's balance.
  const fees = input.fees
    .slice()
    .sort((a, b) => a.classe_id.localeCompare(b.classe_id) || a.id.localeCompare(b.id));

  const studentsByClass = new Map<string, StudentRef[]>();
  for (const student of input.students) {
    const bucket = studentsByClass.get(student.classe_id) ?? [];
    bucket.push(student);
    studentsByClass.set(student.classe_id, bucket);
  }

  const paidByKey = new Map<string, number>();
  for (const payment of input.payments) {
    if (payment.status && payment.status !== "validated") continue;
    if (!payment.status) {
      // Anciens enregistrements sans colonne de statut : réputés validés.
    }
    const key = `${payment.student_id}:${payment.fee_id}`;
    paidByKey.set(key, (paidByKey.get(key) ?? 0) + clampAmount(payment.montant_gnf));
  }

  const creditByStudent = new Map<string, number>();
  for (const credit of input.credits ?? []) {
    const available = clampAmount(credit.remaining_balance_gnf ?? credit.amount_gnf);
    if (available <= 0) continue;
    creditByStudent.set(credit.student_id, (creditByStudent.get(credit.student_id) ?? 0) + available);
  }

  const obligations: Obligation[] = [];
  for (const fee of fees) {
    const active = (fee.status ?? "active") === "active";
    const gross = clampAmount(fee.montant_gnf);
    for (const student of studentsByClass.get(fee.classe_id) ?? []) {
      const discount = active
        ? scholarshipDiscount(student.id, fee, gross, scholarships, feeSpecificPools)
        : 0;
      // Une obligation annulée n'est ni exigible ni relancée.
      const exigible = active ? Math.max(0, gross - discount) : 0;
      const paid = paidByKey.get(`${student.id}:${fee.id}`) ?? 0;
      obligations.push({
        student_id: student.id,
        student_name: [student.prenom, student.nom].filter(Boolean).join(" ").trim(),
        fee_id: fee.id,
        fee_label: fee.libelle,
        classe_id: fee.classe_id,
        annee_scolaire: fee.annee_scolaire,
        echeance: fee.echeance && isIsoDate(fee.echeance) ? fee.echeance : null,
        montant_brut_gnf: gross,
        remise_gnf: active ? gross - exigible : 0,
        montant_exigible_gnf: exigible,
        paiements_valides_gnf: Math.min(paid, exigible),
        credits_gnf: 0,
        montant_regle_gnf: Math.min(paid, exigible),
        solde_gnf: Math.max(0, exigible - paid),
        statut: "a_echoir",
        en_retard: false,
        jours_retard: 0,
      });
    }
  }

  // Affectation déterministe des crédits aux obligations encore ouvertes.
  const byStudent = new Map<string, Obligation[]>();
  for (const obligation of obligations) {
    const bucket = byStudent.get(obligation.student_id) ?? [];
    bucket.push(obligation);
    byStudent.set(obligation.student_id, bucket);
  }
  for (const [studentId, rows] of byStudent) {
    let remainingCredit = creditByStudent.get(studentId) ?? 0;
    if (remainingCredit <= 0) continue;
    const ordered = rows
      .filter((row) => row.solde_gnf > 0 && row.montant_exigible_gnf > 0)
      .sort((a, b) => {
        if (a.echeance === b.echeance) return a.fee_id.localeCompare(b.fee_id);
        if (a.echeance === null) return 1;
        if (b.echeance === null) return -1;
        return a.echeance.localeCompare(b.echeance);
      });
    for (const row of ordered) {
      if (remainingCredit <= 0) break;
      const applied = Math.min(row.solde_gnf, remainingCredit);
      row.credits_gnf = applied;
      row.montant_regle_gnf += applied;
      row.solde_gnf -= applied;
      remainingCredit -= applied;
    }
  }

  for (const obligation of obligations) {
    const classified = classify({
      active: (fees.find((fee) => fee.id === obligation.fee_id)?.status ?? "active") === "active",
      due: obligation.echeance,
      today,
      exigible: obligation.montant_exigible_gnf,
      covered: obligation.montant_regle_gnf,
    });
    obligation.statut = classified.statut;
    obligation.en_retard = classified.en_retard;
    obligation.jours_retard = classified.jours_retard;
  }

  const visible = obligations.filter((obligation) => {
    if (options.annee_scolaire && obligation.annee_scolaire !== options.annee_scolaire) return false;
    return options.includeCancelled || obligation.statut !== "annule";
  });

  visible.sort(
    (a, b) =>
      (a.echeance ?? "9999-12-31").localeCompare(b.echeance ?? "9999-12-31") ||
      a.student_name.localeCompare(b.student_name, "fr") ||
      a.fee_label.localeCompare(b.fee_label, "fr")
  );

  const par_statut: Record<ObligationStatus, number> = {
    a_echoir: 0,
    en_retard: 0,
    partiellement_paye: 0,
    impaye: 0,
    solde: 0,
    annule: 0,
  };
  const totals: ObligationTotals = {
    obligations: visible.length,
    montant_brut_gnf: 0,
    remises_gnf: 0,
    montant_exigible_gnf: 0,
    paiements_valides_gnf: 0,
    credits_gnf: 0,
    montant_regle_gnf: 0,
    solde_gnf: 0,
    en_retard: 0,
    solde_en_retard_gnf: 0,
  };
  for (const obligation of visible) {
    par_statut[obligation.statut] += 1;
    totals.montant_brut_gnf += obligation.montant_brut_gnf;
    totals.remises_gnf += obligation.remise_gnf;
    totals.montant_exigible_gnf += obligation.montant_exigible_gnf;
    totals.paiements_valides_gnf += obligation.paiements_valides_gnf;
    totals.credits_gnf += obligation.credits_gnf;
    totals.montant_regle_gnf += obligation.montant_regle_gnf;
    totals.solde_gnf += obligation.solde_gnf;
    if (obligation.en_retard) {
      totals.en_retard += 1;
      totals.solde_en_retard_gnf += obligation.solde_gnf;
    }
  }

  return { today, timezone, obligations: visible, totals, par_statut };
}

/** Une obligation est-elle encore relançable ? */
export function isRemindable(
  obligation: Obligation,
  options: { minDaysOverdue?: number } = {}
): boolean {
  const minimum = Math.max(0, Math.trunc(options.minDaysOverdue ?? 0));
  return (
    obligation.en_retard &&
    obligation.solde_gnf > 0 &&
    obligation.statut !== "annule" &&
    obligation.statut !== "solde" &&
    obligation.jours_retard >= minimum
  );
}
