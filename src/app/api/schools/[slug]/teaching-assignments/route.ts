import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { checkAssignmentClose, isValidAssignmentPeriod } from "@/lib/teaching-assignment";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };
const ROLES = new Set(["responsible", "lecturer", "assistant", "examiner"]);

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:teaching-assignments" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const yearId = params.get("academic_year_id");
  const teacherId = params.get("teacher_id");
  if ((yearId && !UUID_PATTERN.test(yearId)) || (teacherId && !UUID_PATTERN.test(teacherId))) {
    return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }

  const columns =
    "id,academic_year_id,teacher_id,ue_id,ec_id,academic_period_id,student_group_id,starts_on,ends_on,closed_at,hours_cm,hours_td,hours_tp,assignment_role,is_active,created_at";
  const legacyColumns =
    "id,academic_year_id,teacher_id,ue_id,ec_id,academic_period_id,hours_cm,hours_td,hours_tp,assignment_role,is_active,created_at";
  let query = access.supabase.from("teaching_assignments")
    .select(columns)
    .eq("school_id", access.school.id);
  if (yearId) query = query.eq("academic_year_id", yearId);
  if (teacherId) query = query.eq("teacher_id", teacherId);
  // Teachers only see their own assignments; the RLS policy enforces the same rule.
  if (access.role === "teacher" && access.teacherId) query = query.eq("teacher_id", access.teacherId);
  query = query.order("created_at", { ascending: false });

  let { data, error } = (await query) as { data: unknown[] | null; error: { code?: string } | null };
  if (error && (error.code === "42703" || error.code === "PGRST204")) {
    // Migration 20261227000011 non encore appliquée : lecture historique.
    let legacy = access.supabase.from("teaching_assignments")
      .select(legacyColumns)
      .eq("school_id", access.school.id);
    if (yearId) legacy = legacy.eq("academic_year_id", yearId);
    if (teacherId) legacy = legacy.eq("teacher_id", teacherId);
    if (access.role === "teacher" && access.teacherId) legacy = legacy.eq("teacher_id", access.teacherId);
    ({ data, error } = (await legacy.order("created_at", { ascending: false })) as {
      data: unknown[] | null;
      error: { code?: string } | null;
    });
  }
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { teaching_assignments: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:teaching-assignments:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const academicYearId = typeof body.academic_year_id === "string" ? body.academic_year_id : "";
  const teacherId = typeof body.teacher_id === "string" ? body.teacher_id : "";
  const ueId = body.ue_id === undefined || body.ue_id === "" ? null : body.ue_id;
  const ecId = body.ec_id === undefined || body.ec_id === "" ? null : body.ec_id;
  const periodId = body.academic_period_id === undefined || body.academic_period_id === "" ? null : body.academic_period_id;
  const groupId = body.student_group_id === undefined || body.student_group_id === "" ? null : body.student_group_id;
  const startsOn = body.starts_on === undefined || body.starts_on === "" ? null : body.starts_on;
  const endsOn = body.ends_on === undefined || body.ends_on === "" ? null : body.ends_on;
  const role = typeof body.assignment_role === "string" ? body.assignment_role : "responsible";
  const hours = {
    hours_cm: body.hours_cm === undefined ? 0 : Number(body.hours_cm),
    hours_td: body.hours_td === undefined ? 0 : Number(body.hours_td),
    hours_tp: body.hours_tp === undefined ? 0 : Number(body.hours_tp),
  };

  if (!UUID_PATTERN.test(academicYearId) || !UUID_PATTERN.test(teacherId) ||
      (ueId === null && ecId === null) ||
      (ueId !== null && (typeof ueId !== "string" || !UUID_PATTERN.test(ueId))) ||
      (ecId !== null && (typeof ecId !== "string" || !UUID_PATTERN.test(ecId))) ||
      (periodId !== null && (typeof periodId !== "string" || !UUID_PATTERN.test(periodId))) ||
      (groupId !== null && (typeof groupId !== "string" || !UUID_PATTERN.test(groupId))) ||
      (startsOn !== null && typeof startsOn !== "string") ||
      (endsOn !== null && typeof endsOn !== "string") ||
      !isValidAssignmentPeriod(startsOn as string | null, endsOn as string | null) ||
      !ROLES.has(role) ||
      Object.values(hours).some((value) => !Number.isFinite(value) || value < 0 || value > 2000)) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const [{ data: year, error: yearError }, { data: teacher, error: teacherError }] = await Promise.all([
    access.supabase.from("academic_years").select("id").eq("id", academicYearId).eq("school_id", access.school.id).maybeSingle(),
    access.supabase.from("teachers").select("id,school_id").eq("id", teacherId).eq("school_id", access.school.id).maybeSingle(),
  ]);
  if (yearError || teacherError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!year || !teacher) return tenantJson(access, { error: "ressource_introuvable" }, { status: 404 });

  // Every teaching target must belong to the tenant. UEs/ECs are scoped through
  // their curriculum version, which is itself scoped through its program.
  if (ueId) {
    const { data: ue, error } = await access.supabase.from("ues")
      .select("id,curriculum_version_id").eq("id", ueId).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!ue) return tenantJson(access, { error: "ue_introuvable" }, { status: 404 });
    const { data: version, error: versionError } = await access.supabase.from("curriculum_versions")
      .select("id,program_id").eq("id", ue.curriculum_version_id).maybeSingle();
    if (versionError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    const { data: program, error: programError } = version
      ? await access.supabase.from("programs").select("id").eq("id", version.program_id).eq("school_id", access.school.id).maybeSingle()
      : { data: null, error: null };
    if (programError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!program) return tenantJson(access, { error: "ue_introuvable" }, { status: 404 });
  }

  if (ecId) {
    const { data: ec, error } = await access.supabase.from("ecs")
      .select("id,ue_id").eq("id", ecId).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!ec) return tenantJson(access, { error: "ec_introuvable" }, { status: 404 });
    const { data: ue, error: ueError } = await access.supabase.from("ues")
      .select("id,curriculum_version_id").eq("id", ec.ue_id).maybeSingle();
    if (ueError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    const { data: version, error: versionError } = ue
      ? await access.supabase.from("curriculum_versions").select("id,program_id").eq("id", ue.curriculum_version_id).maybeSingle()
      : { data: null, error: null };
    if (versionError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    const { data: program, error: programError } = version
      ? await access.supabase.from("programs").select("id").eq("id", version.program_id).eq("school_id", access.school.id).maybeSingle()
      : { data: null, error: null };
    if (programError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!program) return tenantJson(access, { error: "ec_introuvable" }, { status: 404 });
  }

  if (periodId) {
    const { data: period, error } = await access.supabase.from("academic_periods")
      .select("id,academic_year_id").eq("id", periodId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!period || period.academic_year_id !== academicYearId) {
      return tenantJson(access, { error: "periode_invalide" }, { status: 404 });
    }
  }

  if (groupId) {
    const { data: group, error: groupError } = await access.supabase.from("student_groups")
      .select("id,academic_year_id").eq("id", groupId).eq("school_id", access.school.id).maybeSingle();
    if (groupError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!group || group.academic_year_id !== academicYearId) {
      return tenantJson(access, { error: "groupe_invalide" }, { status: 404 });
    }
  }

  const extended = groupId !== null || startsOn !== null || endsOn !== null;
  const { data, error } = await access.supabase.from("teaching_assignments").insert({
    school_id: access.school.id,
    academic_year_id: academicYearId,
    teacher_id: teacherId,
    ue_id: ueId,
    ec_id: ecId,
    academic_period_id: periodId,
    ...(extended
      ? { student_group_id: groupId, starts_on: startsOn, ends_on: endsOn }
      : {}),
    assignment_role: role,
    ...hours,
  }).select("id,academic_year_id,teacher_id,ue_id,ec_id,academic_period_id,hours_cm,hours_td,hours_tp,assignment_role,is_active,created_at").single();

  if (error) {
    if (error.code === "42703" || error.code === "PGRST204") {
      return tenantJson(access, { error: "fonctionnalite_non_deployee" }, { status: 503 });
    }
    return tenantJson(access, {
      error: error.code === "23505" ? "affectation_deja_existante" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { teaching_assignment: data }, { status: 201 });
}

/**
 * Clôture d'affectation historisée (#182) : motif obligatoire, rôles
 * académiques uniquement. Sans la migration 20261227000011, refus
 * propre (503) plutôt qu'une clôture sans trace.
 */
export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:teaching-assignments:close" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });
  const assignmentId = typeof body.id === "string" ? body.id : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : null;
  if (!UUID_PATTERN.test(assignmentId) || body.action !== "close") {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const { data: current, error: currentError } = await access.supabase
    .from("teaching_assignments")
    .select("id,is_active,starts_on,ends_on,closed_at")
    .eq("id", assignmentId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (currentError) {
    const missing = currentError.code === "42703" || currentError.code === "PGRST204";
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "erreur_base" },
      { status: missing ? 503 : 500 }
    );
  }
  if (!current) return tenantJson(access, { error: "affectation_introuvable" }, { status: 404 });

  const decision = checkAssignmentClose({ role: access.role, assignment: current, reason });
  if (!decision.allowed) return tenantJson(access, { error: decision.error }, { status: 422 });

  const { error: eventError } = await access.supabase
    .from("teaching_assignment_events")
    .insert({
      school_id: access.school.id,
      teaching_assignment_id: assignmentId,
      action: "closed",
      actor_id: access.userId,
      actor_role: access.role,
      reason,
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
    .from("teaching_assignments")
    .update({
      is_active: false,
      closed_at: new Date().toISOString(),
      closed_by: access.userId,
      close_reason: reason,
    })
    .eq("id", assignmentId)
    .eq("school_id", access.school.id)
    .eq("is_active", true)
    .select("id,academic_year_id,teacher_id,ue_id,ec_id,academic_period_id,student_group_id,starts_on,ends_on,closed_at,assignment_role,is_active")
    .maybeSingle();
  if (error) return tenantJson(access, { error: "cloture_impossible" }, { status: 500 });
  if (!data) return tenantJson(access, { error: "affectation_deja_cloturee" }, { status: 409 });
  return tenantJson(access, { teaching_assignment: data });
}
