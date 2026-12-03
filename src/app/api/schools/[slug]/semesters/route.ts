import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:semesters" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const academicYearId = params.get("academic_year_id");
  if (!UUID.test(academicYearId ?? "")) {
    return NextResponse.json({ error: "annee_academique_requise" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data, error } = await supabase.from("semesters")
    .select("id,academic_year_id,number,label,start_date,end_date,exam_start_date,exam_end_date,created_at")
    .eq("academic_year_id", academicYearId)
    .order("number", { ascending: true });

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ semesters: data ?? [] });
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

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:semesters:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const academic_year_id = typeof body.academic_year_id === "string" ? body.academic_year_id : "";
  const number = Number(body.number);
  const label = typeof body.label === "string" ? body.label.trim() : "";
  const start_date = typeof body.start_date === "string" ? body.start_date : "";
  const end_date = typeof body.end_date === "string" ? body.end_date : "";
  const exam_start_date = body.exam_start_date === undefined || body.exam_start_date === "" ? null : typeof body.exam_start_date === "string" ? body.exam_start_date : null;
  const exam_end_date = body.exam_end_date === undefined || body.exam_end_date === "" ? null : typeof body.exam_end_date === "string" ? body.exam_end_date : null;

  if (!UUID.test(academic_year_id) || !Number.isInteger(number) || (number !== 1 && number !== 2) ||
      !label || !start_date || !end_date ||
      (exam_start_date && !/^\d{4}-\d{2}-\d{2}$/.test(exam_start_date)) ||
      (exam_end_date && !/^\d{4}-\d{2}-\d{2}$/.test(exam_end_date))) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data, error } = await supabase.from("semesters").insert({
    academic_year_id,
    number,
    label,
    start_date,
    end_date,
    exam_start_date,
    exam_end_date,
  }).select("id,academic_year_id,number,label,start_date,end_date,exam_start_date,exam_end_date,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "semestre_deja_existant" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ semester: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}