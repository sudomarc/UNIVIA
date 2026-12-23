/**
 * Rapport financier mensuel automatique (#580 scope: rapport financier).
 *
 * Calcule uniquement à partir des paiements réellement enregistrés et des
 * obligations existantes. Mois clos dans le fuseau scolaire (Africa/Conakry).
 * Aucun prestataire de paiement numérique n'est appelé.
 */

import { countsAsCollected, type PaymentValidationStatus } from "./payment-validation.ts";

export const FINANCE_MONTHLY_REPORT_EVENT = "finance.monthly_report_generated";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/;
const SCHOOL_SLUG = /^[a-z0-9-]{1,80}$/;
const DIGITAL_METHOD_TYPES = new Set(["mobile_money", "card", "bank_transfer"]);

export type FinanceReportPaymentRow = {
  montant_gnf: number | string | null;
  validation_status?: PaymentValidationStatus | null;
  recu_le: string | null;
  payment_method_type?: string | null;
  provider_reference?: string | null;
};

export type FinanceReportOverdueRow = {
  days_overdue: number;
  remaining_gnf: number;
};

export type FinanceMonthlyReport = {
  month: string;
  collected_count: number;
  collected_amount_gnf: number;
  pending_count: number;
  pending_amount_gnf: number;
  rejected_count: number;
  rejected_amount_gnf: number;
  digital_collected_count: number;
  digital_collected_amount_gnf: number;
  digital_reference_count: number;
  overdue_count: number;
  overdue_amount_gnf: number;
  transaction_count: number;
};

export function isReportMonth(value: string | null | undefined): value is string {
  return typeof value === "string" && MONTH.test(value);
}

export function previousClosedMonth(today: string): string {
  const match = DAY.exec(today);
  if (!match) throw new Error("date_scolaire_invalide");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = new Date(Date.UTC(year, month - 2, 1));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

export function isClosedMonth(month: string | null | undefined, today: string): month is string {
  if (!isReportMonth(month) || !DAY.test(today)) return false;
  return month < today.slice(0, 7);
}

export function monthWindow(month: string): { startAt: string; endAt: string } {
  if (!isReportMonth(month)) throw new Error("mois_invalide");
  const [year, monthNumber] = month.split("-").map(Number);
  return {
    startAt: new Date(Date.UTC(year, monthNumber - 1, 1)).toISOString().slice(0, 10),
    endAt: new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10),
  };
}

function amount(value: number | string | null): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function isDigitalPayment(row: Pick<FinanceReportPaymentRow, "payment_method_type" | "provider_reference">): boolean {
  if (row.payment_method_type && DIGITAL_METHOD_TYPES.has(row.payment_method_type)) return true;
  return typeof row.provider_reference === "string" && row.provider_reference.trim().length > 0;
}

export function computeFinanceMonthlyReport(input: {
  month: string;
  payments: readonly FinanceReportPaymentRow[];
  overdue: readonly FinanceReportOverdueRow[];
}): FinanceMonthlyReport {
  if (!isReportMonth(input.month)) throw new Error("mois_invalide");
  const report: FinanceMonthlyReport = {
    month: input.month,
    collected_count: 0,
    collected_amount_gnf: 0,
    pending_count: 0,
    pending_amount_gnf: 0,
    rejected_count: 0,
    rejected_amount_gnf: 0,
    digital_collected_count: 0,
    digital_collected_amount_gnf: 0,
    digital_reference_count: 0,
    overdue_count: 0,
    overdue_amount_gnf: 0,
    transaction_count: 0,
  };

  for (const row of input.payments) {
    report.transaction_count += 1;
    const value = amount(row.montant_gnf);
    const status = row.validation_status ?? "legacy";
    if (countsAsCollected(status)) {
      report.collected_count += 1;
      report.collected_amount_gnf += value;
      if (isDigitalPayment(row)) {
        report.digital_collected_count += 1;
        report.digital_collected_amount_gnf += value;
      }
    } else if (status === "pending") {
      report.pending_count += 1;
      report.pending_amount_gnf += value;
    } else if (status === "rejected") {
      report.rejected_count += 1;
      report.rejected_amount_gnf += value;
    }
    if (typeof row.provider_reference === "string" && row.provider_reference.trim().length > 0) {
      report.digital_reference_count += 1;
    }
  }

  for (const row of input.overdue) {
    if (row.days_overdue > 0 && row.remaining_gnf > 0) {
      report.overdue_count += 1;
      report.overdue_amount_gnf += amount(row.remaining_gnf);
    }
  }

  return report;
}

export function financeMonthlyReportDedupeKey(input: {
  schoolId: string;
  month: string;
}): string {
  return `finance-report:${input.month}:${input.schoolId}`;
}

export function financeMonthlyReportEvent(input: {
  schoolSlug: string;
  schoolId: string;
  month: string;
}): { event_code: string; dedupe_key: string; payload: Record<string, string>; action_path: string } | null {
  if (!SCHOOL_SLUG.test(input.schoolSlug) || !isReportMonth(input.month)) return null;
  return {
    event_code: FINANCE_MONTHLY_REPORT_EVENT,
    dedupe_key: financeMonthlyReportDedupeKey(input),
    payload: { reference: `rapport-financier:${input.month}`, period: input.month },
    action_path: `/${input.schoolSlug}/reports?month=${input.month}`,
  };
}
