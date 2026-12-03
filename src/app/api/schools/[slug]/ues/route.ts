import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UE_CODE = /^[A-Z]{2,8}-\d+$/;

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
    .select("id,curriculum_version_id,semester_id,code,name,credits,is_mandatory,department_id,coordinator_teacher_id,description,created_at")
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
  const semester_id = typeof body.semester_id === "string" ? body.semester_id : "";
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const credits = Number(body.credits);
  const is_mandatory = body.is_mandatory !== false;
  const department_id = body.department_id === undefined || body.department_id === "" ? null : typeof body.department_id === "string" ? body.department_id : null;
  const coordinator_teacher_id = body.coordinator_teacher_id === undefined || body.coordinator_teacher_id === "" ? null : typeof body.coordinator_teacher_id === "string" ? body.coordinator_teacher_id : null;
  const description = body.description === undefined || body.description === "" ? null : typeof body.description === "string" ? body.description.trim() : null;

  if (!UUID.test(curriculum_version_id) || !UUID.test(semester_id) ||
      !UE_CODE.test(code) || !name || name.length > 160 ||
      !Number.isInteger(credits) || credits < 1 || credits > 30 ||
      department_id !== null && !UUID.test(department_id) ||
      coordinator_teacher_id !== null && !UUID.test(coordinator_teacher_id) ||
      description !== null && description.length > 500) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const [{ data: curriculumVersion, error: curriculumVersionError }, { data: semester, error: semesterError }] = await Promise.all([
    supabase.from("curriculum_versions")
      .select("id,program_id,academic_year_id")
      .eq("id", curriculum_version_id)
      .maybeSingle(),
    supabase.from("semesters")
      .select("id,academic_year_id")
      .eq("id", semester_id)
      .maybeSingle(),
  ]);
  if (curriculumVersionError || semesterError) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }
  if (!curriculumVersion || !semester || curriculumVersion.academic_year_id !== semester.academic_year_id) {
    return NextResponse.json({ error: "maquette_ou_semestre_introuvable" }, { status: 404 });
  }

  const [{ data: program, error: programError }, { data: academicYear, error: academicYearError }] = await Promise.all([
    supabase.from("programs")
      .select("id")
      .eq("id", curriculumVersion.program_id)
      .eq("school_id", access.school.id)
      .maybeSingle(),
    supabase.from("academic_years")
      .select("id")
      .eq("id", semester.academic_year_id)
      .eq("school_id", access.school.id)
      .maybeSingle(),
  ]);
  if (programError || academicYearError) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }
  if (!program || !academicYear) {
    return NextResponse.json({ error: "maquette_ou_semestre_introuvable" }, { status: 404 });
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
    code,
    name,
    credits,
    is_mandatory,
    department_id,
    coordinator_teacher_id,
    description,
  }).select("id,curriculum_version_id,semester_id,code,name,credits,is_mandatory,department_id,coordinator_teacher_id,description,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "ue_deja_existante" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ ue: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}