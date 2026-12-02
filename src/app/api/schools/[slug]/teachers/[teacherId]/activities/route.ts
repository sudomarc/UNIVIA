import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { isIsoDate } from "@/lib/dashboard";

type Context = { params: Promise<{ slug: string; teacherId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, context: Context) {
  const { slug, teacherId } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!["director", "admin", "registrar"].includes(access.role)) {
    return NextResponse.json({ error: "permission_enseignants_requise" }, { status: 403 });
  }
  if (!UUID.test(teacherId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const rateLimit = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:teacher:activities" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const month = params.get("month");
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(100, Number(params.get("perPage") ?? 50)));
  if (!isIsoDate(`${month}-01`)) {
    return NextResponse.json({ error: "mois_invalide" }, { status: 400 });
  }

  const monthStart = `${month}-01`;
  const nextMonth = new Date(`${monthStart}T00:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const monthEnd = nextMonth.toISOString().slice(0, 10);

  const { data: teacher, error: teacherError } = await access.supabase
    .from("teachers")
    .select("id,nom,prenom,rate_per_2_hours_gnf")
    .eq("id", teacherId)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .maybeSingle();
  if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
  if (!teacher) return NextResponse.json({ error: "enseignant_introuvable" }, { status: 404 });

  const { data: activities, error: activitiesError, count } = await access.supabase
    .from("teacher_activities")
    .select("id,teacher_id,activity_date,subject,classe_id,hours,note,validated,validated_at,created_at", { count: "exact" })
    .eq("teacher_id", teacherId)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .gte("activity_date", monthStart)
    .lt("activity_date", monthEnd)
    .order("activity_date", { ascending: true })
    .order("created_at", { ascending: true })
    .range((page - 1) * perPage, page * perPage - 1);

  if (activitiesError) return NextResponse.json({ error: "activites_indisponibles" }, { status: 500 });

  const response = NextResponse.json({
    teacher: {
      id: teacher.id,
      nom: teacher.nom,
      prenom: teacher.prenom,
      rate_per_2_hours_gnf: teacher.rate_per_2_hours_gnf,
    },
    activities: activities ?? [],
    page,
    perPage,
    total: count ?? 0,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug, teacherId } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!["director", "admin"].includes(access.role)) {
    return NextResponse.json({ error: "permission_enseignants_requise" }, { status: 403 });
  }
  if (!UUID.test(teacherId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:teacher:activities:create" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const activityDate = typeof body.activity_date === "string" ? body.activity_date : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const classeId = typeof body.classe_id === "string" ? body.classe_id : "";
  const hours = body.hours;
  const note = typeof body.note === "string" ? body.note.trim() : "";

  if (!isIsoDate(activityDate) || !subject || subject.length > 200 ||
      !UUID.test(classeId) || typeof hours !== "number" || !Number.isFinite(hours) ||
      hours <= 0 || hours > 10 || note.length > 500) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const [{ data: teacher, error: teacherError }, { data: classe, error: classeError }] = await Promise.all([
    access.supabase.from("teachers").select("id,rate_per_2_hours_gnf").eq("id", teacherId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle(),
    access.supabase.from("classes").select("id,nom").eq("id", classeId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle(),
  ]);
  if (teacherError || classeError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  if (!teacher) return NextResponse.json({ error: "enseignant_introuvable" }, { status: 404 });
  if (!classe) return NextResponse.json({ error: "classe_introuvable" }, { status: 404 });

  const supabase = access.supabase;
  const { data: existingPayroll, error: payrollError } = await supabase
    .from("teacher_payrolls")
    .select("id")
    .eq("teacher_id", teacherId)
    .eq("month_start", activityDate.slice(0, 7) + "-01")
    .maybeSingle();
  if (payrollError) return NextResponse.json({ error: "verification_paie_impossible" }, { status: 500 });
  if (existingPayroll) return NextResponse.json({ error: "paie_deja_finalisee" }, { status: 409 });

  const { data, error } = await supabase.from("teacher_activities").insert({
    school_id: access.school.id,
    is_demo: access.school.is_demo,
    teacher_id: teacherId,
    activity_date: activityDate,
    subject,
    classe_id: classeId,
    hours,
    note: note || null,
    validated: false,
    created_at: new Date().toISOString(),
  }).select("id,teacher_id,activity_date,subject,classe_id,hours,note,validated,validated_at,created_at").single();
  if (error) return NextResponse.json({ error: "creation_activite_impossible" }, { status: 500 });

  const response = NextResponse.json({ activity: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}