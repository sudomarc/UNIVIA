import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  tenantJson,
} from "@/lib/academic-route-auth";
import {
  buildScolariteQueues,
  canAccessScolariteWorkspace,
  totalPendingTasks,
  type ScolariteCounts,
} from "@/lib/scolarite-workspace";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET — files de tâches Scolarité du tenant (#201).
 * Compteurs tenant-scoped uniquement ; aucun dossier d'un autre
 * établissement, aucune donnée élève individuelle dans l'aperçu.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!canAccessScolariteWorkspace(access.role)) {
    return tenantJson(access, { error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:scolarite:overview",
  });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const schoolId = access.school.id;
  const count = async (
    table: string,
    statuses: readonly string[]
  ): Promise<number | null> => {
    const { count: total, error } = await access.supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .in("status", [...statuses]);
    return error ? null : (total ?? 0);
  };

  const [
    enrollmentsDraft,
    enrollmentsPending,
    gradesSubmitted,
    resultsCalculated,
    resultsValidated,
    applicationsSubmitted,
    applicationsAdditionalDocs,
  ] = await Promise.all([
    count("administrative_enrollments", ["draft"]),
    count("administrative_enrollments", ["pending"]),
    count("student_assessment_grades", ["submitted"]),
    count("student_results", ["calculated"]),
    count("student_results", ["validated"]),
    count("applications", ["submitted", "under_review"]),
    count("applications", ["additional_docs_requested"]),
  ]);

  const values = [
    enrollmentsDraft,
    enrollmentsPending,
    gradesSubmitted,
    resultsCalculated,
    resultsValidated,
    applicationsSubmitted,
    applicationsAdditionalDocs,
  ];
  if (values.some((value) => value === null)) {
    return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  }

  const counts: ScolariteCounts = {
    enrollments_draft: enrollmentsDraft ?? 0,
    enrollments_pending: enrollmentsPending ?? 0,
    grades_submitted: gradesSubmitted ?? 0,
    results_calculated: resultsCalculated ?? 0,
    results_validated: resultsValidated ?? 0,
    applications_submitted: applicationsSubmitted ?? 0,
    applications_additional_docs: applicationsAdditionalDocs ?? 0,
  };

  return tenantJson(access, {
    queues: buildScolariteQueues(counts),
    total_pending: totalPendingTasks(counts),
  });
}
