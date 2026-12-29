import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * Enregistre la présence/absence d'un enseignant via scan de sa carte.
 * Cette route permet de pointer un enseignant (présent/absent) pour le calcul
 * automatique de son salaire horaire.
 *
 * Lecture/écriture réservées à la Direction et à l'Administration de
 * l'établissement ; tout est borné au tenant résolu côté serveur.
 */
async function authorize(request: NextRequest, slug: string): Promise<{ schoolId: string } | { response: Response }> {
  const access = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!access.ok) {
    return { response: NextResponse.json({ error: access.error }, { status: access.status }) };
  }
  if (!["direction", "administration"].includes(access.access.role)) {
    return {
      response: NextResponse.json({ error: "permission_scan_enseignant_requise" }, { status: 403 }),
    };
  }
  return { schoolId: access.access.school.id };
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const auth = await authorize(request, (await params).slug);
  if ("response" in auth) return auth.response;

  const schoolId = auth.schoolId;

  let body: { teacher_scan_code: string; activity_date: string; attendance_status: "present" | "absent" };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  if (!body.teacher_scan_code || typeof body.teacher_scan_code !== "string") {
    return NextResponse.json({ error: "code_carte_requis" }, { status: 400 });
  }
  if (!body.activity_date || !/^\d{4}-\d{2}-\d{2}$/.test(body.activity_date)) {
    return NextResponse.json({ error: "date_invalide" }, { status: 400 });
  }
  if (!["present", "absent"].includes(body.attendance_status)) {
    return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
  }

  const supabase = createSupabaseAdmin();

  // Recherche l'enseignant par son code de carte (code_qr ou identifiant externe)
  const { data: teacher, error: teacherError } = await supabase
    .from("teachers")
    .select("id, nom, prenom, hourly_rate_gnf, code_qr")
    .eq("school_id", schoolId)
    .or(`code_qr.eq.${body.teacher_scan_code},id.eq.${body.teacher_scan_code}`)
    .maybeSingle();

  if (teacherError || !teacher) {
    return NextResponse.json({ error: "enseignant_non_trouve" }, { status: 404 });
  }

  // Crée ou met à jour l'activité de l'enseignant pour cette date
  const { data: activity, error: activityError } = await supabase
    .from("teacher_activities")
    .upsert(
      {
        teacher_id: teacher.id,
        school_id: schoolId,
        activity_date: body.activity_date,
        hours: body.attendance_status === "present" ? 1 : 0,
        validated: true,
        attendance_status: body.attendance_status,
      },
      { onConflict: "teacher_id,activity_date" }
    )
    .select()
    .maybeSingle();

  if (activityError) {
    return NextResponse.json({ error: "enregistrement_impossible" }, { status: 500 });
  }

  const response = NextResponse.json({
    ok: true,
    teacher: { id: teacher.id, nom: teacher.nom, prenom: teacher.prenom },
    activity: {
      date: body.activity_date,
      hours: activity?.hours ?? 0,
      attendance_status: body.attendance_status,
    },
  });

  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(REFRESH_COOKIE)?.value;
  if (refreshToken) {
    setSessionCookies(response, { access_token: "", refresh_token: refreshToken });
  }

  return response;
}
