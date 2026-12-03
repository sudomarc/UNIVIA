import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROGRAM_CODE = /^[A-Z]{2,10}$/;
const DEGREE_TYPES = new Set(["Licence", "Master", "Doctorat", "Diplôme universitaire", "Certificat"]);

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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:programs" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const departmentId = params.get("department_id");
  if (departmentId && !UUID.test(departmentId)) {
    return NextResponse.json({ error: "departement_invalide" }, { status: 400 });
  }

  const supabase = access.supabase;
  let query = supabase.from("programs")
    .select("id,department_id,lmd_level_id,name,code,degree_type,accreditor,standard_duration_semesters,total_credits,is_active,created_at")
    .eq("school_id", access.school.id)
    .order("name");
  if (departmentId) query = query.eq("department_id", departmentId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ programs: data ?? [] });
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

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:programs:create" });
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
  const department_id = typeof body.department_id === "string" ? body.department_id : "";
  const lmd_level_id = typeof body.lmd_level_id === "string" ? body.lmd_level_id : "";
  const degree_type = typeof body.degree_type === "string" ? body.degree_type : "";
  const accreditor = body.accreditor === undefined || body.accreditor === "" ? null : typeof body.accreditor === "string" ? body.accreditor.trim() : null;
  const standard_duration_semesters = typeof body.standard_duration_semesters === "number" ? body.standard_duration_semesters : 6;
  const total_credits = typeof body.total_credits === "number" ? body.total_credits : 180;

  if (!name || name.length > 160 || !code || !PROGRAM_CODE.test(code) ||
      !UUID.test(department_id) || !UUID.test(lmd_level_id) ||
      !DEGREE_TYPES.has(degree_type) ||
      !Number.isInteger(standard_duration_semesters) || standard_duration_semesters < 1 ||
      !Number.isInteger(total_credits) || total_credits < 30 ||
      accreditor !== null && accreditor.length > 160) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const [{ data: dept, error: deptError }, { data: level, error: levelError }] = await Promise.all([
    supabase.from("departments").select("id").eq("id", department_id).eq("school_id", access.school.id).maybeSingle(),
    supabase.from("lmd_levels").select("id").eq("id", lmd_level_id).eq("school_id", access.school.id).maybeSingle(),
  ]);
  if (deptError || levelError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!dept || !level) return NextResponse.json({ error: "departement_ou_niveau_introuvable" }, { status: 404 });

  const { data, error } = await supabase.from("programs").insert({
    school_id: access.school.id,
    department_id,
    lmd_level_id,
    name,
    code,
    degree_type,
    accreditor,
    standard_duration_semesters,
    total_credits,
  }).select("id,department_id,lmd_level_id,name,code,degree_type,accreditor,standard_duration_semesters,total_credits,is_active,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "programme_deja_existant" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ program: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}