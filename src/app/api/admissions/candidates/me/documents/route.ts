import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * POST /api/admissions/candidates/me/documents
 * Upload un document pour une candidature.
 * Le fichier est uploadé via multipart/form-data vers le bucket admission-documents.
 * Ce endpoint crée l'enregistrement en base après upload réussi.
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

  if (!user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "candidate:documents:upload" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const contentType = request.headers.get("content-type");
  if (!contentType || !contentType.includes("multipart/form-data")) {
    return NextResponse.json({ error: "content_type_invalide" }, { status: 400 });
  }

  const formData = await request.formData();
  const applicationId = formData.get("application_id");
  const documentType = formData.get("document_type");
  const file = formData.get("file");

  if (!applicationId || !UUID.test(applicationId as string)) {
    return NextResponse.json({ error: "application_id_invalide" }, { status: 400 });
  }
  if (!documentType || typeof documentType !== "string") {
    return NextResponse.json({ error: "document_type_requis" }, { status: 400 });
  }
  if (!file || typeof file === "string" || !("arrayBuffer" in file)) {
    return NextResponse.json({ error: "fichier_requis" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(user.id);

  // Vérifier que la candidature appartient au candidat et est en brouillon ou soumise
  const { data: application, error: appError } = await supabaseAdmin.from("applications")
    .select("id, status")
    .eq("id", applicationId)
    .eq("candidate_id", user.id)
    .maybeSingle();

  if (appError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!application) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });
  if (!["draft", "submitted"].includes(application.status)) {
    return NextResponse.json({ error: "ajout_document_interdit" }, { status: 400 });
  }

  // Upload vers Supabase Storage
  const fileBuffer = await file.arrayBuffer();
  const fileName = `${user.id}/${applicationId}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const mimeType = file.type || "application/octet-stream";

  const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
    .from("admission-documents")
    .upload(fileName, new Uint8Array(fileBuffer), {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) return NextResponse.json({ error: "upload_impossible" }, { status: 500 });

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
    await supabaseAdmin.storage.from("admission-documents").remove([uploadData.path]);
    return NextResponse.json({ error: "enregistrement_impossible" }, { status: 500 });
  }

  return NextResponse.json({ document }, { status: 201 });
}

/**
 * GET /api/admissions/candidates/me/documents
 * Liste les documents du candidat (filtrés par candidature).
 */
export async function GET(request: NextRequest) {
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

  const params = request.nextUrl.searchParams;
  const applicationId = params.get("application_id");
  if (applicationId && !UUID.test(applicationId)) {
    return NextResponse.json({ error: "application_id_invalide" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(user.id);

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
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  return NextResponse.json({ documents: data ?? [] });
}