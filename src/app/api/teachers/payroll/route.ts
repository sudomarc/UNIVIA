import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, requireAdmin, createServerSupabase, setSessionCookies } from "@/lib/auth";
import { calculateTeacherClassAttendance, type TeacherCourseSession } from "@/lib/teacher-attendance";
import { calculateTeacherPayroll, isPayrollMonth } from "@/lib/teacher-payroll";
import { applyRateLimit } from "@/lib/rate-limit";
import { schoolInstant } from "@/lib/time";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function payrollMonth(request: NextRequest): string {
  return request.nextUrl.searchParams.get("month") ?? schoolInstant().jour.slice(0, 7);
}

export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const rateLimit = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:teacher-payroll" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  const month = payrollMonth(request);
  const currentMonth = schoolInstant().jour.slice(0, 7);
  if (!isPayrollMonth(month) || month > currentMonth) {
    return NextResponse.json({ error: "mois_invalide" }, { status: 400 });
  }
  const teacherId = request.nextUrl.searchParams.get("teacher_id");
  const classId = request.nextUrl.searchParams.get("class_id");
  if ((teacherId && !UUID.test(teacherId)) || (classId && !UUID.test(classId))) {
    return NextResponse.json({ error: "filtre_invalide" }, { status: 400 });
  }
  const includeDemo = auth.user.role === "dev" && request.nextUrl.searchParams.get("demo") === "1";
  const monthStart = `${month}-01`;
  const nextMonth = new Date(`${monthStart}T00:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  const finalizedQuery = supabase.from("teacher_payrolls")
    .select("teacher_id,teacher_name,total_hours,hourly_rate_gnf,salary_gnf,finalized_at")
    .eq("month_start", monthStart)
    .eq("school_id", schoolId)
    .eq("is_demo", includeDemo)
    .order("teacher_name");
  let courseQuery = supabase.from("courses")
    .select("id,classe_id,jour_semaine,teacher_id,teacher_attendance_tracking_from,classes(nom)")
    .eq("school_id", schoolId)
    .eq("is_demo", includeDemo).is("archived_at", null).not("teacher_id", "is", null);
  let activityQuery = supabase.from("teacher_activities")
    .select("teacher_id,course_id,classe_id,activity_date,hours,validated,attendance_status")
    .eq("school_id", schoolId)
    .eq("is_demo", includeDemo)
    .gte("activity_date", monthStart).lt("activity_date", nextMonth.toISOString().slice(0, 10));
  if (teacherId) courseQuery = courseQuery.eq("teacher_id", teacherId);
  if (classId) {
    courseQuery = courseQuery.eq("classe_id", classId);
    activityQuery = activityQuery.eq("classe_id", classId);
  }

  const [{ data: finalizedRows, error: finalizedError }, { data: courses, error: coursesError },
    { data: activities, error: activitiesError }] = await Promise.all([
    finalizedQuery,
    courseQuery,
    activityQuery,
  ]);
  if (finalizedError || coursesError || activitiesError) {
    return NextResponse.json({ error: "paie_indisponible" }, { status: 500 });
  }
  const courseSchedules = (courses ?? []).map((course) => ({
    id: course.id,
    classe_id: course.classe_id,
    class_name: course.classes[0]?.nom ?? "Classe",
    jour_semaine: course.jour_semaine,
    attendance_tracking_from: course.teacher_attendance_tracking_from,
  }));
  const courseSessions: TeacherCourseSession[] = [];
  for (const activity of activities ?? []) {
    if (activity.course_id === null) continue;
    if (activity.attendance_status !== "present" &&
        activity.attendance_status !== "absent" &&
        activity.attendance_status !== "cancelled") {
      return NextResponse.json({ error: "paie_indisponible" }, { status: 500 });
    }
    courseSessions.push({
      course_id: activity.course_id,
      activity_date: activity.activity_date,
      attendance_status: activity.attendance_status,
      validated: activity.validated,
    });
  }
  const classAttendance = calculateTeacherClassAttendance(
    courseSchedules,
    courseSessions,
    month,
    schoolInstant().jour
  );
  if (finalizedRows?.length) {
    const rows = classId
      ? calculateTeacherPayroll(
        finalizedRows.map((row) => ({
          id: row.teacher_id,
          nom: row.teacher_name,
          prenom: null,
          hourly_rate_gnf: row.hourly_rate_gnf,
        })),
        activities ?? [],
        month
      )
      : finalizedRows;
    const response = NextResponse.json({ month, finalized: true, rows, classAttendance });
    if (auth.session) setSessionCookies(response, auth.session);
    return response;
  }

const [
    { data: teachers, error: teachersError },
    { data: activities2, error: activitiesError2 }
  ] = await Promise.all([
    supabase.from("teachers")
      .select("id,nom,prenom,hourly_rate_gnf")
      .eq("school_id", schoolId)
      .eq("is_demo", includeDemo).order("nom"),
    supabase.from("teacher_activities")
      .select("teacher_id,activity_date,hours,validated")
      .eq("school_id", schoolId)
      .eq("is_demo", includeDemo).eq("validated", true)
      .gte("activity_date", monthStart).lt("activity_date", nextMonth.toISOString().slice(0, 10)),
  ]);
  if (teachersError || activitiesError2) return NextResponse.json({ error: "paie_indisponible" }, { status: 500 });
  const rows = calculateTeacherPayroll(teachers ?? [], activities2 ?? [], month);
  const response = NextResponse.json({ month, finalized: false, rows, classAttendance });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}

export async function POST(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const rateLimit = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "api:teacher-payroll-finalize" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      typeof (payload as { month?: unknown }).month !== "string") {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const month = (payload as { month: string }).month;
  const currentMonth = schoolInstant().jour.slice(0, 7);
  if (!isPayrollMonth(month) || month >= currentMonth) {
    return NextResponse.json({ error: "mois_non_clos" }, { status: 400 });
  }
  const includeDemo = auth.user.role === "dev" && (payload as { is_demo?: unknown }).is_demo === true;
  const monthStart = `${month}-01`;
  const nextMonth = new Date(`${monthStart}T00:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  const [{ data: teachers, error: teachersError }, { data: activities, error: activitiesError }] = await Promise.all([
    supabase.from("teachers")
      .select("id,nom,prenom,hourly_rate_gnf")
      .eq("school_id", schoolId)
      .eq("is_demo", includeDemo).order("nom"),
    supabase.from("teacher_activities")
      .select("teacher_id,activity_date,hours,validated,attendance_status")
      .eq("school_id", schoolId)
      .eq("is_demo", includeDemo).eq("validated", true)
      .gte("activity_date", monthStart).lt("activity_date", nextMonth.toISOString().slice(0, 10)),
  ]);
  if (teachersError || activitiesError) return NextResponse.json({ error: "paie_indisponible" }, { status: 500 });
  if (!teachers?.length) return NextResponse.json({ error: "aucun_enseignant" }, { status: 409 });

  const rows = calculateTeacherPayroll(teachers, activities ?? [], month);
  const { data, error } = await supabase.from("teacher_payrolls").insert(rows.map((row) => ({
    school_id: schoolId,
    teacher_id: row.teacher_id,
    teacher_name: row.teacher_name,
    month_start: monthStart,
    total_hours: row.total_hours,
    hourly_rate_gnf: row.hourly_rate_gnf,
    salary_gnf: row.salary_gnf,
    is_demo: includeDemo,
    finalized_by: auth.user.id,
  }))).select("teacher_id,teacher_name,total_hours,hourly_rate_gnf,salary_gnf,finalized_at");
  if (error) {
    const alreadyFinalized = error.code === "23505";
    return NextResponse.json({ error: alreadyFinalized ? "paie_deja_finalisee" : "finalisation_paie_impossible" }, { status: alreadyFinalized ? 409 : 500 });
  }
  const response = NextResponse.json({ month, finalized: true, rows: data ?? [] }, { status: 201 });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}
