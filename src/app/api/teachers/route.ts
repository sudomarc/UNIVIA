import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, requireAdmin, createServerSupabase, setSessionCookies } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  return validText(value, max) ? value.trim() : undefined;
}

export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const rateLimit = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:teachers" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  const params = request.nextUrl.searchParams;
  const includeDemo = auth.user.role === "dev" && params.get("demo") === "1";
  const archived = params.get("archived") === "1";
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(100, Number(params.get("perPage") ?? 50)));
  if (!Number.isInteger(page) || !Number.isInteger(perPage)) {
    return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  }

  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  let query = supabase.from("teachers")
    .select("id,nom,prenom,email,telephone,rate_per_2_hours_gnf,archived_at,is_demo,created_at", { count: "exact" })
    .eq("school_id", schoolId)
    .eq("is_demo", includeDemo)
    .order("nom").order("prenom")
    .range((page - 1) * perPage, page * perPage - 1);
  query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);

  const { data: teachers, error, count } = await query;
  if (error) return NextResponse.json({ error: "enseignants_indisponibles" }, { status: 500 });
  const teacherIds = (teachers ?? []).map((teacher) => teacher.id);
  let courses: Array<Record<string, unknown>> = [];
  if (teacherIds.length) {
    const result = await supabase.from("courses")
      .select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,teacher_id,archived_at,classes(nom)")
      .in("teacher_id", teacherIds)
      .eq("school_id", schoolId)
      .eq("is_demo", includeDemo)
      .is("archived_at", null)
      .order("jour_semaine").order("heure_debut");
    if (result.error) return NextResponse.json({ error: "emploi_du_temps_indisponible" }, { status: 500 });
    courses = (result.data ?? []) as Array<Record<string, unknown>>;
  }

  const coursesByTeacher = new Map<string, Array<Record<string, unknown>>>();
  for (const course of courses) {
    const teacherId = String(course.teacher_id);
    const assigned = coursesByTeacher.get(teacherId) ?? [];
    assigned.push(course);
    coursesByTeacher.set(teacherId, assigned);
  }
  const response = NextResponse.json({
    teachers: (teachers ?? []).map((teacher) => ({
      ...teacher,
      courses: coursesByTeacher.get(teacher.id) ?? [],
    })),
    page,
    perPage,
    total: count ?? 0,
  });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}

export async function POST(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  // Require explicit tenant context
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const nom = validText(body.nom, 100) ? body.nom.trim() : "";
  const prenom = optionalText(body.prenom, 100);
  const email = optionalText(body.email, 254);
  const telephone = optionalText(body.telephone, 32);
  const rate = body.rate_per_2_hours_gnf;
  const isDemo = auth.user.role === "dev" && body.is_demo === true;
  if (!nom || prenom === undefined || email === undefined || telephone === undefined ||
      (email !== null && !isValidEmailAddress(email)) ||
      typeof rate !== "number" || !Number.isSafeInteger(rate) || rate < 0 || rate > 2_000_000_000) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  const { data, error } = await supabase.from("teachers").insert({
    school_id: schoolId,
    nom, prenom, email: email?.toLowerCase() ?? null, telephone,
    rate_per_2_hours_gnf: rate, is_demo: isDemo,
  }).select("id,nom,prenom,email,telephone,rate_per_2_hours_gnf,archived_at,is_demo,created_at").single();
  if (error) {
    const duplicateEmail = error.code === "23505";
    return NextResponse.json({ error: duplicateEmail ? "email_enseignant_duplique" : "creation_enseignant_impossible" }, { status: duplicateEmail ? 409 : 500 });
  }
  const response = NextResponse.json({ teacher: data }, { status: 201 });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}
