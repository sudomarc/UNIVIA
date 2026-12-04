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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:academic-rules" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const academicYearId = params.get("academic_year_id");
  const programId = params.get("program_id");
  const curriculumVersionId = params.get("curriculum_version_id");
  if ((academicYearId && !UUID.test(academicYearId)) ||
      (programId && !UUID.test(programId)) ||
      (curriculumVersionId && !UUID.test(curriculumVersionId))) {
    return NextResponse.json({ error: "annee_academique_invalide" }, { status: 400 });
  }

  const supabase = access.supabase;
  let query = supabase.from("academic_rules")
    .select("id,school_id,program_id,curriculum_version_id,academic_year_id,is_active,rule_source,validated_at,validated_by,allow_credit_compensation,compensation_threshold,max_compensated_credits,allow_makeup_exams,makeup_grade_cap,allow_repeat_year,max_repeat_count,min_credits_to_progress,require_all_mandatory_ue,ue_validation_threshold,ec_validation_threshold,enrollment_deadline_days,grade_submission_deadline_days,created_at,updated_at")
    .eq("school_id", access.school.id);
  if (academicYearId) query = query.eq("academic_year_id", academicYearId);
  if (programId) query = query.eq("program_id", programId);
  if (curriculumVersionId) query = query.eq("curriculum_version_id", curriculumVersionId);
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
  if (!roleCanAccess(access.role, "academic_write")) {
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
  const program_id = typeof body.program_id === "string" ? body.program_id : "";
  const curriculum_version_id = typeof body.curriculum_version_id === "string" ? body.curriculum_version_id : "";

  const booleanFields = [
    "allow_credit_compensation",
    "allow_makeup_exams",
    "allow_repeat_year",
    "require_all_mandatory_ue",
  ] as const;
  const numberFields = [
    "compensation_threshold",
    "max_compensated_credits",
    "makeup_grade_cap",
    "max_repeat_count",
    "min_credits_to_progress",
    "ue_validation_threshold",
    "ec_validation_threshold",
    "enrollment_deadline_days",
    "grade_submission_deadline_days",
  ] as const;

  if (!UUID.test(academic_year_id) || !UUID.test(program_id) || !UUID.test(curriculum_version_id) ||
      booleanFields.some((key) => typeof body[key] !== "boolean") ||
      numberFields.some((key) => typeof body[key] !== "number" || !Number.isFinite(body[key]))) {
    return NextResponse.json({ error: "configuration_academique_incomplete" }, { status: 400 });
  }

  const values = Object.fromEntries(numberFields.map((key) => [key, body[key]])) as Record<typeof numberFields[number], number>;
  const booleans = Object.fromEntries(booleanFields.map((key) => [key, body[key]])) as Record<typeof booleanFields[number], boolean>;

  if (values.compensation_threshold < 0 || values.compensation_threshold > 20 ||
      values.makeup_grade_cap < 0 || values.makeup_grade_cap > 20 ||
      values.ue_validation_threshold < 0 || values.ue_validation_threshold > 20 ||
      values.ec_validation_threshold < 0 || values.ec_validation_threshold > 20 ||
      values.max_compensated_credits < 0 || values.max_compensated_credits > 300 ||
      values.max_repeat_count < 0 || values.max_repeat_count > 20 ||
      values.min_credits_to_progress < 0 || values.min_credits_to_progress > 300 ||
      values.enrollment_deadline_days < 0 || values.enrollment_deadline_days > 365 ||
      values.grade_submission_deadline_days < 0 || values.grade_submission_deadline_days > 365 ||
      !Number.isInteger(values.max_compensated_credits) || !Number.isInteger(values.max_repeat_count) ||
      !Number.isInteger(values.min_credits_to_progress) || !Number.isInteger(values.enrollment_deadline_days) ||
      !Number.isInteger(values.grade_submission_deadline_days)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const [{ data: ay, error: ayError }, { data: program, error: programError }, { data: version, error: versionError }] = await Promise.all([
    supabase.from("academic_years").select("id").eq("id", academic_year_id).eq("school_id", access.school.id).maybeSingle(),
    supabase.from("programs").select("id").eq("id", program_id).eq("school_id", access.school.id).maybeSingle(),
    supabase.from("curriculum_versions").select("id").eq("id", curriculum_version_id).eq("program_id", program_id).eq("academic_year_id", academic_year_id).maybeSingle(),
  ]);
  if (ayError || programError || versionError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!ay || !program || !version) return NextResponse.json({ error: "programme_version_ou_annee_introuvable" }, { status: 404 });

  const { data, error } = await supabase.from("academic_rules").insert({
    school_id: access.school.id,
    academic_year_id,
    program_id,
    curriculum_version_id,
    ...booleans,
    ...values,
  }).select("id,school_id,program_id,curriculum_version_id,academic_year_id,is_active,rule_source,validated_at,validated_by,allow_credit_compensation,compensation_threshold,max_compensated_credits,allow_makeup_exams,makeup_grade_cap,allow_repeat_year,max_repeat_count,min_credits_to_progress,require_all_mandatory_ue,ue_validation_threshold,ec_validation_threshold,enrollment_deadline_days,grade_submission_deadline_days,created_at,updated_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "regles_deja_existantes" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ academic_rules: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;

  // Validation is an institutional decision, not a general academic-write action.
  if (access.role !== "director" && access.role !== "admin") {
    return NextResponse.json({ error: "validation_institutionnelle_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:academic-rules:validate" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const ruleId = typeof body.rule_id === "string" ? body.rule_id : "";
  const ruleSource = typeof body.rule_source === "string" ? body.rule_source.trim() : "";
  if (!UUID.test(ruleId) || ruleSource.length < 3 || ruleSource.length > 120) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const { data, error } = await access.supabase.rpc("validate_academic_rule", {
    p_rule_id: ruleId,
    p_rule_source: ruleSource,
    p_correlation_id: null,
  });
  if (error) {
    const forbidden = error.code === "42501";
    const missing = error.code === "P0002";
    const invalid = error.code === "22023";
    return NextResponse.json(
      { error: forbidden ? "validation_institutionnelle_refusee" : missing ? "regle_introuvable" : invalid ? "regle_incomplete_ou_source_invalide" : "validation_impossible" },
      { status: forbidden ? 403 : missing ? 404 : invalid ? 422 : 500 }
    );
  }

  const response = NextResponse.json({ academic_rule: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
