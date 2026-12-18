import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  averageOfGrades,
  computeResult,
  isAcademicRuleComplete,
  isResultStatus,
  type GradeInput,
} from "@/lib/academic-structure";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import {
  buildRuleSnapshot,
  checkResultTransition,
  normalizeDeliberationReference,
} from "@/lib/result-publication";

type Context = { params: Promise<{ slug: string }> };

type GradeRow = {
  id: string;
  assessment_component_id: string;
  pedagogical_enrollment_id: string;
  score: number;
  revision: number;
  status: string;
};

type ComponentRow = {
  id: string;
  ue_id: string | null;
  ec_id: string | null;
  coefficient: number;
  max_score: number;
  weight: number | null;
};

type PedagogicalEnrollmentRow = {
  id: string;
  ue_id: string;
  status: string;
};

type UnitRow = {
  id: string;
  credits: number | null;
  is_mandatory: boolean;
};

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:student-results" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const yearId = params.get("academic_year_id");
  const enrollmentId = params.get("administrative_enrollment_id");
  const studentId = params.get("student_id");
  const status = params.get("status");
  for (const value of [yearId, enrollmentId, studentId]) {
    if (value && !UUID_PATTERN.test(value)) return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }
  if (status && !isResultStatus(status)) return tenantJson(access, { error: "statut_invalide" }, { status: 400 });

  let query = access.supabase.from("student_results")
    .select("id,administrative_enrollment_id,student_id,academic_year_id,academic_period_id,semester_id,status,average,credits_earned,decision,revision,calculated_at,validated_by,validated_at,published_by,published_at,notes,created_at")
    .eq("school_id", access.school.id);
  if (yearId) query = query.eq("academic_year_id", yearId);
  if (enrollmentId) query = query.eq("administrative_enrollment_id", enrollmentId);
  if (studentId) query = query.eq("student_id", studentId);
  if (status) query = query.eq("status", status);
  query = query.order("created_at", { ascending: false });

  const { data, error } = await query;
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { student_results: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 40, windowMs: 60_000, keyPrefix: "tenant:student-results:action" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const action = typeof body.action === "string" ? body.action : "calculate";

  if (action === "validate" || action === "publish" || action === "unpublish") {
    const resultId = typeof body.result_id === "string" ? body.result_id : "";
    if (!UUID_PATTERN.test(resultId)) return tenantJson(access, { error: "champs_invalides" }, { status: 400 });

    const { data: current, error: currentError } = await access.supabase.from("student_results")
      .select("id,status,average,decision,school_id").eq("id", resultId).eq("school_id", access.school.id).maybeSingle();
    if (currentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!current) return tenantJson(access, { error: "resultat_introuvable" }, { status: 404 });

    const reason = typeof body.reason === "string" ? body.reason : null;
    const transition = checkResultTransition({
      action,
      role: access.role,
      status: current.status,
      reason,
    });
    if (!transition.allowed) {
      const status = transition.error === "role_non_autorise" ? 403
        : transition.error === "motif_requis" ? 422
          : 409;
      return tenantJson(access, { error: transition.error }, { status });
    }

    if (action === "validate") {
      if (current.average === null) return tenantJson(access, { error: "moyenne_absente" }, { status: 422 });
      const deliberationReference = normalizeDeliberationReference(body.deliberation_reference);
      const baseUpdate = {
        status: "validated",
        validated_by: access.userId,
        validated_at: new Date().toISOString(),
      };
      let { data, error } = await access.supabase.from("student_results").update({
        ...baseUpdate,
        ...(deliberationReference ? { deliberation_reference: deliberationReference } : {}),
      }).eq("id", resultId).eq("school_id", access.school.id).eq("status", "calculated")
        .select("id,status,average,credits_earned,decision,revision,validated_at").maybeSingle();
      if (error && deliberationReference && (error.code === "42703" || error.code === "PGRST204")) {
        // Migration 20261227000013 non appliquée : validation sans référence PV.
        ({ data, error } = await access.supabase.from("student_results").update(baseUpdate)
          .eq("id", resultId).eq("school_id", access.school.id).eq("status", "calculated")
          .select("id,status,average,credits_earned,decision,revision,validated_at").maybeSingle());
      }
      if (error) return tenantJson(access, { error: "validation_impossible" }, { status: 500 });
      if (!data) return tenantJson(access, { error: "resultat_deja_traite" }, { status: 409 });
      return tenantJson(access, { student_result: data });
    }

    if (action === "publish") {
      const { data, error } = await access.supabase.from("student_results").update({
        status: "published",
        published_by: access.userId,
        published_at: new Date().toISOString(),
      }).eq("id", resultId).eq("school_id", access.school.id).eq("status", "validated")
        .select("id,status,average,credits_earned,decision,revision,published_at").maybeSingle();
      if (error) return tenantJson(access, { error: "publication_impossible" }, { status: 500 });
      if (!data) return tenantJson(access, { error: "resultat_deja_traite" }, { status: 409 });
      return tenantJson(access, { student_result: data });
    }

    // Dépublication motivée (#187) : retour en validé, trace conservée.
    const { data, error } = await access.supabase.from("student_results").update({
      status: "validated",
      unpublished_at: new Date().toISOString(),
      unpublished_by: access.userId,
      unpublish_reason: reason?.trim(),
    }).eq("id", resultId).eq("school_id", access.school.id).eq("status", "published")
      .select("id,status,average,credits_earned,decision,revision,validated_at").maybeSingle();
    if (error) {
      const missing = error.code === "42703" || error.code === "PGRST204";
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "depublication_impossible" },
        { status: missing ? 503 : 500 }
      );
    }
    if (!data) return tenantJson(access, { error: "resultat_deja_traite" }, { status: 409 });
    return tenantJson(access, { student_result: data });
  }

  if (action === "modify") {
    const resultId = typeof body.result_id === "string" ? body.result_id : "";
    const reason = typeof body.reason === "string" ? body.reason : "";
    const average = body.average === undefined || body.average === null ? null : Number(body.average);
    const credits = body.credits_earned === undefined || body.credits_earned === null ? null : Number(body.credits_earned);
    const decision = body.decision === undefined || body.decision === null || body.decision === "" ? null : body.decision;
    if (!UUID_PATTERN.test(resultId) || reason.trim().length < 3 ||
        (average !== null && (!Number.isFinite(average) || average < 0 || average > 20)) ||
        (credits !== null && (!Number.isInteger(credits) || credits < 0)) ||
        (decision !== null && !["admitted", "repeating", "deferred", "graduated", "withdrawn"].includes(String(decision)))) {
      return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
    }
    const { data, error } = await access.supabase.rpc("modify_published_student_result", {
      p_result_id: resultId,
      p_reason: reason.trim(),
      p_average: average,
      p_credits_earned: credits,
      p_decision: decision,
    });
    if (error) {
      return tenantJson(access, {
        error: /published/i.test(error.message) ? "resultat_non_publie" : "modification_impossible",
      }, { status: 422 });
    }
    return tenantJson(access, { student_result: data });
  }

  if (action !== "calculate") return tenantJson(access, { error: "action_invalide" }, { status: 400 });

  // ---- Calculation stays a draft until explicit validation and publication.
  const enrollmentId = typeof body.administrative_enrollment_id === "string" ? body.administrative_enrollment_id : "";
  const periodId = body.academic_period_id === undefined || body.academic_period_id === "" ? null : body.academic_period_id;
  const semesterId = body.semester_id === undefined || body.semester_id === "" ? null : body.semester_id;
  if (!UUID_PATTERN.test(enrollmentId) ||
      (periodId !== null && (typeof periodId !== "string" || !UUID_PATTERN.test(periodId))) ||
      (semesterId !== null && (typeof semesterId !== "string" || !UUID_PATTERN.test(semesterId))) ||
      (periodId !== null && semesterId !== null)) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const { data: enrollment, error: enrollmentError } = await access.supabase.from("administrative_enrollments")
    .select("id,student_id,program_id,academic_year_id,curriculum_version_id")
    .eq("id", enrollmentId).eq("school_id", access.school.id).maybeSingle();
  if (enrollmentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!enrollment) return tenantJson(access, { error: "inscription_introuvable" }, { status: 404 });

  let effectiveDate = new Date().toISOString().slice(0, 10);
  if (periodId) {
    const { data: period, error } = await access.supabase.from("academic_periods")
      .select("id,start_date,academic_year_id").eq("id", periodId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!period || period.academic_year_id !== enrollment.academic_year_id) {
      return tenantJson(access, { error: "periode_invalide" }, { status: 404 });
    }
    effectiveDate = period.start_date;
  } else if (semesterId) {
    const { data: semester, error } = await access.supabase.from("semesters")
      .select("id,start_date,academic_year_id").eq("id", semesterId).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!semester || semester.academic_year_id !== enrollment.academic_year_id) {
      return tenantJson(access, { error: "semestre_invalide" }, { status: 404 });
    }
    effectiveDate = semester.start_date;
  }

  const { data: ruleRows, error: ruleError } = await access.supabase.from("academic_rules")
    .select("id,allow_credit_compensation,compensation_threshold,max_compensated_credits,allow_makeup_exams,makeup_grade_cap,allow_repeat_year,max_repeat_count,min_credits_to_progress,require_all_mandatory_ue,ue_validation_threshold,ec_validation_threshold,enrollment_deadline_days,grade_submission_deadline_days,effective_from,effective_to,academic_period_id,created_at")
    .eq("school_id", access.school.id)
    .eq("program_id", enrollment.program_id)
    .eq("curriculum_version_id", enrollment.curriculum_version_id)
    .eq("academic_year_id", enrollment.academic_year_id)
    .eq("is_active", true)
    .order("created_at", { ascending: false });
  if (ruleError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });

  const rules = (ruleRows ?? []).find((rule) => {
    if (rule.academic_period_id && periodId && rule.academic_period_id !== periodId) return false;
    if (rule.effective_from && rule.effective_from > effectiveDate) return false;
    if (rule.effective_to && rule.effective_to < effectiveDate) return false;
    return true;
  });
  if (!rules) return tenantJson(access, { error: "regles_academiques_inactives" }, { status: 422 });
  if (!isAcademicRuleComplete(rules)) {
    return tenantJson(access, { error: "regles_academiques_incompletes" }, { status: 422 });
  }

  const { data: pedagogicalRows, error: pedagogicalError } = await access.supabase.from("pedagogical_enrollments")
    .select("id,ue_id,status").eq("administrative_enrollment_id", enrollmentId)
    .eq("status", "enrolled");
  if (pedagogicalError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  const pedagogical = (pedagogicalRows ?? []) as PedagogicalEnrollmentRow[];
  if (pedagogical.length === 0) return tenantJson(access, { error: "aucune_inscription_pedagogique" }, { status: 422 });

  const { data: gradeRows, error: gradeError } = await access.supabase.from("student_assessment_grades")
    .select("id,assessment_component_id,pedagogical_enrollment_id,score,revision,status")
    .eq("school_id", access.school.id)
    .in("pedagogical_enrollment_id", pedagogical.map((row) => row.id))
    .neq("status", "superseded");
  if (gradeError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });

  // Keep only the highest revision per component/enrollment couple.
  const latestGrade = new Map<string, GradeRow>();
  for (const row of (gradeRows ?? []) as GradeRow[]) {
    const key = `${row.assessment_component_id}:${row.pedagogical_enrollment_id}`;
    const previous = latestGrade.get(key);
    if (!previous || row.revision > previous.revision) latestGrade.set(key, row);
  }
  const grades = [...latestGrade.values()];
  if (grades.length === 0) return tenantJson(access, { error: "aucune_note" }, { status: 422 });

  const componentIds = [...new Set(grades.map((row) => row.assessment_component_id))];
  const { data: componentRows, error: componentError } = await access.supabase.from("assessment_components")
    .select("id,ue_id,ec_id,coefficient,max_score,weight")
    .eq("school_id", access.school.id).in("id", componentIds);
  if (componentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  const components = new Map(((componentRows ?? []) as ComponentRow[]).map((row) => [row.id, row]));

  const { data: unitRows, error: unitError } = await access.supabase.from("ues")
    .select("id,credits,is_mandatory").in("id", pedagogical.map((row) => row.ue_id));
  if (unitError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  const units = new Map(((unitRows ?? []) as UnitRow[]).map((row) => [row.id, row]));
  const unitOfEnrollment = new Map(pedagogical.map((row) => [row.id, row.ue_id]));

  const gradeInputs: GradeInput[] = [];
  const gradesByUnit = new Map<string, GradeInput[]>();
  for (const grade of grades) {
    // Absence/dispense/note manquante (#185) : jamais un zéro inventé,
    // exclues du calcul en attendant la règle institutionnelle.
    if (typeof grade.score !== "number" || !Number.isFinite(grade.score)) continue;
    const component = components.get(grade.assessment_component_id);
    if (!component) continue;
    const unitId = component.ue_id ?? unitOfEnrollment.get(grade.pedagogical_enrollment_id);
    if (!unitId) continue;
    const input: GradeInput = {
      score: grade.score,
      maxScore: component.max_score,
      coefficient: component.coefficient,
      weight: component.weight,
    };
    gradeInputs.push(input);
    const existing = gradesByUnit.get(unitId) ?? [];
    existing.push(input);
    gradesByUnit.set(unitId, existing);
  }

  const attemptedCredits = [...units.values()].reduce((sum, unit) => sum + (unit.credits ?? 0), 0);
  const mandatoryUnits = [...units.entries()].filter(([, unit]) => unit.is_mandatory);
  const mandatoryUnitsValidated = mandatoryUnits.every(([unitId]) => {
    const unitGrades = gradesByUnit.get(unitId);
    if (!unitGrades?.length) return false;
    // Same weighting rule as the overall average: a shared helper keeps the two
    // computations from drifting apart.
    const average = averageOfGrades(unitGrades);
    return average !== null && average >= rules.ue_validation_threshold;
  });

  const computed = computeResult({
    grades: gradeInputs,
    rules,
    attemptedCredits,
    mandatoryUnitsValidated,
  });
  if (!computed.ok) {
    return tenantJson(access, { error: computed.error }, { status: 422 });
  }

  // A result belongs to one administrative enrollment and one academic period.
  // Scoping the previous revision to the same period prevents a semester 2
  // calculation from superseding (or locking on) the semester 1 result.
  let existingQuery = access.supabase.from("student_results")
    .select("id,revision,status")
    .eq("school_id", access.school.id)
    .eq("administrative_enrollment_id", enrollmentId)
    .eq("academic_year_id", enrollment.academic_year_id);
  existingQuery = periodId === null
    ? existingQuery.is("academic_period_id", null)
    : existingQuery.eq("academic_period_id", periodId);
  existingQuery = semesterId === null
    ? existingQuery.is("semester_id", null)
    : existingQuery.eq("semester_id", semesterId);

  const { data: existingResults, error: existingError } = await existingQuery
    .order("revision", { ascending: false }).limit(1);
  if (existingError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  const previous = existingResults?.[0];
  if (previous && (previous.status === "published" || previous.status === "validated")) {
    return tenantJson(access, { error: previous.status === "published" ? "resultat_publie_verrouille" : "resultat_deja_valide" }, { status: 409 });
  }
  if (previous) {
    const { error: supersedeError } = await access.supabase.from("student_results")
      .update({ status: "superseded" }).eq("id", previous.id).eq("school_id", access.school.id).eq("status", "calculated");
    if (supersedeError) return tenantJson(access, { error: "calcul_impossible" }, { status: 500 });
  }

  const resultPayload = {
    school_id: access.school.id,
    administrative_enrollment_id: enrollmentId,
    student_id: enrollment.student_id,
    academic_year_id: enrollment.academic_year_id,
    academic_period_id: periodId,
    semester_id: semesterId,
    status: "calculated",
    average: computed.average,
    credits_earned: computed.creditsEarned,
    decision: computed.decision,
    revision: (previous?.revision ?? 0) + 1,
    calculated_at: new Date().toISOString(),
    notes: computed.requiresManualDecision ? "Décision manuelle requise : calcul non concluant." : null,
  };
  // Le résultat conserve la règle versionnée qui l'a produit (#187) ;
  // repli propre tant que la migration 20261227000013 n'est pas appliquée.
  let { data: result, error: insertError } = await access.supabase.from("student_results").insert({
    ...resultPayload,
    academic_rule_id: rules.id,
    rule_snapshot: buildRuleSnapshot(rules as unknown as Record<string, unknown> & { id: string }),
  }).select("id,status,average,credits_earned,decision,revision,calculated_at,notes").single();
  if (insertError && (insertError.code === "42703" || insertError.code === "PGRST204")) {
    ({ data: result, error: insertError } = await access.supabase.from("student_results")
      .insert(resultPayload)
      .select("id,status,average,credits_earned,decision,revision,calculated_at,notes").single());
  }

  if (insertError) return tenantJson(access, { error: "calcul_impossible" }, { status: 500 });
  return tenantJson(access, {
    student_result: result,
    requires_manual_decision: computed.requiresManualDecision,
  }, { status: 201 });
}
