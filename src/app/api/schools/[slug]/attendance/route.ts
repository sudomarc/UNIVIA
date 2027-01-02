import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { dayWindow, isIsoDate, weekdayOfIso } from "@/lib/dashboard";
import { schoolInstant } from "@/lib/time";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { activeAssignedCourseIds } from "@/lib/attendance-agent";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const STATUSES = new Set(["present", "absent", "retard"]);

async function authorize(request: NextRequest, slug: string) {
  const result = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!result.ok) return { response: NextResponse.json({ error: result.error }, { status: result.status }) };
  const isAttendanceAgent = result.access.role === "attendance_agent";
  if (
    result.access.role !== "teacher" &&
    !isAttendanceAgent &&
    !roleCanAccess(result.access.role, "academic_write")
  ) {
    return { response: NextResponse.json({ error: "permission_presence_requise" }, { status: 403 }) };
  }
  if (result.access.role === "teacher" && !result.access.teacherId) {
    return { response: NextResponse.json({ error: "profil_enseignant_non_associe" }, { status: 409 }) };
  }

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(result.access, "academic");
  if (!entitlementCheck.ok) {
    return { response: NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status }) };
  }

  // Agent de pointage : périmètre = ses affectations actives, comme
  // les routes scan. Enseignant : périmètre = ses propres cours (la
  // liste ne montre pas les pointages des cours des collègues).
  // Fail-closed : aucun cours dans le périmètre, aucune ligne.
  let assignedCourseIds: string[] | null = null;
  if (result.access.role === "teacher") {
    const { data: courses, error: coursesError } = await result.access.supabase
      .from("courses")
      .select("id")
      .eq("school_id", result.access.school.id)
      .eq("is_demo", result.access.school.is_demo)
      .eq("teacher_id", result.access.teacherId!)
      .is("archived_at", null);
    if (coursesError) {
      return { response: NextResponse.json({ error: "perimetre_indisponible" }, { status: 503 }) };
    }
    assignedCourseIds = (courses ?? []).map((course) => course.id);
  }
  if (isAttendanceAgent) {
    const { data: assignments, error: assignmentsError } = await result.access.supabase
      .from("attendance_agent_assignments")
      .select("course_id,valid_from,valid_until,revoked_at")
      .eq("school_id", result.access.school.id)
      .eq("agent_user_id", result.access.userId)
      .is("revoked_at", null);
    if (assignmentsError) {
      return { response: NextResponse.json({ error: "affectations_indisponibles" }, { status: 503 }) };
    }
    assignedCourseIds = activeAssignedCourseIds(assignments ?? [], new Date());
  }

  return { access: result.access, assignedCourseIds };
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access, assignedCourseIds } = guard;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:attendance:list" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? schoolInstant().jour;
  if (!isIsoDate(date)) return NextResponse.json({ error: "date_invalide" }, { status: 400 });
  const pageValue = Number(params.get("page") ?? 1);
  const perPageValue = Number(params.get("perPage") ?? 50);
  if (!Number.isSafeInteger(pageValue) || pageValue < 1 ||
      !Number.isSafeInteger(perPageValue) || perPageValue < 1) {
    return NextResponse.json({ error: "pagination_invalide" }, { status: 400 });
  }
  const page = pageValue;
  const perPage = Math.min(100, perPageValue);
  const { startAt, endAt } = dayWindow(date);

  let query = access.supabase.from("attendance")
    .select("id,school_id,student_id,course_id,scanned_at,statut,source,motif", { count: "exact" })
    .eq("school_id", access.school.id)
    .gte("scanned_at", startAt)
    .lt("scanned_at", endAt)
    .order("scanned_at", { ascending: false })
    .range((page - 1) * perPage, page * perPage - 1);
  if (assignedCourseIds !== null) {
    query = query.in(
      "course_id",
      assignedCourseIds.length ? assignedCourseIds : ["00000000-0000-0000-0000-000000000000"]
    );
  }
  if (params.get("cours") && UUID.test(params.get("cours")!)) query = query.eq("course_id", params.get("cours")!);
  if (params.get("eleve") && UUID.test(params.get("eleve")!)) query = query.eq("student_id", params.get("eleve")!);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ attendances: data ?? [], date, page, perPage, total: count ?? 0 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access, assignedCourseIds } = guard;
  const rateLimit = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:attendance:create" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const studentId = typeof body.student_id === "string" ? body.student_id : "";
  const courseId = typeof body.course_id === "string" ? body.course_id : "";
  const date = typeof body.date === "string" ? body.date : "";
  const time = typeof body.heure === "string" ? body.heure : "";
  const status = typeof body.statut === "string" ? body.statut : "";
  const reason = typeof body.motif === "string" ? body.motif.trim() : "";

  if (!UUID.test(studentId) || !UUID.test(courseId) || !isIsoDate(date) || !TIME.test(time) ||
      !STATUSES.has(status) || reason.length < 3 || reason.length > 500) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const [{ data: student, error: studentError }, { data: course, error: courseError }] = await Promise.all([
    access.supabase.from("students").select("id,classe_id,is_demo")
      .eq("id", studentId).eq("school_id", access.school.id).is("archived_at", null).maybeSingle(),
    access.supabase.from("courses").select("id,classe_id,is_demo,jour_semaine,teacher_id")
      .eq("id", courseId).eq("school_id", access.school.id).is("archived_at", null).maybeSingle(),
  ]);
  if (studentError || courseError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!student || !course || student.classe_id !== course.classe_id ||
      Boolean(student.is_demo) !== Boolean(course.is_demo) ||
      Boolean(student.is_demo) !== access.school.is_demo ||
      course.jour_semaine !== weekdayOfIso(date)) {
    return NextResponse.json({ error: "contexte_academique_invalide" }, { status: 400 });
  }
  if (access.role === "teacher" && course.teacher_id !== access.teacherId) {
    return NextResponse.json({ error: "cours_non_attribue" }, { status: 403 });
  }
  if (assignedCourseIds !== null && !assignedCourseIds.includes(courseId)) {
    return NextResponse.json({ error: "cours_non_attribue" }, { status: 403 });
  }

  const scannedAt = new Date(`${date}T${time}:00.000Z`).toISOString();
  const { data, error } = await access.supabase.from("attendance").insert({
    school_id: access.school.id,
    student_id: studentId,
    course_id: courseId,
    scanned_at: scannedAt,
    statut: status,
    source: "manual",
    motif: reason,
    updated_by: access.userId,
  }).select("id,school_id,student_id,course_id,scanned_at,statut,source,motif").single();

  if (error) {
    return NextResponse.json({
      error: error.code === "23505" ? "presence_deja_enregistree" : "enregistrement_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }

  const response = NextResponse.json({ attendance: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
