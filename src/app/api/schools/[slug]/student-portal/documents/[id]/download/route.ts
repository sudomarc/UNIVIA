import { NextResponse, type NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { resolvePortalContext } from "@/lib/student-portal-server";
import {
  authorizePortalDocument,
  portalDocumentStoragePath,
  PORTAL_DOCUMENT_SIGNED_URL_TTL_SECONDS,
} from "@/lib/student-portal";
import {
  buildOfficialDocumentPdf,
  matchesOfficialDocumentContentHash,
  type OfficialDocumentSnapshot,
  type OfficialDocumentType,
} from "@/lib/official-document";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET — téléchargement d'un document personnel (#203) par URL signée
 * courte (60 s). L'étudiant vient du lien compte ↔ étudiant, jamais du
 * client : un ID de document forgé (autre étudiant/tenant, révoqué)
 * renvoie 404 sans révéler son existence. Le PDF est régénéré depuis
 * le snapshot immuable (#386), déposé dans le bucket privé
 * school-documents, puis servi par URL signée — aucun chemin public.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:student-portal:document-download",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const resolved = await resolvePortalContext(request, slug);
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }
  const { school, studentId } = resolved.context;

  let admin: ReturnType<typeof createSupabaseAdmin>;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: "telechargement_indisponible" }, { status: 503 });
  }
  const { data: document, error } = await admin
    .from("official_documents")
    .select("id,school_id,student_id,document_type,reference,status,snapshot,content_hash")
    .eq("id", id)
    .eq("school_id", school.id)
    .eq("student_id", studentId)
    .eq("status", "valid")
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "telechargement_indisponible" }, { status: 503 });
  }
  const authorized = authorizePortalDocument(document, {
    schoolId: school.id,
    studentId,
  });
  if (!authorized.ok || !document) {
    return NextResponse.json({ error: "document_introuvable" }, { status: 404 });
  }

  const pdf = buildOfficialDocumentPdf({
    reference: document.reference as string,
    type: document.document_type as OfficialDocumentType,
    snapshot: document.snapshot as OfficialDocumentSnapshot,
  });
  if (!matchesOfficialDocumentContentHash(pdf, document.content_hash)) {
    return NextResponse.json({ error: "telechargement_indisponible" }, { status: 503 });
  }

  const storagePath = portalDocumentStoragePath({
    schoolId: school.id,
    studentId,
    documentId: document.id as string,
  });
  const { error: uploadError } = await admin.storage
    .from("school-documents")
    .upload(storagePath, Buffer.from(pdf), {
      contentType: "application/pdf",
      upsert: true,
    });
  if (uploadError) {
    return NextResponse.json({ error: "telechargement_indisponible" }, { status: 503 });
  }
  const { data: signed, error: signedError } = await admin.storage
    .from("school-documents")
    .createSignedUrl(storagePath, PORTAL_DOCUMENT_SIGNED_URL_TTL_SECONDS, {
      download: `${document.reference}.pdf`,
    });
  if (signedError || !signed?.signedUrl) {
    return NextResponse.json({ error: "telechargement_indisponible" }, { status: 503 });
  }
  return NextResponse.json(
    { url: signed.signedUrl, expires_in: PORTAL_DOCUMENT_SIGNED_URL_TTL_SECONDS },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
}
