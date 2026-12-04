import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UE_CODE = /^[A-Z0-9][A-Z0-9_-]{0,39}$/;

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:ues" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const curriculumVersionId = params.get("curriculum_version_id");
  if (!UUID.test(curriculumVersionId ?? "")) {
    return NextResponse.json({ error: "version_maquette_requise" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data, error } = await supabase.from("ues")
    .select("id,curriculum_version_id,semester_id,academic_period_id,level_id,unit_type,code,name,credits,is_mandatory,department_id,coordinator_teacher_id,description,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,created_at")
    .eq("curriculum_version_id", curriculumVersionId)
    .order("code");

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ ues: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:ues:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const curriculum_version_id = typeof body.curriculum_version_id === "string" ? body.curriculum_version_id : "";
  const semester_id = typeof body.semester_id === "string" && body.semester_id ? body.semester_id : null;
  const academic_period_id = typeof body.academic_period_id === "string" && body.academic_period_id ? body.academic_period_id : null;
  const level_id = body.level_id === undefined || body.level_id === "" ? null : typeof body.level_id === "string" ? body.level_id : null;
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const credits = body.credits === undefined || body.credits === null || body.credits === "" ? null : Number(body.credits);
  const volume_horaire_cm = body.volume_horaire_cm === undefined ? 0 : Number(body.volume_horaire_cm);
  const volume_horaire_td = body.volume_horaire_td === undefined ? 0 : Number(body.volume_horaire_td);
  const volume_horaire_tp = body.volume_horaire_tp === undefined ? 0 : Number(body.volume_horaire_tp);
  const is_mandatory = body.is_mandatory !== false;
  const department_id = body.department_id === undefined || body.department_id === "" ? null : typeof body.department_id === "string" ? body.department_id : null;
  const coordinator_teacher_id = body.coordinator_teacher_id === undefined || body.coordinator_teacher_id === "" ? null : typeof body.coordinator_teacher_id === "string" ? body.coordinator_teacher_id : null;
  const description = body.description === undefined || body.description === "" ? null : typeof body.description === "string" ? body.description.trim() : null;

  if (!UUID.test(curriculum_version_id) ||
      (semester_id === null) === (academic_period_id === null) ||
      (semester_id !== null && !UUID.test(semester_id)) ||
      (academic_period_id !== null && !UUID.test(academic_period_id)) ||
      (level_id !== null && !UUID.test(level_id)) ||
      !UE_CODE.test(code) || !name || name.length > 160 ||
      (credits !== null && (!Number.isInteger(credits) || credits < 1 || credits > 60)) ||
      [volume_horaire_cm, volume_horaire_td, volume_horaire_tp].some((h) => !Number.isInteger(h) || h < 0 || h > 2000) ||
      department_id !== null && !UUID.test(department_id) ||
      coordinator_teacher_id !== null && !UUID.test(coordinator_teacher_id) ||
      description !== null && description.length > 500) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data: curriculumVersion, error: curriculumVersionError } = await supabase.from("curriculum_versions")
    .select("id,program_id,academic_year_id")
    .eq("id", curriculum_version_id)
    .maybeSingle();
  if (curriculumVersionError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!curriculumVersion) return NextResponse.json({ error: "maquette_ou_semestre_introuvable" }, { status: 404 });

  const { data: program, error: programError } = await supabase.from("programs")
    .select("id").eq("id", curriculumVersion.program_id).eq("school_id", access.school.id).maybeSingle();
  if (programError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!program) return NextResponse.json({ error: "maquette_ou_semestre_introuvable" }, { status: 404 });

  if (semester_id !== null) {
    const { data: semester, error: semesterError } = await supabase.from("semesters")
      .select("id,academic_year_id").eq("id", semester_id).maybeSingle();
    if (semesterError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    if (!semester || curriculumVersion.academic_year_id !== semester.academic_year_id) {
      return NextResponse.json({ error: "maquette_ou_semestre_introuvable" }, { status: 404 });
    }
  }

  if (academic_period_id !== null) {
    const { data: period, error: periodError } = await supabase.from("academic_periods")
      .select("id,academic_year_id,program_id").eq("id", academic_period_id).eq("school_id", access.school.id).maybeSingle();
    if (periodError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    if (!period || period.academic_year_id !== curriculumVersion.academic_year_id ||
        (period.program_id !== null && period.program_id !== curriculumVersion.program_id)) {
      return NextResponse.json({ error: "periode_academique_introuvable" }, { status: 404 });
    }
  }

  if (level_id !== null) {
    const { data: level, error: levelError } = await supabase.from("academic_levels")
      .select("id").eq("id", level_id).eq("school_id", access.school.id).maybeSingle();
    if (levelError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    if (!level) return NextResponse.json({ error: "niveau_introuvable" }, { status: 404 });
  }

  if (department_id) {
    const { data: dept, error: deptError } = await supabase.from("departments")
      .select("id").eq("id", department_id).eq("school_id", access.school.id).maybeSingle();
    if (deptError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    if (!dept) return NextResponse.json({ error: "departement_introuvable" }, { status: 404 });
  }
  if (coordinator_teacher_id) {
    const { data: teacher, error: teacherError } = await supabase.from("teachers")
      .select("id").eq("id", coordinator_teacher_id).eq("school_id", access.school.id).maybeSingle();
    if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
    if (!teacher) return NextResponse.json({ error: "enseignant_introuvable" }, { status: 404 });
  }

  const { data, error } = await supabase.from("ues").insert({
    curriculum_version_id,
    semester_id,
    academic_period_id,
    level_id,
    code,
    name,
    credits,
    is_mandatory,
    department_id,
    coordinator_teacher_id,
    description,
    volume_horaire_cm,
    volume_horaire_td,
    volume_horaire_tp,
  }).select("id,curriculum_version_id,semester_id,academic_period_id,level_id,unit_type,code,name,credits,is_mandatory,department_id,coordinator_teacher_id,description,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "ue_deja_existante" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ ue: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}