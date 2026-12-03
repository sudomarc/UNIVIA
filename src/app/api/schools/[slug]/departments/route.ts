import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEPT_CODE = /^[A-Z]{2,8}$/;

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:departments" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const facultyId = params.get("faculty_id");
  if (facultyId && !UUID.test(facultyId)) {
    return NextResponse.json({ error: "faculte_invalide" }, { status: 400 });
  }

  const supabase = access.supabase;
  let query = supabase.from("departments")
    .select("id,faculty_id,name,code,head_teacher_id,is_active,created_at")
    .eq("school_id", access.school.id)
    .order("name");
  if (facultyId) query = query.eq("faculty_id", facultyId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ departments: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:departments:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  const faculty_id = typeof body.faculty_id === "string" ? body.faculty_id : "";
  const head_teacher_id = body.head_teacher_id === undefined || body.head_teacher_id === "" ? null : typeof body.head_teacher_id === "string" ? body.head_teacher_id : null;

  if (!name || name.length > 160 || !code || !DEPT_CODE.test(code) || !UUID.test(faculty_id) ||
      head_teacher_id !== null && !UUID.test(head_teacher_id)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const [{ data: faculty, error: facultyError }, { data: teacher, error: teacherError }] = await Promise.all([
    supabase.from("faculties").select("id").eq("id", faculty_id).eq("school_id", access.school.id).maybeSingle(),
    head_teacher_id ? supabase.from("teachers").select("id").eq("id", head_teacher_id).eq("school_id", access.school.id).maybeSingle() : Promise.resolve({ data: null, error: null })
  ]);
  if (facultyError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!faculty) return NextResponse.json({ error: "faculte_introuvable" }, { status: 404 });
  if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
  if (head_teacher_id && !teacher) return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });

  const { data, error } = await supabase.from("departments").insert({
    school_id: access.school.id,
    faculty_id,
    name,
    code,
    head_teacher_id,
  }).select("id,faculty_id,name,code,head_teacher_id,is_active,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "departement_deja_existant" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ department: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}