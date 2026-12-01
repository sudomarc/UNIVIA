import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * DELETE /api/admissions/candidates/me/documents/[id]
 * Supprime un document d'une candidature (seulement si brouillon ou soumis).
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

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "candidate:document:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const supabaseAdmin = createServerSupabase(user.id);

  // Récupérer le document et vérifier l'appartenance
  interface ApplicationStatus {
  status: string;
  candidate_id: string;
}

const { data: document, error: docError } = await supabaseAdmin.from("application_documents")
    .select(`
      id, storage_path, application_id,
      applications!inner(candidate_id, status)
    `)
    .eq("id", id)
    .eq("applications.candidate_id", user.id)
    .maybeSingle();

if (docError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
if (!document) return NextResponse.json({ error: "document_introuvable" }, { status: 404 });

// Vérifier le statut de la candidature
const appStatus = (document.applications as ApplicationStatus[])?.[0]?.status;
  if (!["draft", "submitted"].includes(appStatus)) {
    return NextResponse.json({ error: "suppression_interdite" }, { status: 400 });
  }

  // Supprimer le fichier du storage
  if (document.storage_path) {
    const { error: storageError } = await supabaseAdmin.storage
      .from("admission-documents")
      .remove([document.storage_path]);
    if (storageError) {
      // On continue même si erreur storage, pour supprimer l'enregistrement en base
      console.error("Erreur suppression storage:", storageError);
    }
  }

  // Supprimer l'enregistrement en base
  const { error: deleteError } = await supabaseAdmin.from("application_documents").delete().eq("id", id);
  if (deleteError) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  return NextResponse.json({ ok: true });
}