/**
 * Échéances dépassées et alertes sans sanctions automatiques (#316).
 *
 * Suivi et alertes uniquement : aucun blocage automatique des cours,
 * présences, inscriptions, résultats ou documents pour cause d'impayé.
 * Un paiement en attente/rejeté (#302) ne réduit jamais le montant
 * exigible ; avantages (#314) et crédit appliqué (#303) le réduisent.
 */

export type ObligationState =
  | "a_echoir"
  | "en_retard"
  | "partiellement_paye"
  | "impaye"
  | "solde";

export type ObligationInput = {
  dueDate: string | null; // ISO YYYY-MM-DD
  amountGnf: number;
  collectedGnf: number; // paiements validés/historiques uniquement
  advantageGnf?: number;
  creditAppliedGnf?: number;
};

export type ObligationAssessment = {
  state: ObligationState;
  remaining_gnf: number;
  days_overdue: number;
};

/** Date du jour dans le fuseau de l'établissement (YYYY-MM-DD). */
export function todayInTimezone(timezone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00.000Z`);
  const to = Date.parse(`${toIso}T00:00:00.000Z`);
  return Math.round((to - from) / 86_400_000);
}

export function assessObligation(
  input: ObligationInput,
  todayIso: string
): ObligationAssessment {
  const covered =
    Math.max(0, input.collectedGnf) +
    Math.max(0, input.advantageGnf ?? 0) +
    Math.max(0, input.creditAppliedGnf ?? 0);
  const remaining = Math.max(0, input.amountGnf - covered);
  if (remaining === 0) {
    return { state: "solde", remaining_gnf: 0, days_overdue: 0 };
  }
  const overdueDays =
    input.dueDate && todayIso > input.dueDate ? daysBetween(input.dueDate, todayIso) : 0;
  if (overdueDays > 0) {
    return {
      state: covered > 0 ? "partiellement_paye" : "en_retard",
      remaining_gnf: remaining,
      days_overdue: overdueDays,
    };
  }
  if (covered > 0) {
    return { state: "partiellement_paye", remaining_gnf: remaining, days_overdue: 0 };
  }
  return {
    state: input.dueDate ? "a_echoir" : "impaye",
    remaining_gnf: remaining,
    days_overdue: 0,
  };
}

/** Une alerte par obligation et par palier de retard : jamais de doublon. */
export function overdueAlertDedupeKey(input: {
  studentId: string;
  feeId: string;
  dueDate: string;
  thresholdDays: number;
}): string {
  return `overdue:${input.studentId}:${input.feeId}:${input.dueDate}:${input.thresholdDays}`;
}

export const OVERDUE_ALERT_THRESHOLDS_DAYS = [1, 7, 15, 30] as const;

/** Palier atteint le plus élevé, ou null si pas encore en retard. */
export function overdueThresholdReached(daysOverdue: number): number | null {
  let reached: number | null = null;
  for (const threshold of OVERDUE_ALERT_THRESHOLDS_DAYS) {
    if (daysOverdue >= threshold) reached = threshold;
  }
  return reached;
}

/**
 * Obligations complètes (#316) : échéancier (installments) ET frais
 * hors échéancier. Un frais de la classe sans versement pour cet
 * étudiant reste une obligation exigible à son échéance (`fees.echeance`,
 * éventuellement nulle = impayé sans date, jamais d'échéance inventée).
 * Dès qu'un échéancier existe pour (étudiant, frais), il fait foi seul :
 * le frais n'est pas compté une seconde fois. La couverture (paiements
 * validés/historiques + avantages + crédit appliqué) est répartie du
 * versement le plus ancien au plus récent.
 */
export type ObligationSource = "installment" | "fee";

export type BuiltObligation = {
  key: string;
  student_id: string;
  fee_id: string;
  due_date: string | null;
  amount_gnf: number;
  state: ObligationState;
  remaining_gnf: number;
  days_overdue: number;
  source: ObligationSource;
};

export type InstallmentInput = {
  student_id: string;
  fee_id: string;
  amount_gnf: number;
  due_date: string;
  /** cancelled/superseded (#313) : hors obligations, le frais refait foi. */
  status?: string | null;
};

export type FeeInput = {
  id: string;
  classe_id: string | null;
  montant_gnf: number;
  echeance: string | null;
};

export function buildObligations(input: {
  installments: readonly InstallmentInput[];
  fees: readonly FeeInput[];
  students: readonly { id: string; classe_id: string | null }[];
  /** Couverture totale par `student_id:fee_id` (validés + avantages + crédit). */
  coverageByStudentFee: ReadonlyMap<string, number>;
  todayIso: string;
}): BuiltObligation[] {
  const obligations: BuiltObligation[] = [];
  const scheduledPairs = new Set<string>();
  const allocated = new Map<string, number>();

  const sortedInstallments = input.installments
    .filter(
      (installment) =>
        installment.status !== "cancelled" && installment.status !== "superseded"
    )
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  for (const installment of sortedInstallments) {
    const pair = `${installment.student_id}:${installment.fee_id}`;
    scheduledPairs.add(pair);
    const totalCovered = input.coverageByStudentFee.get(pair) ?? 0;
    const already = allocated.get(pair) ?? 0;
    const coveredHere = Math.max(
      0,
      Math.min(installment.amount_gnf, totalCovered - already)
    );
    allocated.set(pair, already + installment.amount_gnf);
    const assessment = assessObligation(
      {
        dueDate: installment.due_date,
        amountGnf: installment.amount_gnf,
        collectedGnf: coveredHere,
      },
      input.todayIso
    );
    obligations.push({
      key: `${pair}:${installment.due_date}`,
      student_id: installment.student_id,
      fee_id: installment.fee_id,
      due_date: installment.due_date,
      amount_gnf: installment.amount_gnf,
      state: assessment.state,
      remaining_gnf: assessment.remaining_gnf,
      days_overdue: assessment.days_overdue,
      source: "installment",
    });
  }

  // Hors échéancier : frais de la classe de l'étudiant sans versement.
  for (const student of input.students) {
    if (!student.classe_id) continue;
    for (const fee of input.fees) {
      if (fee.classe_id !== student.classe_id) continue;
      const pair = `${student.id}:${fee.id}`;
      if (scheduledPairs.has(pair)) continue;
      const assessment = assessObligation(
        {
          dueDate: fee.echeance,
          amountGnf: fee.montant_gnf,
          collectedGnf: input.coverageByStudentFee.get(pair) ?? 0,
        },
        input.todayIso
      );
      obligations.push({
        key: `${pair}:${fee.echeance ?? "sans-echeance"}`,
        student_id: student.id,
        fee_id: fee.id,
        due_date: fee.echeance,
        amount_gnf: fee.montant_gnf,
        state: assessment.state,
        remaining_gnf: assessment.remaining_gnf,
        days_overdue: assessment.days_overdue,
        source: "fee",
      });
    }
  }

  return obligations.sort((a, b) =>
    (a.due_date ?? "9999-12-31").localeCompare(b.due_date ?? "9999-12-31")
  );
}

/** Clé de dédoublonnage de l'alerte étudiant, distincte de la comptabilité. */
export function overdueStudentAlertDedupeKey(input: {
  studentId: string;
  feeId: string;
  dueDate: string;
  thresholdDays: number;
}): string {
  return `overdue-student:${input.studentId}:${input.feeId}:${input.dueDate}:${input.thresholdDays}`;
}
