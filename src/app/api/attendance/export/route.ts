import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, createServerSupabase, requireAdmin, setSessionCookies } from "@/lib/auth";
import { dayWindow, isIsoDate } from "@/lib/dashboard";
import { buildAttendanceCsv, AttendanceCsvRow } from "@/lib/attendance-csv";
import { schoolInstant } from "@/lib/time";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface AttendanceJoined {
  id: string;
  student_id: string;
  course_id: string;
  scanned_at: string;
  statut: "present" | "absent" | "retard";
  source: "scan" | "manual";
  motif: string | null;
  students: {
    id: string;
    nom: string;
    prenom: string | null;
    code_qr: string;
    classe_id: string;
    is_demo: boolean;
  }[];
  courses: {
    nom: string;
    jour_semaine: number;
    heure_debut: string;
    heure_fin: string | null;
    classe_id: string;
  }[];
  classes: {
    nom: string;
  }[];
}

/**
 * GET /api/attendance/export — export CSV des présences d'une journée (legacy admin).
 * Params : date?, from?, to?, classe?, cours?.
 */
export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "api:attendance:export" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? schoolInstant().jour;
  if (!isIsoDate(date)) return NextResponse.json({ error: "date_invalide" }, { status: 400 });
  const { startAt, endAt } = dayWindow(date);

  const includeDemo = auth.user.role === "dev" && params.get("demo") === "1";

  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);

  let query = supabase
    .from("attendance")
    .select(`
      id,
      student_id,
      course_id,
      scanned_at,
      statut,
      source,
      motif,
      students!inner(id, nom, prenom, code_qr, classe_id, is_demo),
      courses!inner(nom, jour_semaine, heure_debut, heure_fin, classe_id),
      classes!inner(nom)
    `)
    .eq("school_id", schoolId)
    .eq("students.is_demo", includeDemo)
    .gte("scanned_at", startAt)
    .lt("scanned_at", endAt)
    .order("scanned_at", { ascending: true });

  if (params.get("classe") && UUID.test(params.get("classe")!)) {
    query = query.eq("students.classe_id", params.get("classe")!);
  }
  if (params.get("cours") && UUID.test(params.get("cours")!)) {
    query = query.eq("course_id", params.get("cours")!);
  }
  if (params.get("statut")) {
    query = query.eq("statut", params.get("statut")!);
  }

  const { data: attendances, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const rows: AttendanceCsvRow[] = (attendances ?? []).map((a: AttendanceJoined) => ({
    id: a.id,
    student_id: a.student_id,
    course_id: a.course_id,
    student_nom: a.students[0]?.nom ?? "",
    student_prenom: a.students[0]?.prenom ?? null,
    student_code_qr: a.students[0]?.code_qr ?? "",
    classe_nom: a.classes[0]?.nom ?? "",
    course_nom: a.courses[0]?.nom ?? "",
    course_jour_semaine: a.courses[0]?.jour_semaine ?? 0,
    course_heure_debut: a.courses[0]?.heure_debut ?? "",
    course_heure_fin: a.courses[0]?.heure_fin ?? null,
    scanned_at: a.scanned_at,
    statut: a.statut,
    source: a.source,
    motif: a.motif,
  }));

  const csv = buildAttendanceCsv(rows);

  const response = new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="presences-${date}.csv"`,
    },
  });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}