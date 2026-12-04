import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };

/** Read the immutable matricule assignment history of one student. */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin", "registrar"].includes(access.role)) {
    return tenantJson(access, { error: "permission_scolarite_requise" }, { status: 403 });
  }

  const studentId = request.nextUrl.searchParams.get("student_id");
  if (studentId && !UUID_PATTERN.test(studentId)) {
    return tenantJson(access, { error: "etudiant_invalide" }, { status: 400 });
  }

  let query = access.supabase.from("student_matricule_assignments")
    .select("id,student_id,matricule,source,assigned_by,assigned_at")
    .eq("school_id", access.school.id);
  if (studentId) query = query.eq("student_id", studentId);
  query = query.order("assigned_at", { ascending: false });

  const { data, error } = await query;
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { student_matricule_assignments: data ?? [] });
}

/**
 * Controlled backfill. Dry-run is the default; writing requires an explicit
 * `dry_run: false` and a director/admin membership. Existing matricules are
 * never changed or reused.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (access.role !== "director" && access.role !== "admin") {
    return tenantJson(access, { error: "permission_scolarite_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "tenant:students:matricule-backfill" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request) ?? {};
  const dryRun = body.dry_run !== false;

  const { data, error } = await access.supabase.rpc("backfill_student_matricules", {
    p_school_id: access.school.id,
    p_dry_run: dryRun,
  });
  if (error) {
    return tenantJson(access, {
      error: /role|cross-tenant/i.test(error.message) ? "permission_scolarite_requise" : "backfill_impossible",
    }, { status: error.message.includes("42501") ? 403 : 500 });
  }
  return tenantJson(access, { backfill: data });
}
