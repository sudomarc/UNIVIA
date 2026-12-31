import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { candidateJson, resolveCandidateSession } from "@/lib/candidate-auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { createApplicationReference } from "@/lib/candidate-application";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/admissions/candidates/me/applications
 * Liste les candidatures du candidat connecté.
 */
export async function GET(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "candidate:applications" });
  if (!rl.allowed) {
    return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });
  }

  const supabase = createServerSupabase(accessToken);

  const params = request.nextUrl.searchParams;
  const status = params.get("status");
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(20, Number(params.get("perPage") ?? 10)));

  let query = supabase.from("applications")
    .select(`
      id,
      reference,
      status,
      form_data,
      submitted_at,
      reviewed_at,
      decided_at,
      school_id,
      admission_program_id,
      admission_programs!inner(
        id,
        program_id,
        programs!inner(id, name, code, degree_type),
        academic_years!inner(id, label)
      )
    `, { count: "exact" })
    .eq("candidate_id", user.id)
    .order("created_at", { ascending: false });

  if (status) query = query.eq("status", status);

  // Pagination
  const from = (page - 1) * perPage;
  const to = page * perPage - 1;
  query = query.range(from, to);

  const { data, error, count } = await query;
  if (error) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });

function mapCandidateApp(app: {
  id: string;
  reference: string;
  status: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  decided_at: string | null;
  admission_programs: {
    programs: { id: string; name: string; code: string; degree_type: string }[];
    academic_years: { id: string; label: string }[];
  }[] | null;
}) {
  const prog = app.admission_programs?.[0];
  return {
    id: app.id,
    reference: app.reference,
    status: app.status,
    submitted_at: app.submitted_at,
    reviewed_at: app.reviewed_at,
    decided_at: app.decided_at,
    program: prog?.programs?.[0]
      ? {
          id: prog.programs[0].id,
          name: prog.programs[0].name,
          code: prog.programs[0].code,
          degree_type: prog.programs[0].degree_type,
        }
      : null,
    academic_year: prog?.academic_years?.[0]
      ? { id: prog.academic_years[0].id, label: prog.academic_years[0].label }
      : null,
  };
}

const applications = (data ?? []).map(mapCandidateApp);

  return candidateJson(auth, {
    applications,
    page,
    perPage,
    total: count ?? 0,
  });
}

/**
 * POST /api/admissions/candidates/me/applications
 * Crée une nouvelle candidature (brouillon).
 */
export async function POST(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "candidate:applications:create" });
  if (!rl.allowed) {
    return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return candidateJson(auth, { error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return candidateJson(auth, { error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const admission_program_id = typeof body.admission_program_id === "string" ? body.admission_program_id : "";
  const form_data = body.form_data === undefined || body.form_data === ""
    ? {}
    : body.form_data !== null && typeof body.form_data === "object" && !Array.isArray(body.form_data)
      ? body.form_data
      : null;

  if (form_data === null) {
    return candidateJson(auth, { error: "form_data_invalide" }, { status: 400 });
  }
  if (JSON.stringify(form_data).length > 100_000) {
    return candidateJson(auth, { error: "form_data_trop_volumineux" }, { status: 413 });
  }

  if (!UUID.test(admission_program_id)) {
    return candidateJson(auth, { error: "programme_invalide" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(accessToken);

  // Vérifier que le programme existe et est ouvert
  const { data: program, error: programError } = await supabaseAdmin.from("admission_programs")
    .select("id, school_id, is_published, application_opens_at, application_closes_at, max_applications")
    .eq("id", admission_program_id)
    .maybeSingle();

  if (programError || !program) {
    return candidateJson(auth, { error: "programme_introuvable" }, { status: 404 });
  }
  if (!program.is_published) {
    return candidateJson(auth, { error: "programme_non_publie" }, { status: 403 });
  }
  const now = new Date().toISOString();
  if (program.application_opens_at && program.application_opens_at > now) {
    return candidateJson(auth, { error: "candidatures_pas_encore_ouvertes" }, { status: 403 });
  }
  if (program.application_closes_at && program.application_closes_at < now) {
    return candidateJson(auth, { error: "candidatures_cloturees" }, { status: 403 });
  }

  // Vérifier limite de candidatures. The aggregate is computed by a
  // SECURITY DEFINER function so the candidate RLS cannot hide other files.
  if (program.max_applications) {
    const { data: activeCount, error: countError } = await supabaseAdmin.rpc(
      "count_active_program_applications",
      { p_admission_program_id: admission_program_id }
    );
    if (countError) return candidateJson(auth, { error: "verification_impossible" }, { status: 500 });
    if (Number(activeCount ?? 0) >= program.max_applications) {
      return candidateJson(auth, { error: "limite_atteinte" }, { status: 409 });
    }
  }

  // Vérifier pas de doublon (candidature active existante)
  const { data: existing, error: existingError } = await supabaseAdmin.from("applications")
    .select("id")
    .eq("candidate_id", user.id)
    .eq("admission_program_id", admission_program_id)
    .in("status", ["draft", "submitted", "under_review", "additional_docs_requested"])
    .maybeSingle();

  if (existingError) return candidateJson(auth, { error: "verification_impossible" }, { status: 500 });
  if (existing) {
    return candidateJson(auth, { error: "candidature_deja_en_cours" }, { status: 409 });
  }

  // Créer la candidature en brouillon, référence non prédictible (#175)
  const reference = createApplicationReference();

  const { data: application, error } = await supabaseAdmin.from("applications").insert({
    candidate_id: user.id,
    admission_program_id,
    school_id: program.school_id,
    reference,
    status: "draft",
    form_data,
  }).select("id,reference,status,workflow_version_id,created_at").single();

  if (error) return candidateJson(auth, { error: error.code === "23505" ? "candidature_deja_existante" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  return candidateJson(auth, { application }, { status: 201 });
}
