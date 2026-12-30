import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  evaluateQuota,
  quotaAlerts,
  storageGbFromBytes,
  type QuotaAlert,
  type QuotaEvaluation,
} from "@/lib/quotas";

/**
 * Mesure serveur de la consommation d'un tenant (#211) sur sources
 * définies, jamais déclarée par le tenant : memberships actives,
 * étudiants non archivés, tailles enregistrées des pièces (bourses +
 * candidatures), présences scannées sur la période. Une source
 * indisponible (migration non appliquée) donne `unknown`, pas un zéro
 * inventé. Aucun blocage : politique commerciale à décider (Patrick).
 */
export type TenantUsageMeasurement = {
  period: string;
  usage: { metric_name: string; value: number; source: string }[];
  evaluations: QuotaEvaluation[];
  alerts: QuotaAlert[];
  quotas: {
    max_users: number | null;
    max_students: number | null;
    max_storage_gb: number | null;
    max_scans: number | null;
  } | null;
};

export async function measureTenantUsage(
  supabase: SupabaseClient,
  schoolId: string,
  period: string
): Promise<TenantUsageMeasurement> {
  const periodStart = `${period}-01`;
  const nextMonth = new Date(`${periodStart}T00:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const periodEnd = nextMonth.toISOString().slice(0, 10);

  const [entitlements, usersCount, studentsCount, scholarshipDocs, applicationDocs, scansCount] =
    await Promise.all([
      supabase
        .from("school_entitlements")
        .select("max_users, max_students, max_storage_gb")
        .eq("school_id", schoolId)
        .maybeSingle(),
      supabase.from("school_memberships")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId).eq("status", "active"),
      supabase.from("students")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId).is("archived_at", null),
      supabase.from("scholarship_documents")
        .select("size_bytes")
        .eq("school_id", schoolId)
        .limit(10000),
      supabase.from("application_documents")
        .select("file_size, applications!inner(school_id)")
        .eq("applications.school_id", schoolId)
        .limit(10000),
      supabase.from("attendance")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .eq("source", "scan")
        .gte("scanned_at", `${periodStart}T00:00:00.000Z`)
        .lt("scanned_at", `${periodEnd}T00:00:00.000Z`),
    ]);

  const measured = new Map<string, { value: number; source: string }>();
  if (!usersCount.error && usersCount.count !== null) {
    measured.set("users", {
      value: usersCount.count,
      source: "school_memberships actives du tenant",
    });
  }
  if (!studentsCount.error && studentsCount.count !== null) {
    measured.set("students", {
      value: studentsCount.count,
      source: "students non archivés du tenant",
    });
  }
  if (!scholarshipDocs.error && !applicationDocs.error) {
    const bytes =
      (scholarshipDocs.data ?? []).reduce(
        (sum, row) => sum + Number(row.size_bytes ?? 0),
        0
      ) +
      (applicationDocs.data ?? []).reduce(
        (sum, row) => sum + Number(row.file_size ?? 0),
        0
      );
    measured.set("storage_gb", {
      value: storageGbFromBytes(bytes),
      source: "tailles enregistrées des pièces du tenant (bourses + candidatures)",
    });
  }
  if (!scansCount.error && scansCount.count !== null) {
    measured.set("scans", {
      value: scansCount.count,
      source: "présences source=scan du tenant sur la période",
    });
  }

  const quotas = entitlements.data
    ? {
        max_users: entitlements.data.max_users ?? null,
        max_students: entitlements.data.max_students ?? null,
        max_storage_gb: entitlements.data.max_storage_gb ?? null,
        // Aucune limite scans codée en dur : inconnue tant que le plan
        // ne la définit pas (#208), la mesure reste affichée.
        max_scans: null,
      }
    : null;
  const evaluations = [
    evaluateQuota("users", measured.get("users")?.value ?? null, quotas?.max_users ?? null),
    evaluateQuota("students", measured.get("students")?.value ?? null, quotas?.max_students ?? null),
    evaluateQuota("storage_gb", measured.get("storage_gb")?.value ?? null, quotas?.max_storage_gb ?? null),
    evaluateQuota("scans", measured.get("scans")?.value ?? null, quotas?.max_scans ?? null),
  ];
  return {
    period,
    usage: [...measured.entries()].map(([metric_name, entry]) => ({
      metric_name,
      value: entry.value,
      source: entry.source,
    })),
    evaluations,
    alerts: quotaAlerts(evaluations, period),
    quotas,
  };
}
