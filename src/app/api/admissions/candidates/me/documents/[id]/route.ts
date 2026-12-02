import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { candidateJson, resolveCandidateSession } from "@/lib/candidate-auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * DELETE /api/admissions/candidates/me/documents/[id]
 * Supprime un document d'une candidature (seulement si brouillon ou soumis).
 */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;
const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "candidate:document:delete" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });

  const supabaseAdmin = createServerSupabase(accessToken);

  // Récupérer le document et vérifier l'appartenance
  interface ApplicationStatus {
  status: string;
  candidate_id: string;
}

const { data: document, error: docError } = await supabaseAdmin.from("application_documents")
    .select(`
      id, storage_path, application_id, document_type, file_name, file_size, mime_type, uploaded_at, verified,
      applications!inner(candidate_id, status)
    `)
    .eq("id", id)
    .eq("applications.candidate_id", user.id)
    .maybeSingle();

if (docError) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });
if (!document) return candidateJson(auth, { error: "document_introuvable" }, { status: 404 });

// Vérifier le statut de la candidature
const appStatus = (document.applications as ApplicationStatus[])?.[0]?.status;
  if (!["draft", "submitted"].includes(appStatus)) {
    return candidateJson(auth, { error: "suppression_interdite" }, { status: 400 });
  }

  // Keep a bounded in-memory backup so a failed DB delete can restore the file.
  let backup: Uint8Array | null = null;
  if (document.storage_path) {
    const { data: storedFile, error: downloadError } = await supabaseAdmin.storage
      .from("admission-documents")
      .download(document.storage_path);
    if (downloadError || !storedFile) {
      return candidateJson(auth, { error: "lecture_document_impossible" }, { status: 502 });
    }
    backup = new Uint8Array(await storedFile.arrayBuffer());

    const { error: storageError } = await supabaseAdmin.storage
      .from("admission-documents")
      .remove([document.storage_path]);
    if (storageError) {
      return candidateJson(auth, { error: "suppression_fichier_impossible" }, { status: 502 });
    }
  }

  const { error: deleteError } = await supabaseAdmin.from("application_documents").delete().eq("id", id);
  if (deleteError) {
    if (backup && document.storage_path) {
      const { error: restoreError } = await supabaseAdmin.storage.from("admission-documents").upload(
        document.storage_path,
        backup,
        { contentType: document.mime_type, upsert: true }
      );
      if (restoreError) {
        return candidateJson(auth, { error: "suppression_et_restauration_impossibles" }, { status: 500 });
      }
    }
    return candidateJson(auth, { error: "suppression_impossible" }, { status: 500 });
  }

  return candidateJson(auth, { ok: true });
}