import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { sumPagedAmounts } from "@/lib/paged-financial-totals";
import { roleCanAccess, type SchoolRole } from "@/lib/school-permissions";
import { COLLECTED_PAYMENTS_FILTER } from "@/lib/accounting-payment-status";

export type SchoolFinanceSummary = {
  collected: number;
  expenses: number;
  paymentsCount: number;
  scheduledFees: number;
};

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
  const sumSchoolTable = (table: "payments" | "expenses" | "fees") =>
    sumPagedAmounts(async (afterId, pageSize) => {
      let query = admin.from(table)
        .select("id,montant_gnf")
        .eq("school_id", schoolId)
        .order("id", { ascending: true })
        .limit(pageSize);
      if (afterId) query = query.gt("id", afterId);
      if (table === "payments") query = query.or(COLLECTED_PAYMENTS_FILTER);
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
