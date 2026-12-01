import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { buildDashboard, dayWindow, isIsoDate } from "@/lib/dashboard";
import { schoolInstant } from "@/lib/time";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { access } = auth;
  if (!["dev", "director", "admin", "registrar", "teacher"].includes(access.role)) {
    return NextResponse.json({ error: "permission_pointage_requise" }, { status: 403 });
  }
  if (access.role === "teacher" && !access.teacherId) {
    return NextResponse.json({ error: "profil_enseignant_non_associe" }, { status: 409 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:scan:dashboard",
  });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? schoolInstant().jour;
  const classId = params.get("classe");
  if (!isIsoDate(date) || (classId && !UUID.test(classId))) {
    return NextResponse.json({ error: "parametres_invalides" }, { status: 400 });
  }

  const { startAt, endAt } = dayWindow(date);
  let classesQuery = access.supabase.from("classes")
    .select("id,nom,is_demo")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("nom")
    .limit(500);
  let coursesQuery = access.supabase.from("courses")
    .select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("heure_debut")
    .limit(1000);
  let studentsQuery = access.supabase.from("students")
    .select("id,nom,prenom,code_qr,classe_id")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("nom")
    .limit(2000);
  if (classId) {
    classesQuery = classesQuery.eq("id", classId);
    coursesQuery = coursesQuery.eq("classe_id", classId);
    studentsQuery = studentsQuery.eq("classe_id", classId);
  }
  if (access.role === "teacher") {
    coursesQuery = coursesQuery.eq("teacher_id", access.teacherId!);
  }

  const [classesResult, coursesResult, studentsResult, attendanceResult] = await Promise.all([
    classesQuery,
    coursesQuery,
    studentsQuery,
    access.supabase.from("attendance")
      .select("id,student_id,course_id,scanned_at,statut,source,motif")
      .eq("school_id", access.school.id)
      .gte("scanned_at", startAt)
      .lt("scanned_at", endAt)
      .order("scanned_at", { ascending: false })
      .limit(5000),
  ]);

  if (classesResult.error || coursesResult.error || studentsResult.error || attendanceResult.error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const result = buildDashboard({
    classes: (classesResult.data ?? []) as never,
    courses: (coursesResult.data ?? []) as never,
    students: (studentsResult.data ?? []) as never,
    attendance: (attendanceResult.data ?? []) as never,
  }, {
    date,
    classe: classId ?? undefined,
    cours: params.get("cours") ?? undefined,
    eleve: params.get("eleve") ?? undefined,
  });

  const response = NextResponse.json({
    ...result,
    demo_mode: access.school.is_demo,
    role: access.role,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
