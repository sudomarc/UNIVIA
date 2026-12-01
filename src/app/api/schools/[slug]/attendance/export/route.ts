import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { dayWindow, isIsoDate } from "@/lib/dashboard";
import { schoolInstant } from "@/lib/time";
import { applyRateLimit } from "@/lib/rate-limit";
import { buildAttendanceCsv, AttendanceCsvRow } from "@/lib/attendance-csv";

type Context = { params: Promise<{ slug: string }> };

interface AttendanceJoined {
  id: string;
  student_id: string;
  course_id: string;
  scanned_at: string;
  statut: "present" | "absent" | "retard";
  source: "scan" | "manual";
  motif: string | null;
  students: {
    nom: string;
    prenom: string | null;
    code_qr: string;
    classe_id: string;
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

async function authorize(request: NextRequest, slug: string) {
  const result = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!result.ok) return { response: NextResponse.json({ error: result.error }, { status: result.status }) };
  if (result.access.role !== "teacher" && !roleCanAccess(result.access.role, "academic_write")) {
    return { response: NextResponse.json({ error: "permission_presence_requise" }, { status: 403 }) };
  }
  return { access: result.access };
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:attendance:export" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? schoolInstant().jour;
  if (!isIsoDate(date)) return NextResponse.json({ error: "date_invalide" }, { status: 400 });
  const { startAt, endAt } = dayWindow(date);

  const { data: attendances, error } = await access.supabase
    .from("attendance")
    .select(`
      id,
      student_id,
      course_id,
      scanned_at,
      statut,
      source,
      motif,
      students!inner(nom, prenom, code_qr, classe_id),
      courses!inner(nom, jour_semaine, heure_debut, heure_fin, classe_id),
      classes!inner(nom)
    `)
    .eq("school_id", access.school.id)
    .gte("scanned_at", startAt)
    .lt("scanned_at", endAt)
    .order("scanned_at", { ascending: true });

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
  if (access.session) setSessionCookies(response, access.session);
  return response;
}