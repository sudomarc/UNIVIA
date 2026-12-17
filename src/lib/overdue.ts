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
