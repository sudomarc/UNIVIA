import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { sumPagedAmounts } from "@/lib/paged-financial-totals";
import { buildFinancePeriodTrend, type FinancePeriodRow } from "@/lib/role-dashboard";
import { roleCanAccess, type SchoolRole } from "@/lib/school-permissions";

export type SchoolFinanceSummary = {
  collected: number;
  expenses: number;
  paymentsCount: number;
  scheduledFees: number;
};

function missingColumn(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Read aggregate finance indicators for an already-authorized school.
 * The service client selects only IDs and amounts, always scoped to schoolId;
 * no payment, expense or student detail is returned to the caller.
 *
 * Callers must resolve the signed-in school membership and require
 * finance_read before invoking this helper.
 */
export async function getSchoolFinanceSummary(
  access: { school: { id: string }; role: SchoolRole }
): Promise<SchoolFinanceSummary> {
  if (!roleCanAccess(access.role, "finance_read")) {
    throw new Error("school_finance_summary_permission_denied");
  }

  const schoolId = access.school.id;
  if (!UUID.test(schoolId)) {
    throw new Error("school_finance_summary_invalid_school");
  }

  const admin = createSupabaseAdmin();
  const cancellationColumn = await admin.from("expenses")
    .select("cancelled_at")
    .eq("school_id", schoolId)
    .limit(1);
  if (cancellationColumn.error && !missingColumn(cancellationColumn.error)) {
    throw new Error("school_finance_expense_status_unavailable");
  }
  const canExcludeCancelledExpenses = !cancellationColumn.error;
  const sumSchoolTable = (table: "payments" | "expenses" | "fees") =>
    sumPagedAmounts(async (afterId, pageSize) => {
      let query = admin.from(table)
        .select("id,montant_gnf")
        .eq("school_id", schoolId);
      // #302 : encaissés = paiements validés ou historiques uniquement.
      if (table === "payments") {
        query = query.in("validation_status", ["validated", "legacy"]);
      }
      if (table === "expenses" && canExcludeCancelledExpenses) {
        query = query.is("cancelled_at", null);
      }
      query = query
        .order("id", { ascending: true })
        .limit(pageSize);
      if (afterId) query = query.gt("id", afterId);
      return query;
    });

  const [payments, expenses, fees] = await Promise.all([
    sumSchoolTable("payments"),
    sumSchoolTable("expenses"),
    sumSchoolTable("fees"),
  ]);

  return {
    collected: payments.amount,
    expenses: expenses.amount,
    paymentsCount: payments.count,
    scheduledFees: fees.amount,
  };
}


export type SchoolFinanceDashboard = SchoolFinanceSummary & {
  trend: FinancePeriodRow[];
};

type PaymentPeriodRecord = { montant_gnf: number | string | null; recu_le: string };
type ExpensePeriodRecord = { montant_gnf: number | string | null; date_depense: string };

/** Returns only aggregate totals and monthly buckets for the authorized school. */
export async function getSchoolFinanceDashboard(
  access: { school: { id: string }; role: SchoolRole },
  asOfDate: string
): Promise<SchoolFinanceDashboard> {
  if (!roleCanAccess(access.role, "finance_read")) {
    throw new Error("school_finance_summary_permission_denied");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
    throw new RangeError("dashboard_finance_date_invalid");
  }
  const parsed = new Date(asOfDate + "T00:00:00.000Z");
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== asOfDate) {
    throw new RangeError("dashboard_finance_date_invalid");
  }

  const schoolId = access.school.id;
  if (!UUID.test(schoolId)) throw new Error("school_finance_summary_invalid_school");
  const year = Number(asOfDate.slice(0, 4));
  const month = Number(asOfDate.slice(5, 7));
  const startDate = new Date(Date.UTC(year, month - 6, 1)).toISOString().slice(0, 10);
  const endDate = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const admin = createSupabaseAdmin();
  const cancellationColumn = await admin.from("expenses")
    .select("cancelled_at")
    .eq("school_id", schoolId)
    .limit(1);
  if (cancellationColumn.error && !missingColumn(cancellationColumn.error)) {
    throw new Error("school_finance_expense_status_unavailable");
  }
  const canExcludeCancelledExpenses = !cancellationColumn.error;
  const pageSize = 500;
  const payments: PaymentPeriodRecord[] = [];
  const expenses: ExpensePeriodRecord[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const result = await admin.from("payments")
      .select("id,montant_gnf,recu_le")
      .eq("school_id", schoolId)
      .gte("recu_le", startDate)
      .lt("recu_le", endDate)
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (result.error) throw new Error("school_finance_trend_payments_unavailable");
    payments.push(...(result.data ?? []) as PaymentPeriodRecord[]);
    if ((result.data ?? []).length < pageSize) break;
  }

  for (let offset = 0; ; offset += pageSize) {
    let query = admin.from("expenses")
      .select("id,montant_gnf,date_depense")
      .eq("school_id", schoolId)
      .gte("date_depense", startDate)
      .lt("date_depense", endDate);
    if (canExcludeCancelledExpenses) query = query.is("cancelled_at", null);
    const result = await query
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (result.error) throw new Error("school_finance_trend_expenses_unavailable");
    expenses.push(...(result.data ?? []) as ExpensePeriodRecord[]);
    if ((result.data ?? []).length < pageSize) break;
  }

  const summary = await getSchoolFinanceSummary(access);
  return { ...summary, trend: buildFinancePeriodTrend(asOfDate, payments, expenses) };
}
