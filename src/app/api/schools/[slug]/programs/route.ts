import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { validateProgramStructure } from "@/lib/academic-structure";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROGRAM_CODE = /^[A-Z]{2,10}$/;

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
    .select("id,department_id,lmd_level_id,name,code,degree_type,degree_label,accreditor,structure_model,structure_config,standard_duration_semesters,duration_periods,total_credits,credits_required,is_active,created_at")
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
  const lmd_level_id = typeof body.lmd_level_id === "string" && body.lmd_level_id ? body.lmd_level_id : null;
  const degree_type = typeof body.degree_type === "string" ? body.degree_type.trim() : "";
  const accreditor = body.accreditor === undefined || body.accreditor === "" ? null : typeof body.accreditor === "string" ? body.accreditor.trim() : null;
  const standard_duration_semesters = body.standard_duration_semesters === undefined || body.standard_duration_semesters === ""
    ? null : Number(body.standard_duration_semesters);
  const total_credits = body.total_credits === undefined || body.total_credits === null || body.total_credits === ""
    ? null : Number(body.total_credits);
  // Legacy clients send an LMD level but no model. Non-LMD programs must state
  // their model explicitly; no model is silently imposed.
  const structure_model = body.structure_model === undefined || body.structure_model === ""
    ? (lmd_level_id ? "lmd" : "")
    : body.structure_model;
  const duration_periods = body.duration_periods === undefined || body.duration_periods === null || body.duration_periods === ""
    ? null : Number(body.duration_periods);
  const credits_required = body.credits_required === undefined || body.credits_required === null || body.credits_required === ""
    ? null : Number(body.credits_required);
  const structure_config = body.structure_config === undefined || body.structure_config === null
    ? {}
    : body.structure_config;

  if (!name || name.length > 160 || !code || !PROGRAM_CODE.test(code) ||
      !UUID.test(department_id) ||
      (lmd_level_id !== null && !UUID.test(lmd_level_id)) ||
      accreditor !== null && accreditor.length > 160) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const structure = validateProgramStructure({
    structure_model,
    degree_type,
    lmd_level_id,
    total_credits: total_credits ?? undefined,
    duration_periods: duration_periods ?? undefined,
    structure_config,
  });
  if (!structure.ok) {
    return NextResponse.json({ error: structure.error }, { status: 400 });
  }
  if (standard_duration_semesters !== null &&
      (!Number.isInteger(standard_duration_semesters) || standard_duration_semesters < 1 || standard_duration_semesters > 60)) {
    return NextResponse.json({ error: "duree_invalide" }, { status: 400 });
  }
  if (credits_required !== null &&
      (!Number.isInteger(credits_required) || credits_required < 0 || credits_required > 2000)) {
    return NextResponse.json({ error: "credits_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data: dept, error: deptError } = await supabase.from("departments")
    .select("id").eq("id", department_id).eq("school_id", access.school.id).maybeSingle();
  if (deptError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!dept) return NextResponse.json({ error: "departement_introuvable" }, { status: 404 });

  let levelId: string | null = null;
  if (structure.usesLmdLevels) {
    const { data: level, error: levelError } = await supabase.from("lmd_levels")
      .select("id").eq("id", lmd_level_id!).eq("school_id", access.school.id).maybeSingle();
    if (levelError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    if (!level) return NextResponse.json({ error: "niveau_lmd_introuvable" }, { status: 404 });
    levelId = level.id;
  }

  const { data, error } = await supabase.from("programs").insert({
    school_id: access.school.id,
    department_id,
    lmd_level_id: levelId,
    name,
    code,
    degree_type,
    degree_label: typeof body.degree_label === "string" && body.degree_label.trim() ? body.degree_label.trim() : degree_type,
    structure_model: structure.model,
    structure_config,
    accreditor,
    standard_duration_semesters,
    duration_periods,
    total_credits,
    credits_required,
  }).select("id,department_id,lmd_level_id,name,code,degree_type,degree_label,accreditor,structure_model,structure_config,standard_duration_semesters,duration_periods,total_credits,credits_required,is_active,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "programme_deja_existant" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ program: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}