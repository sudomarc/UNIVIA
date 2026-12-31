import "server-only";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import {
  computeAdmissionsConversion,
  computeEnrollmentHeadcount,
  computeFinanceCollected,
  computeFinanceStudentDetail,
  isKpiSourceLimitExceeded,
  MAX_KPI_SOURCE_ROWS,
  unavailableKpi,
  type KpiValue,
  type PaymentRow,
} from "@/lib/reporting-kpi";
import { canAccessKpi } from "@/lib/reporting";

const KPI_SOURCE_LIMIT_REASON = "limite_source_atteinte";
const KPI_SOURCE_PROBE_LIMIT = MAX_KPI_SOURCE_ROWS + 1;

/**
 * Calcul serveur des KPI (#434), strictement tenant-scopé. Chaque KPI
 * demandé est revérifié pour le rôle ; le détail nominatif n'est
 * calculé que pour la Comptabilité. Source absente ou colonne non
 * déployée : valeur indisponible motivée, jamais inventée.
 */
export async function computeKpiValues(input: {
  schoolId: string;
  role: string;
  kpiCodes: readonly string[];
  periodStart: string;
  periodEnd: string;
  rulesValidated: boolean;
}): Promise<KpiValue[]> {
  const admin = createSupabaseAdmin();
  const periodEndExclusive = `${input.periodEnd}T23:59:59.999Z`;
  const values: KpiValue[] = [];

  for (const code of input.kpiCodes) {
    if (!canAccessKpi(input.role, code, input.rulesValidated)) {
      values.push(unavailableKpi(code, input.rulesValidated));
      continue;
    }
    try {
      if (code === "enrollment_headcount") {
        const { data, error } = await admin
          .from("administrative_enrollments")
          .select("status,program_id")
          .eq("school_id", input.schoolId)
          .lte("enrolled_at", periodEndExclusive)
          .limit(KPI_SOURCE_PROBE_LIMIT);
        if (error) throw error;
        const rows = data ?? [];
        values.push(
          isKpiSourceLimitExceeded(rows.length)
            ? unavailableKpi(code, input.rulesValidated, KPI_SOURCE_LIMIT_REASON)
            : computeEnrollmentHeadcount(rows)
        );
      } else if (code === "admissions_conversion") {
        const { data, error } = await admin
          .from("applications")
          .select("status,submitted_at")
          .eq("school_id", input.schoolId)
          .gte("submitted_at", `${input.periodStart}T00:00:00Z`)
          .lte("submitted_at", periodEndExclusive)
          .limit(KPI_SOURCE_PROBE_LIMIT);
        if (error) throw error;
        const rows = data ?? [];
        values.push(
          isKpiSourceLimitExceeded(rows.length)
            ? unavailableKpi(code, input.rulesValidated, KPI_SOURCE_LIMIT_REASON)
            : computeAdmissionsConversion(rows)
        );
      } else if (
        code === "finance_collected_aggregate" ||
        code === "finance_student_detail"
      ) {
        const rows = await fetchPayments(admin, input);
        values.push(
          code === "finance_collected_aggregate"
            ? computeFinanceCollected(rows)
            : computeFinanceStudentDetail(rows)
        );
      } else {
        values.push(unavailableKpi(code, input.rulesValidated));
      }
    } catch (error) {
      values.push(
        unavailableKpi(
          code,
          input.rulesValidated,
          error instanceof Error && error.message === KPI_SOURCE_LIMIT_REASON
            ? KPI_SOURCE_LIMIT_REASON
            : undefined
        )
      );
    }
  }
  return values;
}

async function fetchPayments(
  admin: ReturnType<typeof createSupabaseAdmin>,
  input: { schoolId: string; periodStart: string; periodEnd: string }
): Promise<PaymentRow[]> {
  const withStatus = await admin
    .from("payments")
    .select("student_id,montant_gnf,validation_status,students!inner(school_id)")
    .eq("students.school_id", input.schoolId)
    .gte("recu_le", input.periodStart)
    .lte("recu_le", input.periodEnd)
    .limit(KPI_SOURCE_PROBE_LIMIT);
  if (!withStatus.error) {
    const rows = (withStatus.data ?? []) as PaymentRow[];
    if (isKpiSourceLimitExceeded(rows.length)) {
      throw new Error(KPI_SOURCE_LIMIT_REASON);
    }
    return rows;
  }
  // Colonne validation_status absente avant application autorisée de la
  // migration #302 : tous les paiements existants sont historiques.
  const legacy = await admin
    .from("payments")
    .select("student_id,montant_gnf,students!inner(school_id)")
    .eq("students.school_id", input.schoolId)
    .gte("recu_le", input.periodStart)
    .lte("recu_le", input.periodEnd)
    .limit(KPI_SOURCE_PROBE_LIMIT);
  if (legacy.error) throw legacy.error;
  const rows = (legacy.data ?? []) as PaymentRow[];
  if (isKpiSourceLimitExceeded(rows.length)) {
    throw new Error(KPI_SOURCE_LIMIT_REASON);
  }
  return rows;
}
