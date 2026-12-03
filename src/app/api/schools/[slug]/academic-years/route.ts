import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const YEAR_LABEL = /^\d{4}-\d{4}$/;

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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:academic-years" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const supabase = access.supabase;
  const { data, error } = await supabase.from("academic_years")
    .select("id,label,start_date,end_date,is_current,created_at")
    .eq("school_id", access.school.id)
    .order("start_date", { ascending: false });

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ academic_years: data ?? [] });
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

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:academic-years:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const label = typeof body.label === "string" ? body.label.trim() : "";
  const start_date = typeof body.start_date === "string" ? body.start_date : "";
  const end_date = typeof body.end_date === "string" ? body.end_date : "";
  const is_current = body.is_current === true;

  if (!YEAR_LABEL.test(label) || !start_date || !end_date) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  if (is_current) {
    await supabase.from("academic_years")
      .update({ is_current: false })
      .eq("school_id", access.school.id)
      .eq("is_current", true);
  }

  const { data, error } = await supabase.from("academic_years").insert({
    school_id: access.school.id,
    label,
    start_date,
    end_date,
    is_current,
  }).select("id,label,start_date,end_date,is_current,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "annee_deja_existante" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ academic_year: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}