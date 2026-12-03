import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { candidateJson, resolveCandidateSession } from "@/lib/candidate-auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** GET — signed, short-lived download URL for one of the candidate's documents. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;

  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "candidate:document:download" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });

  const supabase = createServerSupabase(accessToken);
  const { data: document, error } = await supabase.from("application_documents")
    .select("id, storage_path, file_name, applications!inner(candidate_id)")
    .eq("id", id)
    .eq("applications.candidate_id", user.id)
    .maybeSingle();
  if (error) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });
  if (!document?.storage_path) return candidateJson(auth, { error: "document_introuvable" }, { status: 404 });

  const { data: signed, error: signedError } = await supabase.storage
    .from("admission-documents")
    .createSignedUrl(document.storage_path, 60, { download: document.file_name });
  if (signedError || !signed?.signedUrl) {
    return candidateJson(auth, { error: "telechargement_indisponible" }, { status: 503 });
  }

  return candidateJson(auth, { url: signed.signedUrl, expires_in: 60 });
}
