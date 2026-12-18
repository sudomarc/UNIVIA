import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { canReadScholarshipDocuments } from "@/lib/scholarship";

/**
 * GET .../scholarships/[id]/documents/[documentId]/download (#314)
 *
 * Director/comptabilité uniquement, tenant et décision revérifiés.
 * Retourne une URL signée de 60 secondes vers le bucket privé
 * school-documents ; aucun accès public, aucun chemin exposé sans
 * autorisation préalable.
 */

type Context = {
  params: Promise<{ slug: string; id: string; documentId: string }>;
};
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, context: Context) {
  const { slug, id, documentId } = await context.params;
  if (!UUID.test(id) || !UUID.test(documentId)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { access } = auth;
  if (!canReadScholarshipDocuments(access.role)) {
    return NextResponse.json(
      { error: "permission_direction_requise" },
      { status: 403 }
    );
  }

  const rateLimit = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:scholarship-document-download",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { data: document, error } = await access.supabase
    .from("scholarship_documents")
    .select("id,file_name,storage_path")
    .eq("id", documentId)
    .eq("scholarship_id", id)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (error) {
    const code = (error as { code?: string }).code;
    const missing = code === "42P01" || code === "PGRST205" || code === "42703";
    return NextResponse.json(
      { error: missing ? "fonctionnalite_non_deployee" : "justificatifs_indisponibles" },
      { status: missing ? 503 : 500 }
    );
  }
  if (!document) {
    return NextResponse.json({ error: "justificatif_introuvable" }, { status: 404 });
  }

  const { data: signed, error: signedError } = await access.supabase.storage
    .from("school-documents")
    .createSignedUrl(document.storage_path, 60, {
      download: document.file_name,
    });
  if (signedError || !signed?.signedUrl) {
    return NextResponse.json(
      { error: "telechargement_indisponible" },
      { status: 503 }
    );
  }

  const response = NextResponse.json({ url: signed.signedUrl, expires_in: 60 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
