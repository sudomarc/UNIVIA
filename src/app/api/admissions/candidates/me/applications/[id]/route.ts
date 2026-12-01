import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/admissions/candidates/me/applications/[id]
 * Récupère une candidature du candidat connecté.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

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

  if (!user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "candidate:application:read" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const supabaseAdmin = createServerSupabase(user.id);

  const { data: application, error } = await supabaseAdmin.from("applications")
    .select(`
      id, reference, status, form_data, documents, admin_notes,
      submitted_at, reviewed_at, decided_at,
      admission_program_id,
      admission_programs!inner(
        id, school_id,
        programs!inner(id, name, code, degree_type),
        academic_years!inner(id, label),
        schools!inner(id, name, slug)
      ),
      application_documents(id, document_type, file_name, file_size, mime_type, uploaded_at, verified)
    `)
    .eq("id", id)
    .eq("candidate_id", user.id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!application) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });

  return NextResponse.json({ application });
}

/**
 * PATCH /api/admissions/candidates/me/applications/[id]
 * Met à jour une candidature (brouillon ou soumission).
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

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

  if (!user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "candidate:application:update" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const form_data = body.form_data === undefined ? undefined : typeof body.form_data === "object" ? body.form_data : null;
  const submit = body.submit === true;

  if (form_data === undefined && !submit) {
    return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(user.id);

  const { data: application, error: appError } = await supabaseAdmin.from("applications")
    .select("id, status, admission_program_id")
    .eq("id", id)
    .eq("candidate_id", user.id)
    .maybeSingle();

  if (appError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!application) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });

  // Vérifier les transitions de statut autorisées
  const currentStatus = application.status;

  if (submit) {
    if (currentStatus !== "draft") {
      return NextResponse.json({ error: "seul_brouillon_soumittable" }, { status: 400 });
    }

    // Vérifier champs obligatoires selon le programme
    // TODO: valider form_data selon le programme

    // Soumettre
    const { data: updated, error: updateError } = await supabaseAdmin.from("applications")
      .update({ status: "submitted", submitted_at: new Date().toISOString() })
      .eq("id", id)
      .select("id, status, submitted_at")
      .maybeSingle();

    if (updateError) return NextResponse.json({ error: "soumission_impossible" }, { status: 500 });

    return NextResponse.json({ application: updated });
  }

  // Mise à jour du brouillon
  if (form_data !== undefined) {
    const { data: updated, error: updateError } = await supabaseAdmin.from("applications")
      .update({ form_data })
      .eq("id", id)
      .select("id, form_data, updated_at")
      .maybeSingle();

    if (updateError) return NextResponse.json({ error: "mise_a_jour_impossible" }, { status: 500 });

    return NextResponse.json({ application: updated });
  }

  return NextResponse.json({ error: "action_inconnue" }, { status: 400 });
}

/**
 * DELETE /api/admissions/candidates/me/applications/[id]
 * Retire/supprime une candidature (seulement si brouillon ou retirée).
 */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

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

  if (!user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "candidate:application:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const supabaseAdmin = createServerSupabase(user.id);

  const { data: application, error: appError } = await supabaseAdmin.from("applications")
    .select("id, status")
    .eq("id", id)
    .eq("candidate_id", user.id)
    .maybeSingle();

  if (appError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!application) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });

  // Seules les brouillons ou candidatures retirées peuvent être supprimées
  if (!["draft", "withdrawn"].includes(application.status)) {
    return NextResponse.json({ error: "suppression_interdite" }, { status: 400 });
  }

  const { error } = await supabaseAdmin.from("applications").delete().eq("id", id);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  return NextResponse.json({ ok: true });
}