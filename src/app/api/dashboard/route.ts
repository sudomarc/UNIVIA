import { NextResponse, type NextRequest } from "next/server";
import {
  REFRESH_COOKIE,
  requestAccessToken,
  createServerSupabase,
  requireAdmin,
  setSessionCookies,
} from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { buildDashboard, dayWindow, isIsoDate } from "@/lib/dashboard";
import { isMissingStudentPhotoUrlColumn } from "@/lib/student-photo-compat";
import { resolveStudentPhotoUrlServer } from "@/lib/student-photo-url";
import { schoolInstant } from "@/lib/time";

/**
 * GET /api/dashboard — real academic data, with demo fixtures excluded by default.
 * DEV may opt into the isolated test dataset via ?demo=1.
 */
export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? schoolInstant().jour;
  if (!isIsoDate(date)) return NextResponse.json({ error: "date_invalide" }, { status: 400 });

  const includeDemo = auth.user.role === "dev" && params.get("demo") === "1";
  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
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

  // Résoudre les URLs de photos côté serveur avec signatures pour le bucket privé
  const supabaseAdmin = createSupabaseAdmin();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const studentsWithResolvedPhotos = await Promise.all(
    ((studentsRes.data ?? []) as Array<{ photo_url?: string | null }>).map(async (student) => ({
      ...student,
      photo_url: await resolveStudentPhotoUrlServer(
        student.photo_url ?? null,
        supabaseAdmin,
        schoolId,
        supabaseUrl
      ),
    }))
  );

  const result = buildDashboard(
    {
      classes: (classesRes.data ?? []) as never,
      courses: (coursesRes.data ?? []) as never,
      students: studentsWithResolvedPhotos as never,
      attendance: (attendanceRes.data ?? []) as never,
    },
    {
      date,
      classe: params.get("classe") ?? undefined,
      cours: params.get("cours") ?? undefined,
      eleve: params.get("eleve") ?? undefined,
    }
  );

  const response = NextResponse.json({ ...result, demo_mode: includeDemo, role: auth.user.role });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}
