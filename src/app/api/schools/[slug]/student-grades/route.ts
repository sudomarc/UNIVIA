import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import {
  checkCorrectionValidation,
  checkGradeCorrection,
  checkGradeInput,
  checkPostPublicationCorrection,
  isGradeState,
} from "@/lib/grade-lifecycle";
import { assignmentCoversDate } from "@/lib/teaching-assignment";

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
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
  const auth = await authorizeAcademicRequestAny(request, slug, ["academic_read", "teacher_workspace"]);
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
  const status = typeof body.status === "string" ? body.status : "submitted";
  const gradeState = body.grade_state === undefined ? "present" : body.grade_state;
  const correctionReason =
    typeof body.correction_reason === "string" ? body.correction_reason.trim() : null;
  const postPublicationCorrection = body.post_publication_correction === true;

  if (!UUID_PATTERN.test(componentId) || !UUID_PATTERN.test(enrollmentId) ||
      !isGradeState(gradeState) ||
      !["draft", "submitted"].includes(status)) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const { data: component, error: componentError } = await access.supabase.from("assessment_components")
    .select("id,school_id,curriculum_version_id,ue_id,ec_id,max_score")
    .eq("id", componentId).eq("school_id", access.school.id).maybeSingle();
  if (componentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!component) return tenantJson(access, { error: "evaluation_introuvable" }, { status: 404 });
  const gradeInput = checkGradeInput({
    gradeState,
    score: body.score,
    maxScore: Number(component.max_score),
  });
  if (!gradeInput.allowed) {
    return tenantJson(access, { error: gradeInput.error }, { status: 422 });
  }
  const score = gradeInput.score;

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

  // Un enseignant ne saisit que ses évaluations autorisées (#185/#182) :
  // affectation active couvrant la date pour l'UE ou l'EC visé.
  if (access.role === "teacher") {
    if (!access.teacherId) {
      return tenantJson(access, { error: "hors_affectation" }, { status: 403 });
    }
    let { data: assignments, error: assignmentError } = await access.supabase
      .from("teaching_assignments")
      .select("id,ue_id,ec_id,is_active,starts_on,ends_on,closed_at")
      .eq("school_id", access.school.id)
      .eq("teacher_id", access.teacherId)
      .eq("is_active", true);
    if (assignmentError && (assignmentError.code === "42703" || assignmentError.code === "PGRST204")) {
      // Migration 20261227000011 non appliquée : affectations sans période.
      const legacy = await access.supabase
        .from("teaching_assignments")
        .select("id,ue_id,ec_id,is_active")
        .eq("school_id", access.school.id)
        .eq("teacher_id", access.teacherId)
        .eq("is_active", true);
      assignments = (legacy.data ?? []).map((row: Record<string, unknown>) => ({
        ...row,
        starts_on: null,
        ends_on: null,
        closed_at: null,
      })) as typeof assignments;
      assignmentError = legacy.error;
    }
    if (assignmentError) {
      return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    }
    const today = new Date().toISOString().slice(0, 10);
    const authorized = (assignments ?? []).some(
      (assignment: {
        ue_id: string | null;
        ec_id: string | null;
        starts_on: string | null;
        ends_on: string | null;
        closed_at: string | null;
        is_active: boolean;
      }) =>
        assignmentCoversDate(assignment, today) &&
        ((component.ue_id && assignment.ue_id === component.ue_id) ||
          (component.ec_id && assignment.ec_id === component.ec_id) ||
          assignment.ue_id === enrollment.ue_id)
    );
    if (!authorized) {
      return tenantJson(access, { error: "hors_affectation" }, { status: 403 });
    }
  }

  // A published result locks its grades unless the explicit
  // post-publication correction path is used (#185) : Scolarité/Direction
  // only, reason required, new revision born `submitted`, the published
  // grade stays in force until validation by another person.
  const { data: publishedResult, error: resultError } = await access.supabase.from("student_results")
    .select("id").eq("school_id", access.school.id)
    .eq("administrative_enrollment_id", adminEnrollment.id)
    .eq("status", "published").limit(1).maybeSingle();
  if (resultError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  const isPostPublication = Boolean(publishedResult) && postPublicationCorrection;
  if (publishedResult && !postPublicationCorrection) {
    return tenantJson(access, { error: "resultat_publie_verrouille" }, { status: 409 });
  }
  if (isPostPublication) {
    const gate = checkPostPublicationCorrection({
      role: access.role,
      reason: correctionReason,
      status,
    });
    if (!gate.allowed) {
      const statusCode = gate.error === "correction_post_publication_reservee" ? 403 : 422;
      return tenantJson(access, { error: gate.error }, { status: statusCode });
    }
  }

  let { data: latest, error: latestError } = await access.supabase.from("student_assessment_grades")
    .select("id,revision,status,correction_reason").eq("school_id", access.school.id)
    .eq("assessment_component_id", componentId)
    .eq("pedagogical_enrollment_id", enrollmentId)
    .order("revision", { ascending: false }).limit(1).maybeSingle();
  if (latestError && (latestError.code === "42703" || latestError.code === "PGRST204")) {
    const legacy = await access.supabase.from("student_assessment_grades")
      .select("id,revision,status").eq("school_id", access.school.id)
      .eq("assessment_component_id", componentId)
      .eq("pedagogical_enrollment_id", enrollmentId)
      .order("revision", { ascending: false }).limit(1).maybeSingle();
    latest = legacy.data
      ? { ...legacy.data, correction_reason: null }
      : null;
    latestError = legacy.error;
  }
  if (latestError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });

  if (isPostPublication && !latest) {
    return tenantJson(access, { error: "note_publiee_introuvable" }, { status: 422 });
  }
  if (
    isPostPublication &&
    latest?.status === "submitted" &&
    latest.correction_reason
  ) {
    return tenantJson(
      access,
      { error: "correction_deja_en_attente_validation" },
      { status: 409 }
    );
  }

  const correction = checkGradeCorrection({
    previousStatus: isPostPublication ? "published" : latest?.status ?? null,
    reason: correctionReason,
  });
  if (!correction.allowed) {
    return tenantJson(access, { error: correction.error }, { status: 422 });
  }

  // Post-publication : l'ancienne note reste en vigueur jusqu'à la
  // validation de la correction ; sinon remplacement immédiat tracé.
  if (latest && !isPostPublication) {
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
    ...(gradeState !== "present" || correctionReason
      ? { grade_state: gradeState, correction_reason: correctionReason }
      : {}),
    status,
    entered_by: access.userId,
    revision: (latest?.revision ?? 0) + 1,
    supersedes_id: latest?.id ?? null,
    // Soumission ≠ validation (#185) : validated_by reste vide jusqu'à
    // la validation Scolarité/Direction.
    validated_by: null,
    validated_at: null,
  }).select("id,assessment_component_id,pedagogical_enrollment_id,student_id,score,status,revision,supersedes_id,entered_at,validated_at,created_at").single();

  if (error) {
    if (error.code === "42703" || error.code === "PGRST204") {
      return tenantJson(access, { error: "fonctionnalite_non_deployee" }, { status: 503 });
    }
    return tenantJson(access, { error: "saisie_note_impossible" }, { status: 500 });
  }

  if (isPostPublication) {
    const { error: eventError } = await access.supabase
      .from("student_grade_events")
      .insert({
        school_id: access.school.id,
        grade_id: data.id,
        action: "corrected",
        actor_id: access.userId,
        actor_role: access.role,
        reason: correctionReason,
      });
    if (eventError) {
      const missing = eventError.code === "42P01" || eventError.code === "PGRST205";
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "historique_impossible" },
        { status: missing ? 503 : 500 }
      );
    }
    return tenantJson(
      access,
      {
        student_assessment_grade: data,
        post_publication_correction: true,
        validation_required: true,
      },
      { status: 201 }
    );
  }
  return tenantJson(access, { student_assessment_grade: data }, { status: 201 });
}

/**
 * Validation d'une note soumise (#185) : Scolarité/Direction uniquement,
 * journalisée. Sans la migration 20261227000012, refus propre (503)
 * plutôt qu'une validation sans trace.
 */
export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:student-grades:validate" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });
  const gradeId = typeof body.id === "string" ? body.id : "";
  if (!UUID_PATTERN.test(gradeId) || body.action !== "validate") {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  let { data: current, error: currentError } = await access.supabase
    .from("student_assessment_grades")
    .select("id,status,entered_by,supersedes_id,correction_reason")
    .eq("id", gradeId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (currentError && (currentError.code === "42703" || currentError.code === "PGRST204")) {
    const legacy = await access.supabase
      .from("student_assessment_grades")
      .select("id,status,entered_by,supersedes_id")
      .eq("id", gradeId)
      .eq("school_id", access.school.id)
      .maybeSingle();
    current = legacy.data ? { ...legacy.data, correction_reason: null } : null;
    currentError = legacy.error;
  }
  if (currentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!current) return tenantJson(access, { error: "note_introuvable" }, { status: 404 });

  let previousStatus: string | null = null;
  if (current.supersedes_id) {
    const { data: previous, error: previousError } = await access.supabase
      .from("student_assessment_grades")
      .select("id,status")
      .eq("id", current.supersedes_id)
      .eq("school_id", access.school.id)
      .maybeSingle();
    if (previousError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    previousStatus = previous?.status ?? null;
  }

  const decision = checkCorrectionValidation({
    role: access.role,
    status: current.status,
    enteredBy: current.entered_by,
    validatorId: access.userId,
    previousStatus,
  });
  if (!decision.allowed) return tenantJson(access, { error: decision.error }, { status: 422 });

  // Validation atomique (journal + remplacement de l'ancienne note
  // validée/publiée) quand la migration est appliquée.
  const { data: rpcData, error: rpcError } = await access.supabase.rpc(
    "validate_student_grade",
    { p_grade_id: gradeId }
  );
  if (!rpcError) {
    const result = rpcData as {
      grade?: unknown;
      result_recalculation_required?: boolean;
    } | null;
    return tenantJson(access, {
      student_assessment_grade: result?.grade ?? rpcData,
      result_recalculation_required: Boolean(result?.result_recalculation_required),
    });
  }
  if (rpcError.code !== "PGRST202" && rpcError.code !== "42883") {
    const known = [
      "role_non_autorise",
      "note_introuvable",
      "note_non_soumise",
      "validation_par_auteur_refusee",
    ].find((key) => rpcError.message?.includes(key));
    if (known) return tenantJson(access, { error: known }, { status: 422 });
    return tenantJson(access, { error: "validation_impossible" }, { status: 500 });
  }

  const { error: eventError } = await access.supabase.from("student_grade_events").insert({
    school_id: access.school.id,
    grade_id: gradeId,
    action: "validated",
    actor_id: access.userId,
    actor_role: access.role,
    ...(current.correction_reason ? { reason: current.correction_reason } : {}),
  });
  if (eventError) {
    const missing = eventError.code === "42P01" || eventError.code === "PGRST205";
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "historique_impossible" },
      { status: missing ? 503 : 500 }
    );
  }

  const { data, error } = await access.supabase
    .from("student_assessment_grades")
    .update({
      status: "validated",
      validated_by: access.userId,
      validated_at: new Date().toISOString(),
    })
    .eq("id", gradeId)
    .eq("school_id", access.school.id)
    .eq("status", "submitted")
    .select("id,assessment_component_id,pedagogical_enrollment_id,student_id,score,status,revision,validated_by,validated_at")
    .maybeSingle();
  if (error) return tenantJson(access, { error: "validation_impossible" }, { status: 500 });
  if (!data) return tenantJson(access, { error: "note_deja_traitee" }, { status: 409 });
  if (
    current.supersedes_id &&
    (previousStatus === "validated" || previousStatus === "published")
  ) {
    const { error: supersedeError } = await access.supabase
      .from("student_assessment_grades")
      .update({ status: "superseded" })
      .eq("id", current.supersedes_id)
      .eq("school_id", access.school.id);
    if (supersedeError) {
      return tenantJson(access, { error: "validation_impossible" }, { status: 500 });
    }
  }
  return tenantJson(access, {
    student_assessment_grade: data,
    result_recalculation_required: previousStatus === "published",
  });
}
