import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const LMD_CODES = new Set(["L", "M", "D"]);
const LMD_NAMES = new Set(["Licence", "Master", "Doctorat"]);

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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:lmd-levels" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const supabase = access.supabase;
  const { data, error } = await supabase.from("lmd_levels")
    .select("id,name,code,cycle_order,standard_duration_years,created_at")
    .eq("school_id", access.school.id)
    .order("cycle_order");

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ lmd_levels: data ?? [] });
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

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:lmd-levels:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name : "";
  const code = typeof body.code === "string" ? body.code : "";
  const cycle_order = Number(body.cycle_order);
  const standard_duration_years = typeof body.standard_duration_years === "number" ? body.standard_duration_years : 3;

  if (!LMD_NAMES.has(name) || !LMD_CODES.has(code) ||
      !Number.isInteger(cycle_order) || cycle_order < 1 || cycle_order > 3 ||
      !Number.isInteger(standard_duration_years) || standard_duration_years < 1) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data, error } = await supabase.from("lmd_levels").insert({
    school_id: access.school.id,
    name,
    code,
    cycle_order,
    standard_duration_years,
  }).select("id,name,code,cycle_order,standard_duration_years,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "niveau_lmd_deja_existant" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ lmd_level: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}