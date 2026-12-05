import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { candidateJson, resolveCandidateSession } from "@/lib/candidate-auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * DELETE /api/admissions/candidates/me/documents/[id]
 * Supprime un document seulement si sa candidature est encore modifiable.
 * Le fichier est sauvegardé temporairement pour pouvoir compenser un échec DB.
 */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }

  const auth = await resolveCandidateSession(request);
  if (!auth.ok) {
    return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  }
  const { user, accessToken } = auth;

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "candidate:document:delete" });
  if (!rl.allowed) {
    return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });
  }

  const supabaseAdmin = createServerSupabase(accessToken);
  const { data: document, error: docError } = await supabaseAdmin.from("application_documents")
    .select(`
      id, application_id, storage_path, mime_type,
      applications!inner(candidate_id, status)
    `)
    .eq("id", id)
    .eq("applications.candidate_id", user.id)
    .maybeSingle();

  if (docError) {
    return candidateJson(auth, { error: "erreur_base" }, { status: 500 });
  }
  if (!document) {
    return candidateJson(auth, { error: "document_introuvable" }, { status: 404 });
  }

  const application = Array.isArray(document.applications)
    ? document.applications[0]
    : document.applications;
  if (!application || !["draft", "submitted", "additional_docs_requested"].includes(application.status)) {
    return candidateJson(auth, { error: "suppression_interdite" }, { status: 400 });
  }

  if (document.storage_path) {
    // Defense in depth: never remove an object outside the candidate namespace.
    if (!document.storage_path.startsWith(`${user.id}/`)) {
      return candidateJson(auth, { error: "suppression_interdite" }, { status: 400 });
    }

    const storage = supabaseAdmin.storage.from("admission-documents");
    const { data: fileData, error: downloadError } = await storage.download(document.storage_path);
    if (downloadError || !fileData) {
      return candidateJson(auth, { error: "suppression_fichier_impossible" }, { status: 500 });
    }

    const { error: storageError } = await storage.remove([document.storage_path]);
    if (storageError) {
      return candidateJson(auth, { error: "suppression_fichier_impossible" }, { status: 500 });
    }

    const { data: deleted, error: deleteError } = await supabaseAdmin.from("application_documents")
      .delete()
      .eq("id", id)
      .eq("application_id", document.application_id)
      .select("id")
      .maybeSingle();

    if (deleteError || !deleted) {
      const { error: restoreError } = await storage.upload(document.storage_path, fileData, {
        upsert: true,
        contentType: document.mime_type ?? "application/octet-stream",
      });
      if (restoreError) {
        return candidateJson(auth, { error: "suppression_et_restauration_impossibles" }, { status: 500 });
      }
      return candidateJson(auth, { error: "suppression_impossible" }, { status: 500 });
    }
  } else {
    const { data: deleted, error: deleteError } = await supabaseAdmin.from("application_documents")
      .delete()
      .eq("id", id)
      .eq("application_id", document.application_id)
      .select("id")
      .maybeSingle();
    if (deleteError || !deleted) {
      return candidateJson(auth, { error: "suppression_impossible" }, { status: 500 });
    }
  }

  return candidateJson(auth, { ok: true });
}
