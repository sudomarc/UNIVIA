import { NextResponse, type NextRequest } from "next/server";
import { requireLegacyModuleAccess } from "@/lib/legacy-entitlements";
import { REFRESH_COOKIE, requestAccessToken, requireAdmin, createServerSupabase, setSessionCookies } from "@/lib/auth";
import { isIsoDate } from "@/lib/dashboard";
import { applyRateLimit } from "@/lib/rate-limit";
import { minutesOf, schoolInstant } from "@/lib/time";

type Context = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, context: Context) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const entitlementResponse = await requireLegacyModuleAccess(request, auth, accessToken, "academic");
  if (entitlementResponse) return entitlementResponse;
  const rateLimit = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:teacher-activities" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  const includeDemo = auth.user.role === "dev" && request.nextUrl.searchParams.get("demo") === "1";
  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  const { data: teacher, error: teacherError } = await supabase.from("teachers")
    .select("id").eq("id", id).eq("school_id", schoolId).eq("is_demo", includeDemo).maybeSingle();
  if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
  if (!teacher) return NextResponse.json({ error: "enseignant_introuvable" }, { status: 404 });

  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(100, Number(request.nextUrl.searchParams.get("perPage") ?? 50)));
  if (!Number.isInteger(page) || !Number.isInteger(perPage)) {
    return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  }
  const { data, error, count } = await supabase.from("teacher_activities")
    .select("id,teacher_id,course_id,activity_date,subject,classe_id,hours,planned_hours,attendance_status,note,validated,validated_at,created_at,classes(nom),courses(nom)", { count: "exact" })
    .eq("teacher_id", id).eq("is_demo", includeDemo)
    .order("activity_date", { ascending: false }).order("created_at", { ascending: false })
    .range((page - 1) * perPage, page * perPage - 1);
  if (error) return NextResponse.json({ error: "historique_activites_indisponible" }, { status: 500 });
  const response = NextResponse.json({ activities: data ?? [], page, perPage, total: count ?? 0 });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const entitlementResponse = await requireLegacyModuleAccess(request, auth, accessToken, "academic");
  if (entitlementResponse) return entitlementResponse;
  const rateLimit = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:teacher-activities-write" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const date = typeof body.activity_date === "string" ? body.activity_date : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const hours = body.hours;
  const courseId = body.course_id === undefined || body.course_id === null || body.course_id === ""
    ? null : typeof body.course_id === "string" ? body.course_id : undefined;
  const attendanceStatus = body.attendance_status === undefined ? "present" : body.attendance_status;
  const note = body.note === undefined || body.note === "" ? null
    : typeof body.note === "string" && body.note.trim().length <= 500 ? body.note.trim() : undefined;
  const classeId = body.classe_id === undefined || body.classe_id === "" ? null
    : typeof body.classe_id === "string" ? body.classe_id : undefined;
  const now = schoolInstant();
  if (!isIsoDate(date) || (date > now.jour && !(courseId && attendanceStatus === "cancelled")) ||
      courseId === undefined ||
      !["present", "absent", "cancelled"].includes(String(attendanceStatus)) ||
      typeof hours !== "number" || !Number.isFinite(hours) || hours < 0 || hours > 24 ||
      Math.abs(hours * 100 - Math.round(hours * 100)) > 1e-8 || note === undefined) {
    return NextResponse.json({ error: "champs_activite_invalides" }, { status: 400 });
  }

  if (courseId === null && (
    attendanceStatus !== "present" || !subject || subject.length > 120 || hours <= 0 ||
    (classeId !== null && (classeId === undefined || !UUID.test(classeId)))
  )) {
    return NextResponse.json({ error: "champs_activite_invalides" }, { status: 400 });
  }
  if (courseId !== null && !UUID.test(courseId)) {
    return NextResponse.json({ error: "champs_activite_invalides" }, { status: 400 });
  }

  const includeDemo = auth.user.role === "dev" && body.is_demo === true;
  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  const { data: teacher, error: teacherError } = await supabase.from("teachers")
    .select("id,is_demo,archived_at").eq("id", id).eq("is_demo", includeDemo).maybeSingle();
  if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
  if (!teacher || teacher.archived_at) return NextResponse.json({ error: "enseignant_introuvable" }, { status: 404 });

  let activitySubject = subject;
  let activityClassId = classeId ?? null;
  let plannedHours: number | null = null;
  if (courseId) {
    const { data: course, error: courseError } = await supabase.from("courses")
      .select("id,nom,classe_id,teacher_id,jour_semaine,heure_debut,heure_fin,is_demo,archived_at")
      .eq("id", courseId).eq("teacher_id", id).eq("is_demo", includeDemo)
      .is("archived_at", null).maybeSingle();
    if (courseError) return NextResponse.json({ error: "cours_indisponible" }, { status: 500 });
    if (!course) return NextResponse.json({ error: "cours_introuvable" }, { status: 404 });
    if (new Date(`${date}T00:00:00.000Z`).getUTCDay() !== course.jour_semaine) {
      return NextResponse.json({ error: "date_hors_emploi_du_temps" }, { status: 400 });
    }
    if (attendanceStatus !== "cancelled" && date === now.jour &&
        minutesOf(course.heure_fin) > minutesOf(now.heure)) {
      return NextResponse.json({ error: "seance_pas_terminee" }, { status: 400 });
    }

    plannedHours = Math.round((minutesOf(course.heure_fin) - minutesOf(course.heure_debut)) / 60 * 100) / 100;
    if (attendanceStatus === "present" ? hours <= 0 || hours > plannedHours : hours !== 0) {
      return NextResponse.json({ error: "heures_seance_invalides" }, { status: 400 });
    }
    activitySubject = course.nom;
    activityClassId = course.classe_id;
  } else if (attendanceStatus !== "present") {
    return NextResponse.json({ error: "champs_activite_invalides" }, { status: 400 });
  }

  if (!courseId && activityClassId) {
    const { data: classroom, error: classError } = await supabase.from("classes")
      .select("id,is_demo").eq("id", activityClassId).eq("is_demo", includeDemo).is("archived_at", null).maybeSingle();
    if (classError) return NextResponse.json({ error: "classe_indisponible" }, { status: 500 });
    if (!classroom) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });
  }

  const monthStart = `${date.slice(0, 7)}-01`;
  const { data: payroll, error: payrollError } = await supabase.from("teacher_payrolls")
    .select("id").eq("teacher_id", id).eq("month_start", monthStart).maybeSingle();
  if (payrollError) return NextResponse.json({ error: "paie_indisponible" }, { status: 500 });
  if (payroll) return NextResponse.json({ error: "paie_deja_finalisee" }, { status: 409 });

  const { data, error } = await supabase.from("teacher_activities").insert({
    teacher_id: id, course_id: courseId, activity_date: date, subject: activitySubject,
    classe_id: activityClassId, hours, planned_hours: plannedHours,
    attendance_status: attendanceStatus, note, is_demo: includeDemo, created_by: auth.user.id,
  }).select("id,teacher_id,course_id,activity_date,subject,classe_id,hours,planned_hours,attendance_status,note,validated,validated_at,created_at").single();
  if (error?.code === "23505" && courseId) {
    return NextResponse.json({ error: "seance_deja_enregistree" }, { status: 409 });
  }
  if (error?.code === "23514") {
    const payrollFinalized = error.message.includes("teacher_payroll_finalized");
    return NextResponse.json(
      { error: payrollFinalized ? "paie_deja_finalisee" : "champs_activite_invalides" },
      { status: payrollFinalized ? 409 : 400 }
    );
  }
  if (error) return NextResponse.json({ error: "enregistrement_activite_impossible" }, { status: 500 });
  const response = NextResponse.json({ activity: data }, { status: 201 });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}
