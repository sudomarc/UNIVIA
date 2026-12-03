import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { candidateJson, resolveCandidateSession } from "@/lib/candidate-auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

/**
 * POST /api/admissions/candidates/me/documents
 * Upload un document pour une candidature.
 * Le fichier est uploadé via multipart/form-data vers le bucket admission-documents.
 * Ce endpoint crée l'enregistrement en base après upload réussi.
 */
export async function POST(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;
const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "candidate:documents:upload" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });

  const contentType = request.headers.get("content-type");
  if (!contentType || !contentType.includes("multipart/form-data")) {
    return candidateJson(auth, { error: "content_type_invalide" }, { status: 400 });
  }

  const formData = await request.formData();
  const applicationId = formData.get("application_id");
  const documentType = formData.get("document_type");
  const file = formData.get("file");

  if (!applicationId || !UUID.test(applicationId as string)) {
    return candidateJson(auth, { error: "application_id_invalide" }, { status: 400 });
  }
  if (!documentType || typeof documentType !== "string") {
    return candidateJson(auth, { error: "document_type_requis" }, { status: 400 });
  }
  if (!file || typeof file === "string" || !("arrayBuffer" in file)) {
    return candidateJson(auth, { error: "fichier_requis" }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_FILE_SIZE || !ALLOWED_MIME_TYPES.has(file.type)) {
    return candidateJson(auth, { error: "fichier_non_autorise" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(accessToken);

  // Vérifier que la candidature appartient au candidat et est en brouillon ou soumise
  const { data: application, error: appError } = await supabaseAdmin.from("applications")
    .select("id, status")
    .eq("id", applicationId)
    .eq("candidate_id", user.id)
    .maybeSingle();

  if (appError) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });
  if (!application) return candidateJson(auth, { error: "candidature_introuvable" }, { status: 404 });
  if (!["draft", "submitted"].includes(application.status)) {
    return candidateJson(auth, { error: "ajout_document_interdit" }, { status: 400 });
  }

  // Upload vers Supabase Storage
  const fileBuffer = await file.arrayBuffer();
  const extension = file.name.includes(".") ? file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) : "";
  const fileName = `${user.id}/${applicationId}/${crypto.randomUUID()}${extension ? `.${extension}` : ""}`;
  const mimeType = file.type;

  const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
    .from("admission-documents")
    .upload(fileName, new Uint8Array(fileBuffer), {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) return candidateJson(auth, { error: "upload_impossible" }, { status: 500 });

  // Enregistrer le document en base
  const { data: document, error: docError } = await supabaseAdmin.from("application_documents").insert({
    application_id: applicationId,
    document_type: documentType,
    file_name: file.name,
    file_size: fileBuffer.byteLength,
    mime_type: mimeType,
    storage_path: uploadData.path,
  }).select("id,document_type,file_name,file_size,uploaded_at").single();

  if (docError) {
    // Tentative de nettoyage du fichier uploadé
    const { error: cleanupError } = await supabaseAdmin.storage.from("admission-documents").remove([uploadData.path]);
    if (cleanupError) {
      return candidateJson(auth, { error: "enregistrement_et_nettoyage_impossibles" }, { status: 500 });
    }
    return candidateJson(auth, { error: "enregistrement_impossible" }, { status: 500 });
  }

  return candidateJson(auth, { document }, { status: 201 });
}

/**
 * GET /api/admissions/candidates/me/documents
 * Liste les documents du candidat (filtrés par candidature).
 */
export async function GET(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;
const params = request.nextUrl.searchParams;
  const applicationId = params.get("application_id");
  if (applicationId && !UUID.test(applicationId)) {
    return candidateJson(auth, { error: "application_id_invalide" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(accessToken);

  let query = supabaseAdmin.from("application_documents")
    .select(`
      id, document_type, file_name, file_size, mime_type, uploaded_at, verified,
      application_id,
      applications!inner(candidate_id)
    `)
    .eq("applications.candidate_id", user.id)
    .order("uploaded_at", { ascending: false });

  if (applicationId) query = query.eq("application_id", applicationId);

  const { data, error } = await query;
  if (error) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });

  return candidateJson(auth, { documents: data ?? [] });
}