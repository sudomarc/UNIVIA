import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  ENROLLMENT_STATUSES,
  checkEnrollmentTransition,
  isEnrollmentStatus,
} from "@/lib/enrollment-lifecycle";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ENROLLMENT_STATUS = new Set<string>(ENROLLMENT_STATUSES);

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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:admin-enrollments" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const studentId = params.get("student_id");
  const programId = params.get("program_id");
  const academicYearId = params.get("academic_year_id");
  const status = params.get("status");

  if (studentId && !UUID.test(studentId)) return NextResponse.json({ error: "etudiant_invalide" }, { status: 400 });
  if (programId && !UUID.test(programId)) return NextResponse.json({ error: "programme_invalide" }, { status: 400 });
  if (academicYearId && !UUID.test(academicYearId)) return NextResponse.json({ error: "annee_academique_invalide" }, { status: 400 });
  if (status && !ENROLLMENT_STATUS.has(status)) return NextResponse.json({ error: "statut_invalide" }, { status: 400 });

  const supabase = access.supabase;
  let query = supabase.from("administrative_enrollments")
    .select("id,student_id,program_id,academic_year_id,curriculum_version_id,enrollment_number,status,enrolled_at,validated_at,validated_by,notes,created_at")
    .eq("school_id", access.school.id);
  if (studentId) query = query.eq("student_id", studentId);
  if (programId) query = query.eq("program_id", programId);
  if (academicYearId) query = query.eq("academic_year_id", academicYearId);
  if (status) query = query.eq("status", status);
  query = query.order("enrolled_at", { ascending: false });

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ administrative_enrollments: data ?? [] });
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

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:admin-enrollments:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const student_id = typeof body.student_id === "string" ? body.student_id : "";
  const program_id = typeof body.program_id === "string" ? body.program_id : "";
  const academic_year_id = typeof body.academic_year_id === "string" ? body.academic_year_id : "";
  const curriculum_version_id = typeof body.curriculum_version_id === "string" ? body.curriculum_version_id : "";
  const enrollment_number = typeof body.enrollment_number === "string" ? body.enrollment_number.trim() : "";
  const status = typeof body.status === "string" ? body.status : "active";

  if (!UUID.test(student_id) || !UUID.test(program_id) || !UUID.test(academic_year_id) ||
      !UUID.test(curriculum_version_id) || !enrollment_number ||
      !ENROLLMENT_STATUS.has(status)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const [{ data: student, error: studentError }, { data: prog, error: progError },
         { data: ay, error: ayError }, { data: cv, error: cvError }] = await Promise.all([
    supabase.from("students").select("id").eq("id", student_id).eq("school_id", access.school.id).maybeSingle(),
    supabase.from("programs").select("id").eq("id", program_id).eq("school_id", access.school.id).maybeSingle(),
    supabase.from("academic_years").select("id").eq("id", academic_year_id).eq("school_id", access.school.id).maybeSingle(),
    supabase.from("curriculum_versions").select("id").eq("id", curriculum_version_id)
      .eq("program_id", program_id).eq("academic_year_id", academic_year_id).maybeSingle(),
  ]);
  if (studentError || progError || ayError || cvError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!student || !prog || !ay || !cv) return NextResponse.json({ error: "ressource_introuvable" }, { status: 404 });

  const { data, error } = await supabase.from("administrative_enrollments").insert({
    school_id: access.school.id,
    student_id,
    program_id,
    academic_year_id,
    curriculum_version_id,
    enrollment_number,
    status,
  }).select("id,student_id,program_id,academic_year_id,curriculum_version_id,enrollment_number,status,enrolled_at,validated_at,validated_by,notes,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "inscription_deja_existante" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ administrative_enrollment: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
/**
 * Transition de statut historisée (#171) : brouillon → en attente →
 * validé → suspendu → clôturé. Rôles académiques uniquement ; motif
 * obligatoire pour suspendre/clôturer/retirer. Si la migration
 * 20261227000008 n'est pas encore appliquée, refus propre (503)
 * plutôt qu'une transition sans historique.
 */
export async function PATCH(request: NextRequest, context: Context) {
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

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:admin-enrollments:transition" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const enrollmentId = typeof body.id === "string" ? body.id : "";
  const toStatus = body.to_status;
  const reason = typeof body.reason === "string" ? body.reason.trim() : null;
  if (!UUID.test(enrollmentId) || !isEnrollmentStatus(toStatus)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data: current, error: currentError } = await supabase
    .from("administrative_enrollments")
    .select("id,status")
    .eq("id", enrollmentId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (currentError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "inscription_introuvable" }, { status: 404 });
  if (!isEnrollmentStatus(current.status)) {
    return NextResponse.json({ error: "statut_inconnu" }, { status: 409 });
  }

  const decision = checkEnrollmentTransition({
    role: access.role,
    from: current.status,
    to: toStatus,
    reason,
  });
  if (!decision.allowed) {
    return NextResponse.json({ error: decision.error }, { status: 422 });
  }

  // Historique d'abord : sans table d'événements (migration non
  // appliquée), on refuse plutôt que transiter sans trace.
  const { error: eventError } = await supabase.from("enrollment_status_events").insert({
    school_id: access.school.id,
    administrative_enrollment_id: enrollmentId,
    from_status: current.status,
    to_status: toStatus,
    actor_id: access.userId,
    actor_role: access.role,
    reason,
  });
  if (eventError) {
    const missing = eventError.code === "42P01" || eventError.code === "PGRST205";
    return NextResponse.json(
      { error: missing ? "fonctionnalite_non_deployee" : "historique_impossible" },
      { status: missing ? 503 : 500 }
    );
  }

  const { data, error } = await supabase
    .from("administrative_enrollments")
    .update({
      status: toStatus,
      ...(toStatus === "validated"
        ? { validated_at: new Date().toISOString(), validated_by: access.userId }
        : {}),
    })
    .eq("id", enrollmentId)
    .eq("school_id", access.school.id)
    .eq("status", current.status)
    .select("id,student_id,program_id,academic_year_id,curriculum_version_id,enrollment_number,status,enrolled_at,validated_at,validated_by,notes,created_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "transition_impossible" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "inscription_deja_modifiee" }, { status: 409 });

  const response = NextResponse.json({ administrative_enrollment: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
