import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read", "academic_advanced");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 90, windowMs: 60_000, keyPrefix: "tenant:student-grades" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const enrollmentId = params.get("pedagogical_enrollment_id");
  const componentId = params.get("assessment_component_id");
  if ((enrollmentId && !UUID_PATTERN.test(enrollmentId)) || (componentId && !UUID_PATTERN.test(componentId))) {
    return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }
  if (!enrollmentId && !componentId) {
    return tenantJson(access, { error: "filtre_requis" }, { status: 400 });
  }

  let query = access.supabase.from("student_assessment_grades")
    .select("id,assessment_component_id,pedagogical_enrollment_id,student_id,score,status,entered_by,entered_at,validated_by,validated_at,published_at,revision,supersedes_id,created_at")
    .eq("school_id", access.school.id);
  if (enrollmentId) query = query.eq("pedagogical_enrollment_id", enrollmentId);
  if (componentId) query = query.eq("assessment_component_id", componentId);
  query = query.order("revision", { ascending: false });

  const { data, error } = await query;
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { student_assessment_grades: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  // Grade entry belongs to academic staff and to teachers through their own
  // workspace capability; validation and publication stay restricted below.
  const auth = await authorizeAcademicRequestAny(request, slug, ["academic_read", "teacher_workspace"], "academic_advanced");
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (access.role !== "teacher" && access.role !== "director" && access.role !== "admin" && access.role !== "registrar") {
    return tenantJson(access, { error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:student-grades:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const componentId = typeof body.assessment_component_id === "string" ? body.assessment_component_id : "";
  const enrollmentId = typeof body.pedagogical_enrollment_id === "string" ? body.pedagogical_enrollment_id : "";
  const score = Number(body.score);
  const status = typeof body.status === "string" ? body.status : "submitted";

  if (!UUID_PATTERN.test(componentId) || !UUID_PATTERN.test(enrollmentId) ||
      !Number.isFinite(score) || score < 0 ||
      !["draft", "submitted"].includes(status)) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const { data: component, error: componentError } = await access.supabase.from("assessment_components")
    .select("id,school_id,curriculum_version_id,ue_id,ec_id,max_score")
    .eq("id", componentId).eq("school_id", access.school.id).maybeSingle();
  if (componentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!component) return tenantJson(access, { error: "evaluation_introuvable" }, { status: 404 });
  if (score > component.max_score) {
    return tenantJson(access, { error: "note_hors_bareme" }, { status: 422 });
  }

  const { data: enrollment, error: enrollmentError } = await access.supabase.from("pedagogical_enrollments")
    .select("id,administrative_enrollment_id,ue_id,semester_id")
    .eq("id", enrollmentId).maybeSingle();
  if (enrollmentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!enrollment) return tenantJson(access, { error: "inscription_pedagogique_introuvable" }, { status: 404 });

  const { data: adminEnrollment, error: adminError } = await access.supabase.from("administrative_enrollments")
    .select("id,school_id,program_id,academic_year_id,curriculum_version_id,student_id")
    .eq("id", enrollment.administrative_enrollment_id)
    .eq("school_id", access.school.id).maybeSingle();
  if (adminError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!adminEnrollment) return tenantJson(access, { error: "inscription_pedagogique_introuvable" }, { status: 404 });

  if (component.ue_id && component.ue_id !== enrollment.ue_id) {
    return tenantJson(access, { error: "evaluation_hors_ue" }, { status: 422 });
  }
  if (component.ec_id) {
    const { data: ec, error } = await access.supabase.from("ecs").select("id,ue_id").eq("id", component.ec_id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!ec || ec.ue_id !== enrollment.ue_id) {
      return tenantJson(access, { error: "evaluation_hors_ue" }, { status: 422 });
    }
  }

  // A published result locks its grades unless an explicit correction path is used.
  const { data: publishedResult, error: resultError } = await access.supabase.from("student_results")
    .select("id").eq("school_id", access.school.id)
    .eq("administrative_enrollment_id", adminEnrollment.id)
    .eq("status", "published").limit(1).maybeSingle();
  if (resultError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (publishedResult) {
    return tenantJson(access, { error: "resultat_publie_verrouille" }, { status: 409 });
  }

  const { data: latest, error: latestError } = await access.supabase.from("student_assessment_grades")
    .select("id,revision").eq("school_id", access.school.id)
    .eq("assessment_component_id", componentId)
    .eq("pedagogical_enrollment_id", enrollmentId)
    .order("revision", { ascending: false }).limit(1).maybeSingle();
  if (latestError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });

  if (latest) {
    const { error: supersedeError } = await access.supabase.from("student_assessment_grades")
      .update({ status: "superseded" }).eq("id", latest.id).eq("school_id", access.school.id);
    if (supersedeError) return tenantJson(access, { error: "saisie_note_impossible" }, { status: 500 });
  }

  const { data, error } = await access.supabase.from("student_assessment_grades").insert({
    school_id: access.school.id,
    assessment_component_id: componentId,
    pedagogical_enrollment_id: enrollmentId,
    student_id: adminEnrollment.student_id,
    score,
    status,
    entered_by: access.userId,
    revision: (latest?.revision ?? 0) + 1,
    supersedes_id: latest?.id ?? null,
    validated_by: status === "submitted" ? access.userId : null,
    validated_at: status === "submitted" ? new Date().toISOString() : null,
  }).select("id,assessment_component_id,pedagogical_enrollment_id,student_id,score,status,revision,supersedes_id,entered_at,validated_at,created_at").single();

  if (error) return tenantJson(access, { error: "saisie_note_impossible" }, { status: 500 });
  return tenantJson(access, { student_assessment_grade: data }, { status: 201 });
}
