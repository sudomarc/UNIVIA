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
  if (!roleCanAccess(access.role, "finance_read")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:academic-rules" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const academicYearId = params.get("academic_year_id");
  if (academicYearId && !UUID.test(academicYearId)) {
    return NextResponse.json({ error: "annee_academique_invalide" }, { status: 400 });
  }

  const supabase = access.supabase;
  let query = supabase.from("academic_rules")
    .select("id,school_id,academic_year_id,allow_credit_compensation,compensation_threshold,max_compensated_credits,allow_makeup_exams,makeup_grade_cap,allow_repeat_year,max_repeat_count,min_credits_to_progress,require_all_mandatory_ue,ue_validation_threshold,ec_validation_threshold,enrollment_deadline_days,grade_submission_deadline_days,created_at,updated_at")
    .eq("school_id", access.school.id);
  if (academicYearId) query = query.eq("academic_year_id", academicYearId);
  query = query.order("created_at", { ascending: false });

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ academic_rules: data ?? [] });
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
  if (!roleCanAccess(access.role, "finance_write")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:academic-rules:create" });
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
  const allow_credit_compensation = body.allow_credit_compensation === true;
  const compensation_threshold = typeof body.compensation_threshold === "number" ? body.compensation_threshold : 10.0;
  const max_compensated_credits = typeof body.max_compensated_credits === "number" ? body.max_compensated_credits : 0;
  const allow_makeup_exams = body.allow_makeup_exams !== false;
  const makeup_grade_cap = typeof body.makeup_grade_cap === "number" ? body.makeup_grade_cap : 12.0;
  const allow_repeat_year = body.allow_repeat_year !== false;
  const max_repeat_count = typeof body.max_repeat_count === "number" ? body.max_repeat_count : 1;
  const min_credits_to_progress = typeof body.min_credits_to_progress === "number" ? body.min_credits_to_progress : 0;
  const require_all_mandatory_ue = body.require_all_mandatory_ue !== false;
  const ue_validation_threshold = typeof body.ue_validation_threshold === "number" ? body.ue_validation_threshold : 10.0;
  const ec_validation_threshold = typeof body.ec_validation_threshold === "number" ? body.ec_validation_threshold : 10.0;
  const enrollment_deadline_days = typeof body.enrollment_deadline_days === "number" ? body.enrollment_deadline_days : 30;
  const grade_submission_deadline_days = typeof body.grade_submission_deadline_days === "number" ? body.grade_submission_deadline_days : 15;

  if (!UUID.test(academic_year_id) ||
      compensation_threshold < 0 || compensation_threshold > 20 ||
      makeup_grade_cap < 0 || makeup_grade_cap > 20 ||
      ue_validation_threshold < 0 || ue_validation_threshold > 20 ||
      ec_validation_threshold < 0 || ec_validation_threshold > 20 ||
      max_compensated_credits < 0 || max_repeat_count < 0 ||
      min_credits_to_progress < 0 ||
      enrollment_deadline_days < 0 || grade_submission_deadline_days < 0) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data: ay, error: ayError } = await supabase.from("academic_years")
    .select("id").eq("id", academic_year_id).eq("school_id", access.school.id).maybeSingle();
  if (ayError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!ay) return NextResponse.json({ error: "annee_academique_introuvable" }, { status: 404 });

  const { data, error } = await supabase.from("academic_rules").insert({
    school_id: access.school.id,
    academic_year_id,
    allow_credit_compensation,
    compensation_threshold,
    max_compensated_credits,
    allow_makeup_exams,
    makeup_grade_cap,
    allow_repeat_year,
    max_repeat_count,
    min_credits_to_progress,
    require_all_mandatory_ue,
    ue_validation_threshold,
    ec_validation_threshold,
    enrollment_deadline_days,
    grade_submission_deadline_days,
  }).select("id,school_id,academic_year_id,allow_credit_compensation,compensation_threshold,max_compensated_credits,allow_makeup_exams,makeup_grade_cap,allow_repeat_year,max_repeat_count,min_credits_to_progress,require_all_mandatory_ue,ue_validation_threshold,ec_validation_threshold,enrollment_deadline_days,grade_submission_deadline_days,created_at,updated_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "regles_deja_existantes" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ academic_rules: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}