import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/admissions/candidates/me/applications
 * Liste les candidatures du candidat connecté.
 */
export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get("sb-candidate-access-token")?.value;
  const refreshToken = request.cookies.get("sb-candidate-refresh-token")?.value;

  const supabase = createServerSupabase(accessToken);

  // Résoudre la session
  let user = null;
  if (accessToken) {
    const { data: { user: u }, error } = await supabase.auth.getUser(accessToken);
    if (!error && u) user = u;
  }
  if (!user && refreshToken) {
    const { data: refreshed, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (!error && refreshed.session) user = refreshed.session.user;
  }

  if (!user) {
    return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "candidate:applications" });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const supabaseAdmin = createServerSupabase(user.id);

  const params = request.nextUrl.searchParams;
  const status = params.get("status");
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(20, Number(params.get("perPage") ?? 10)));

  let query = supabaseAdmin.from("applications")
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
    `)
    .eq("candidate_id", user.id)
    .order("created_at", { ascending: false });

  if (status) query = query.eq("status", status);

  // Pagination
  const from = (page - 1) * perPage;
  const to = page * perPage - 1;
  query = query.range(from, to);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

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

  return NextResponse.json({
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
  const accessToken = request.cookies.get("sb-candidate-access-token")?.value;
  const refreshToken = request.cookies.get("sb-candidate-refresh-token")?.value;

  const supabase = createServerSupabase(accessToken);

  let user = null;
  if (accessToken) {
    const { data: { user: u }, error } = await supabase.auth.getUser(accessToken);
    if (!error && u) user = u;
  }
  if (!user && refreshToken) {
    const { data: refreshed, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (!error && refreshed.session) user = refreshed.session.user;
  }

  if (!user) {
    return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  }

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "candidate:applications:create" });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const admission_program_id = typeof body.admission_program_id === "string" ? body.admission_program_id : "";
  const form_data = body.form_data === undefined || body.form_data === "" ? {} : typeof body.form_data === "object" ? body.form_data : {};

  if (!UUID.test(admission_program_id)) {
    return NextResponse.json({ error: "programme_invalide" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(user.id);

  // Vérifier que le programme existe et est ouvert
  const { data: program, error: programError } = await supabaseAdmin.from("admission_programs")
    .select("id, school_id, is_published, application_opens_at, application_closes_at, max_applications")
    .eq("id", admission_program_id)
    .maybeSingle();

  if (programError || !program) {
    return NextResponse.json({ error: "programme_introuvable" }, { status: 404 });
  }
  if (!program.is_published) {
    return NextResponse.json({ error: "programme_non_publie" }, { status: 403 });
  }
  const now = new Date().toISOString();
  if (program.application_opens_at && program.application_opens_at > now) {
    return NextResponse.json({ error: "candidatures_pas_encore_ouvertes" }, { status: 403 });
  }
  if (program.application_closes_at && program.application_closes_at < now) {
    return NextResponse.json({ error: "candidatures_cloturees" }, { status: 403 });
  }

  // Vérifier limite de candidatures
  if (program.max_applications) {
    const { count, error: countError } = await supabaseAdmin.from("applications")
      .select("id", { count: "exact", head: true })
      .eq("admission_program_id", admission_program_id)
      .in("status", ["submitted", "under_review", "additional_docs_requested"]);
    if (countError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
    if ((count ?? 0) >= program.max_applications) {
      return NextResponse.json({ error: "limite_atteinte" }, { status: 409 });
    }
  }

  // Vérifier pas de doublon (candidature active existante)
  const { data: existing, error: existingError } = await supabaseAdmin.from("applications")
    .select("id")
    .eq("candidate_id", user.id)
    .eq("admission_program_id", admission_program_id)
    .in("status", ["draft", "submitted", "under_review", "additional_docs_requested"])
    .maybeSingle();

  if (existingError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  if (existing) {
    return NextResponse.json({ error: "candidature_deja_en_cours" }, { status: 409 });
  }

  // Créer la candidature en brouillon
  const reference = `CAND-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  const { data: application, error } = await supabaseAdmin.from("applications").insert({
    candidate_id: user.id,
    admission_program_id,
    school_id: program.school_id,
    reference,
    status: "draft",
    form_data,
  }).select("id,reference,status,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "candidature_deja_existante" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  return NextResponse.json({ application }, { status: 201 });
}