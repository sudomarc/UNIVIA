import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccessWithEntitlements } from "@/lib/school-entitlements-guard";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PED_STATUS = new Set(["enrolled", "validated", "failed", "waived", "deferred"]);

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccessWithEntitlements(request, slug, "academic");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:ped-enrollments" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const adminEnrollmentId = params.get("administrative_enrollment_id");
  const ueId = params.get("ue_id");
  const semesterId = params.get("semester_id");
  const status = params.get("status");

  if (!adminEnrollmentId || !UUID.test(adminEnrollmentId)) return NextResponse.json({ error: "inscription_admin_invalide" }, { status: 400 });
  if (ueId && !UUID.test(ueId)) return NextResponse.json({ error: "ue_invalide" }, { status: 400 });
  if (semesterId && !UUID.test(semesterId)) return NextResponse.json({ error: "semestre_invalide" }, { status: 400 });
  if (status && !PED_STATUS.has(status)) return NextResponse.json({ error: "statut_invalide" }, { status: 400 });

  const supabase = access.supabase;
  const { data: parentEnrollment, error: parentError } = await supabase
    .from("administrative_enrollments")
    .select("id")
    .eq("id", adminEnrollmentId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (parentError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!parentEnrollment) return NextResponse.json({ error: "inscription_introuvable" }, { status: 404 });

  let query = supabase.from("pedagogical_enrollments")
    .select("id,administrative_enrollment_id,ue_id,semester_id,status,enrolled_at,validated_at,grade,credits_earned,teacher_validator_id,created_at")
    .eq("administrative_enrollment_id", parentEnrollment.id);
  if (ueId) query = query.eq("ue_id", ueId);
  if (semesterId) query = query.eq("semester_id", semesterId);
  if (status) query = query.eq("status", status);
  query = query.order("enrolled_at", { ascending: false });

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ pedagogical_enrollments: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccessWithEntitlements(request, slug, "academic");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:ped-enrollments:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const administrative_enrollment_id = typeof body.administrative_enrollment_id === "string" ? body.administrative_enrollment_id : "";
  const ue_id = typeof body.ue_id === "string" ? body.ue_id : "";
  const semester_id = typeof body.semester_id === "string" ? body.semester_id : "";

  if (!UUID.test(administrative_enrollment_id) || !UUID.test(ue_id) || !UUID.test(semester_id)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const [{ data: adminEnrollment, error: adminError }, { data: ue, error: ueError }, { data: sem, error: semError }] = await Promise.all([
    supabase.from("administrative_enrollments")
      .select("id,school_id,program_id,academic_year_id,curriculum_version_id")
      .eq("id", administrative_enrollment_id)
      .eq("school_id", access.school.id)
      .maybeSingle(),
    supabase.from("ues").select("id,curriculum_version_id,semester_id")
      .eq("id", ue_id)
      .maybeSingle(),
    supabase.from("semesters").select("id,academic_year_id")
      .eq("id", semester_id)
      .maybeSingle(),
  ]);
  if (adminError || ueError || semError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!adminEnrollment || !ue || !sem) return NextResponse.json({ error: "ressource_introuvable" }, { status: 404 });

  const { data: curriculum, error: curriculumError } = await supabase
    .from("curriculum_versions")
    .select("id,program_id,academic_year_id")
    .eq("id", adminEnrollment.curriculum_version_id)
    .eq("program_id", adminEnrollment.program_id)
    .eq("academic_year_id", adminEnrollment.academic_year_id)
    .maybeSingle();
  if (curriculumError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (
    !curriculum ||
    ue.curriculum_version_id !== adminEnrollment.curriculum_version_id ||
    ue.semester_id !== semester_id ||
    sem.academic_year_id !== adminEnrollment.academic_year_id
  ) {
    return NextResponse.json({ error: "liaison_academique_incoherente" }, { status: 422 });
  }

  const { data, error } = await supabase.from("pedagogical_enrollments").insert({
    administrative_enrollment_id,
    ue_id,
    semester_id,
    status: "enrolled",
  }).select("id,administrative_enrollment_id,ue_id,semester_id,status,enrolled_at,validated_at,grade,credits_earned,teacher_validator_id,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "inscription_ped_deja_existante" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ pedagogical_enrollment: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}