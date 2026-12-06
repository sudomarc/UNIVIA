import { NextResponse, type NextRequest } from "next/server";
import {
  REFRESH_COOKIE,
  requestAccessToken,
  createServerSupabase,
} from "@/lib/auth";
import { buildDashboard, dayWindow, isIsoDate } from "@/lib/dashboard";
import { isMissingStudentPhotoUrlColumn } from "@/lib/student-photo-compat";
import { schoolInstant } from "@/lib/time";
import { requireModuleAccess, type EntitlementError } from "@/lib/entitlements";

/**
 * GET /api/dashboard — real academic data, with demo fixtures excluded by default.
 * DEV may opt into the isolated test dataset via ?demo=1.
 */

function handleEntitlementError(error: EntitlementError): NextResponse {
  return NextResponse.json(
    { error: error.message, details: error.details },
    { status: error.status }
  );
}

async function getDashboardEntitlements(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  if (!accessToken) {
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("session_requise", 401, {});
  }
  try {
    return await requireModuleAccess(accessToken, {
      requiredModule: "academic",
      requiredCapability: "academic_read",
      allowPlatformDev: true,
    });
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) throw e;
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("verification_entitlements_echouee", 500, {});
  }
}

export async function GET(request: NextRequest) {
  let entitlementsResult;
  try {
    entitlementsResult = await getDashboardEntitlements(request);
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  const schoolId = entitlementsResult.schoolId;
  const accessToken = requestAccessToken(request)!;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const supabase = createServerSupabase(accessToken);

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? schoolInstant().jour;
  if (!isIsoDate(date)) return NextResponse.json({ error: "date_invalide" }, { status: 400 });

  const includeDemo = entitlementsResult.userRole === "dev" && params.get("demo") === "1";
  const { startAt, endAt } = dayWindow(date);

  let classesQuery = supabase.from("classes").select("id, nom, is_demo")
    .eq("school_id", schoolId)
    .is("archived_at", null).order("nom");
  let coursesQuery = supabase.from("courses")
    .select("id, nom, classe_id, salle, jour_semaine, heure_debut, heure_fin, enseignant")
    .eq("school_id", schoolId)
    .is("archived_at", null).order("heure_debut");
  let studentsQuery = supabase.from("students")
    .select("id, nom, prenom, code_qr, classe_id, photo_url")
    .eq("school_id", schoolId)
    .is("archived_at", null).order("nom");
  classesQuery = classesQuery.eq("is_demo", includeDemo);
  coursesQuery = coursesQuery.eq("is_demo", includeDemo);
  studentsQuery = studentsQuery.eq("is_demo", includeDemo);

  const [classesRes, coursesRes, studentsWithPhotoRes, attendanceRes] = await Promise.all([
    classesQuery,
    coursesQuery,
    studentsQuery,
    supabase.from("attendance")
      .select("id, student_id, course_id, scanned_at, statut, source, motif")
      .eq("school_id", schoolId)
      .gte("scanned_at", startAt).lt("scanned_at", endAt),
  ]);

  const studentsRes =
    studentsWithPhotoRes.error && isMissingStudentPhotoUrlColumn(studentsWithPhotoRes.error)
      ? await supabase.from("students").select("id, nom, code_qr, classe_id")
          .eq("school_id", schoolId)
          .is("archived_at", null).eq("is_demo", includeDemo).order("nom")
      : studentsWithPhotoRes;

  if (classesRes.error || coursesRes.error || studentsRes.error || attendanceRes.error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const result = buildDashboard(
    {
      classes: (classesRes.data ?? []) as never,
      courses: (coursesRes.data ?? []) as never,
      students: (studentsRes.data ?? []) as never,
      attendance: (attendanceRes.data ?? []) as never,
    },
    {
      date,
      classe: params.get("classe") ?? undefined,
      cours: params.get("cours") ?? undefined,
      eleve: params.get("eleve") ?? undefined,
    }
  );

  const response = NextResponse.json({ ...result, demo_mode: includeDemo, role: entitlementsResult.userRole });
  const authModule = await import("@/lib/auth");
  const authCheck = await authModule.requireAdmin(accessToken, refreshToken);
  if (authCheck.ok && authCheck.session) authModule.setSessionCookies(response, authCheck.session);
  return response;
}